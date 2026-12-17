// Ingen extra konsol på Windows i den färdiga appen
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    hilltop_lib::run()
}
