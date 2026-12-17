use std::sync::Mutex;
use std::time::Duration;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_updater::UpdaterExt;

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
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(PendingUpdate::default())
        .setup(|app| {
            let home: Url = HOME.parse().expect("ogiltig adress");
            let restart_handle = app.handle().clone();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(home))
                .title("Hilltop")
                .inner_size(1320.0, 860.0)
                .min_inner_size(820.0, 560.0)
                .center()
                .on_navigation(move |url| {
                    let ours = url.host_str() == Some("hilltop.oddhill.se");
                    // "Starta om" i Hilltop (src/components/DesktopUpdate.tsx)
                    if ours && url.path() == "/__app/restart" {
                        restart_handle.restart();
                    }
                    let to_browser = ours && url.path() == "/auth/desktop/browser";
                    if to_browser {
                        let _ = std::process::Command::new("open").arg(url.as_str()).spawn();
                    }
                    !to_browser
                })
                .on_page_load(|webview, payload| {
                    if payload.event() == PageLoadEvent::Finished {
                        tell_page_about_update(webview.app_handle(), &webview);
                    }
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

            watch_for_updates(app.handle().clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Hilltop kunde inte starta");
}

/// Versionen som är installerad men väntar på omstart (None = ingen)
#[derive(Default)]
struct PendingUpdate(Mutex<Option<String>>);

/// Berättar för sidan att en ny version väntar: window.__HILLTOP_UPDATE__ + händelsen
/// "hilltop-update-ready". Sidan visar då "Starta om", som går till /__app/restart (fångas ovan).
fn tell_page_about_update<R: tauri::Runtime>(app: &AppHandle<R>, webview: &tauri::WebviewWindow<R>) {
    let version = app.state::<PendingUpdate>().0.lock().ok().and_then(|v| v.clone());
    if let Some(version) = version {
        let version = serde_json::to_string(&version).unwrap_or_default();
        let _ = webview.eval(&format!(
            "window.__HILLTOP_UPDATE__ = {version}; window.dispatchEvent(new Event('hilltop-update-ready'));"
        ));
    }
}

/// Letar efter en ny version vid start och sedan var sjätte timme (se download/latest.json på
/// hilltop.oddhill.se). En ny version laddas ner och installeras i bakgrunden; sedan visar Hilltop
/// "Starta om". Startar man inte om används den nya versionen nästa gång appen startar.
fn watch_for_updates(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(5)).await;
        loop {
            match install_update(&app).await {
                Ok(true) => break,
                Ok(false) => {}
                Err(err) => eprintln!("Hilltop-uppdatering: {err}"),
            }
            tokio::time::sleep(Duration::from_secs(6 * 60 * 60)).await;
        }
    });
}

/// true när en ny version är installerad (då behöver vi inte leta mer)
async fn install_update(app: &AppHandle) -> tauri_plugin_updater::Result<bool> {
    let Some(update) = app.updater()?.check().await? else {
        return Ok(false);
    };
    update.download_and_install(|_, _| {}, || {}).await?;
    if let Ok(mut pending) = app.state::<PendingUpdate>().0.lock() {
        *pending = Some(update.version.clone());
    }
    if let Some(window) = app.get_webview_window("main") {
        tell_page_about_update(app, &window);
    }
    Ok(true)
}
