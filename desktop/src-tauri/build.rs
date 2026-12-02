fn main() {
    let attributes =
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
            "get_settings",
            "set_setting",
            "check_for_updates",
            "browser_login",
            "install_update",
        ]));
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}
