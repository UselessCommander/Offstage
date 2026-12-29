//! Tal fra Excel og CSV. Rækkerne sendes til frontend, som tæller dem op.
//! Biblioteket gemmer kun optællingerne og aldrig de enkelte besvarelser.

use crate::deck;
use calamine::{Data, Reader};
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager};

const MOST_ROWS: usize = 100_000;
const MOST_COLUMNS: usize = 2_000;

#[derive(Serialize, Debug, PartialEq)]
#[serde(untagged)]
pub enum Cell {
    Empty(()),
    Bool(bool),
    Number(f64),
    Text(String),
}

#[derive(Serialize)]
pub struct Sheet {
    name: String,
    rows: Vec<Vec<Cell>>,
}

#[derive(Serialize)]
pub struct Book {
    title: String,
    path: String,
    modified: u64,
    sheets: Vec<Sheet>,
}

fn modified(path: &Path) -> Option<u64> {
    Some(std::fs::metadata(path).ok()?.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

fn text(value: &str) -> Cell {
    let value = value.trim();
    if value.is_empty() { Cell::Empty(()) } else { Cell::Text(value.to_string()) }
}

fn cell(data: &Data) -> Cell {
    match data {
        Data::Empty | Data::Error(_) => Cell::Empty(()),
        Data::Int(n) => Cell::Number(*n as f64),
        Data::Float(n) => Cell::Number(*n),
        Data::Bool(b) => Cell::Bool(*b),
        Data::String(s) => text(s),
        // Datoer bliver aldrig til et diagram, men skal kunne kendes.
        Data::DateTime(_) => Cell::Text("dato:".into()),
        other => text(&other.to_string()),
    }
}

/// Excel gemmer CSV i flere tegnsæt, alt efter system og menupunkt.
fn decode(bytes: &[u8]) -> String {
    let wide = |little: bool| {
        let units: Vec<u16> = bytes[2..].chunks_exact(2).map(|b| if little { u16::from_le_bytes([b[0], b[1]]) } else { u16::from_be_bytes([b[0], b[1]]) }).collect();
        String::from_utf16_lossy(&units)
    };
    match bytes {
        [0xff, 0xfe, ..] => wide(true),
        [0xfe, 0xff, ..] => wide(false),
        [0xef, 0xbb, 0xbf, rest @ ..] => String::from_utf8_lossy(rest).into_owned(),
        _ => String::from_utf8(bytes.to_vec()).unwrap_or_else(|_| bytes.iter().map(|&b| b as char).collect()),
    }
}

fn delimiter(text: &str) -> u8 {
    let mut quoted = false;
    let mut counts = [(b';', 0), (b'\t', 0), (b',', 0)];
    for c in text.bytes() {
        match c {
            b'"' => quoted = !quoted,
            b'\n' if !quoted => break,
            _ if !quoted => counts.iter_mut().filter(|(d, _)| *d == c).for_each(|(_, n)| *n += 1),
            _ => {}
        }
    }
    counts.into_iter().rev().max_by_key(|(_, n)| *n).map_or(b',', |(d, _)| d)
}

fn csv_rows(bytes: &[u8]) -> Result<Vec<Vec<Cell>>, String> {
    let content = decode(bytes);
    let mut reader = csv::ReaderBuilder::new().has_headers(false).flexible(true).delimiter(delimiter(&content)).from_reader(content.as_bytes());
    reader
        .records()
        .take(MOST_ROWS)
        .map(|record| record.map(|r| r.iter().take(MOST_COLUMNS).map(text).collect()).map_err(|e| format!("Filen kunne ikke læses: {e}")))
        .collect()
}

/// Læser alle ark i en Excel-fil eller én CSV-fil.
#[tauri::command(async)]
pub fn data_read(path: PathBuf) -> Result<Book, String> {
    let kind = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let sheets = if ["csv", "tsv", "txt"].contains(&kind.as_str()) {
        let bytes = std::fs::read(&path).map_err(|e| format!("Kunne ikke læse filen: {e}"))?;
        vec![Sheet { name: String::new(), rows: csv_rows(&bytes)? }]
    } else {
        let mut book = calamine::open_workbook_auto(&path).map_err(|e| format!("Filen kunne ikke åbnes som regneark: {e}"))?;
        let names = book.sheet_names().to_vec();
        names
            .into_iter()
            .filter_map(|name| {
                let range = book.worksheet_range(&name).ok()?;
                let rows = range.rows().take(MOST_ROWS).map(|r| r.iter().take(MOST_COLUMNS).map(cell).collect()).collect();
                Some(Sheet { name, rows })
            })
            .collect()
    };
    Ok(Book {
        title: path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(),
        modified: modified(&path).unwrap_or_default(),
        path: path.to_string_lossy().into_owned(),
        sheets,
    })
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app.path().app_data_dir().map_err(|e| e.to_string())?.join("data");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    Ok(folder)
}

fn file(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    if !deck::valid_id(id) {
        return Err("Datasættet findes ikke.".into());
    }
    Ok(folder(app)?.join(format!("{id}.json")))
}

#[derive(Serialize)]
pub struct Stored {
    set: Value,
    /// Filen bag er ændret, siden den blev læst.
    changed: bool,
    missing: bool,
}

#[tauri::command(async)]
pub fn data_list(app: AppHandle) -> Result<Vec<Stored>, String> {
    let entries = std::fs::read_dir(folder(&app)?).map_err(|e| e.to_string())?;
    let mut all: Vec<_> = entries
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == "json"))
        .filter_map(|e| serde_json::from_slice::<Value>(&std::fs::read(e.path()).ok()?).ok())
        .map(|set| {
            let now = set["path"].as_str().and_then(|p| modified(Path::new(p)));
            Stored { changed: now.is_some_and(|m| Some(m) != set["modified"].as_u64()), missing: now.is_none(), set }
        })
        .collect();
    all.sort_by_key(|s| std::cmp::Reverse(s.set["read"].as_u64()));
    Ok(all)
}

#[tauri::command(async)]
pub fn data_save(app: AppHandle, set: Value) -> Result<(), String> {
    let path = file(&app, set["id"].as_str().unwrap_or_default())?;
    let temporary = path.with_extension("tmp");
    let bytes = serde_json::to_vec(&set).map_err(|e| e.to_string())?;
    std::fs::write(&temporary, bytes).and_then(|_| std::fs::rename(&temporary, path)).map_err(|e| format!("Datasættet kunne ikke gemmes: {e}"))
}

#[tauri::command(async)]
pub fn data_delete(app: AppHandle, id: String) -> Result<(), String> {
    std::fs::remove_file(file(&app, &id)?).map_err(|e| format!("Kunne ikke slette datasættet: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_from_danish_excel() {
        let latin = [b"Sp\xf8rgsm\xe5l;Svar\n\"Hvad; helt \"\"pr\xe6cist\"\"\";3\n".as_slice()].concat();
        let rows = csv_rows(&latin).unwrap();
        assert_eq!(rows[0], vec![Cell::Text("Spørgsmål".into()), Cell::Text("Svar".into())]);
        assert_eq!(rows[1][0], Cell::Text("Hvad; helt \"præcist\"".into()));
        assert_eq!(csv_rows("\u{feff}a,b\n\"x;y\",\n".as_bytes()).unwrap()[1], vec![Cell::Text("x;y".into()), Cell::Empty(())]);
        assert_eq!(delimiter("a\tb\tc,d\n"), b'\t');
    }
}
