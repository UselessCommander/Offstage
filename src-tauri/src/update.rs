//! Finder nye versioner på GitHub, henter installationsfilen og åbner guiden.
//! Adresse og kontrolsum kommer kun herfra og aldrig fra frontend.

use sha2::{Digest, Sha256};
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const REPO: &str = "UselessCommander/Offstage";
const LARGEST: u64 = 300 * 1024 * 1024;
const KIND: &str = if cfg!(windows) { ".exe" } else { ".pkg" };

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    body: Option<String>,
    assets: Vec<Asset>,
}

#[derive(Deserialize, Clone)]
struct Asset {
    name: String,
    size: u64,
    digest: Option<String>,
    browser_download_url: String,
}

#[derive(Clone)]
struct Found {
    version: String,
    asset: Asset,
}

#[derive(Serialize)]
pub struct Update {
    version: String,
    notes: String,
    megabytes: u64,
}

static FOUND: Mutex<Option<Found>> = Mutex::new(None);

/// Kun til test: en lokal server i stedet for GitHub. Findes ikke i den udgivne app.
fn test_server() -> Option<String> {
    if cfg!(debug_assertions) { std::env::var("OFFSTAGE_UPDATES").ok() } else { None }
}

static AGENT: LazyLock<ureq::Agent> = LazyLock::new(|| {
    ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_recv_response(Some(Duration::from_secs(20)))
        .timeout_global(Some(Duration::from_secs(900)))
        .https_only(test_server().is_none())
        .user_agent(concat!("Offstage/", env!("CARGO_PKG_VERSION")))
        .tls_config(ureq::tls::TlsConfig::builder().root_certs(ureq::tls::RootCerts::PlatformVerifier).build())
        .build()
        .into()
});

fn parts(version: &str) -> Option<[u32; 3]> {
    let mut numbers = version.trim().trim_start_matches('v').splitn(3, '.').map(|n| n.parse().ok());
    Some([numbers.next()??, numbers.next()??, numbers.next()??])
}

fn newer(candidate: &str, current: &str) -> bool {
    matches!((parts(candidate), parts(current)), (Some(a), Some(b)) if a > b)
}

fn choose(release: &Release, current: &str, from: &str) -> Option<Found> {
    let asset = release.assets.iter().find(|a| a.name.ends_with(KIND))?;
    let checked = asset.digest.as_deref().is_some_and(|d| d.strip_prefix("sha256:").is_some_and(|h| h.len() == 64));
    let fits = newer(&release.tag_name, current) && checked && asset.size <= LARGEST && asset.browser_download_url.starts_with(from);
    fits.then(|| Found { version: release.tag_name.trim_start_matches('v').to_string(), asset: asset.clone() })
}

#[tauri::command(async)]
pub fn update_check() -> Result<Option<Update>, String> {
    let (api, from) = match test_server() {
        Some(server) => (format!("{server}/latest"), server),
        None => (format!("https://api.github.com/repos/{REPO}/releases/latest"), format!("https://github.com/{REPO}/releases/download/")),
    };
    let mut response = match AGENT.get(&api).header("Accept", "application/vnd.github+json").call() {
        Ok(response) => response,
        // Der er ikke udgivet noget endnu.
        Err(ureq::Error::StatusCode(404)) => return Ok(None),
        Err(ureq::Error::StatusCode(403 | 429)) => return Err("GitHub har fået for mange spørgsmål fra dit netværk. Prøv igen om en time.".into()),
        Err(_) => return Err("Offstage kunne ikke få kontakt til GitHub. Tjek internettet, og prøv igen.".into()),
    };
    let body = response.body_mut().with_config().limit(2 * 1024 * 1024).read_to_vec().map_err(|e| e.to_string())?;
    let release: Release = serde_json::from_slice(&body).map_err(|_| "Svaret fra GitHub kunne ikke læses.")?;
    let found = choose(&release, env!("CARGO_PKG_VERSION"), &from);
    let update = found.as_ref().map(|f| Update {
        version: f.version.clone(),
        notes: release.body.unwrap_or_default(),
        megabytes: f.asset.size.div_ceil(1024 * 1024),
    });
    *FOUND.lock().unwrap() = found;
    Ok(update)
}

fn download(app: &AppHandle, found: &Found) -> Result<PathBuf, String> {
    let folder = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("opdatering");
    // Gamle filer herfra skal ikke hobe sig op.
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let partial = folder.join("henter");
    let mut file = std::fs::File::create(&partial).map_err(|e| format!("Der kunne ikke gemmes på disken: {e}"))?;
    let mut response = AGENT.get(&found.asset.browser_download_url).call().map_err(|_| "Opdateringen kunne ikke hentes. Prøv igen.")?;
    let mut reader = response.body_mut().with_config().limit(found.asset.size + 1).reader();
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 16];
    let (mut done, mut told) = (0u64, 0u64);
    loop {
        let n = reader.read(&mut buffer).map_err(|_| "Forbindelsen blev afbrudt. Prøv igen.")?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
        file.write_all(&buffer[..n]).map_err(|e| format!("Der kunne ikke gemmes på disken: {e}"))?;
        done += n as u64;
        let percent = done * 100 / found.asset.size.max(1);
        if percent != told {
            told = percent;
            let _ = app.emit_to("main", "update-progress", percent);
        }
    }
    drop(file);
    let sum = data_encoding::HEXLOWER.encode(&hasher.finalize());
    if found.asset.digest.as_deref() != Some(&format!("sha256:{sum}")) {
        let _ = std::fs::remove_file(&partial);
        return Err("Filen blev ikke hentet rigtigt og er slettet. Prøv igen.".into());
    }
    let path = folder.join(format!("Offstage {}{KIND}", found.version));
    std::fs::rename(&partial, &path).map_err(|e| e.to_string())?;
    Ok(path)
}

/// Henter, åbner guiden og lukker Offstage, så filerne kan skiftes ud.
#[tauri::command(async)]
pub fn update_install(app: AppHandle) -> Result<(), String> {
    let found = FOUND.lock().unwrap().clone().ok_or("Der er ingen opdatering lige nu.")?;
    let path = download(&app, &found)?;
    #[cfg(windows)]
    let mut command = {
        // Viser fremgangen uden spørgsmål og åbner Offstage igen bagefter.
        let mut command = std::process::Command::new(&path);
        command.args(["/P", "/R", "/UPDATE"]);
        command
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = std::process::Command::new("/usr/bin/open");
        command.arg(&path);
        command
    };
    #[cfg(not(any(windows, target_os = "macos")))]
    let mut command = {
        let mut command = std::process::Command::new("true");
        command.arg(&path);
        command
    };
    command.spawn().map_err(|e| format!("Installationsguiden kunne ikke åbnes: {e}"))?;
    std::thread::sleep(Duration::from_millis(600));
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_newer_and_checked_files_from_the_right_place() {
        assert!(newer("v1.10.0", "1.9.3") && newer("2.0.0", "1.99.99"));
        assert!(!newer("v1.1.0", "1.1.0") && !newer("1.0.9", "1.1.0") && !newer("v1.2", "1.1.0") && !newer("v1.2.0-test", "1.1.0"));
        let from = "https://github.com/UselessCommander/Offstage/releases/download/";
        let release = |url: &str, digest: Option<String>| Release {
            tag_name: "v1.2.0".into(),
            body: None,
            assets: vec![Asset { name: format!("Offstage.1.2.0{KIND}"), size: 10, digest, browser_download_url: url.into() }],
        };
        let sum = Some(format!("sha256:{}", "a".repeat(64)));
        let good = format!("{from}v1.2.0/x");
        assert_eq!(choose(&release(&good, sum.clone()), "1.1.0", from).unwrap().version, "1.2.0");
        assert!(choose(&release(&good, None), "1.1.0", from).is_none());
        assert!(choose(&release("https://example.com/x", sum.clone()), "1.1.0", from).is_none());
        assert!(choose(&release(&good, sum), "1.2.0", from).is_none());
    }
}
