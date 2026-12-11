//! Connecting to servers and signing in: OAuth 2.1 authorization code with PKCE through the system browser, back via
//! the `llc.chiba.tenzi://oauth` link (RFC 8252). The app is a public client: no secret. The refresh token goes to
//! the OS credential store; the access token (one hour) stays in memory and is handed to the pages on request.

use crate::core::{self, Callback};
use crate::error::{AppError, AppResult};
use crate::secure_store;
use crate::servers::{Account, OAuthEndpoints, Server, ServerList, ServerView};
use crate::AppState;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::oneshot;
use url::Url;

/// How long the app waits for the browser to come back.
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(15 * 60);
/// Refresh this long before the access token expires.
const REFRESH_MARGIN_MS: u64 = 60_000;

struct Pending {
    server_id: String,
    state: String,
    verifier: String,
    oauth: OAuthEndpoints,
    done: oneshot::Sender<AppResult<()>>,
}

#[derive(Clone)]
struct Access {
    token: String,
    expires_at: u64,
}

#[derive(Default)]
pub struct AuthState {
    pending: Mutex<Option<Pending>>,
    access: Mutex<HashMap<String, Access>>,
    /// Refresh tokens work once: refreshes run one at a time so two never race with the same token.
    refresh: tokio::sync::Mutex<()>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccessToken {
    pub token: String,
    pub expires_at: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckedServer {
    base: String,
    name: String,
    logo_url: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SiteInfo {
    name: String,
    logo_url: Option<String>,
}

#[derive(Deserialize)]
struct Metadata {
    issuer: String,
    authorization_endpoint: String,
    token_endpoint: String,
    revocation_endpoint: Option<String>,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: Option<u64>,
    refresh_token: Option<String>,
}

#[derive(Deserialize)]
struct OAuthErrorBody {
    error: Option<String>,
    error_description: Option<String>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

// ---------------------------------------------------------------------------------------------------------------------
// Servers
// ---------------------------------------------------------------------------------------------------------------------

#[tauri::command]
pub fn servers_list(state: State<'_, AppState>) -> ServerList {
    state.servers.list()
}

/// Checks that a Ticketer server that supports the app answers at `address`.
#[tauri::command]
pub async fn server_check(state: State<'_, AppState>, address: String) -> AppResult<CheckedServer> {
    let base = core::normalize_address(&address).map_err(AppError::invalid)?;
    let host = base.host_str().unwrap_or_default().to_string();
    let site_url = base
        .join("api/public/site")
        .map_err(|e| AppError::invalid(e.to_string()))?;
    let response = state
        .http
        .get(site_url)
        // The server only answers the app's origin with CORS when it supports the app (Ticketer 2.1 and later).
        .header("origin", "tauri://localhost")
        .header("accept", "application/json")
        .send()
        .await
        .map_err(|e| AppError::network(format!("{host}: {}", e.without_url())))?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(AppError::invalid(format!(
            "There's no workspace at {}. Check the address, including the workspace's name at the end.",
            base.as_str().trim_end_matches('/')
        )));
    }
    if !response.status().is_success() {
        return Err(AppError::server(format!(
            "{host} answered {}.",
            response.status()
        )));
    }
    let cors = response
        .headers()
        .contains_key("access-control-allow-origin");
    let site: SiteInfo = response
        .json()
        .await
        .map_err(|_| AppError::invalid(format!("{host} doesn't look like a Ticketer server.")))?;
    if !cors {
        return Err(AppError::server(format!(
            "{} runs a version of Ticketer the app can't use yet. Ask its admin to update it.",
            site.name
        )));
    }
    Ok(CheckedServer {
        base: base.to_string(),
        name: site.name,
        logo_url: site.logo_url,
    })
}

async fn discover(http: &reqwest::Client, base: &Url) -> AppResult<OAuthEndpoints> {
    for candidate in core::metadata_candidates(base) {
        let Ok(response) = http
            .get(candidate)
            .header("accept", "application/json")
            .send()
            .await
        else {
            continue;
        };
        if !response.status().is_success() {
            continue;
        }
        let Ok(metadata) = response.json::<Metadata>().await else {
            continue;
        };
        let endpoints = [
            Some(&metadata.authorization_endpoint),
            Some(&metadata.token_endpoint),
            metadata.revocation_endpoint.as_ref(),
        ];
        if endpoints
            .into_iter()
            .flatten()
            .any(|endpoint| !core::same_origin(base, endpoint))
        {
            return Err(AppError::server(
                "The server's sign-in addresses point to another site; the app won't use them.",
            ));
        }
        return Ok(OAuthEndpoints {
            issuer: metadata.issuer,
            authorization_endpoint: metadata.authorization_endpoint,
            token_endpoint: metadata.token_endpoint,
            revocation_endpoint: metadata.revocation_endpoint,
        });
    }
    Err(AppError::server(
        "The server doesn't offer sign-in for apps. Ask its admin to update Ticketer.",
    ))
}

/// Saves a checked server (or refreshes a saved one) and makes it the one the app opens.
#[tauri::command]
pub async fn server_add(
    state: State<'_, AppState>,
    base: String,
    name: String,
    kind: String,
) -> AppResult<ServerView> {
    let base = core::normalize_address(&base).map_err(AppError::invalid)?;
    let oauth = discover(&state.http, &base).await?;
    let id = core::server_id(&base);
    let kind = if kind == "hosted" {
        "hosted"
    } else {
        "self-hosted"
    }
    .to_string();
    let name: String = name.trim().chars().take(100).collect();
    state.servers.update(|data| {
        let server = match data.servers.iter_mut().find(|s| s.id == id) {
            Some(existing) => {
                existing.name = name;
                existing.kind = kind;
                existing.oauth = Some(oauth);
                existing.clone()
            }
            None => {
                let server = Server {
                    id: id.clone(),
                    base: base.to_string(),
                    name,
                    kind,
                    signed_in: false,
                    account: None,
                    oauth: Some(oauth),
                };
                data.servers.push(server.clone());
                server
            }
        };
        data.active = Some(id.clone());
        Ok(ServerView::from(&server))
    })
}

#[tauri::command]
pub fn server_activate(state: State<'_, AppState>, id: String) -> AppResult<()> {
    state.servers.get(&id)?;
    state.servers.update(|data| {
        data.active = Some(id);
        Ok(())
    })
}

#[tauri::command]
pub async fn server_remove(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> AppResult<()> {
    sign_out(&app, &id).await;
    state.servers.update(|data| {
        data.servers.retain(|s| s.id != id);
        if data.active.as_deref() == Some(id.as_str()) {
            data.active = None;
        }
        Ok(())
    })
}

/// Remembers who is signed in, for the server list. Names only; nothing secret.
#[tauri::command]
pub fn server_set_account(
    state: State<'_, AppState>,
    id: String,
    account: Option<Account>,
) -> AppResult<()> {
    state.servers.update(|data| {
        if let Some(server) = data.servers.iter_mut().find(|s| s.id == id && s.signed_in) {
            server.account = account.map(|a| Account {
                name: a.name.chars().take(200).collect(),
                email: a.email.map(|e| e.chars().take(320).collect()),
            });
        }
        Ok(())
    })
}

// ---------------------------------------------------------------------------------------------------------------------
// Signing in
// ---------------------------------------------------------------------------------------------------------------------

/// Opens the server's consent page in the system browser and waits for the redirect back.
#[tauri::command]
pub async fn auth_sign_in(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    let server = state.servers.get(&id)?;
    let oauth = match server.oauth.clone() {
        Some(oauth) => oauth,
        None => {
            discover(
                &state.http,
                &Url::parse(&server.base).map_err(|e| AppError::invalid(e.to_string()))?,
            )
            .await?
        }
    };
    let (verifier, challenge) = core::pkce_pair();
    let nonce = core::random_string(24);
    let url = core::authorize_url(&oauth.authorization_endpoint, &challenge, &nonce)
        .map_err(AppError::server)?;
    let (done, wait) = oneshot::channel();
    {
        let mut pending = state
            .auth
            .pending
            .lock()
            .map_err(|_| AppError::storage("sign-in state is locked"))?;
        if let Some(previous) = pending.take() {
            let _ = previous
                .done
                .send(Err(AppError::new("cancelled", "Another sign-in started.")));
        }
        *pending = Some(Pending {
            server_id: id,
            state: nonce,
            verifier,
            oauth,
            done,
        });
    }
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|e| AppError::server(format!("Couldn't open the browser: {e}")))?;
    match tokio::time::timeout(SIGN_IN_TIMEOUT, wait).await {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => Err(AppError::new("cancelled", "Sign-in was cancelled.")),
        Err(_) => {
            state.auth.pending.lock().map(|mut p| p.take()).ok();
            Err(AppError::new(
                "cancelled",
                "Sign-in took too long. Try again.",
            ))
        }
    }
}

#[tauri::command]
pub fn auth_cancel(state: State<'_, AppState>) {
    if let Some(pending) = state.auth.pending.lock().ok().and_then(|mut p| p.take()) {
        let _ = pending
            .done
            .send(Err(AppError::new("cancelled", "Sign-in was cancelled.")));
    }
}

/// A link opened the app. Only `llc.chiba.tenzi://oauth?…` for the sign-in in progress is acted on.
pub fn handle_link(app: &AppHandle, link: &str) {
    let Some(callback) = core::parse_callback(link) else {
        log::info!(
            "ignoring link {}",
            link.split('?').next().unwrap_or_default()
        );
        return;
    };
    crate::tray::show_main_window(app);
    let state = app.state::<AppState>();
    let expected = match &callback {
        Callback::Code { state, .. } => Some(state.clone()),
        Callback::Denied { state, .. } => state.clone(),
    };
    let pending = {
        let Ok(mut guard) = state.auth.pending.lock() else {
            return;
        };
        match (&*guard, expected) {
            // `state` ties the redirect to the sign-in this app started (RFC 6749 §10.12).
            (Some(p), Some(s)) if p.state == s => guard.take(),
            _ => {
                log::warn!("sign-in link with an unknown state ignored");
                return;
            }
        }
    };
    let Some(pending) = pending else { return };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let result = match callback {
            Callback::Denied { message, .. } => Err(AppError::new("cancelled", message)),
            Callback::Code { code, issuer, .. } => {
                if !core::issuer_matches(&pending.oauth.issuer, issuer.as_deref()) {
                    // RFC 9207: the code came from another server than the one we asked.
                    Err(AppError::server(
                        "The sign-in came back from a different server. Try again.",
                    ))
                } else {
                    exchange_code(&app, &pending, &code).await
                }
            }
        };
        let _ = pending.done.send(result);
    });
}

async fn exchange_code(app: &AppHandle, pending: &Pending, code: &str) -> AppResult<()> {
    let state = app.state::<AppState>();
    let response = state
        .http
        .post(&pending.oauth.token_endpoint)
        .form(&[
            ("grant_type", "authorization_code"),
            ("code", code),
            ("redirect_uri", core::REDIRECT_URI),
            ("client_id", core::CLIENT_ID),
            ("code_verifier", pending.verifier.as_str()),
        ])
        .send()
        .await
        .map_err(|e| AppError::network(e.without_url()))?;
    let tokens = read_tokens(response).await?;
    let refresh = tokens
        .refresh_token
        .clone()
        .ok_or_else(|| AppError::server("The server didn't send a refresh token."))?;
    secure_store::save(&pending.server_id, &refresh)?;
    remember(&state, &pending.server_id, &tokens);
    state.servers.set_signed_in(&pending.server_id, true)?;
    log::info!("signed in to server {}", pending.server_id);
    Ok(())
}

async fn read_tokens(response: reqwest::Response) -> AppResult<TokenResponse> {
    let status = response.status();
    if status.is_success() {
        return response
            .json::<TokenResponse>()
            .await
            .map_err(|e| AppError::server(format!("Unexpected answer from the server: {e}")));
    }
    let body = response.json::<OAuthErrorBody>().await.ok();
    let error = body
        .as_ref()
        .and_then(|b| b.error.clone())
        .unwrap_or_default();
    let description = body
        .and_then(|b| b.error_description)
        .unwrap_or_else(|| format!("The server answered {status}."));
    if error == "invalid_grant" {
        return Err(AppError::signed_out(description));
    }
    Err(AppError::server(description))
}

fn remember(state: &AppState, server_id: &str, tokens: &TokenResponse) {
    let expires_at = now_ms() + tokens.expires_in.unwrap_or(3600) * 1000;
    if let Ok(mut access) = state.auth.access.lock() {
        access.insert(
            server_id.to_string(),
            Access {
                token: tokens.access_token.clone(),
                expires_at,
            },
        );
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------------------------------------------------

/// A valid access token for the server, refreshed when it is about to expire or when `force` is set (after a 401).
pub async fn access_token(app: &AppHandle, id: &str, force: bool) -> AppResult<AccessToken> {
    let state = app.state::<AppState>();
    let cached = || {
        state
            .auth
            .access
            .lock()
            .ok()
            .and_then(|a| a.get(id).cloned())
    };
    if !force {
        if let Some(access) = cached().filter(|a| a.expires_at > now_ms() + REFRESH_MARGIN_MS) {
            return Ok(AccessToken {
                token: access.token,
                expires_at: access.expires_at,
            });
        }
    }
    let before = cached().map(|a| a.token);
    let _turn = state.auth.refresh.lock().await;
    // Someone else refreshed while we waited: use theirs.
    if let Some(access) = cached().filter(|a| {
        Some(&a.token) != before.as_ref() && a.expires_at > now_ms() + REFRESH_MARGIN_MS
    }) {
        return Ok(AccessToken {
            token: access.token,
            expires_at: access.expires_at,
        });
    }
    let server = state.servers.get(id)?;
    let oauth = server
        .oauth
        .clone()
        .ok_or_else(|| AppError::signed_out("Sign in again."))?;
    let id_owned = id.to_string();
    let refresh = tauri::async_runtime::spawn_blocking(move || secure_store::load(&id_owned))
        .await
        .map_err(|e| AppError::storage(e.to_string()))??;
    let Some(refresh) = refresh else {
        state.servers.set_signed_in(id, false)?;
        return Err(AppError::signed_out(format!(
            "You're signed out of {}.",
            server.name
        )));
    };
    let response = state
        .http
        .post(&oauth.token_endpoint)
        .form(&[
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh.as_str()),
            ("client_id", core::CLIENT_ID),
        ])
        .send()
        .await
        .map_err(|e| AppError::network(e.without_url()))?;
    match read_tokens(response).await {
        Ok(tokens) => {
            // Refresh tokens rotate: keep the new one before anything else.
            if let Some(next) = &tokens.refresh_token {
                secure_store::save(id, next)?;
            }
            remember(&state, id, &tokens);
            let access = cached().ok_or_else(|| AppError::storage("token cache unavailable"))?;
            Ok(AccessToken {
                token: access.token,
                expires_at: access.expires_at,
            })
        }
        Err(error) if error.kind == "signed_out" => {
            forget(&state, id);
            Err(AppError::signed_out(format!(
                "Your sign-in to {} ended. Sign in again.",
                server.name
            )))
        }
        Err(error) => Err(error),
    }
}

#[tauri::command]
pub async fn auth_token(app: AppHandle, id: String, force: bool) -> AppResult<AccessToken> {
    access_token(&app, &id, force).await
}

fn forget(state: &AppState, id: &str) {
    if let Err(error) = secure_store::delete(id) {
        log::warn!("couldn't delete the stored sign-in: {error}");
    }
    if let Ok(mut access) = state.auth.access.lock() {
        access.remove(id);
    }
    let _ = state.servers.set_signed_in(id, false);
}

/// Revokes the grant on the server (best effort) and forgets it here.
async fn sign_out(app: &AppHandle, id: &str) {
    let state = app.state::<AppState>();
    let Ok(server) = state.servers.get(id) else {
        return;
    };
    if let (Some(endpoint), Ok(Some(refresh))) = (
        server
            .oauth
            .as_ref()
            .and_then(|o| o.revocation_endpoint.clone()),
        secure_store::load(id),
    ) {
        let revoked = state
            .http
            .post(endpoint)
            .form(&[("token", refresh.as_str()), ("client_id", core::CLIENT_ID)])
            .timeout(Duration::from_secs(10))
            .send()
            .await;
        if let Err(error) = revoked {
            log::warn!(
                "couldn't revoke the sign-in on the server: {}",
                error.without_url()
            );
        }
    }
    forget(&state, id);
}

#[tauri::command]
pub async fn auth_sign_out(app: AppHandle, id: String) -> AppResult<()> {
    sign_out(&app, &id).await;
    Ok(())
}
