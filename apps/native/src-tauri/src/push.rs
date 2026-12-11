//! Push notifications on phones (plugins/push): the pages ask for a registration to send to the server, and for the
//! push the person tapped. Computers have no push service: they show notifications while the app runs.

use crate::error::{AppError, AppResult};
use tauri::AppHandle;
use tauri_plugin_tenzi_push::{Opened, PushExt, Registration};

/// The phone's push registration, or None when it can't get pushes (no Firebase in this build and no UnifiedPush
/// distributor, notifications turned off, or a computer). `vapid` is the server's Web Push key, for UnifiedPush.
#[tauri::command]
pub async fn push_register(
    app: AppHandle,
    vapid: Option<String>,
) -> AppResult<Option<Registration>> {
    if !cfg!(mobile) {
        return Ok(None);
    }
    // Android 13 and later ask before an app may show notifications; iOS asks inside the plugin.
    #[cfg(target_os = "android")]
    {
        use tauri_plugin_notification::{NotificationExt, PermissionState};
        let state = app.notification().permission_state();
        if !matches!(state, Ok(PermissionState::Granted)) {
            let answer = app
                .notification()
                .request_permission()
                .map_err(|e| AppError::server(e.to_string()))?;
            if answer != PermissionState::Granted {
                return Ok(None);
            }
        }
    }
    // The mobile side answers when the system does (an FCM token can take a moment): don't hold up other commands.
    tauri::async_runtime::spawn_blocking(move || app.push().register(vapid.as_deref()))
        .await
        .map_err(|e| AppError::server(e.to_string()))?
        .map_err(AppError::server)
}

#[tauri::command]
pub async fn push_unregister(app: AppHandle) -> AppResult<()> {
    tauri::async_runtime::spawn_blocking(move || app.push().unregister())
        .await
        .map_err(|e| AppError::server(e.to_string()))?
        .map_err(AppError::server)
}

/// The push the person tapped since the last call: open its link.
#[tauri::command]
pub fn push_take_opened(app: AppHandle) -> Option<Opened> {
    app.push().take_opened()
}
