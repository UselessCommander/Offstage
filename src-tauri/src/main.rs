#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if std::env::args().any(|a| a == "--mcp") {
        return offstage_lib::run_mcp();
    }
    offstage_lib::run()
}
