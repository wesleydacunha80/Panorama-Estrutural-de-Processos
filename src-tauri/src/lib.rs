#[cfg(desktop)]
mod tray;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_opener::init());

    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());

    // Fechar a janela principal = esconder (o app continua no tray;
    // "Sair" no menu do tray encerra de verdade).
    // Desktop: atualização automática. O endpoint e a geração dos artefatos
    // assinados entram no build de release (.github/workflows/desktop.yml);
    // a chave pública fica em `plugins.updater.pubkey` do tauri.conf.json.
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());

    #[cfg(desktop)]
    let builder = builder
        .setup(|app| {
            tray::setup_tray(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    let _ = window.hide();
                    api.prevent_close();
                }
            }
        });

    builder
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o aplicativo Tauri");
}
