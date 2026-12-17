use tauri::{Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_deep_link::DeepLinkExt;

const HOME: &str = "https://hilltop.oddhill.se";

/// Hilltop som skrivbordsapp: ett fönster som visar hilltop.oddhill.se.
/// Fönstrets storlek och plats sparas mellan gångerna (window-state).
///
/// Google tillåter inte inloggning inne i appens fönster. Därför:
/// - /auth/desktop/browser öppnas i den vanliga webbläsaren i stället för i appen
/// - webbläsaren skickar tillbaka hilltop://auth?… och appen slutför inloggningen
///   på /auth/desktop/finish (se src/lib/desktopLogin.ts i webbappen)
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_deep_link::init())
        .setup(|app| {
            let home: Url = HOME.parse().expect("ogiltig adress");
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(home))
                .title("Hilltop")
                .inner_size(1320.0, 860.0)
                .min_inner_size(820.0, 560.0)
                .center()
                .on_navigation(|url| {
                    let to_browser = url.host_str() == Some("hilltop.oddhill.se") && url.path() == "/auth/desktop/browser";
                    if to_browser {
                        let _ = std::process::Command::new("open").arg(url.as_str()).spawn();
                    }
                    !to_browser
                })
                .build()?;

            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    if url.scheme() != "hilltop" || url.host_str() != Some("auth") {
                        continue;
                    }
                    if let Some(window) = handle.get_webview_window("main") {
                        let mut finish: Url = format!("{HOME}/auth/desktop/finish").parse().expect("ogiltig adress");
                        finish.set_query(url.query());
                        let _ = window.navigate(finish);
                        let _ = window.unminimize();
                        let _ = window.set_focus();
                    }
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Hilltop kunde inte starta");
}
