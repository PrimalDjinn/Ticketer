//! Tenzi: the desktop and mobile shell around Ticketer's web app (apps/web, built client-only with
//! `NUXT_TARGET=native`). The pages are bundled; the server is chosen at runtime. This side keeps the saved servers,
//! signs in through the system browser, holds the tokens, loads server files with them, and adds the tray, updates,
//! notifications and, on phones, push notifications.

mod auth;
pub mod core;
mod error;
mod proxy;
mod push;
mod secure_store;
mod servers;
#[cfg(desktop)]
mod tray;
mod updates;

use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};
use tauri_plugin_deep_link::DeepLinkExt;

/// The hosted service offered first on the Connect screen; set at build time with TENZI_HOSTED_URL.
const HOSTED_URL: &str = match option_env!("TENZI_HOSTED_URL") {
    Some(url) => url,
    None => "https://tenzi-app.chiba.llc",
};

pub struct AppState {
    pub http: reqwest::Client,
    pub servers: servers::Servers,
    pub auth: auth::AuthState,
    #[cfg(desktop)]
    pub update: Mutex<Option<tauri_plugin_updater::Update>>,
    #[cfg(mobile)]
    pub update: Mutex<Option<String>>,
}

#[cfg(mobile)]
mod tray {
    /// Phones have one window, always in front.
    pub fn show_main_window(_app: &tauri::AppHandle) {}
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: String,
    platform: &'static str,
    hosted_address: &'static str,
}

#[tauri::command]
fn app_info(app: AppHandle) -> AppInfo {
    let platform = if cfg!(target_os = "android") {
        "android"
    } else if cfg!(target_os = "ios") {
        "ios"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    };
    AppInfo {
        version: app.package_info().version.to_string(),
        platform,
        hosted_address: HOSTED_URL,
    }
}

fn http_client(version: &str) -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(format!("Tenzi/{version}"))
        .connect_timeout(std::time::Duration::from_secs(15))
        .timeout(std::time::Duration::from_secs(120))
        .redirect(reqwest::redirect::Policy::limited(5))
        .build()
        .expect("HTTP client")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    // Desktop: a second launch (e.g. the sign-in link opening the app) hands its link to this one and quits.
    // Registered first, as the plugin asks.
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            tray::show_main_window(app)
        }));
    }

    builder = builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_tenzi_push::init())
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .build(),
        );

    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_autostart::init(
                tauri_plugin_autostart::MacosLauncher::LaunchAgent,
                None,
            ));
    }

    let app = builder
        .register_asynchronous_uri_scheme_protocol("server", proxy::protocol)
        .setup(|app| {
            let handle = app.handle().clone();
            let version = app.package_info().version.to_string();
            let file = app
                .path()
                .app_config_dir()
                .ok()
                .map(|dir| dir.join("servers.json"));
            app.manage(AppState {
                http: http_client(&version),
                servers: servers::Servers::load(file),
                auth: auth::AuthState::default(),
                update: Mutex::new(None),
            });

            // Installed builds register the scheme at install time; development builds and AppImages do it here.
            #[cfg(any(target_os = "linux", windows))]
            if let Err(error) = app.deep_link().register_all() {
                log::warn!("couldn't register the sign-in link: {error}");
            }
            let links = handle.clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    auth::handle_link(&links, url.as_str());
                }
            });

            #[cfg(desktop)]
            {
                tray::setup(app)?;
                updates::check_in_background(handle);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            auth::servers_list,
            auth::server_check,
            auth::server_add,
            auth::server_activate,
            auth::server_remove,
            auth::server_set_account,
            auth::auth_sign_in,
            auth::auth_cancel,
            auth::auth_token,
            auth::auth_sign_out,
            proxy::file_open,
            proxy::open_external,
            proxy::notify,
            push::push_register,
            push::push_unregister,
            push::push_take_opened,
            updates::update_check,
            updates::update_install,
        ])
        .build(tauri::generate_context!())
        .expect("error while starting Tenzi");

    app.run(|_app, _event| {
        // macOS: clicking the Dock icon brings the hidden window back.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = _event {
            tray::show_main_window(_app);
        }
    });
}
