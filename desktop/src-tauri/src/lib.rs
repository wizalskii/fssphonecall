use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;
use tauri::webview::NewWindowResponse;
use tauri::window::Color;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_store::StoreExt;
use tauri_plugin_updater::UpdaterExt;

/// Hosted client the packaged app loads. The signaling worker only accepts
/// requests from this origin, so the window cannot run from bundled files.
const DEFAULT_CLIENT_URL: &str = "https://client.virtualfssphone.cc";

const SETTINGS_FILE: &str = "settings.json";
const ALLOWED_KEYS: [&str; 3] = ["pttKey", "audioInput", "audioOutput"];
const MAX_VALUE_LEN: usize = 200;
const DEFAULT_PTT_KEY: &str = "num0";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    ptt_key: String,
    audio_input: String,
    audio_output: String,
}

fn read_string(app: &AppHandle, key: &str, default: &str) -> String {
    app.store(SETTINGS_FILE)
        .ok()
        .and_then(|store| store.get(key))
        .and_then(|value| value.as_str().map(str::to_owned))
        .unwrap_or_else(|| default.to_owned())
}

#[tauri::command]
fn get_settings(app: AppHandle) -> Settings {
    Settings {
        ptt_key: read_string(&app, "pttKey", DEFAULT_PTT_KEY),
        audio_input: read_string(&app, "audioInput", ""),
        audio_output: read_string(&app, "audioOutput", ""),
    }
}

/// Unknown keys and oversized or non-string values are dropped without error.
#[tauri::command]
fn set_setting(app: AppHandle, key: String, value: Value) -> Result<(), String> {
    let Some(value) = value.as_str() else {
        return Ok(());
    };
    if !ALLOWED_KEYS.contains(&key.as_str()) || value.len() > MAX_VALUE_LEN {
        return Ok(());
    }
    let store = app
        .store(SETTINGS_FILE)
        .map_err(|_| "settings unavailable")?;
    store.set(key, Value::String(value.to_owned()));
    store.save().map_err(|_| "settings unavailable")?;
    Ok(())
}

/// Returns the newer version when one is published, otherwise `None`.
/// Builds without an update endpoint and public key never report one.
#[tauri::command]
async fn check_for_updates(app: AppHandle) -> Option<String> {
    let updater = app.updater().ok()?;
    updater
        .check()
        .await
        .ok()
        .flatten()
        .map(|update| update.version)
}

/// Downloads the newer version, checks its signature against the key built into this
/// copy, installs it and restarts. Returns `false` when there is nothing newer.
/// On Windows the installer takes over and reopens the app, so this never returns there.
#[tauri::command]
async fn install_update(app: AppHandle) -> Result<bool, String> {
    let updater = app.updater().map_err(|_| "Updates unavailable")?;
    let Some(update) = updater.check().await.map_err(|_| "Could not check for updates")? else {
        return Ok(false);
    };
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|_| "The update could not be installed")?;
    app.restart()
}

/// How long the app waits for the browser to finish signing in.
const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);
const LOGIN_PAGE_STYLE: &str = "body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d0f12;color:#e9ebee;font:16px 'Segoe UI',Arial,sans-serif}main{max-width:420px;padding:28px 32px;border-left:4px solid #35d06b;background:#2b2d31}h1{margin:0 0 8px;font-size:22px}p{margin:0;color:#b9cfe2}";

fn is_token_text(value: &str, max: usize) -> bool {
    !value.is_empty()
        && value.len() <= max
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

fn login_page(title: &str, text: &str) -> String {
    let body = format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>vFSS Phone</title><style>{LOGIN_PAGE_STYLE}</style></head><body><main><h1>{title}</h1><p>{text}</p></main></body></html>"
    );
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{}",
        body.len(),
        body
    )
}

fn query_value<'a>(query: &'a str, name: &str) -> Option<&'a str> {
    query
        .split('&')
        .filter_map(|pair| pair.split_once('='))
        .find(|(key, _)| *key == name)
        .map(|(_, value)| value)
}

/// Reads one request. `Some` ends the wait: the code on success, or an error.
fn read_login_reply(stream: &mut TcpStream, nonce: &str) -> Option<Result<String, String>> {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut buffer = [0u8; 8192];
    let mut length = 0;
    while length < buffer.len() {
        match stream.read(&mut buffer[length..]) {
            Ok(0) | Err(_) => break,
            Ok(read) => {
                length += read;
                if buffer[..length].windows(2).any(|pair| pair == b"\r\n") {
                    break;
                }
            }
        }
    }
    let request = String::from_utf8_lossy(&buffer[..length]);
    let target = request.lines().next()?.split(' ').nth(1)?.to_owned();
    let (path, query) = target.split_once('?').unwrap_or((target.as_str(), ""));

    // Anything else that reaches this port is ignored, and the app keeps waiting
    if path != "/callback" || query_value(query, "nonce") != Some(nonce) {
        let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return None;
    }
    let code = query_value(query, "code").filter(|code| is_token_text(code, 4096));
    let page = match code {
        Some(_) => login_page("Signed in", "You can close this tab and go back to vFSS Phone."),
        None => login_page("Sign-in didn't work", "Go back to vFSS Phone and try again."),
    };
    let _ = stream.write_all(page.as_bytes());
    let _ = stream.flush();
    Some(code.map(str::to_owned).ok_or_else(|| "Sign-in failed".to_owned()))
}

fn wait_for_login(listener: TcpListener, nonce: String) -> Result<String, String> {
    listener
        .set_nonblocking(true)
        .map_err(|_| "Sign-in unavailable")?;
    let deadline = Instant::now() + LOGIN_TIMEOUT;
    while Instant::now() < deadline {
        match listener.accept() {
            Ok((mut stream, _)) => {
                if let Some(result) = read_login_reply(&mut stream, &nonce) {
                    return result;
                }
            }
            Err(_) => std::thread::sleep(Duration::from_millis(100)),
        }
    }
    Err("Sign-in timed out".to_owned())
}

/// Opens VATSIM sign-in in the user's default browser and waits for it to come back to
/// a listener on this computer. Returns a one-time code, never the session. The page
/// that called this swaps the code for a session using a verifier only it holds.
#[tauri::command]
async fn browser_login(app: AppHandle, auth_url: String, nonce: String) -> Result<String, String> {
    let mut url = Url::parse(&auth_url).map_err(|_| "Sign-in unavailable")?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1"));
    if !(url.scheme() == "https" || (url.scheme() == "http" && local)) || !is_token_text(&nonce, 64) {
        return Err("Sign-in unavailable".to_owned());
    }
    // Port 0 lets the system pick a free port. Only this computer can reach it.
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|_| "Sign-in unavailable")?;
    let port = listener.local_addr().map_err(|_| "Sign-in unavailable")?.port();
    url.query_pairs_mut()
        .append_pair("desktop_port", &port.to_string());
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|_| "Could not open your browser")?;

    let result = tauri::async_runtime::spawn_blocking(move || wait_for_login(listener, nonce))
        .await
        .map_err(|_| "Sign-in unavailable")?;
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    result
}

fn client_url() -> WebviewUrl {
    if tauri::is_dev() {
        return WebviewUrl::App("index.html".into());
    }
    let url = option_env!("VFSS_CLIENT_URL").unwrap_or(DEFAULT_CLIENT_URL);
    WebviewUrl::External(url.parse().expect("client URL must be a valid URL"))
}

fn is_web_url(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
}

mod phone;

#[tauri::command]
fn incoming_alert(app: AppHandle, show: bool) -> Result<(), String> {
    #[cfg(windows)]
    return phone::alert(&app.config().identifier, show).map_err(|e| e.to_string());
    #[cfg(not(windows))]
    { let _ = (app, show); Err("No native alert".into()) }
}

#[tauri::command]
fn compact_phone(window: tauri::WebviewWindow, enabled: bool) -> Result<(), String> {
    phone::compact(window, enabled).map_err(|error| error.to_string())
}

#[tauri::command]
fn phone_keys(app: AppHandle, enabled: bool) -> bool {
    phone::keys(app, enabled)
}

#[tauri::command]
async fn publish_pilot_status(frame: String) -> Result<i32, String> {
    if !phone::valid(frame.as_bytes()) { return Err("Invalid status".into()); }
    tauri::async_runtime::spawn_blocking(move || phone::publish(frame))
        .await.map_err(|_| "Link unavailable".to_string())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            get_settings,
            set_setting,
            check_for_updates,
            install_update,
            browser_login, compact_phone, phone_keys, publish_pilot_status, incoming_alert
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            WebviewWindowBuilder::new(app, "main", client_url())
                .title("vFSS Phone")
                .inner_size(1024.0, 768.0)
                .min_inner_size(480.0, 600.0)
                .background_color(Color(13, 15, 18, 255))
                .on_new_window(move |url, _features| {
                    if is_web_url(&url) {
                        let _ = handle.opener().open_url(url.as_str(), None::<&str>);
                    }
                    NewWindowResponse::Deny
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("failed to start vFSS Phone");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn visit(port: u16, target: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect");
        write!(stream, "GET {target} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").expect("send");
        let mut reply = String::new();
        let _ = stream.read_to_string(&mut reply);
        reply
    }

    fn start(nonce: &str) -> (u16, std::thread::JoinHandle<Result<String, String>>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind");
        let port = listener.local_addr().expect("address").port();
        let nonce = nonce.to_owned();
        (port, std::thread::spawn(move || wait_for_login(listener, nonce)))
    }

    #[test]
    fn returns_the_code_from_the_browser() {
        let (port, waiting) = start("nonce-1234567890");
        let reply = visit(port, "/callback?code=aaa.bbb-ccc_ddd&nonce=nonce-1234567890");
        assert!(reply.starts_with("HTTP/1.1 200"));
        assert!(reply.contains("Signed in"));
        assert_eq!(waiting.join().unwrap(), Ok("aaa.bbb-ccc_ddd".to_owned()));
    }

    #[test]
    fn ignores_requests_without_its_nonce_and_keeps_waiting() {
        let (port, waiting) = start("nonce-1234567890");
        assert!(visit(port, "/callback?code=stolen&nonce=someone-elses").starts_with("HTTP/1.1 404"));
        assert!(visit(port, "/favicon.ico").starts_with("HTTP/1.1 404"));
        assert!(visit(port, "/other?code=abc&nonce=nonce-1234567890").starts_with("HTTP/1.1 404"));
        visit(port, "/callback?nonce=nonce-1234567890&code=real");
        assert_eq!(waiting.join().unwrap(), Ok("real".to_owned()));
    }

    #[test]
    fn reports_a_failed_sign_in() {
        let (port, waiting) = start("nonce-1234567890");
        let reply = visit(port, "/callback?error=auth_failed&nonce=nonce-1234567890");
        assert!(reply.contains("didn't work"));
        assert!(waiting.join().unwrap().is_err());
    }

    #[test]
    fn refuses_a_code_with_unexpected_characters() {
        let (port, waiting) = start("nonce-1234567890");
        visit(port, "/callback?code=%3Cscript%3E&nonce=nonce-1234567890");
        assert!(waiting.join().unwrap().is_err());
    }

    #[test]
    fn accepts_only_plain_token_text() {
        assert!(is_token_text("abc.DEF-123_x", 64));
        assert!(!is_token_text("", 64));
        assert!(!is_token_text("has space", 64));
        assert!(!is_token_text("a/b", 64));
        assert!(!is_token_text("toolong", 3));
    }
}
