//! Refresh tokens, one per server, in the operating system's credential store (never in files or the web view):
//! Keychain on macOS and iOS, Credential Manager on Windows, the Secret Service on Linux (the kernel keyring when no
//! Secret Service runs), and on Android SharedPreferences encrypted with a key held in the Android Keystore.

use crate::error::AppError;
use keyring_core::{Entry, Error};
use std::sync::OnceLock;

const SERVICE: &str = "llc.chiba.tenzi";

static READY: OnceLock<Result<(), String>> = OnceLock::new();

fn init() -> Result<(), AppError> {
    READY
        .get_or_init(|| {
            platform_store()
                .map(keyring_core::set_default_store)
                .map_err(|e| e.to_string())
        })
        .clone()
        .map_err(AppError::storage)
}

#[cfg(target_os = "macos")]
fn platform_store() -> keyring_core::Result<std::sync::Arc<keyring_core::CredentialStore>> {
    // The login keychain works for unsigned and Developer ID builds alike; the data-protection keychain needs an
    // App Store provisioning profile.
    Ok(apple_native_keyring_store::keychain::Store::new()?)
}

#[cfg(target_os = "ios")]
fn platform_store() -> keyring_core::Result<std::sync::Arc<keyring_core::CredentialStore>> {
    Ok(apple_native_keyring_store::protected::Store::new()?)
}

#[cfg(target_os = "windows")]
fn platform_store() -> keyring_core::Result<std::sync::Arc<keyring_core::CredentialStore>> {
    Ok(windows_native_keyring_store::Store::new()?)
}

#[cfg(target_os = "linux")]
fn platform_store() -> keyring_core::Result<std::sync::Arc<keyring_core::CredentialStore>> {
    match zbus_secret_service_keyring_store::Store::new() {
        Ok(store) => Ok(store),
        Err(error) => {
            log::warn!("no Secret Service ({error}); keeping sign-ins in the kernel keyring until you log out");
            Ok(linux_keyutils_keyring_store::Store::new()?)
        }
    }
}

#[cfg(target_os = "android")]
fn platform_store() -> keyring_core::Result<std::sync::Arc<keyring_core::CredentialStore>> {
    Ok(android_native_keyring_store::Store::new()?)
}

fn entry(account: &str) -> Result<Entry, AppError> {
    init()?;
    Entry::new(SERVICE, account).map_err(AppError::storage)
}

pub fn save(account: &str, secret: &str) -> Result<(), AppError> {
    entry(account)?
        .set_password(secret)
        .map_err(AppError::storage)
}

pub fn load(account: &str) -> Result<Option<String>, AppError> {
    match entry(account)?.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(Error::NoEntry) => Ok(None),
        Err(error) => Err(AppError::storage(error)),
    }
}

pub fn delete(account: &str) -> Result<(), AppError> {
    match entry(account)?.delete_credential() {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(error) => Err(AppError::storage(error)),
    }
}
