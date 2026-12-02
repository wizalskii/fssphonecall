use serde::Serialize;
use serde_json::Value;
use tauri::webview::NewWindowResponse;
use tauri::window::Color;
use tauri::{AppHandle, Url, WebviewUrl, WebviewWindowBuilder};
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

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            get_settings,
            set_setting,
            check_for_updates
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
