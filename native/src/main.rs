#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]
#[cfg(all(feature = "ui-test", not(debug_assertions)))]
compile_error!("UI automation is not allowed in a release binary.");
mod desktop;
mod tray;
#[cfg(feature = "ui-test")]
mod ui_test;
fn main() {
    desktop::run();
}
