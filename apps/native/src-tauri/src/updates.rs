//! Updates. Desktop: the Tauri updater, from `latest.json` on the newest GitHub release, signed with the updater key
//! (scripts/tauri.mjs puts its public key in the build). Android: the same `latest.json` lists the APK under
//! `android.url`; the app offers the download, and Android's installer takes over. iOS updates come from the App Store.

use crate::error::{AppError, AppResult};
use crate::AppState;
use serde::Serialize;
#[cfg(desktop)]
use tauri::Manager;
use tauri::{AppHandle, State};

/// Where `latest.json` is on phones: set at build time with TENZI_UPDATE_URL, the GitHub release by default.
/// Desktop reads the same address from the updater's configuration (scripts/tauri.mjs).
#[cfg(mobile)]
pub const UPDATE_URL: &str = match option_env!("TENZI_UPDATE_URL") {
    Some(url) => url,
    None => "https://github.com/ChibaLLC/Ticketer/releases/latest/download/latest.json",
};

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    notes: Option<String>,
    url: Option<String>,
    installable: bool,
}

#[cfg(desktop)]
#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<Option<UpdateInfo>> {
    use tauri_plugin_updater::UpdaterExt;
    let updater = app
        .updater()
        .map_err(|e| AppError::server(format!("Updates aren't set up in this build: {e}")))?;
    let update = updater
        .check()
        .await
        .map_err(|e| AppError::server(format!("Couldn't check for updates: {e}")))?;
    let info = update.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        notes: u.body.clone(),
        url: None,
        installable: true,
    });
    if let Ok(mut pending) = state.update.lock() {
        *pending = update;
    }
    Ok(info)
}

#[cfg(desktop)]
#[tauri::command]
pub async fn update_install(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    let update = state
        .update
        .lock()
        .ok()
        .and_then(|mut u| u.take())
        .ok_or_else(|| AppError::invalid("Check for updates first."))?;
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| AppError::server(format!("The update didn't install: {e}")))?;
    app.restart();
}

/// Desktop release builds look for an update a minute after starting and say so with a notification.
#[cfg(desktop)]
pub fn check_in_background(app: AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(60)).await;
        let state = app.state::<AppState>();
        if let Ok(Some(update)) = update_check(app.clone(), state).await {
            use tauri_plugin_notification::NotificationExt;
            let _ = app
                .notification()
                .builder()
                .title("Tenzi update")
                .body(format!(
                    "Version {} is ready. Choose Switch server… in the tray menu to install it.",
                    update.version
                ))
                .show();
        }
    });
}

#[cfg(mobile)]
#[derive(serde::Deserialize)]
struct LatestJson {
    version: String,
    notes: Option<String>,
    android: Option<AndroidAsset>,
}

#[cfg(mobile)]
#[derive(serde::Deserialize)]
struct AndroidAsset {
    url: String,
}

#[cfg(mobile)]
#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<Option<UpdateInfo>> {
    if cfg!(target_os = "ios") {
        return Ok(None);
    }
    let latest: LatestJson = state
        .http
        .get(UPDATE_URL)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| AppError::network(e.without_url()))?
        .json()
        .await
        .map_err(|e| AppError::server(format!("Couldn't read the update information: {e}")))?;
    let current = app.package_info().version.to_string();
    let Some(asset) = latest
        .android
        .filter(|_| crate::core::is_newer(&current, &latest.version))
    else {
        return Ok(None);
    };
    let url = url::Url::parse(&asset.url)
        .ok()
        .filter(|u| u.scheme() == "https")
        .ok_or_else(|| AppError::server("The update's address isn't https."))?;
    let info = UpdateInfo {
        version: latest.version,
        notes: latest.notes,
        url: Some(url.to_string()),
        installable: false,
    };
    if let Ok(mut pending) = state.update.lock() {
        *pending = Some(url.to_string());
    }
    Ok(Some(info))
}

/// Android: opens the APK download; the system installer asks to confirm (sideloaded builds).
#[cfg(mobile)]
#[tauri::command]
pub async fn update_install(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let url = state
        .update
        .lock()
        .ok()
        .and_then(|u| u.clone())
        .ok_or_else(|| AppError::invalid("Check for updates first."))?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| AppError::server(e.to_string()))
}
