//! Snippets: kode, der kan bruges igen på tværs af præsentationer. Én fil for hver i appens egen mappe.

use crate::deck::{self, Code};
use crate::new_id;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const LARGEST: u64 = 20 * 1024 * 1024;
const MOST: usize = 500;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Snippet {
    #[serde(default)]
    pub id: String,
    pub name: String,
    /// "element" er et færdigt kodeelement, og "effect" lægges på noget, der er på slidet.
    pub kind: String,
    pub code: Code,
    #[serde(default)]
    pub width: u32,
    #[serde(default)]
    pub height: u32,
    #[serde(default)]
    pub at: u64,
}

#[derive(Serialize, Deserialize)]
struct Bundle {
    offstage: String,
    version: u32,
    snippets: Vec<Snippet>,
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app.path().app_data_dir().map_err(|e| e.to_string())?.join("snippets");
    std::fs::create_dir_all(&folder).map_err(|e| format!("Kunne ikke oprette mappen: {e}"))?;
    Ok(folder)
}

/// Navn og mål bliver holdt inden for det, der kan vises.
fn tidy(mut snippet: Snippet) -> Option<Snippet> {
    snippet.name = snippet.name.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect();
    snippet.width = snippet.width.clamp(20, 4000);
    snippet.height = snippet.height.clamp(20, 4000);
    if !["", "show", "next", "click", "hover"].contains(&snippet.code.start.as_str()) {
        snippet.code.start.clear();
    }
    (!snippet.name.is_empty() && ["element", "effect"].contains(&snippet.kind.as_str())).then_some(snippet)
}

fn read_all(folder: &Path) -> Vec<Snippet> {
    let files = std::fs::read_dir(folder).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e == "json"));
    let mut found: Vec<Snippet> = files.filter_map(|p| serde_json::from_slice::<Snippet>(&std::fs::read(p).ok()?).ok()).filter(|s| deck::valid_id(&s.id)).collect();
    found.sort_by(|a, b| b.at.cmp(&a.at).then_with(|| a.name.cmp(&b.name)));
    found
}

fn write(folder: &Path, snippet: &Snippet) -> Result<(), String> {
    let path = folder.join(format!("{}.json", snippet.id));
    let temporary = path.with_extension("tmp");
    std::fs::write(&temporary, serde_json::to_vec_pretty(snippet).map_err(|e| e.to_string())?)
        .and_then(|_| std::fs::rename(&temporary, &path))
        .map_err(|e| format!("Snippet'en kunne ikke gemmes: {e}"))
}

fn parse(bytes: &[u8]) -> Result<Vec<Snippet>, String> {
    let bundle: Bundle = serde_json::from_slice(bytes).map_err(|_| "Det er ikke en fil med snippets fra Offstage.")?;
    if bundle.offstage != "snippets" {
        return Err("Det er ikke en fil med snippets fra Offstage.".into());
    }
    if bundle.version > 1 {
        return Err("Filen er lavet med en nyere version af Offstage.".into());
    }
    let found: Vec<Snippet> = bundle.snippets.into_iter().take(MOST).filter_map(tidy).collect();
    if found.is_empty() { Err("Der er ingen snippets i filen.".into()) } else { Ok(found) }
}

#[tauri::command(async)]
pub fn snippet_list(app: AppHandle) -> Result<Vec<Snippet>, String> {
    Ok(read_all(&folder(&app)?))
}

/// Gemmer nye snippets og giver hele listen tilbage.
#[tauri::command(async)]
pub fn snippet_save(app: AppHandle, snippets: Vec<Snippet>) -> Result<Vec<Snippet>, String> {
    let folder = folder(&app)?;
    let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as u64;
    for snippet in snippets.into_iter().take(MOST) {
        let snippet = tidy(snippet).ok_or("Giv snippet'en et navn.")?;
        write(&folder, &Snippet { id: new_id(), at, ..snippet })?;
    }
    Ok(read_all(&folder))
}

#[tauri::command(async)]
pub fn snippet_delete(app: AppHandle, id: String) -> Result<Vec<Snippet>, String> {
    let folder = folder(&app)?;
    if deck::valid_id(&id) {
        std::fs::remove_file(folder.join(format!("{id}.json"))).map_err(|e| format!("Kunne ikke slette: {e}"))?;
    }
    Ok(read_all(&folder))
}

#[tauri::command(async)]
pub fn snippet_export(path: PathBuf, snippets: Vec<Snippet>) -> Result<(), String> {
    if !path.extension().is_some_and(|e| e.eq_ignore_ascii_case("snippets")) {
        return Err("Filen skal ende på .snippets.".into());
    }
    let snippets = snippets.into_iter().map(|s| Snippet { id: String::new(), at: 0, ..s }).collect();
    let bytes = serde_json::to_vec_pretty(&Bundle { offstage: "snippets".into(), version: 1, snippets }).map_err(|e| e.to_string())?;
    std::fs::write(path, bytes).map_err(|e| format!("Kunne ikke gemme filen: {e}"))
}

/// Læser kun filen. Den bliver først gemt, når brugeren har sagt ja til koden.
#[tauri::command(async)]
pub fn snippet_read(path: PathBuf) -> Result<Vec<Snippet>, String> {
    let size = std::fs::metadata(&path).map_err(|e| format!("Kunne ikke læse filen: {e}"))?.len();
    if size > LARGEST {
        return Err("Filen er for stor.".into());
    }
    parse(&std::fs::read(path).map_err(|e| format!("Kunne ikke læse filen: {e}"))?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(name: &str, kind: &str) -> Snippet {
        Snippet { id: "x1".into(), name: name.into(), kind: kind.into(), code: Code { css: "a{}".into(), start: "hover".into(), ..Code::default() }, width: 400, height: 200, at: 7 }
    }

    #[test]
    fn a_file_can_be_shared() {
        let path = std::env::temp_dir().join(format!("offstage-{}.snippets", std::process::id()));
        snippet_export(path.clone(), vec![sample("Tæller", "element"), sample("Zoom", "effect")]).unwrap();
        let found = snippet_read(path.clone()).unwrap();
        assert_eq!(found.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["Tæller", "Zoom"]);
        assert!(found[0].id.is_empty() && found[1].code.start == "hover");
        std::fs::remove_file(path).unwrap();
        assert!(snippet_export("/tmp/x.sh".into(), vec![]).is_err());
    }

    #[test]
    fn strange_files_are_refused() {
        assert!(parse(b"{}").is_err() && parse(b"hej").is_err());
        assert!(parse(br#"{"offstage":"snippets","version":2,"snippets":[]}"#).is_err());
        let odd = br#"{"offstage":"snippets","version":1,"snippets":[{"name":" ","kind":"element","code":{}},{"name":"A  b","kind":"x","code":{}},{"name":" A  b ","kind":"effect","code":{"start":"boom"},"width":999999}]}"#;
        let found = parse(odd).unwrap();
        assert!(found.len() == 1 && found[0].name == "A b" && found[0].width == 4000 && found[0].code.start.is_empty());
    }

    #[test]
    fn the_library_keeps_the_newest_first() {
        let folder = std::env::temp_dir().join(format!("offstage-snippets-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        write(&folder, &sample("Gammel", "element")).unwrap();
        write(&folder, &Snippet { id: "x2".into(), at: 9, ..sample("Ny", "effect") }).unwrap();
        std::fs::write(folder.join("ødelagt.json"), "x").unwrap();
        assert_eq!(read_all(&folder).iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["Ny", "Gammel"]);
        std::fs::remove_dir_all(folder).unwrap();
    }
}
