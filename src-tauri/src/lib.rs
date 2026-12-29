mod deck;
mod display;
mod html;
mod present;
mod protocol;

use deck::{Assets, Deck};
use display::DisplayManager;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, RunEvent, State, WindowEvent};

#[derive(Default)]
struct Open {
    deck: Deck,
    assets: Assets,
}

struct AppState {
    open: Mutex<Open>,
    displays: Box<dyn DisplayManager>,
    session: Mutex<Option<present::Session>>,
    last_session: Mutex<u64>,
    /// Holdes under skærmskift, så to skift aldrig kører samtidig.
    switching: Mutex<()>,
    awake: Mutex<Option<keepawake::KeepAwake>>,
}

fn new_id() -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
    format!("{now:x}-{:x}", COUNTER.fetch_add(1, Ordering::Relaxed))
}

#[derive(Serialize)]
struct Opened {
    deck: Deck,
    path: Option<String>,
}

fn recovery_path(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    Ok(folder.join("ikke-gemt.deck"))
}

fn add_imported(state: &AppState, text: &str, title: &str, folder: Option<&Path>) -> html::Imported {
    let deck = html::import(text, title, new_id);
    let source = deck.sources.keys().next().cloned().unwrap_or_default();
    let mut assets = Assets::new();
    let warnings = html::collect_assets(text, folder, &source, &mut assets);
    state.open.lock().unwrap().assets.extend(assets);
    html::Imported { deck, warnings }
}

/// Læser HTML. Frontend lægger selv slides ind, så det kan fortrydes.
#[tauri::command(async)]
fn import_file(state: State<AppState>, path: PathBuf) -> Result<html::Imported, String> {
    let bytes = std::fs::read(&path).map_err(|e| format!("Kunne ikke læse filen: {e}"))?;
    let title = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(add_imported(&state, &String::from_utf8_lossy(&bytes), &title, path.parent()))
}

#[tauri::command(async)]
fn import_text(state: State<AppState>, html: String) -> html::Imported {
    add_imported(&state, &html, "Uden titel", None)
}

#[tauri::command]
fn create_id() -> String {
    new_id()
}

#[tauri::command]
fn get_deck(state: State<AppState>) -> Deck {
    state.open.lock().unwrap().deck.clone()
}

#[tauri::command]
fn set_deck(state: State<AppState>, deck: Deck) -> Result<(), String> {
    deck::validate(&deck)?;
    state.open.lock().unwrap().deck = deck;
    Ok(())
}

#[tauri::command]
fn new_deck(app: AppHandle, state: State<AppState>) -> Deck {
    if let Ok(path) = recovery_path(&app) {
        let _ = std::fs::remove_file(path);
    }
    let mut open = state.open.lock().unwrap();
    *open = Open::default();
    open.deck.clone()
}

fn open_from(state: &AppState, path: &Path) -> Result<Deck, String> {
    let (deck, assets) = deck::open(path)?;
    *state.open.lock().unwrap() = Open { deck: deck.clone(), assets };
    Ok(deck)
}

#[tauri::command(async)]
fn open_deck(app: AppHandle, state: State<AppState>, path: PathBuf) -> Result<Opened, String> {
    let deck = open_from(&state, &path)?;
    let _ = std::fs::remove_file(recovery_path(&app)?);
    Ok(Opened { deck, path: Some(path.to_string_lossy().into_owned()) })
}

/// Uden sti gemmes en sikkerhedskopi, som tilbydes næste gang appen åbner.
#[tauri::command(async)]
fn save_deck(app: AppHandle, state: State<AppState>, path: Option<PathBuf>) -> Result<(), String> {
    let (deck, assets) = {
        let open = state.open.lock().unwrap();
        (open.deck.clone(), open.assets.clone())
    };
    let recovery = recovery_path(&app)?;
    match path {
        Some(path) => {
            deck::save(&path, &deck, &assets)?;
            let _ = std::fs::remove_file(recovery);
            Ok(())
        }
        None => deck::save(&recovery, &deck, &assets),
    }
}

#[tauri::command]
fn has_recovery(app: AppHandle) -> bool {
    recovery_path(&app).is_ok_and(|p| p.exists())
}

#[tauri::command(async)]
fn open_recovery(app: AppHandle, state: State<AppState>) -> Result<Opened, String> {
    Ok(Opened { deck: open_from(&state, &recovery_path(&app)?)?, path: None })
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            open: Mutex::default(),
            displays: display::create(),
            session: Mutex::default(),
            last_session: Mutex::default(),
            switching: Mutex::default(),
            awake: Mutex::default(),
        })
        .register_uri_scheme_protocol("slide", |context, request| {
            protocol::respond(&context.app_handle().state::<AppState>(), &request)
        })
        .invoke_handler(tauri::generate_handler![
            import_file,
            import_text,
            create_id,
            get_deck,
            set_deck,
            new_deck,
            open_deck,
            save_deck,
            has_recovery,
            open_recovery,
            present::present_start,
            present::present_stop,
            present::present_view,
            present::present_action,
            present::present_swap,
            present::display_report,
            present::display_action,
        ])
        .on_window_event(|window, event| {
            if !matches!(event, WindowEvent::Destroyed) {
                return;
            }
            let app = window.app_handle().clone();
            if window.label() == "main" {
                app.exit(0);
            } else {
                // Lukkes et af vinduerne med Alt+F4, stopper hele præsentationen.
                std::thread::spawn(move || present::stop(&app));
            }
        })
        .build(tauri::generate_context!())
        .expect("Sufflør kunne ikke starte");

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            present::on_exit(app);
        }
    });
}
