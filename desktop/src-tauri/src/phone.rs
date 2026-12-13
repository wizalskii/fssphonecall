use std::sync::Mutex;
use tauri::{AppHandle, LogicalSize, PhysicalSize, WebviewWindow};

static SIZE: Mutex<Option<PhysicalSize<u32>>> = Mutex::new(None);

pub fn compact(window: WebviewWindow, enabled: bool) -> tauri::Result<()> {
    let mut saved = SIZE.lock().unwrap();
    if enabled && saved.is_none() {
        *saved = Some(window.inner_size()?);
        window.set_min_size(Some(LogicalSize::new(340., 510.)))?;
        window.set_size(LogicalSize::new(392., 650.))?;
        window.set_always_on_top(true)?;
    } else if !enabled {
        if let Some(size) = *saved {
            window.set_always_on_top(false)?;
            window.set_min_size(Some(LogicalSize::new(480., 600.)))?;
            window.set_size(size)?;
            *saved = None;
        }
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn keys(_: AppHandle, _: bool) -> bool { false }

#[cfg(windows)]
pub fn keys(app: AppHandle, enabled: bool) -> bool {
    use std::time::{Duration, Instant};
    use tauri::Emitter;
    use windows_sys::Win32::UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*};
    static LEASE: Mutex<Option<Instant>> = Mutex::new(None);
    let mut lease = LEASE.lock().unwrap();
    if !enabled { *lease = None; return false; }
    let start = lease.is_none();
    *lease = Some(Instant::now());
    drop(lease);
    if !start { return true; }

    let (ready, result) = std::sync::mpsc::channel();
    std::thread::spawn(move || unsafe {
        let hwnd = std::ptr::null_mut();
        let mut registered = Vec::new();
        for id in 7..=9 {
            if RegisterHotKey(hwnd, id, MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT,
                              VK_F1 as u32 + id as u32 - 1) == 0 { break; }
            registered.push(id);
        }
        let all = registered.len() == 3;
        let _ = ready.send(all);
        while all {
            {
                let mut last = LEASE.lock().unwrap();
                if last.is_none_or(|t| t.elapsed() > Duration::from_secs(9)) {
                    *last = None;
                    break;
                }
            }
            let mut msg: MSG = std::mem::zeroed();
            while PeekMessageW(&mut msg, hwnd, WM_HOTKEY, WM_HOTKEY, PM_REMOVE) != 0 {
                let _ = app.emit_to("main", "phone-key", msg.wParam);
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        for id in registered { UnregisterHotKey(hwnd, id); }
        if !all { *LEASE.lock().unwrap() = None; }
    });
    result.recv_timeout(Duration::from_millis(500)).unwrap_or(false)
}

pub fn valid(frame: &[u8]) -> bool {
    matches!(frame, [b'0'..=b'9', b'0', b'0'] | [b'8', b'0'..=b'1', b'0'..=b'1'])
}

#[cfg(not(vfss_sim))]
pub fn publish(_: String) -> i32 { -1 }

#[cfg(vfss_sim)]
pub fn publish(frame: String) -> i32 {
    use std::sync::OnceLock;
    use std::sync::mpsc::{sync_channel, SyncSender};
    use std::time::Duration;
    type Job = (String, SyncSender<i32>);
    static WORKER: OnceLock<SyncSender<Job>> = OnceLock::new();
    extern "C" { fn vfss_tick(frame: *const u8) -> i32; }
    let worker = WORKER.get_or_init(|| {
        let (tx, rx) = sync_channel::<Job>(1);
        std::thread::spawn(move || loop {
            match rx.recv_timeout(Duration::from_secs(4)) {
                Ok((frame, reply)) => {
                    let _ = reply.send(unsafe { vfss_tick(frame.as_ptr()) });
                }
                Err(_) => unsafe { vfss_tick(std::ptr::null()); },
            }
        });
        tx
    });
    let (tx, rx) = sync_channel(1);
    if worker.try_send((frame, tx)).is_err() { return -1; }
    rx.recv_timeout(Duration::from_millis(800)).unwrap_or(-1)
}

#[test]
fn accepts_only_status_digits() {
    assert!(valid(b"811") && valid(b"000"));
    assert!(!valid(b"911") && !valid(b"81") && !valid(b"8000") && !valid(b"xxx"));
}

#[cfg(windows)]
pub fn alert(id: &str, show: bool) -> windows::core::Result<()> {
    use windows::{core::HSTRING, Data::Xml::Dom::XmlDocument, UI::Notifications::*};
    let app = HSTRING::from(id);
    let tag = HSTRING::from("vfss-incoming");
    if !show {
        return ToastNotificationManager::History()?.RemoveGroupedTagWithId(
            &tag, &HSTRING::from("calls"), &app);
    }
    let xml = XmlDocument::new()?;
    xml.LoadXml(&HSTRING::from(r#"<toast><visual><binding template="ToastGeneric"><text>vFSS Phone</text><text>Incoming call</text></binding></visual><audio silent="true"/></toast>"#))?;
    let toast = ToastNotification::CreateToastNotification(&xml)?;
    toast.SetTag(&tag)?;
    toast.SetGroup(&HSTRING::from("calls"))?;
    ToastNotificationManager::CreateToastNotifierWithId(&app)?.Show(&toast)
}
