use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{WebviewWindowBuilder, Manager};
#[tauri::command]
fn studio_session() -> Result<String,String> {
    let home = std::env::var_os("HARBOR_HOME").map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default()).join("HarborStudio"));
    std::fs::read_to_string(home.join("session.json")).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![studio_session])
        .setup(|app| {
            let runtime = app.path().resource_dir()?.join("runtime");
            let mut cmd = std::process::Command::new(runtime.join("node.exe"));
            #[cfg(windows)] {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000);
            }
            cmd.current_dir(runtime).arg("host.mjs").arg(std::process::id().to_string()).spawn()?;
            // The window is made here (not from the config alone) to answer the webview's permission requests:
            // WebKitGTK refuses any request nobody answers, so "Use webcam" in Animate from video always failed on
            // Linux. The editor asks for the camera only when you click it; everything else keeps the default.
            let config = app
                .config()
                .app
                .windows
                .first()
                .cloned()
                .ok_or("no window in tauri.conf.json")?;
            WebviewWindowBuilder::from_config(app.handle(), &config)?
                .on_permission_request(|_, kind| match kind {
                    PermissionKind::Camera => PermissionResponse::Allow,
                    _ => PermissionResponse::Default,
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Harbor Studio");
}
