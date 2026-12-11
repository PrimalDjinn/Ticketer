//! Desktop: the tray icon and its menu, and closing the window to the tray (the app keeps running so notifications
//! keep coming). Start at login is off until someone turns it on here.

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_autostart::ManagerExt;

/// Shows, restores and focuses the main window (close-to-tray hides it).
pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn setup(app: &tauri::App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show Tenzi", true, None::<&str>)?;
    let servers = MenuItem::with_id(app, "servers", "Switch server…", true, None::<&str>)?;
    let autostart_on = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart = CheckMenuItem::with_id(
        app,
        "autostart",
        "Start at login",
        true,
        autostart_on,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "Quit Tenzi", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[&show, &servers, &separator, &autostart, &separator, &quit],
    )?;

    let toggle = autostart.clone();
    // Linux (AppIndicator) shows nothing without an icon, and close-to-tray would then lose the window.
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Tenzi")
        .menu(&menu);
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.on_menu_event(move |app, event| match event.id.as_ref() {
        "show" => show_main_window(app),
        "servers" => {
            show_main_window(app);
            let _ = app.emit("navigate", "/native/connect");
        }
        "autostart" => {
            let launcher = app.autolaunch();
            let on = launcher.is_enabled().unwrap_or(false);
            let result = if on {
                launcher.disable()
            } else {
                launcher.enable()
            };
            if let Err(error) = result {
                log::warn!("couldn't change start at login: {error}");
            }
            let _ = toggle.set_checked(launcher.is_enabled().unwrap_or(false));
        }
        "quit" => app.exit(0),
        _ => {}
    })
    .build(app)?;

    if let Some(window) = app.get_webview_window("main") {
        let hide = window.clone();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = hide.hide();
            }
        });
    }
    Ok(())
}
