fn main() {
    // Kommandon som Hilltop-sidan får anropa i appen (se capabilities/default.json)
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["remember_page", "notify", "set_today"])),
    )
    .expect("tauri-build misslyckades");
}
