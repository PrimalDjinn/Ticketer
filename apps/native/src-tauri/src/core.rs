//! Plain logic with no Tauri types, so `cargo test` covers it: server addresses, PKCE, the OAuth redirect, versions
//! and file names.

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use sha2::{Digest, Sha256};
use url::Url;

/// The app's OAuth client on every Ticketer server (apps/web/shared/utils/native-app.ts).
pub const CLIENT_ID: &str = "tenzi-app";
/// RFC 8252 private-use scheme: the reverse of the app's identifier.
pub const REDIRECT_URI: &str = "llc.chiba.tenzi://oauth";
pub const REDIRECT_SCHEME: &str = "llc.chiba.tenzi";
/// The scope that makes the token act like a browser session.
pub const SCOPE: &str = "session";

/// Hosts where plain http is accepted: this computer and private networks (a server on the office LAN).
pub fn is_local_host(host: &url::Host<&str>) -> bool {
    match host {
        url::Host::Domain(name) => {
            *name == "localhost" || name.ends_with(".localhost") || name.ends_with(".local")
        }
        url::Host::Ipv4(ip) => ip.is_loopback() || ip.is_private() || ip.is_link_local(),
        url::Host::Ipv6(ip) => ip.is_loopback() || (ip.segments()[0] & 0xfe00) == 0xfc00,
    }
}

/// Turns what someone typed into a server's base address: https unless given, no credentials, query or fragment, and
/// a trailing slash so relative paths stay under it (`https://tenzi-app.chiba.llc/acme/`).
pub fn normalize_address(input: &str) -> Result<Url, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("Enter the server's address.".into());
    }
    let with_scheme = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    let mut url =
        Url::parse(&with_scheme).map_err(|_| format!("“{trimmed}” isn't a web address."))?;
    let host = url
        .host()
        .ok_or_else(|| format!("“{trimmed}” has no host name."))?;
    match url.scheme() {
        "https" => {}
        "http" if is_local_host(&host) => {}
        "http" => return Err("Use an https:// address. Plain http is only allowed on this computer or a private network.".into()),
        _ => return Err("Use an https:// address.".into()),
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(
            "Leave the user name and password out of the address: you sign in next.".into(),
        );
    }
    url.set_query(None);
    url.set_fragment(None);
    if !url.path().ends_with('/') {
        let path = format!("{}/", url.path());
        url.set_path(&path);
    }
    Ok(url)
}

/// A short, stable id for a server, from its address.
pub fn server_id(base: &Url) -> String {
    let digest = Sha256::digest(base.as_str().as_bytes());
    digest[..8].iter().map(|b| format!("{b:02x}")).collect()
}

/// Whether `endpoint` belongs to the same origin as the server (OAuth endpoints from its metadata must).
pub fn same_origin(base: &Url, endpoint: &str) -> bool {
    Url::parse(endpoint)
        .map(|url| url.origin() == base.origin())
        .unwrap_or(false)
}

/// Where the server's OAuth metadata may be, most specific first: under its path, the RFC 8414 form, and the root.
pub fn metadata_candidates(base: &Url) -> Vec<Url> {
    let mut candidates = Vec::new();
    if let Ok(url) = base.join(".well-known/oauth-authorization-server") {
        candidates.push(url);
    }
    let path = base.path().trim_end_matches('/');
    if !path.is_empty() {
        let mut url = base.clone();
        url.set_path(&format!("/.well-known/oauth-authorization-server{path}"));
        candidates.push(url);
        let mut root = base.clone();
        root.set_path("/.well-known/oauth-authorization-server");
        candidates.push(root);
    }
    candidates
}

pub fn random_string(bytes: usize) -> String {
    let mut data = vec![0u8; bytes];
    rand::rng().fill_bytes(&mut data);
    URL_SAFE_NO_PAD.encode(data)
}

/// RFC 7636 S256: a 43-character verifier and its challenge.
pub fn pkce_pair() -> (String, String) {
    let verifier = random_string(32);
    (verifier.clone(), pkce_challenge(&verifier))
}

pub fn pkce_challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

pub fn authorize_url(endpoint: &str, challenge: &str, state: &str) -> Result<Url, String> {
    let mut url = Url::parse(endpoint)
        .map_err(|e| format!("The server's sign-in address is invalid: {e}"))?;
    url.query_pairs_mut()
        .append_pair("response_type", "code")
        .append_pair("client_id", CLIENT_ID)
        .append_pair("redirect_uri", REDIRECT_URI)
        .append_pair("code_challenge", challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("scope", SCOPE)
        .append_pair("state", state);
    Ok(url)
}

#[derive(Debug, PartialEq, Eq)]
pub enum Callback {
    Code {
        code: String,
        state: String,
        issuer: Option<String>,
    },
    Denied {
        state: Option<String>,
        message: String,
    },
}

/// Reads `llc.chiba.tenzi://oauth?code=…&state=…&iss=…`. None for any other link.
pub fn parse_callback(link: &str) -> Option<Callback> {
    let url = Url::parse(link).ok()?;
    if url.scheme() != REDIRECT_SCHEME || url.host_str() != Some("oauth") {
        return None;
    }
    let get = |key: &str| {
        url.query_pairs()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.into_owned())
    };
    let state = get("state");
    if let Some(error) = get("error") {
        let message = match error.as_str() {
            "access_denied" => "Sign-in was cancelled in the browser.".to_string(),
            _ => get("error_description").unwrap_or(error),
        };
        return Some(Callback::Denied { state, message });
    }
    Some(Callback::Code {
        code: get("code")?,
        state: state?,
        issuer: get("iss"),
    })
}

/// The issuer in the redirect must be the server we started with (RFC 9207), ignoring a trailing slash.
pub fn issuer_matches(expected: &str, received: Option<&str>) -> bool {
    match received {
        None => true,
        Some(received) => expected.trim_end_matches('/') == received.trim_end_matches('/'),
    }
}

/// Whether `latest` is a newer version than `current` (semver; anything unparsable is not newer).
pub fn is_newer(current: &str, latest: &str) -> bool {
    match (
        semver::Version::parse(current.trim_start_matches('v')),
        semver::Version::parse(latest.trim_start_matches('v')),
    ) {
        (Ok(current), Ok(latest)) => latest > current,
        _ => false,
    }
}

/// A server file path the app may load: `/files/…`, `/avatars/…` or `/branding/…`, with no way out of them.
pub fn server_file_path(decoded: &str) -> Option<String> {
    let path = decoded.trim_start_matches('/');
    let allowed = ["files/", "avatars/", "branding/"]
        .iter()
        .any(|prefix| path.starts_with(prefix));
    let route = path.split(['?', '#']).next().unwrap_or("");
    if !allowed
        || route
            .split('/')
            .any(|segment| segment == ".." || segment == ".")
        || path.contains('\\')
        || path.contains("://")
    {
        return None;
    }
    Some(path.to_string())
}

/// A safe file name for a download: from Content-Disposition, else the last path segment.
pub fn download_name(content_disposition: Option<&str>, path: &str) -> String {
    let from_header = content_disposition.and_then(|value| {
        let star = value
            .split(';')
            .map(str::trim)
            .find_map(|part| part.strip_prefix("filename*="))
            .and_then(|v| {
                let encoded = v.trim_matches('"').split("''").nth(1)?;
                percent_encoding::percent_decode_str(encoded)
                    .decode_utf8()
                    .ok()
                    .map(|s| s.into_owned())
            });
        star.or_else(|| {
            value
                .split(';')
                .map(str::trim)
                .find_map(|part| part.strip_prefix("filename="))
                .map(|v| v.trim_matches('"').to_string())
        })
    });
    let fallback = || {
        let route = path.split(['?', '#']).next().unwrap_or("");
        let last = route.rsplit('/').next().unwrap_or("");
        percent_encoding::percent_decode_str(last)
            .decode_utf8_lossy()
            .into_owned()
    };
    let name: String = from_header
        .unwrap_or_else(fallback)
        .chars()
        .map(|c| {
            if c.is_control() || "/\\:*?\"<>|".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let name = name.trim().trim_start_matches('.').to_string();
    if name.is_empty() {
        "download".into()
    } else {
        name.chars().take(150).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_addresses() {
        assert_eq!(
            normalize_address("tickets.example.com").unwrap().as_str(),
            "https://tickets.example.com/"
        );
        assert_eq!(
            normalize_address(" https://tenzi-app.chiba.llc/acme ")
                .unwrap()
                .as_str(),
            "https://tenzi-app.chiba.llc/acme/"
        );
        assert_eq!(
            normalize_address("https://tickets.example.com/x/?a=1#b")
                .unwrap()
                .as_str(),
            "https://tickets.example.com/x/"
        );
        assert_eq!(
            normalize_address("http://localhost:3140").unwrap().as_str(),
            "http://localhost:3140/"
        );
        assert_eq!(
            normalize_address("http://192.168.1.20").unwrap().as_str(),
            "http://192.168.1.20/"
        );
        assert!(normalize_address("http://tickets.example.com").is_err());
        assert!(normalize_address("ftp://tickets.example.com").is_err());
        assert!(normalize_address("https://jane:secret@tickets.example.com").is_err());
        assert!(normalize_address("").is_err());
    }

    #[test]
    fn finds_metadata_under_a_path() {
        let base = Url::parse("https://tenzi-app.chiba.llc/acme/").unwrap();
        let urls: Vec<String> = metadata_candidates(&base)
            .iter()
            .map(|u| u.to_string())
            .collect();
        assert_eq!(
            urls,
            [
                "https://tenzi-app.chiba.llc/acme/.well-known/oauth-authorization-server",
                "https://tenzi-app.chiba.llc/.well-known/oauth-authorization-server/acme",
                "https://tenzi-app.chiba.llc/.well-known/oauth-authorization-server",
            ]
        );
        let root = Url::parse("https://tickets.example.com/").unwrap();
        assert_eq!(metadata_candidates(&root).len(), 1);
    }

    #[test]
    fn checks_origins() {
        let base = Url::parse("https://tickets.example.com/").unwrap();
        assert!(same_origin(
            &base,
            "https://tickets.example.com/oauth/token"
        ));
        assert!(!same_origin(&base, "https://evil.example.com/oauth/token"));
        assert!(!same_origin(
            &base,
            "http://tickets.example.com/oauth/token"
        ));
    }

    #[test]
    fn pkce_matches_rfc_7636() {
        // RFC 7636 appendix B.
        assert_eq!(
            pkce_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
        let (verifier, challenge) = pkce_pair();
        assert_eq!(verifier.len(), 43);
        assert_eq!(challenge, pkce_challenge(&verifier));
    }

    #[test]
    fn builds_the_authorize_url() {
        let url =
            authorize_url("https://tickets.example.com/oauth/authorize", "abc", "xyz").unwrap();
        let pairs: Vec<(String, String)> = url
            .query_pairs()
            .map(|(k, v)| (k.into(), v.into()))
            .collect();
        assert!(pairs.contains(&("client_id".into(), CLIENT_ID.into())));
        assert!(pairs.contains(&("redirect_uri".into(), REDIRECT_URI.into())));
        assert!(pairs.contains(&("code_challenge_method".into(), "S256".into())));
        assert!(pairs.contains(&("state".into(), "xyz".into())));
    }

    #[test]
    fn reads_the_redirect() {
        assert_eq!(
            parse_callback(
                "llc.chiba.tenzi://oauth?code=c1&state=s1&iss=https%3A%2F%2Ftickets.example.com"
            ),
            Some(Callback::Code {
                code: "c1".into(),
                state: "s1".into(),
                issuer: Some("https://tickets.example.com".into())
            })
        );
        assert_eq!(
            parse_callback("llc.chiba.tenzi://oauth?error=access_denied&state=s1"),
            Some(Callback::Denied {
                state: Some("s1".into()),
                message: "Sign-in was cancelled in the browser.".into()
            })
        );
        assert_eq!(parse_callback("llc.chiba.tenzi://oauth?code=c1"), None);
        assert_eq!(
            parse_callback("llc.chiba.tenzi://other?code=c1&state=s"),
            None
        );
        assert_eq!(parse_callback("https://oauth/?code=c1&state=s"), None);
    }

    #[test]
    fn compares_issuers() {
        assert!(issuer_matches(
            "https://tickets.example.com",
            Some("https://tickets.example.com/")
        ));
        assert!(issuer_matches("https://tickets.example.com", None));
        assert!(!issuer_matches(
            "https://tickets.example.com",
            Some("https://evil.example.com")
        ));
    }

    #[test]
    fn compares_versions() {
        assert!(is_newer("2.0.0", "2.1.0"));
        assert!(is_newer("2.0.0", "v2.0.1"));
        assert!(!is_newer("2.1.0", "2.0.9"));
        assert!(!is_newer("2.1.0", "nonsense"));
    }

    #[test]
    fn only_proxies_server_files() {
        assert_eq!(
            server_file_path("/files/12/report.pdf").as_deref(),
            Some("files/12/report.pdf")
        );
        assert_eq!(
            server_file_path("//files/12/a.png?download=1").as_deref(),
            Some("files/12/a.png?download=1")
        );
        assert_eq!(
            server_file_path("/avatars/abc.webp").as_deref(),
            Some("avatars/abc.webp")
        );
        assert_eq!(server_file_path("/api/me"), None);
        assert_eq!(server_file_path("/files/../api/me"), None);
        assert_eq!(server_file_path("/files/https://evil.example.com/"), None);
    }

    #[test]
    fn names_downloads_safely() {
        assert_eq!(
            download_name(Some("attachment; filename=\"report.pdf\""), "files/1/x"),
            "report.pdf"
        );
        assert_eq!(
            download_name(
                Some("attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf"),
                "files/1/x"
            ),
            "résumé.pdf"
        );
        assert_eq!(
            download_name(None, "files/1/My%20notes.txt?download=1"),
            "My notes.txt"
        );
        assert_eq!(
            download_name(
                Some("attachment; filename=\"../../etc/passwd\""),
                "files/1/x"
            ),
            "_.._etc_passwd"
        );
        assert_eq!(download_name(None, "files/1/"), "download");
    }
}
