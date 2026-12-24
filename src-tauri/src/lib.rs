mod server;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(server::ServerProcess::default())
        .invoke_handler(tauri::generate_handler![server::start_server])
        .build(tauri::generate_context!())
        .expect("error while building the EIR application")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                server::stop(app);
            }
        });
}
