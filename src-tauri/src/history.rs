//! Tidligere udgaver af præsentationer. Billeder og skrifttyper ligger kun ét sted, uanset hvor mange udgaver der bruger dem.

use crate::deck::{self, Assets, Deck};
use crate::library::Preview;
use crate::AppState;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};

const MINUTE: u64 = 60_000;
const DAY: u64 = 24 * 60 * MINUTE;
const BETWEEN: u64 = 10 * MINUTE;
const KEEP_DAYS: u64 = 30;
/// Store videoer bliver ikke gemt igen. Går man tilbage, bruges den, der ligger i præsentationen.
const LARGEST: usize = 40 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
struct Version {
    deck: Deck,
    assets: BTreeMap<String, String>,
}

/// Der må kun ryddes op og skrives ét sted ad gangen.
static BUSY: Mutex<()> = Mutex::new(());

fn root(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_data_dir().ok()?.join("historik"))
}

fn hex(bytes: &[u8]) -> String {
    data_encoding::HEXLOWER.encode(bytes)
}

/// En fil kendes på sin placering, og en præsentation uden fil på sin første kilde.
fn key(path: Option<&Path>, deck: &Deck) -> String {
    let name = path.map_or_else(|| format!("uden fil {}", deck.sources.keys().next().map_or("", String::as_str)), |p| p.to_string_lossy().into_owned());
    hex(&Sha256::digest(name.as_bytes())[..12])
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

fn times(folder: &Path) -> Vec<u64> {
    let entries = std::fs::read_dir(folder).into_iter().flatten().flatten();
    let mut times: Vec<u64> = entries.filter_map(|e| e.file_name().to_str()?.strip_suffix(".json")?.parse().ok()).collect();
    times.sort_unstable();
    times
}

fn read(folder: &Path, at: u64) -> Option<Version> {
    let version: Version = serde_json::from_slice(&std::fs::read(folder.join(format!("{at}.json"))).ok()?).ok()?;
    deck::validate(&version.deck).ok().map(|_| version)
}

fn write(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let temporary = path.with_extension("tmp");
    std::fs::write(&temporary, bytes)?;
    std::fs::rename(temporary, path)
}

/// Alt fra det sidste døgn, og derefter den sidste fra hver dag i en måned.
fn old(times: &[u64], now: u64) -> Vec<u64> {
    let mut days = HashSet::new();
    times
        .iter()
        .rev()
        .filter(|at| {
            let age = now.saturating_sub(**at);
            age > DAY && (age > KEEP_DAYS * DAY || !days.insert(*at / DAY))
        })
        .copied()
        .collect()
}

fn store(root: &Path, key: &str, deck: &Deck, assets: &Assets, at: u64, force: bool) -> Option<()> {
    let (folder, files) = (root.join(key), root.join("filer"));
    std::fs::create_dir_all(&folder).ok()?;
    std::fs::create_dir_all(&files).ok()?;
    let known = times(&folder);
    if let Some(last) = known.last() {
        if !force && at.saturating_sub(*last) < BETWEEN || read(&folder, *last).is_some_and(|v| v.deck == *deck) {
            return None;
        }
    }
    let mut kept = BTreeMap::new();
    for (name, bytes) in assets.iter().filter(|(_, b)| b.len() <= LARGEST) {
        let hash = hex(&Sha256::digest(bytes.as_slice()));
        let file = files.join(&hash);
        if !file.exists() {
            write(&file, bytes).ok()?;
        }
        kept.insert(name.clone(), hash);
    }
    let version = Version { deck: deck.clone(), assets: kept };
    write(&folder.join(format!("{at}.json")), &serde_json::to_vec(&version).ok()?).ok()?;
    let gone = old(&known, at);
    if !gone.is_empty() {
        for at in gone {
            let _ = std::fs::remove_file(folder.join(format!("{at}.json")));
        }
        clean(root, &files);
    }
    Some(())
}

/// Sletter filer, som ingen udgave bruger længere.
fn clean(root: &Path, files: &Path) {
    let mut used = HashSet::new();
    for folder in std::fs::read_dir(root).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir() && p != files) {
        for at in times(&folder) {
            match read(&folder, at) {
                Some(version) => used.extend(version.assets.into_values()),
                // Kan en udgave ikke læses, ved vi ikke, hvad den bruger. Så slettes intet.
                None => return,
            }
        }
    }
    for file in std::fs::read_dir(files).into_iter().flatten().flatten() {
        if file.file_name().to_str().is_some_and(|name| !used.contains(name)) {
            let _ = std::fs::remove_file(file.path());
        }
    }
}

/// Kaldes, når der gemmes. Fejl her må aldrig stoppe selve gemningen.
pub fn keep(app: &AppHandle, path: Option<&Path>, deck: &Deck, assets: &Assets, force: bool) {
    let _busy = BUSY.lock().unwrap();
    if let Some(root) = root(app).filter(|_| !deck.slides.is_empty()) {
        store(&root, &key(path, deck), deck, assets, now(), force);
    }
}

#[derive(Serialize)]
pub struct Entry {
    at: u64,
    /// "<nøgle>-<tid>", som bruges i adressen til forhåndsvisningen.
    id: String,
    slides: Vec<(String, String, Option<u32>)>,
}

#[tauri::command(async)]
pub fn history_list(app: AppHandle, state: State<AppState>, path: Option<PathBuf>) -> Vec<Entry> {
    let _busy = BUSY.lock().unwrap();
    let key = key(path.as_deref(), &state.open.lock().unwrap().deck);
    let Some(folder) = root(&app).map(|r| r.join(&key)) else { return Vec::new() };
    times(&folder)
        .into_iter()
        .rev()
        .filter_map(|at| {
            let slides = read(&folder, at)?.deck.slides.into_iter().map(|s| (s.source, s.id, s.width)).collect();
            Some(Entry { at, id: format!("{key}-{at}"), slides })
        })
        .collect()
}

fn find(app: &AppHandle, id: &str) -> Option<(PathBuf, Version)> {
    let (key, at) = id.rsplit_once('-').filter(|_| deck::valid_id(id))?;
    let root = root(app)?;
    let version = read(&root.join(key), at.parse().ok()?)?;
    Some((root.join("filer"), version))
}

/// Gemmer den nuværende udgave og giver den gamle tilbage. Frontend lægger den ind, så det kan fortrydes.
#[tauri::command(async)]
pub fn history_restore(app: AppHandle, state: State<AppState>, path: Option<PathBuf>, id: String) -> Result<Deck, String> {
    let (deck, assets) = {
        let open = state.open.lock().unwrap();
        (open.deck.clone(), open.assets.clone())
    };
    keep(&app, path.as_deref(), &deck, &assets, true);
    let _busy = BUSY.lock().unwrap();
    let (files, version) = find(&app, &id).ok_or("Udgaven findes ikke længere.")?;
    let mut open = state.open.lock().unwrap();
    for (name, hash) in &version.assets {
        if open.assets.contains_key(name) || !deck::valid_asset_path(name) || !deck::valid_id(hash) {
            continue;
        }
        if let Ok(bytes) = std::fs::read(files.join(hash)) {
            open.assets.insert(name.clone(), Arc::new(bytes));
        }
    }
    Ok(version.deck)
}

pub fn preview(app: &AppHandle, id: &str, rest: &str, slide: Option<&str>) -> Option<Preview> {
    let (files, version) = find(app, id)?;
    match slide {
        Some(slide) => Some(Preview::Slide(Box::new((version.deck, slide.to_string())))),
        None => version.assets.get(rest).filter(|h| deck::valid_id(h)).and_then(|h| std::fs::read(files.join(h)).ok()).map(Preview::Asset),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn deck(text: &str) -> Deck {
        crate::html::import(&format!("<section>{text}</section>"), "x", crate::html::Split::Auto, || "a1".into())
    }

    #[test]
    fn versions_share_files_and_old_ones_disappear() {
        let root = std::env::temp_dir().join(format!("offstage-historik-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let picture = |n: u8| Assets::from([("a1/r/x.png".to_string(), Arc::new(vec![n]))]);
        let start = 100 * DAY;
        let add = |text: &str, n, at, force| store(&root, "k", &deck(text), &picture(n), at, force).is_some();
        assert!(add("en", 1, start, false));
        assert!(!add("to", 1, start + MINUTE, false), "for tidligt");
        assert!(add("to", 1, start + MINUTE, true));
        assert!(!add("to", 1, start + 20 * MINUTE, true), "uændret");
        assert!(add("tre", 2, start + 20 * MINUTE, false));
        let files = || std::fs::read_dir(root.join("filer")).unwrap().count();
        assert_eq!((times(&root.join("k")).len(), files()), (3, 2));
        assert!(add("fire", 3, start + 40 * DAY, false));
        assert_eq!((times(&root.join("k")).len(), files()), (1, 1));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn one_version_a_day_is_kept_after_the_first_day() {
        let now = 100 * DAY;
        let day = 95 * DAY;
        assert_eq!(old(&[60 * DAY, day + 1, day + 2, day + 3, now - 5, now - 4], now), [day + 2, day + 1, 60 * DAY]);
    }
}
