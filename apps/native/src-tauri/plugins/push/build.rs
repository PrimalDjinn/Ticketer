// The app calls this plugin from Rust (src/push.rs in the app), so it exposes no commands to pages.
const COMMANDS: &[&str] = &[];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .ios_path("ios")
        .build();
}
