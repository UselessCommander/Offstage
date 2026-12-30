//! Startsiden: seneste filer og skabeloner. Alt ligger i appens egen mappe.

use crate::deck::{self, Assets, Deck};
use crate::{html, new_id, AppState, Open, Opened};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};

const KEEP: usize = 40;

#[derive(Clone, Serialize, Deserialize)]
pub struct Recent {
    id: String,
    path: PathBuf,
    opened: u64,
    #[serde(default)]
    favorite: bool,
    /// Første slides fingeraftryk. Forhåndsvisningen laves kun om, når det ændrer sig.
    #[serde(default)]
    mark: u64,
}

macro_rules! font {
    ($name:literal) => {
        (concat!("fonts/", $name, ".woff2"), include_bytes!(concat!("../templates/fonts/", $name, ".woff2")) as &[u8])
    };
}

struct Builtin {
    id: &'static str,
    html: &'static str,
    fonts: &'static [(&'static str, &'static [u8])],
}

const BUILTIN: &[Builtin] = &[
    Builtin {
        id: "scenen",
        html: include_str!("../templates/scenen.html"),
        fonts: &[font!("schibsted-grotesk-400"), font!("schibsted-grotesk-700")],
    },
    Builtin {
        id: "avis",
        html: include_str!("../templates/avis.html"),
        fonts: &[font!("newsreader-400"), font!("newsreader-600")],
    },
    Builtin {
        id: "blok",
        html: include_str!("../templates/blok.html"),
        fonts: &[font!("familjen-grotesk-400"), font!("familjen-grotesk-700")],
    },
    Builtin {
        id: "rolig",
        html: include_str!("../templates/rolig.html"),
        fonts: &[font!("albert-sans-400"), font!("albert-sans-600")],
    },
];

impl Builtin {
    fn open(&self, new_id: impl FnMut() -> String) -> (Deck, Assets) {
        let deck = html::import(self.html, self.id, html::Split::Auto, new_id);
        let source = deck.sources.keys().next().cloned().unwrap_or_default();
        let assets = self.fonts.iter().map(|(name, bytes)| (format!("{source}/{}{name}", html::BASE), Arc::new(bytes.to_vec())));
        (deck, assets.collect())
    }

    /// Faste id'er, så adresserne i forhåndsvisningen altid er de samme.
    fn preview(&self) -> (Deck, Assets) {
        let mut n = 0;
        self.open(|| {
            n += 1;
            format!("p{n}")
        })
    }
}

fn folder(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let folder = app.path().app_data_dir().map_err(|e| e.to_string())?.join(name);
    std::fs::create_dir_all(&folder).map_err(|e| format!("Kunne ikke oprette mappen: {e}"))?;
    Ok(folder)
}

fn file(app: &AppHandle, kind: &str, id: &str) -> Option<PathBuf> {
    let name = match kind {
        "recent" => "seneste",
        "template" => "skabeloner",
        _ => return None,
    };
    deck::valid_id(id).then(|| folder(app, name).ok().map(|f| f.join(format!("{id}.deck"))))?
}

/// Finder et slide eller en fil til forhåndsvisning: "<slags>/<id>/<source>/<sti>".
pub enum Preview {
    Slide(Box<(Deck, String)>),
    Asset(Vec<u8>),
}

pub fn preview(app: &AppHandle, key: &str, slide: Option<&str>) -> Option<Preview> {
    let mut parts = key.splitn(3, '/');
    let (kind, id, rest) = (parts.next()?, parts.next()?, parts.next()?);
    if kind == "builtin" {
        let (deck, assets) = BUILTIN.iter().find(|b| b.id == id)?.preview();
        return match slide {
            Some(slide) => Some(Preview::Slide(Box::new((deck, slide.to_string())))),
            None => assets.get(rest).map(|bytes| Preview::Asset(bytes.to_vec())),
        };
    }
    if kind == "history" {
        return crate::history::preview(app, id, rest, slide);
    }
    let path = file(app, kind, id)?;
    match slide {
        Some(slide) => Some(Preview::Slide(Box::new((deck::read_slide(&path, slide)?, slide.to_string())))),
        None => deck::read_asset(&path, rest).map(Preview::Asset),
    }
}

// ---------- Seneste ----------

/// Listen læses og skrives fra flere tråde, når der gemmes af sig selv.
static LIST: Mutex<()> = Mutex::new(());

fn list_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(folder(app, "seneste")?.join("liste.json"))
}

fn read_list(app: &AppHandle) -> Vec<Recent> {
    list_path(app).ok().and_then(|p| std::fs::read(p).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn write_list(app: &AppHandle, list: &[Recent]) -> Result<(), String> {
    let path = list_path(app)?;
    let temporary = path.with_extension("tmp");
    let bytes = serde_json::to_vec_pretty(list).map_err(|e| e.to_string())?;
    std::fs::write(&temporary, bytes).and_then(|_| std::fs::rename(&temporary, path)).map_err(|e| e.to_string())
}

/// Det første slide og kun det, der skal til for at vise det.
fn first_slide(deck: &Deck, assets: &Assets) -> Option<(Deck, Assets)> {
    let slide = deck.slides.first()?.clone();
    let source = deck.sources.get(&slide.source)?.clone();
    let prefix = format!("{}/", slide.source);
    let needed = |key: &str| {
        let kind = html::extension(key);
        let name = key.rsplit('/').next().unwrap_or(key);
        let always = ["css", "woff", "woff2", "ttf", "otf"].contains(&kind.as_str());
        let heavy = ["mp4", "webm", "mov", "m4v", "mp3", "wav", "ogg", "m4a", "js", "mjs"].contains(&kind.as_str());
        always || (!heavy && (slide.html.contains(name) || source.head.contains(name)))
    };
    let assets = assets.iter().filter(|(k, _)| k.starts_with(&prefix) && needed(k)).map(|(k, b)| (k.clone(), b.clone())).collect();
    let deck = Deck { sources: BTreeMap::from([(slide.source.clone(), source)]), slides: vec![slide], ..deck.clone() };
    Some((deck, assets))
}

fn mark(deck: &Deck) -> u64 {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let mut hasher = DefaultHasher::new();
    if let Some(slide) = deck.slides.first() {
        (&slide.id, &slide.html, &slide.before, slide.width, slide.scroll).hash(&mut hasher);
        deck.sources.get(&slide.source).map(|s| (&s.head, &s.body_attrs)).hash(&mut hasher);
    }
    hasher.finish()
}

/// Husker en fil, der lige er åbnet eller gemt. Fejl her må aldrig stoppe selve gemningen.
pub fn remember(app: &AppHandle, path: &Path, deck: &Deck, assets: &Assets) {
    let _busy = LIST.lock().unwrap();
    let mut list = read_list(app);
    let old = list.iter().position(|r| r.path == path).map(|i| list.remove(i));
    let mut entry = old.unwrap_or_else(|| Recent { id: new_id(), path: path.into(), opened: 0, favorite: false, mark: 0 });
    entry.opened = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64;
    let next = mark(deck);
    if entry.mark != next {
        if let (Some(file), Some((deck, assets))) = (file(app, "recent", &entry.id), first_slide(deck, assets)) {
            if deck::save(&file, &deck, &assets, &[]).is_ok() {
                entry.mark = next;
            }
        }
    }
    list.insert(0, entry);
    let mut others = 0;
    let (keep, drop): (Vec<_>, Vec<_>) = list.into_iter().partition(|r| {
        others += usize::from(!r.favorite);
        r.favorite || others <= KEEP
    });
    for gone in drop {
        file(app, "recent", &gone.id).map(std::fs::remove_file);
    }
    let _ = write_list(app, &keep);
}

#[derive(Serialize)]
pub struct Card {
    id: String,
    kind: &'static str,
    title: String,
    /// Første slide til forhåndsvisningen.
    slide: Option<(String, String, Option<u32>)>,
    version: u64,
}

#[derive(Serialize)]
pub struct RecentCard {
    #[serde(flatten)]
    card: Card,
    path: String,
    folder: String,
    opened: u64,
    favorite: bool,
    exists: bool,
}

#[derive(Serialize)]
pub struct StartPage {
    templates: Vec<Card>,
    recent: Vec<RecentCard>,
}

fn card(id: String, kind: &'static str, title: String, deck: Option<Deck>, version: u64) -> Card {
    let slide = deck.and_then(|d| d.slides.first().map(|s| (s.source.clone(), s.id.clone(), s.width)));
    Card { id, kind, title, slide, version }
}

fn short_folder(app: &AppHandle, path: &Path) -> String {
    let folder = path.parent().unwrap_or(path);
    match app.path().home_dir().ok().and_then(|home| folder.strip_prefix(home).ok().map(Path::to_path_buf)) {
        Some(rest) if rest.as_os_str().is_empty() => "Hjemmemappe".into(),
        Some(rest) => rest.to_string_lossy().into_owned(),
        None => folder.to_string_lossy().into_owned(),
    }
}

fn own_templates(app: &AppHandle) -> Vec<(u128, Card)> {
    let Some(entries) = folder(app, "skabeloner").ok().and_then(|f| std::fs::read_dir(f).ok()) else { return Vec::new() };
    let mut own: Vec<_> = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            let id = path.file_name()?.to_str()?.strip_suffix(".deck")?.to_string();
            let changed = entry.metadata().ok()?.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis();
            let deck = deck::read_manifest(&path)?;
            Some((changed, card(id, "template", deck.title.clone(), Some(deck), changed as u64)))
        })
        .collect();
    own.sort_by_key(|(changed, _)| std::cmp::Reverse(*changed));
    own
}

#[tauri::command(async)]
pub fn start_page(app: AppHandle) -> StartPage {
    let mut templates: Vec<_> = own_templates(&app).into_iter().map(|(_, card)| card).collect();
    templates.extend(BUILTIN.iter().map(|b| {
        let deck = b.preview().0;
        card(b.id.into(), "builtin", deck.title.clone(), Some(deck), 0)
    }));
    let recent = {
        let _busy = LIST.lock().unwrap();
        read_list(&app)
    };
    let recent = recent
        .into_iter()
        .map(|r| {
            let preview = file(&app, "recent", &r.id).and_then(|p| deck::read_manifest(&p));
            RecentCard {
                exists: r.path.exists(),
                folder: short_folder(&app, &r.path),
                path: r.path.to_string_lossy().into_owned(),
                opened: r.opened,
                favorite: r.favorite,
                card: card(r.id, "recent", r.path.file_stem().unwrap_or_default().to_string_lossy().into_owned(), preview, r.mark),
            }
        })
        .collect();
    StartPage { templates, recent }
}

#[tauri::command(async)]
pub fn recent_favorite(app: AppHandle, id: String, on: bool) -> Result<(), String> {
    let _busy = LIST.lock().unwrap();
    let mut list = read_list(&app);
    list.iter_mut().filter(|r| r.id == id).for_each(|r| r.favorite = on);
    write_list(&app, &list)
}

/// Fjerner den kun fra listen. Selve filen bliver liggende.
#[tauri::command(async)]
pub fn recent_remove(app: AppHandle, id: String) -> Result<(), String> {
    let _busy = LIST.lock().unwrap();
    let mut list = read_list(&app);
    list.retain(|r| r.id != id);
    file(&app, "recent", &id).map(std::fs::remove_file);
    write_list(&app, &list)
}

// ---------- Skabeloner ----------

/// Gemmer den åbne præsentation. En skabelon med samme navn bliver erstattet.
#[tauri::command(async)]
pub fn template_save(app: AppHandle, state: State<AppState>, title: String) -> Result<(), String> {
    let title = title.trim().to_string();
    if title.is_empty() {
        return Err("Giv skabelonen et navn.".into());
    }
    let (mut deck, assets) = {
        let open = state.open.lock().unwrap();
        (open.deck.clone(), open.assets.clone())
    };
    let same = own_templates(&app).into_iter().find(|(_, t)| t.title.to_lowercase() == title.to_lowercase());
    let id = same.map_or_else(new_id, |(_, t)| t.id);
    deck.title = title;
    deck.slides.iter_mut().for_each(|s| s.comments.clear());
    let path = file(&app, "template", &id).ok_or("Kunne ikke gemme skabelonen.")?;
    deck::save(&path, &deck, &assets, &[])
}

#[tauri::command(async)]
pub fn template_delete(app: AppHandle, id: String) -> Result<(), String> {
    let path = file(&app, "template", &id).ok_or("Skabelonen findes ikke.")?;
    std::fs::remove_file(path).map_err(|e| format!("Kunne ikke slette skabelonen: {e}"))
}

#[tauri::command(async)]
pub fn template_use(app: AppHandle, state: State<AppState>, kind: String, id: String) -> Result<Opened, String> {
    let (mut deck, assets) = if kind == "builtin" {
        BUILTIN.iter().find(|b| b.id == id).ok_or("Skabelonen findes ikke.")?.open(new_id)
    } else {
        let path = file(&app, "template", &id).ok_or("Skabelonen findes ikke.")?;
        let (deck, assets, _) = deck::open(&path)?;
        (deck, assets)
    };
    deck.title = "Uden titel".into();
    *state.open.lock().unwrap() = Open { deck: deck.clone(), assets, ..Open::default() };
    let _ = std::fs::remove_file(crate::recovery_path(&app)?);
    Ok(Opened { deck, path: None })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtin_templates_are_complete() {
        for template in BUILTIN {
            let (deck, assets) = template.preview();
            assert!(deck.slides.len() >= 5, "{}", template.id);
            let head = &deck.sources["p1"].head;
            for (name, bytes) in template.fonts {
                assert!(head.contains(name) && bytes.starts_with(b"wOF2"), "{} {name}", template.id);
                assert!(assets.contains_key(&format!("p1/{}{name}", html::BASE)));
            }
            assert_eq!(head.matches("url(").count(), template.fonts.len());
            assert!(deck.sources["p1"].scripts.is_empty());
        }
    }

    #[test]
    fn preview_of_a_file_has_only_what_it_needs() {
        let (mut deck, mut assets) = BUILTIN[0].preview();
        deck.slides[0].html.push_str("<img src=\"a.png\">");
        for name in ["a.png", "b.png", "film.mp4"] {
            assets.insert(format!("p1/{}{name}", html::BASE), Arc::new(vec![1]));
        }
        let (small, kept) = first_slide(&deck, &assets).unwrap();
        assert_eq!(small.slides.len(), 1);
        assert!(kept.keys().any(|k| k.ends_with("a.png")) && !kept.keys().any(|k| k.ends_with("b.png") || k.ends_with("mp4")));
        assert_ne!(mark(&deck), mark(&BUILTIN[0].preview().0));
    }
}
