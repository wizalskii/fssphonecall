fn main() {
    println!("cargo:rustc-check-cfg=cfg(vfss_sim)");
    println!("cargo:rerun-if-env-changed=VFSS_SIMCONNECT");
    if let Some(root) = std::env::var_os("VFSS_SIMCONNECT") {
        let sdk = std::path::PathBuf::from(root);
        let header = std::fs::read(sdk.join("include/SimConnect.h")).expect("Missing MSFS 2024 SDK");
        let header = String::from_utf8_lossy(&header);
        let target = header.split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
            .find(|word| word.starts_with("SIMCONNECT_COMM_BUS_BROADCAST") && word.ends_with("_WASM"))
            .expect("MSFS SDK must define a WASM broadcast target");
        cc::Build::new().define("VFSS_WASM_TARGET", target).cpp(true).file("src/sim.cpp").include(sdk.join("include"))
            .flag("/std:c++17").compile("vfss_sim");
        println!("cargo:rustc-link-search=native={}", sdk.join("lib").display());
        for lib in ["SimConnect", "Ws2_32", "Shlwapi", "User32", "Advapi32"] {
            println!("cargo:rustc-link-lib={lib}");
        }
        println!("cargo:rustc-cfg=vfss_sim");
        println!("cargo:rerun-if-changed=src/sim.cpp");
    }
    let attributes =
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
            "incoming_alert",
            "phone_keys",
            "compact_phone",
            "publish_pilot_status",
            "get_settings",
            "set_setting",
            "check_for_updates",
            "browser_login",
            "install_update",
        ]));
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}
