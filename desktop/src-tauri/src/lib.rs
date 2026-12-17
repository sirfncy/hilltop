/// Hilltop som skrivbordsapp: ett fönster som visar hilltop.oddhill.se.
/// Fönstrets storlek och plats sparas mellan gångerna (window-state).
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .run(tauri::generate_context!())
        .expect("Hilltop kunde inte starta");
}
