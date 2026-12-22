//! Hilltop som skrivbordsapp (Mac och Windows): ett fönster som visar hilltop.oddhill.se, plus det
//! en webbläsare inte kan – meny med kortkommandon, Hilltop i menyraden, riktiga notiser,
//! kortkommandon som fungerar i alla program, start vid inloggning och automatiska uppdateringar.
//!
//! Webbsidan och appen pratar med varandra så här:
//! - appen → sidan: tangenttryck (samma kortkommandon som i webben: C, T, /, ?, G+bokstav) och
//!   window.__HILLTOP_UPDATE__ när en ny version väntar
//! - sidan → appen: kommandona remember_page, notify och set_today (src/lib/desktop.ts i webben)
//! - det lilla fönstret vid menyraden ("quick", visar /snabbtid) → appen: quick_close, quick_saved, quick_resize
//! - "Starta om" och Google-inloggning: sidan går till en adress som appen fångar

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::image::Image;
use tauri::menu::{AboutMetadata, CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as _};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::{Update, UpdaterExt};

const HOST: &str = "hilltop.oddhill.se";
const HOME: &str = "https://hilltop.oddhill.se";

/// ⌥⌘ på Mac, Ctrl+Alt på Windows
#[cfg(target_os = "macos")]
const GLOBAL_MODS: Modifiers = Modifiers::ALT.union(Modifiers::SUPER);
#[cfg(not(target_os = "macos"))]
const GLOBAL_MODS: Modifiers = Modifiers::ALT.union(Modifiers::CONTROL);

/// Talar om för Hilltop-sidan när den ändrar adress, så att appen kan öppna samma sida nästa gång
const PAGE_SCRIPT: &str = r#"(function () {
  var send = function () {
    try { window.__TAURI__ && window.__TAURI__.core.invoke("remember_page", { url: location.href }); } catch (e) {}
  };
  ["pushState", "replaceState"].forEach(function (m) {
    var original = history[m];
    history[m] = function () { var r = original.apply(this, arguments); setTimeout(send, 0); return r; };
  });
  addEventListener("popstate", send);
  addEventListener("load", send);
})();"#;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)));

    builder
        // Det lilla fönstret vid menyraden placeras under ikonen varje gång – dess läge sparas inte
        .plugin(tauri_plugin_window_state::Builder::default().with_denylist(&["quick"]).build())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if shortcut.matches(GLOBAL_MODS, Code::KeyN) {
                        press(app, &["c"]);
                    } else if shortcut.matches(GLOBAL_MODS, Code::KeyT) {
                        toggle_quick(app, false);
                    }
                })
                .build(),
        )
        .manage(PendingUpdate::default())
        .manage(DownloadedUpdate::default())
        .manage(PageLoaded::default())
        .manage(Downloads::default())
        .manage(LastPage::default())
        .manage(Quick::default())
        .invoke_handler(tauri::generate_handler![remember_page, notify, set_today, quick_close, quick_saved, quick_resize])
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        .on_window_event(|window, event| {
            // Stänger man fönstret göms det bara: notiser, menyraden och kortkommandon fortsätter
            match event {
                WindowEvent::CloseRequested { api, .. } if window.label() == "main" => {
                    api.prevent_close();
                    let _ = window.hide();
                }
                // Det lilla fönstret vid menyraden försvinner när man klickar någon annanstans
                WindowEvent::Focused(false) if window.label() == "quick" => hide_quick(window.app_handle()),
                _ => {}
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();
            // Menyn byggs här (inte i Builder) eftersom den läser autostart-läget
            handle.set_menu(build_menu(&handle)?)?;
            build_window(&handle)?;
            build_tray(&handle)?;
            // Skapas gömt redan nu, så att det visas direkt vid första klicket
            let _ = build_quick(&handle);

            for code in [Code::KeyN, Code::KeyT] {
                let _ = app.global_shortcut().register(Shortcut::new(Some(GLOBAL_MODS), code));
            }

            let links = handle.clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    if url.scheme() != "hilltop" || url.host_str() != Some("auth") {
                        continue;
                    }
                    let mut finish: Url = format!("{HOME}/auth/desktop/finish").parse().expect("ogiltig adress");
                    finish.set_query(url.query());
                    if let Some(window) = main_window(&links) {
                        let _ = window.navigate(finish);
                    }
                    show_main(&links);
                }
            });

            watch_for_updates(handle);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Hilltop kunde inte starta")
        .run(|app, event| {
            // Klick på Dock-ikonen när fönstret är gömt
            #[cfg(target_os = "macos")]
            if let RunEvent::Reopen { .. } = event {
                show_main(app);
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}

// ---------------------------------------------------------------- fönstret

fn is_ours(url: &Url) -> bool {
    url.scheme() == "https" && url.host_str() == Some(HOST)
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

fn show_main(app: &AppHandle) {
    if let Some(window) = main_window(app) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Öppnar en sida i Hilltop-fönstret, t.ex. "/inbox". Snabbt via sidans egen navigering
/// (window.__hilltopGo, satt av DesktopBridge); annars, t.ex. på inloggningssidan, laddas sidan.
fn open_page(app: &AppHandle, path: &str) {
    let path = serde_json::to_string(path).unwrap_or_default();
    run_script(app, &format!("window.__hilltopGo ? window.__hilltopGo({path}) : location.assign({path});"));
    show_main(app);
}

/// Trycker på Hilltops egna kortkommandon i sidan (samma som i webben)
fn press(app: &AppHandle, keys: &[&str]) {
    show_main(app);
    if let Some(window) = main_window(app) {
        let script: String = keys
            .iter()
            .map(|key| {
                let key = serde_json::to_string(key).unwrap_or_default();
                format!("document.dispatchEvent(new KeyboardEvent('keydown', {{ key: {key}, bubbles: true }}));")
            })
            .collect();
        let _ = window.eval(&script);
    }
}

fn run_script(app: &AppHandle, script: &str) {
    if let Some(window) = main_window(app) {
        let _ = window.eval(script);
    }
}

/// Öppnar en adress i datorns egna program. Bara webb, mejl och telefon – aldrig filer eller andra program
fn open_outside(app: &AppHandle, url: &str) {
    let allowed = url.parse::<Url>().is_ok_and(|u| matches!(u.scheme(), "http" | "https" | "mailto" | "tel"));
    if !allowed {
        return;
    }
    let _ = app.opener().open_url(url, None::<&str>);
}

fn build_window(app: &AppHandle) -> tauri::Result<()> {
    let nav = app.clone();
    let popups = app.clone();
    WebviewWindowBuilder::new(app, "main", WebviewUrl::External(start_page(app)))
        .title("Hilltop")
        .inner_size(1320.0, 860.0)
        .min_inner_size(820.0, 560.0)
        .center()
        .initialization_script(PAGE_SCRIPT)
        .on_navigation(move |url| {
            if is_ours(url) {
                match url.path() {
                    // "Starta om" efter en uppdatering (src/components/DesktopUpdate.tsx)
                    "/__app/restart" => restart_with_update(&nav),
                    // Google tillåter inte inloggning i appen – den sker i webbläsaren
                    "/auth/desktop/browser" => {
                        open_outside(&nav, url.as_str());
                        return false;
                    }
                    _ => return true,
                }
            }
            // Andra sajter, mejl- och telefonlänkar öppnas i datorns egna program
            if matches!(url.scheme(), "about" | "blob" | "data") {
                return true;
            }
            open_outside(&nav, url.as_str());
            false
        })
        .on_new_window(move |url, _features| {
            // target="_blank" och window.open: Hilltop-sidor i fönstret, allt annat i webbläsaren
            let app = popups.clone();
            tauri::async_runtime::spawn(async move {
                if is_ours(&url) {
                    if let Some(window) = main_window(&app) {
                        let _ = window.navigate(url);
                    }
                } else {
                    open_outside(&app, url.as_str());
                }
            });
            NewWindowResponse::Deny
        })
        .on_download(|webview, event| on_download(webview.app_handle(), event))
        .on_page_load(|window, payload| {
            if payload.event() == PageLoadEvent::Finished {
                if is_ours(payload.url()) {
                    window.state::<PageLoaded>().0.store(true, Ordering::Relaxed);
                }
                tell_page_about_update(window.app_handle(), &window);
            }
        })
        .build()?;
    watch_connection(app.clone());
    Ok(())
}

// ---------------------------------------------------------------- utan uppkoppling

/// true när Hilltop har visats minst en gång i fönstret
#[derive(Default)]
struct PageLoaded(AtomicBool);

const OFFLINE_PAGE: &str = "data:text/html;charset=utf-8,%3C!doctype%20html%3E%3Chtml%20lang%3D%22sv%22%3E%3Cbody%20style%3D%22margin%3A0%3Bheight%3A100vh%3Bdisplay%3Agrid%3Bplace-items%3Acenter%3Bfont-family%3Asystem-ui%3Btext-align%3Acenter%22%3E%3Cdiv%3E%3Ch1%20style%3D%22font-size%3A20px%22%3EIngen%20uppkoppling%3C%2Fh1%3E%3Cp%3EHilltop%20%C3%B6ppnas%20automatiskt%20n%C3%A4r%20internet%20fungerar%20igen.%3C%2Fp%3E%3C%2Fdiv%3E%3C%2Fbody%3E%3C%2Fhtml%3E";

/// Startar appen utan internet blir fönstret annars bara vitt. Har Hilltop inte visats efter en stund och
/// servern inte går att nå visas en förklaring, och sidan öppnas av sig själv när uppkopplingen är tillbaka.
fn watch_connection(app: AppHandle) {
    let loaded = |app: &AppHandle| app.state::<PageLoaded>().0.load(Ordering::Relaxed);
    if loaded(&app) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(8)).await;
        let mut told = false;
        while !loaded(&app) {
            let online = tauri::async_runtime::spawn_blocking(reachable).await.unwrap_or(true);
            if online {
                if told {
                    if let Some(window) = main_window(&app) {
                        let _ = window.navigate(start_page(&app));
                    }
                }
                return;
            }
            if !told {
                if let (Some(window), Ok(page)) = (main_window(&app), OFFLINE_PAGE.parse::<Url>()) {
                    let _ = window.navigate(page);
                }
                told = true;
            }
            tokio::time::sleep(Duration::from_secs(5)).await;
        }
    });
}

fn reachable() -> bool {
    use std::net::{TcpStream, ToSocketAddrs};
    (HOST, 443)
        .to_socket_addrs()
        .is_ok_and(|mut addresses| addresses.any(|a| TcpStream::connect_timeout(&a, Duration::from_secs(4)).is_ok()))
}

// ---------------------------------------------------------------- senaste sidan

fn last_page_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join("senaste-sida.txt"))
}

/// Sidan man senast var på (öppnas igen när appen startar), annars startsidan
fn start_page(app: &AppHandle) -> Url {
    last_page_file(app)
        .and_then(|file| std::fs::read_to_string(file).ok())
        .and_then(|text| text.trim().parse::<Url>().ok())
        .filter(|url| is_ours(url) && worth_remembering(url))
        .unwrap_or_else(|| HOME.parse().expect("ogiltig adress"))
}

/// Inloggning, utloggning, API och nedladdningar ska inte öppnas igen vid start
fn worth_remembering(url: &Url) -> bool {
    let path = url.path();
    !["/auth", "/login", "/logga", "/api", "/__app", "/download", "/oauth"].iter().any(|p| path.starts_with(p))
}

/// Senast sparade sidan – så att filen bara skrivs när sidan faktiskt bytts
#[derive(Default)]
struct LastPage(Mutex<String>);

#[tauri::command]
fn remember_page(app: AppHandle, url: String) {
    let Ok(url) = url.parse::<Url>() else { return };
    if !is_ours(&url) || !worth_remembering(&url) {
        return;
    }
    if let Some(last) = app.try_state::<LastPage>() {
        let Ok(mut last) = last.0.lock() else { return };
        if *last == url.as_str() {
            return;
        }
        *last = url.to_string();
    }
    if let Some(file) = last_page_file(&app) {
        if let Some(dir) = file.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(file, url.as_str());
    }
}

// ---------------------------------------------------------------- nedladdningar

/// Pågående nedladdningar: adress → fil i Hämtade filer
#[derive(Default)]
struct Downloads(Mutex<HashMap<String, PathBuf>>);

fn on_download(app: &AppHandle, event: DownloadEvent<'_>) -> bool {
    match event {
        DownloadEvent::Requested { url, destination } => {
            let suggested = destination.file_name().map(|n| n.to_string_lossy().to_string()).filter(|n| !n.is_empty());
            let from_url = url.path_segments().and_then(|mut s| s.next_back()).filter(|s| !s.is_empty()).map(|s| s.to_string());
            let name = suggested.or(from_url).unwrap_or_else(|| "fil".into());
            if let Ok(dir) = app.path().download_dir() {
                let target = unique_path(&dir, &name);
                *destination = target.clone();
                if let Ok(mut downloads) = app.state::<Downloads>().0.lock() {
                    downloads.insert(url.to_string(), target);
                }
            }
            true
        }
        DownloadEvent::Finished { url, success, .. } => {
            let file = app.state::<Downloads>().0.lock().ok().and_then(|mut d| d.remove(url.as_str()));
            if let (true, Some(file)) = (success, file) {
                let name = file.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
                show_notification(app, "Nedladdad".into(), name, Click::Reveal(file));
            }
            true
        }
        _ => true,
    }
}

/// "rapport.pdf" → "rapport (2).pdf" om filen redan finns
fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let (stem, ext) = match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem.to_string(), format!(".{ext}")),
        _ => (name.to_string(), String::new()),
    };
    (2..1000).map(|n| dir.join(format!("{stem} ({n}){ext}"))).find(|p| !p.exists()).unwrap_or(first)
}

// ---------------------------------------------------------------- notiser

/// Vad ett klick på notisen gör
enum Click {
    Page(String),
    Reveal(PathBuf),
}

/// Sidan ber om en notis (Inbox, påminnelser). path = sidan som öppnas vid klick, t.ex. "/inbox".
#[tauri::command]
fn notify(app: AppHandle, title: String, body: Option<String>, path: Option<String>) {
    let path = path.filter(|p| p.starts_with('/') && !p.starts_with("//")).unwrap_or_else(|| "/inbox".into());
    show_notification(&app, title, body.unwrap_or_default(), Click::Page(path));
}

fn show_notification(app: &AppHandle, title: String, body: String, click: Click) {
    let app = app.clone();
    std::thread::spawn(move || {
        let mut notification = notify_rust::Notification::new();
        notification.summary(&title).body(&body);
        #[cfg(target_os = "macos")]
        let _ = notify_rust::set_application(&app.config().identifier);
        #[cfg(windows)]
        notification.app_id(&app.config().identifier);
        let Ok(handle) = notification.show() else { return };
        #[cfg(any(windows, target_os = "macos"))]
        let _ = handle.wait_for_response(|response: &notify_rust::NotificationResponse| {
            if matches!(response, notify_rust::NotificationResponse::Default) {
                match &click {
                    Click::Page(path) => open_page(&app, path),
                    Click::Reveal(file) => {
                        let _ = app.opener().reveal_item_in_dir(file);
                    }
                }
            }
        });
        #[cfg(not(any(windows, target_os = "macos")))]
        let _ = (handle, click);
    });
}

// ---------------------------------------------------------------- menyn

fn item(app: &AppHandle, id: &str, text: &str, shortcut: Option<&str>) -> tauri::Result<MenuItem<Wry>> {
    MenuItem::with_id(app, id, text, true, shortcut)
}

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let autostart_on = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart = CheckMenuItem::with_id(app, "autostart", "Starta vid inloggning", true, autostart_on, None::<&str>)?;

    let file = SubmenuBuilder::new(app, "Arkiv")
        .item(&item(app, "new_task", "Nytt ärende", Some("CmdOrCtrl+N"))?)
        .item(&item(app, "add_time", "Lägg till tid", Some("CmdOrCtrl+T"))?)
        // ⌘K hanteras redan av webben (två kortkommandon skulle öppna och stänga sökningen)
        .item(&item(app, "search", "Sök…", None)?)
        .separator()
        .item(&PredefinedMenuItem::close_window(app, Some("Stäng fönster"))?);
    #[cfg(not(target_os = "macos"))]
    let file = file
        .separator()
        .item(&item(app, "settings", "Inställningar", Some("CmdOrCtrl+,"))?)
        .item(&autostart)
        .separator()
        .item(&PredefinedMenuItem::quit(app, Some("Avsluta Hilltop"))?);
    let file = file.build()?;

    let edit = SubmenuBuilder::new(app, "Redigera")
        .item(&PredefinedMenuItem::undo(app, Some("Ångra"))?)
        .item(&PredefinedMenuItem::redo(app, Some("Gör om"))?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, Some("Klipp ut"))?)
        .item(&PredefinedMenuItem::copy(app, Some("Kopiera"))?)
        .item(&PredefinedMenuItem::paste(app, Some("Klistra in"))?)
        .item(&PredefinedMenuItem::select_all(app, Some("Markera allt"))?)
        .build()?;

    let view = SubmenuBuilder::new(app, "Visa")
        .item(&item(app, "reload", "Ladda om", Some("CmdOrCtrl+R"))?)
        .separator()
        .item(&item(app, "back", "Bakåt", Some("CmdOrCtrl+["))?)
        .item(&item(app, "forward", "Framåt", Some("CmdOrCtrl+]"))?);
    #[cfg(target_os = "macos")]
    let view = view.separator().item(&PredefinedMenuItem::fullscreen(app, Some("Helskärm"))?);
    let view = view.build()?;

    let go = SubmenuBuilder::new(app, "Gå")
        .item(&item(app, "go_inbox", "Inbox", Some("CmdOrCtrl+1"))?)
        .item(&item(app, "go_mine", "Mitt arbete", Some("CmdOrCtrl+2"))?)
        .item(&item(app, "go_week", "Veckoplan", Some("CmdOrCtrl+3"))?)
        .item(&item(app, "go_customers", "Kunder", Some("CmdOrCtrl+4"))?)
        .item(&item(app, "go_allocation", "Allokering", Some("CmdOrCtrl+5"))?)
        .item(&item(app, "go_time", "Tidrapportering", Some("CmdOrCtrl+6"))?)
        .item(&item(app, "go_support", "Support", Some("CmdOrCtrl+7"))?)
        .build()?;

    let window = SubmenuBuilder::new(app, "Fönster")
        .item(&PredefinedMenuItem::minimize(app, Some("Minimera"))?)
        .item(&PredefinedMenuItem::maximize(app, Some("Zooma"))?)
        .build()?;

    let help = SubmenuBuilder::new(app, "Hjälp")
        .item(&item(app, "shortcuts", "Kortkommandon", None)?)
        .build()?;

    #[cfg(target_os = "macos")]
    {
        let hilltop: Submenu<Wry> = SubmenuBuilder::new(app, "Hilltop")
            .item(&PredefinedMenuItem::about(app, Some("Om Hilltop"), Some(AboutMetadata::default()))?)
            .separator()
            .item(&item(app, "settings", "Inställningar…", Some("CmdOrCtrl+,"))?)
            .item(&autostart)
            .separator()
            .item(&PredefinedMenuItem::hide(app, Some("Göm Hilltop"))?)
            .item(&PredefinedMenuItem::hide_others(app, Some("Göm övriga"))?)
            .item(&PredefinedMenuItem::show_all(app, Some("Visa alla"))?)
            .separator()
            .item(&PredefinedMenuItem::quit(app, Some("Avsluta Hilltop"))?)
            .build()?;
        Menu::with_items(app, &[&hilltop, &file, &edit, &view, &go, &window, &help])
    }
    #[cfg(not(target_os = "macos"))]
    Menu::with_items(app, &[&file, &edit, &view, &go, &window, &help])
}

fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "open" => show_main(app),
        "settings" => open_page(app, "/installningar"),
        "autostart" => toggle_autostart(app),
        "new_task" => press(app, &["c"]),
        "add_time" => press(app, &["t"]),
        "quick_time" => show_quick(app),
        "search" => {
            show_main(app);
            run_script(app, "window.dispatchEvent(new Event('hilltop:open-search'));");
        }
        "shortcuts" => press(app, &["?"]),
        "reload" => run_script(app, "location.reload()"),
        "back" => run_script(app, "history.back()"),
        "forward" => run_script(app, "history.forward()"),
        "go_inbox" => open_page(app, "/inbox"),
        "go_mine" => open_page(app, "/mitt-arbete"),
        "go_week" => open_page(app, "/veckoplan"),
        "go_customers" => open_page(app, "/kunder"),
        "go_allocation" => open_page(app, "/allokering"),
        "go_time" => open_page(app, "/tidrapportering"),
        "go_support" => open_page(app, "/support"),
        "quit" => app.exit(0),
        _ => {}
    }
}

fn toggle_autostart(app: &AppHandle) {
    let launcher = app.autolaunch();
    let on = launcher.is_enabled().unwrap_or(false);
    let _ = if on { launcher.disable() } else { launcher.enable() };
    // Bocken visar alltid hur det faktiskt blev
    let now = launcher.is_enabled().unwrap_or(false);
    if let Some(menu) = app.menu() {
        if let Some(check) = find_check(&menu, "autostart") {
            let _ = check.set_checked(now);
        }
    }
}

fn find_check(menu: &Menu<Wry>, id: &str) -> Option<CheckMenuItem<Wry>> {
    for entry in menu.items().ok()? {
        if let Some(sub) = entry.as_submenu() {
            for inner in sub.items().ok()? {
                if let Some(check) = inner.as_check_menuitem() {
                    if check.id().as_ref() == id {
                        return Some(check.clone());
                    }
                }
            }
        }
    }
    None
}

// ---------------------------------------------------------------- menyraden

/// Raden "Idag: 6,5 av 8 h" i menyradens meny
struct TodayItem(MenuItem<Wry>);

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let today = MenuItem::with_id(app, "today", "Idag: –", false, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &item(app, "open", "Öppna Hilltop", None)?,
            &PredefinedMenuItem::separator(app)?,
            &item(app, "new_task", "Nytt ärende", Some("Alt+CmdOrCtrl+N"))?,
            &item(app, "quick_time", "Lägg till tid", Some("Alt+CmdOrCtrl+T"))?,
            &item(app, "go_inbox", "Inbox", None)?,
            &PredefinedMenuItem::separator(app)?,
            &today,
            &PredefinedMenuItem::separator(app)?,
            &item(app, "quit", "Avsluta Hilltop", None)?,
        ],
    )?;
    TrayIconBuilder::with_id("main")
        .icon_templated(Image::from_bytes(include_bytes!("../icons/tray.png"))?)
        .tooltip("Hilltop")
        .menu(&menu)
        // Vänsterklick visar det lilla fönstret för tid, högerklick menyn
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                toggle_quick(tray.app_handle(), true);
            }
        })
        .build(app)?;
    app.manage(TodayItem(today));
    Ok(())
}

/// Sidan berättar dagens timmar: "6,5 h" bredvid ikonen, "Idag: 6,5 av 8 h" i menyn
#[tauri::command]
fn set_today(app: AppHandle, label: String, detail: String) {
    if let Some(tray) = app.tray_by_id("main") {
        #[cfg(target_os = "macos")]
        let _ = tray.set_title(Some(label.as_str()));
        let _ = tray.set_tooltip(Some(format!("Hilltop – {detail}")));
    }
    if let Some(item) = app.try_state::<TodayItem>() {
        let _ = item.0.set_text(detail);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = label;
}

// ---------------------------------------------------------------- lilla fönstret vid menyraden

/// Bredden på det lilla fönstret (kortet på sidan plus luften runt om för skuggan)
const QUICK_WIDTH: f64 = 424.0;

/// När det lilla fönstret senast gömdes – ett klick på ikonen direkt efter ska inte visa det igen
#[derive(Default)]
struct Quick(Mutex<Option<Instant>>);

fn quick_url() -> Url {
    format!("{HOME}/snabbtid").parse().expect("ogiltig adress")
}

fn quick_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("quick")
}

/// Ett litet fönster utan ram som visar /snabbtid: snabbfältet för tid, veckans timmar och totalen.
/// Det är genomskinligt – sidan ritar själv kortet med rundade hörn och skugga.
fn build_quick(app: &AppHandle) -> tauri::Result<()> {
    let nav = app.clone();
    WebviewWindowBuilder::new(app, "quick", WebviewUrl::External(quick_url()))
        .title("Lägg till tid")
        .inner_size(QUICK_WIDTH, 380.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .visible(false)
        .on_navigation(move |url| {
            if (is_ours(url) && url.path() == "/snabbtid") || matches!(url.scheme(), "about" | "blob" | "data") {
                return true;
            }
            // Allt annat hör hemma i det stora fönstret. Skickas man till inloggningen (inte inloggad)
            // medan det lilla fönstret syns, visas det stora fönstret i stället.
            if is_ours(url) && url.path().starts_with("/login") {
                let app = nav.clone();
                tauri::async_runtime::spawn(async move {
                    if quick_window(&app).is_some_and(|w| w.is_visible().unwrap_or(false)) {
                        hide_quick(&app);
                        show_main(&app);
                    }
                });
            }
            false
        })
        .build()?;
    Ok(())
}

/// Visar det lilla fönstret under ikonen i menyraden (på Windows: ovanför ikonen i aktivitetsfältet)
fn show_quick(app: &AppHandle) {
    let Some(window) = quick_window(app) else { return };
    place_quick(app, &window, None);
    if window.url().map(|url| url.path() != "/snabbtid").unwrap_or(true) {
        // Sidan laddades aldrig (t.ex. inte inloggad när appen startade): försök igen
        let _ = window.navigate(quick_url());
    } else {
        // Färska timmar, tomt formulär och markören i snabbfältet
        let _ = window.eval("window.__hilltopQuickShown && window.__hilltopQuickShown();");
    }
    let _ = window.show();
    let _ = window.set_focus();
}

fn hide_quick(app: &AppHandle) {
    let Some(window) = quick_window(app) else { return };
    if !window.is_visible().unwrap_or(false) {
        return;
    }
    let _ = window.hide();
    if let Some(quick) = app.try_state::<Quick>() {
        if let Ok(mut hidden) = quick.0.lock() {
            *hidden = Some(Instant::now());
        }
    }
}

/// Visar fönstret om det är gömt, gömmer det om det syns. `from_tray`: klicket på ikonen tar först
/// fokus från fönstret (som då göms) – då ska samma klick inte visa det igen.
fn toggle_quick(app: &AppHandle, from_tray: bool) {
    if quick_window(app).is_some_and(|w| w.is_visible().unwrap_or(false)) {
        return hide_quick(app);
    }
    if from_tray {
        let just_hidden = app
            .try_state::<Quick>()
            .and_then(|quick| quick.0.lock().ok().and_then(|hidden| *hidden))
            .is_some_and(|at| at.elapsed() < Duration::from_millis(400));
        if just_hidden {
            return;
        }
    }
    show_quick(app);
}

/// Ställer fönstret mitt under ikonen i menyraden, inom skärmen. Ligger ikonen på skärmens nedre
/// halva (Windows aktivitetsfält) ställs fönstret ovanför. `height` (punkter) = höjden fönstret
/// just fått; annars används den det har.
fn place_quick(app: &AppHandle, window: &WebviewWindow, height: Option<f64>) {
    let scale = window.scale_factor().unwrap_or(1.0);
    let width = QUICK_WIDTH * scale;
    let height = match height {
        Some(h) => h * scale,
        None => window.outer_size().map(|s| s.height as f64).unwrap_or(380.0 * scale),
    };
    let icon = app.tray_by_id("main").and_then(|tray| tray.rect().ok().flatten()).map(|rect| {
        let at = rect.position.to_physical::<f64>(scale);
        let size = rect.size.to_physical::<f64>(scale);
        (at.x, at.y, size.width, size.height)
    });
    let monitor = icon
        .and_then(|(x, y, w, h)| app.monitor_from_point(x + w / 2.0, y + h / 2.0).ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else { return };
    let (left, top) = (monitor.position().x as f64, monitor.position().y as f64);
    let (right, bottom) = (left + monitor.size().width as f64, top + monitor.size().height as f64);
    let margin = 4.0 * scale;

    // Utan ikonens läge: uppe till höger, under menyraden
    let (ix, iy, iw, ih) = icon.unwrap_or((right - width / 2.0 - margin, top, 0.0, 28.0 * scale));
    let x = (ix + iw / 2.0 - width / 2.0).min(right - width - margin).max(left + margin);
    let below = iy + ih / 2.0 < (top + bottom) / 2.0;
    let y = if below { iy + ih } else { (iy - height).max(top + margin) };
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

/// Krysset, Avbryt och Esc i det lilla fönstret
#[tauri::command]
fn quick_close(app: AppHandle) {
    hide_quick(&app);
}

/// Tid sparades i det lilla fönstret: det stora fönstret får veta det, så att dagens timmar i
/// menyraden (och konfettin när veckan är klar) hänger med
#[tauri::command]
fn quick_saved(app: AppHandle) {
    run_script(&app, "window.dispatchEvent(new CustomEvent('hilltop:time-saved', { detail: {} }));");
}

/// Sidan berättar hur högt innehållet är (fälten kan fällas ut), så att fönstret är precis så högt
#[tauri::command]
fn quick_resize(app: AppHandle, height: f64) {
    let Some(window) = quick_window(&app) else { return };
    if !height.is_finite() {
        return;
    }
    // Aldrig högre än skärmen (minus menyrad och lite luft) – då rullar formuläret i fönstret i stället
    let screen = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten())
        .map(|m| m.size().height as f64 / m.scale_factor() - 90.0)
        .unwrap_or(700.0);
    let height = height.clamp(160.0, screen.clamp(400.0, 900.0));
    let _ = window.set_size(LogicalSize::new(QUICK_WIDTH, height));
    place_quick(&app, &window, Some(height));
}

// ---------------------------------------------------------------- uppdateringar

/// Versionen som är installerad men väntar på omstart (None = ingen)
#[derive(Default)]
struct PendingUpdate(Mutex<Option<String>>);

/// Windows: den nedladdade versionen. Installationen stänger appen, så den körs först när man trycker "Starta om"
#[derive(Default)]
struct DownloadedUpdate(Mutex<Option<(Update, Vec<u8>)>>);

fn restart_with_update(app: &AppHandle) -> ! {
    let downloaded = app.state::<DownloadedUpdate>().0.lock().ok().and_then(|mut d| d.take());
    if let Some((update, bytes)) = downloaded {
        if let Err(err) = update.install(bytes) {
            eprintln!("Hilltop-uppdatering: {err}");
        }
    }
    app.restart()
}

/// Berättar för sidan att en ny version väntar: window.__HILLTOP_UPDATE__ + händelsen
/// "hilltop-update-ready". Sidan visar då "Starta om", som går till /__app/restart (fångas ovan).
fn tell_page_about_update(app: &AppHandle, window: &WebviewWindow) {
    let version = app.state::<PendingUpdate>().0.lock().ok().and_then(|v| v.clone());
    if let Some(version) = version {
        let version = serde_json::to_string(&version).unwrap_or_default();
        let _ = window.eval(&format!(
            "window.__HILLTOP_UPDATE__ = {version}; window.dispatchEvent(new Event('hilltop-update-ready'));"
        ));
    }
}

/// Letar efter en ny version vid start och sedan var sjätte timme (download/latest.json på
/// hilltop.oddhill.se). En ny version laddas ner och installeras i bakgrunden; sedan visar Hilltop
/// "Starta om". På Mac används den nya versionen annars nästa gång appen startar; på Windows installeras den
/// först när man trycker "Starta om".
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
    let bytes = update.download(|_, _| {}, || {}).await?;
    if cfg!(windows) {
        if let Ok(mut downloaded) = app.state::<DownloadedUpdate>().0.lock() {
            *downloaded = Some((update.clone(), bytes));
        }
    } else {
        update.install(bytes)?;
    }
    if let Ok(mut pending) = app.state::<PendingUpdate>().0.lock() {
        *pending = Some(update.version.clone());
    }
    if let Some(window) = main_window(app) {
        tell_page_about_update(app, &window);
    }
    Ok(true)
}
