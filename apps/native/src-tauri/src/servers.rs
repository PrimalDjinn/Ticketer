//! Saved servers: `servers.json` in the app's config folder. Nothing secret lives here (tokens are in the OS
//! credential store, see secure_store.rs); just addresses, names, the signed-in account's name and OAuth endpoints.

use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub name: String,
    pub email: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthEndpoints {
    pub issuer: String,
    pub authorization_endpoint: String,
    pub token_endpoint: String,
    pub revocation_endpoint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Server {
    pub id: String,
    pub base: String,
    pub name: String,
    pub kind: String,
    #[serde(default)]
    pub signed_in: bool,
    #[serde(default)]
    pub account: Option<Account>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub oauth: Option<OAuthEndpoints>,
}

/// What the pages see of a server.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerView {
    pub id: String,
    pub base: String,
    pub name: String,
    pub kind: String,
    pub signed_in: bool,
    pub account: Option<Account>,
}

impl From<&Server> for ServerView {
    fn from(server: &Server) -> Self {
        Self {
            id: server.id.clone(),
            base: server.base.clone(),
            name: server.name.clone(),
            kind: server.kind.clone(),
            signed_in: server.signed_in,
            account: server.account.clone(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ServersFile {
    #[serde(default)]
    pub servers: Vec<Server>,
    #[serde(default)]
    pub active: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ServerList {
    pub servers: Vec<ServerView>,
    pub active: Option<String>,
}

pub struct Servers {
    path: Option<PathBuf>,
    data: Mutex<ServersFile>,
}

impl Servers {
    pub fn load(path: Option<PathBuf>) -> Self {
        let data = path
            .as_ref()
            .and_then(|p| std::fs::read(p).ok())
            .and_then(|bytes| {
                serde_json::from_slice::<ServersFile>(&bytes)
                    .map_err(|e| log::warn!("servers.json unreadable: {e}"))
                    .ok()
            })
            .unwrap_or_default();
        Self {
            path,
            data: Mutex::new(data),
        }
    }

    fn save(&self, data: &ServersFile) -> AppResult<()> {
        let Some(path) = &self.path else {
            return Ok(());
        };
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)
                .map_err(|e| AppError::storage(format!("{}: {e}", dir.display())))?;
        }
        let json = serde_json::to_vec_pretty(data).map_err(|e| AppError::storage(e.to_string()))?;
        // Write then rename, so a crash never leaves half a file.
        let temporary = path.with_extension("json.tmp");
        std::fs::write(&temporary, json)
            .map_err(|e| AppError::storage(format!("{}: {e}", temporary.display())))?;
        std::fs::rename(&temporary, path)
            .map_err(|e| AppError::storage(format!("{}: {e}", path.display())))
    }

    /// Reads, changes and saves the list under one lock.
    pub fn update<T>(&self, change: impl FnOnce(&mut ServersFile) -> AppResult<T>) -> AppResult<T> {
        let mut data = self
            .data
            .lock()
            .map_err(|_| AppError::storage("the server list is locked"))?;
        let result = change(&mut data)?;
        self.save(&data)?;
        Ok(result)
    }

    pub fn list(&self) -> ServerList {
        let data = self.data.lock().map(|d| d.clone()).unwrap_or_default();
        ServerList {
            servers: data.servers.iter().map(ServerView::from).collect(),
            active: data.active,
        }
    }

    pub fn get(&self, id: &str) -> AppResult<Server> {
        let data = self
            .data
            .lock()
            .map_err(|_| AppError::storage("the server list is locked"))?;
        data.servers
            .iter()
            .find(|s| s.id == id)
            .cloned()
            .ok_or_else(|| AppError::invalid("That server isn't saved in the app any more."))
    }

    pub fn active(&self) -> Option<Server> {
        let data = self.data.lock().ok()?;
        let id = data.active.as_ref()?;
        data.servers.iter().find(|s| &s.id == id).cloned()
    }

    pub fn set_signed_in(&self, id: &str, signed_in: bool) -> AppResult<()> {
        self.update(|data| {
            if let Some(server) = data.servers.iter_mut().find(|s| s.id == id) {
                server.signed_in = signed_in;
                if !signed_in {
                    server.account = None;
                }
            }
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn server(id: &str) -> Server {
        Server {
            id: id.into(),
            base: format!("https://{id}.example.com/"),
            name: id.into(),
            kind: "self-hosted".into(),
            signed_in: true,
            account: Some(Account {
                name: "Jane".into(),
                email: Some("jane@example.com".into()),
            }),
            oauth: None,
        }
    }

    #[test]
    fn saves_and_reloads() {
        let dir = std::env::temp_dir().join(format!("tenzi-servers-test-{}", std::process::id()));
        let path = dir.join("servers.json");
        let servers = Servers::load(Some(path.clone()));
        servers
            .update(|data| {
                data.servers.push(server("a"));
                data.active = Some("a".into());
                Ok(())
            })
            .unwrap();
        servers.set_signed_in("a", false).unwrap();
        let again = Servers::load(Some(path));
        let list = again.list();
        assert_eq!(list.active.as_deref(), Some("a"));
        assert!(!list.servers[0].signed_in);
        assert!(list.servers[0].account.is_none());
        let _ = std::fs::remove_dir_all(dir);
    }
}
