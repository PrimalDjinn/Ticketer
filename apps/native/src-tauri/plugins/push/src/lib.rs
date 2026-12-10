//! Push notifications for the Tenzi app.
//!
//! - Android: an FCM token when the build has a Firebase configuration and Google Play services work; otherwise a
//!   UnifiedPush endpoint (with Web Push keys) when a distributor such as ntfy is installed.
//! - iOS: an APNs device token.
//! - Desktop: nothing; the app shows notifications while it runs.
//!
//! Pushes are shown by the system (iOS) or by this plugin (Android, from data-only messages), and a tap opens the app
//! with the link, which the app picks up with [`Push::take_opened`].

use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

/// What the phone registered with, for `POST /api/push/devices`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Registration {
    /// `fcm`, `apns` or `unifiedpush`.
    pub provider: String,
    /// The FCM or APNs token, or the UnifiedPush endpoint. None while a UnifiedPush distributor hasn't answered yet.
    pub token: Option<String>,
    /// UnifiedPush Web Push keys (base64url).
    pub p256dh: Option<String>,
    pub auth: Option<String>,
}

/// A push the person tapped: the page to open, on which server.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Opened {
    pub link: String,
    pub server: Option<String>,
}

#[cfg(mobile)]
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RegisterArgs<'a> {
    /// The server's VAPID public key, for UnifiedPush distributors that check senders.
    vapid: Option<&'a str>,
}

#[cfg(mobile)]
pub struct Push<R: Runtime>(tauri::plugin::PluginHandle<R>);

#[cfg(desktop)]
pub struct Push<R: Runtime>(std::marker::PhantomData<fn() -> R>);

#[cfg(mobile)]
impl<R: Runtime> Push<R> {
    /// Asks the system for a push token. None when this phone can't get pushes (no Firebase and no distributor).
    pub fn register(&self, vapid: Option<&str>) -> Result<Option<Registration>, String> {
        self.0
            .run_mobile_plugin::<Option<Registration>>("register", RegisterArgs { vapid })
            .map_err(|e| e.to_string())
    }

    /// Stops pushes on this phone (UnifiedPush unregisters; FCM and APNs tokens stop being used by the server).
    pub fn unregister(&self) -> Result<(), String> {
        self.0
            .run_mobile_plugin::<()>("unregister", ())
            .map_err(|e| e.to_string())
    }

    /// The push the person last tapped, once.
    pub fn take_opened(&self) -> Option<Opened> {
        self.0
            .run_mobile_plugin::<Option<Opened>>("takeOpened", ())
            .ok()
            .flatten()
    }
}

#[cfg(desktop)]
impl<R: Runtime> Push<R> {
    pub fn register(&self, _vapid: Option<&str>) -> Result<Option<Registration>, String> {
        Ok(None)
    }

    pub fn unregister(&self) -> Result<(), String> {
        Ok(())
    }

    pub fn take_opened(&self) -> Option<Opened> {
        None
    }
}

pub trait PushExt<R: Runtime> {
    fn push(&self) -> &Push<R>;
}

impl<R: Runtime, T: Manager<R>> PushExt<R> for T {
    fn push(&self) -> &Push<R> {
        self.state::<Push<R>>().inner()
    }
}

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_tenzi_push);

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("tenzi-push")
        .setup(|app, _api| {
            #[cfg(target_os = "android")]
            let push = Push(_api.register_android_plugin("llc.chiba.tenzi.push", "PushPlugin")?);
            #[cfg(target_os = "ios")]
            let push = Push(_api.register_ios_plugin(init_plugin_tenzi_push)?);
            #[cfg(desktop)]
            let push = Push::<R>(std::marker::PhantomData);
            app.manage(push);
            Ok(())
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registration_reads_what_the_mobile_side_sends() {
        let up: Registration = serde_json::from_str(
            r#"{"provider":"unifiedpush","token":"https://ntfy.example.com/upAbc?up=1","p256dh":"BP","auth":"au"}"#,
        )
        .unwrap();
        assert_eq!(up.provider, "unifiedpush");
        assert_eq!(up.auth.as_deref(), Some("au"));
        let fcm: Registration =
            serde_json::from_str(r#"{"provider":"fcm","token":"abc"}"#).unwrap();
        assert_eq!(fcm.p256dh, None);
        let opened: Opened = serde_json::from_str(r#"{"link":"/tickets/1"}"#).unwrap();
        assert_eq!(opened.server, None);
    }
}
