//! Server files in pages. Attachments (`/files/…`) need the access token, which `<img src>` can't send, so pages load
//! them as `server://localhost/…` (`https://server.localhost/…` on Windows and Android) and this adds the token.
//! Only `/files/`, `/avatars/` and `/branding/` on the active server are reachable this way.

use crate::auth;
use crate::core;
use crate::error::{AppError, AppResult};
use crate::AppState;
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager, State, UriSchemeContext, UriSchemeResponder};
use tauri_plugin_opener::OpenerExt;
use url::Url;

const PASS_THROUGH: [header::HeaderName; 6] = [
    header::CONTENT_TYPE,
    header::CONTENT_LENGTH,
    header::CONTENT_RANGE,
    header::ACCEPT_RANGES,
    header::CONTENT_DISPOSITION,
    header::LAST_MODIFIED,
];

pub fn protocol(
    context: UriSchemeContext<'_, tauri::Wry>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let app = context.app_handle().clone();
    tauri::async_runtime::spawn(async move {
        let response = match serve(&app, &request).await {
            Ok(response) => response,
            Err(error) => plain(StatusCode::BAD_GATEWAY, &error.message),
        };
        responder.respond(response);
    });
}

fn plain(status: StatusCode, message: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(message.as_bytes().to_vec())
        .unwrap_or_default()
}

/// The server URL for a page path such as `/files/12/report.pdf?download=1`, or None if it isn't a server file.
fn target(app: &AppHandle, path: &str) -> AppResult<(String, Url)> {
    let server = app
        .state::<AppState>()
        .servers
        .active()
        .ok_or_else(|| AppError::signed_out("Not connected to a server."))?;
    let relative =
        core::server_file_path(path).ok_or_else(|| AppError::invalid("Not a server file."))?;
    let base = Url::parse(&server.base).map_err(|e| AppError::invalid(e.to_string()))?;
    let url = base
        .join(&relative)
        .map_err(|e| AppError::invalid(e.to_string()))?;
    if !url.as_str().starts_with(base.as_str()) {
        return Err(AppError::invalid("Not a server file."));
    }
    Ok((server.id, url))
}

async fn fetch(
    app: &AppHandle,
    path: &str,
    range: Option<&header::HeaderValue>,
) -> AppResult<reqwest::Response> {
    let (server_id, url) = target(app, path)?;
    let state: State<'_, AppState> = app.state();
    let mut retried = false;
    loop {
        let mut request = state.http.get(url.clone());
        if let Some(range) = range {
            request = request.header(header::RANGE, range.clone());
        }
        // Signed out still works for public files (public tickets, pictures, logos).
        if let Ok(token) = auth::access_token(app, &server_id, retried).await {
            request = request.bearer_auth(token.token);
        }
        let response = request
            .send()
            .await
            .map_err(|e| AppError::network(e.without_url()))?;
        if response.status() == reqwest::StatusCode::UNAUTHORIZED && !retried {
            retried = true;
            continue;
        }
        return Ok(response);
    }
}

async fn serve(app: &AppHandle, request: &Request<Vec<u8>>) -> AppResult<Response<Vec<u8>>> {
    // convertFileSrc() percent-encodes the whole path, query included.
    let path = percent_encoding::percent_decode_str(request.uri().path())
        .decode_utf8_lossy()
        .into_owned();
    let upstream = fetch(app, &path, request.headers().get(header::RANGE)).await?;
    let mut response = Response::builder().status(upstream.status().as_u16());
    for name in PASS_THROUGH.iter() {
        if let Some(value) = upstream.headers().get(name.as_str()) {
            response = response.header(name, value.as_bytes());
        }
    }
    let body = upstream
        .bytes()
        .await
        .map_err(|e| AppError::network(e.without_url()))?;
    response
        .header(header::CACHE_CONTROL, "private, max-age=300")
        .header("x-content-type-options", "nosniff")
        .body(body.to_vec())
        .map_err(|e| AppError::server(e.to_string()))
}

/// Downloads a server file and opens it with the system: into Downloads on desktop. Phones open attachments through a
/// short-lived signed link from the server instead (app/native/plugin.client.ts); this is their fallback for servers
/// without such links, and the browser may ask to sign in there.
#[tauri::command]
pub async fn file_open(app: AppHandle, path: String) -> AppResult<()> {
    #[cfg(mobile)]
    {
        let (_, url) = target(&app, &path)?;
        return app
            .opener()
            .open_url(url.as_str(), None::<&str>)
            .map_err(|e| AppError::server(e.to_string()));
    }
    #[cfg(desktop)]
    {
        let response = fetch(&app, &path, None).await?;
        if !response.status().is_success() {
            return Err(AppError::server(format!(
                "The server answered {}.",
                response.status()
            )));
        }
        let disposition = response
            .headers()
            .get(header::CONTENT_DISPOSITION)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string);
        let name = core::download_name(disposition.as_deref(), &path);
        let bytes = response
            .bytes()
            .await
            .map_err(|e| AppError::network(e.without_url()))?;
        let folder = app
            .path()
            .download_dir()
            .map_err(|e| AppError::storage(e.to_string()))?;
        let file = unique_path(&folder, &name);
        std::fs::write(&file, &bytes)
            .map_err(|e| AppError::storage(format!("{}: {e}", file.display())))?;
        app.opener()
            .open_path(file.to_string_lossy(), None::<&str>)
            .map_err(|e| AppError::server(e.to_string()))
    }
}

#[cfg(desktop)]
fn unique_path(folder: &std::path::Path, name: &str) -> std::path::PathBuf {
    let candidate = folder.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let (stem, extension) = match name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() => (stem.to_string(), format!(".{extension}")),
        _ => (name.to_string(), String::new()),
    };
    (1..1000)
        .map(|n| folder.join(format!("{stem} ({n}){extension}")))
        .find(|p| !p.exists())
        .unwrap_or(candidate)
}

/// Opens a web or mail link in the system's browser or mail app.
#[tauri::command]
pub fn open_external(app: AppHandle, url: String) -> AppResult<()> {
    let parsed = Url::parse(&url).map_err(|_| AppError::invalid("Not a link."))?;
    if !matches!(parsed.scheme(), "https" | "http" | "mailto") {
        return Err(AppError::invalid(
            "Only web and mail links open from the app.",
        ));
    }
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|e| AppError::server(e.to_string()))
}

/// Shows a system notification (realtime notifications while the window isn't in front).
#[tauri::command]
pub fn notify(app: AppHandle, title: String, body: String) -> AppResult<()> {
    use tauri_plugin_notification::{NotificationExt, PermissionState};
    let notifications = app.notification();
    if notifications
        .permission_state()
        .map(|s| s != PermissionState::Granted)
        .unwrap_or(true)
    {
        let answer = notifications
            .request_permission()
            .map_err(|e| AppError::server(e.to_string()))?;
        if answer != PermissionState::Granted {
            return Ok(());
        }
    }
    let title: String = title.chars().take(100).collect();
    let body: String = body.chars().take(500).collect();
    notifications
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| AppError::server(e.to_string()))
}
