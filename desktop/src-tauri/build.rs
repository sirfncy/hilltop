fn main() {
    // Kommandon som Hilltop-sidan får anropa i appen (se capabilities/default.json)
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["remember_page", "notify", "set_today", "quick_close", "quick_saved", "quick_resize"])),
    )
    .expect("tauri-build misslyckades");
}
