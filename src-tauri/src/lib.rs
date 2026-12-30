mod ai;
mod clipboard;
mod collab;
mod data;
mod deck;
mod display;
mod fonts;
mod history;
mod html;
mod import;
mod library;
mod mcp;
mod phone;
mod present;
mod protocol;
mod prototype;
mod snapshot;
mod slides;
mod snippets;
mod update;

use deck::{Assets, Deck};
use display::DisplayManager;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};

#[derive(Default)]
struct Open {
    deck: Deck,
    assets: Assets,
    /// Det fælles dokument fra sidste samarbejde, så senere ændringer kan flettes.
    shared: Vec<u8>,
    /// Det, der præsenteres. Andre kan slette slides imens.
    showing: Option<Deck>,
}

struct AppState {
    /// En fil, der er dobbeltklikket på, og som editoren ikke har hentet endnu.
    waiting: Mutex<Option<PathBuf>>,
    open: Mutex<Open>,
    draft: Mutex<Option<import::Draft>>,
    displays: Box<dyn DisplayManager>,
    session: Mutex<Option<present::Session>>,
    prototype: Mutex<Option<prototype::Prototype>>,
    last_session: Mutex<u64>,
    /// Holdes under skærmskift, så to skift aldrig kører samtidig.
    switching: Mutex<()>,
    awake: Mutex<Option<keepawake::KeepAwake>>,
    ai: ai::Ai,
    phone: Mutex<Option<phone::Phone>>,
    collab: Mutex<Option<Arc<collab::Session>>>,
    /// Siger til, når en fil fra en anden deltager er kommet. Hører til `open`.
    arrived: Condvar,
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
    let path = folder.join("ikke-gemt.deck");
    // Appen hed Sufflør før. Tag en præsentation med, der ikke nåede at blive gemt dengang.
    let old = folder.with_file_name("dk.floweffekt.suffloer").join("ikke-gemt.deck");
    if old.exists() && !path.exists() {
        let _ = std::fs::rename(old, &path);
    }
    Ok(path)
}

/// Slides fra en AI. De er skrevet til Offstage og skal ikke undersøges først.
#[tauri::command(async)]
fn import_text(html: String) -> html::Imported {
    let deck = html::import(&html, "Uden titel", html::Split::Auto, new_id);
    let source = deck.sources.keys().next().cloned().unwrap_or_default();
    // Uden en mappe er der ingen filer at tage med, kun noget at advare om.
    let warnings = html::collect_assets(&html, None, &source, &mut Assets::new());
    html::Imported { deck, warnings }
}

#[derive(Serialize)]
struct FontResult {
    replacements: std::collections::BTreeMap<String, String>,
    failed: bool,
}

/// Henter webskrifttyper ned i præsentationen. Frontend skifter selv adresserne ud i sin tekst.
#[tauri::command(async)]
fn localize_fonts(state: State<AppState>, source: String, mut texts: Vec<String>) -> FontResult {
    let prefix = format!("{source}/");
    let is_css = |key: &str| key.starts_with(&prefix) && key.ends_with(".css");
    let sheets: Vec<_> = {
        let open = state.open.lock().unwrap();
        open.assets.iter().filter(|(k, _)| is_css(k)).map(|(k, b)| (k.clone(), String::from_utf8_lossy(b).into_owned())).collect()
    };
    texts.extend(sheets.iter().map(|(_, css)| css.clone()));
    let found = fonts::localize(&source, &texts, &fonts::fetch, new_id);
    if !found.replacements.is_empty() {
        let mut open = state.open.lock().unwrap();
        open.assets.extend(found.assets);
        for (key, css) in sheets {
            // CSS-filer kan ligge i undermapper, så her bruges hele stien.
            let next = fonts::replace(&css, &found.replacements, &format!("/s/{source}/{}", html::BASE));
            if next != css {
                open.assets.insert(key, Arc::new(next.into_bytes()));
            }
        }
    }
    FontResult { replacements: found.replacements, failed: found.failed }
}

/// Lægger et billede eller en video ind i præsentationen og giver stien til `src`.
fn store_media(state: &AppState, source: &str, name: &str, bytes: Vec<u8>) -> Result<String, String> {
    let kind = html::extension(name);
    if !html::ASSET_TYPES.contains(&kind.as_str()) {
        return Err(format!("{name} er ikke en filtype, der kan vises på et slide."));
    }
    let path = format!("{}/{}.{kind}", deck::MEDIA, new_id());
    state.open.lock().unwrap().assets.insert(format!("{source}/{}{path}", html::BASE), Arc::new(bytes));
    Ok(path)
}

#[tauri::command(async)]
fn add_media_file(state: State<AppState>, source: String, path: PathBuf) -> Result<String, String> {
    let bytes = std::fs::read(&path).map_err(|e| format!("Kunne ikke læse filen: {e}"))?;
    store_media(&state, &source, &path.to_string_lossy().replace('\\', "/"), bytes)
}

/// Rå bytes fra træk-og-slip og udklipsholder. Navn og kilde kommer som headers.
#[tauri::command(async)]
fn add_media(state: State<AppState>, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("Filen var tom.".into()) };
    let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or_default().to_string();
    store_media(&state, &header("x-source"), &header("x-name"), bytes.clone())
}

/// Kopierer billeder med, når et element sættes ind på et slide fra en anden HTML-fil.
#[tauri::command]
fn share_assets(state: State<AppState>, from: String, to: String) {
    let mut open = state.open.lock().unwrap();
    let copies: Vec<_> = open
        .assets
        .iter()
        .filter_map(|(key, bytes)| Some((format!("{to}/{}", key.strip_prefix(&from)?.strip_prefix('/')?), bytes.clone())))
        .collect();
    for (key, bytes) in copies {
        open.assets.entry(key).or_insert(bytes);
    }
}

#[tauri::command]
fn create_id() -> String {
    new_id()
}

#[tauri::command]
fn get_deck(state: State<AppState>) -> Deck {
    let open = state.open.lock().unwrap();
    open.showing.as_ref().unwrap_or(&open.deck).clone()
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
    let (deck, assets, shared) = deck::open(path)?;
    *state.open.lock().unwrap() = Open { deck: deck.clone(), assets, shared, showing: None };
    Ok(deck)
}

#[tauri::command(async)]
fn open_deck(app: AppHandle, state: State<AppState>, path: PathBuf) -> Result<Opened, String> {
    let deck = open_from(&state, &path)?;
    let assets = state.open.lock().unwrap().assets.clone();
    library::remember(&app, &path, &deck, &assets);
    history::keep(&app, Some(&path), &deck, &assets, true);
    let _ = std::fs::remove_file(recovery_path(&app)?);
    Ok(Opened { deck, path: Some(path.to_string_lossy().into_owned()) })
}

/// Uden sti gemmes en sikkerhedskopi, som tilbydes næste gang appen åbner.
#[tauri::command(async)]
fn save_deck(app: AppHandle, state: State<AppState>, path: Option<PathBuf>) -> Result<(), String> {
    let (deck, assets, shared) = {
        let open = state.open.lock().unwrap();
        (open.deck.clone(), open.assets.clone(), open.shared.clone())
    };
    let recovery = recovery_path(&app)?;
    history::keep(&app, path.as_deref(), &deck, &assets, false);
    match path {
        Some(path) => {
            deck::save(&path, &deck, &assets, &shared)?;
            library::remember(&app, &path, &deck, &assets);
            let _ = std::fs::remove_file(recovery);
            Ok(())
        }
        None => deck::save(&recovery, &deck, &assets, &shared),
    }
}

#[tauri::command]
fn get_shared(state: State<AppState>) -> tauri::ipc::Response {
    tauri::ipc::Response::new(state.open.lock().unwrap().shared.clone())
}

#[tauri::command]
fn set_shared(state: State<AppState>, request: tauri::ipc::Request<'_>) {
    if let tauri::ipc::InvokeBody::Raw(bytes) = request.body() {
        state.open.lock().unwrap().shared = bytes.clone();
    }
}

fn deck_among(arguments: impl IntoIterator<Item = String>, folder: Option<&Path>) -> Option<PathBuf> {
    let is_deck = |p: &PathBuf| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("deck")) && p.is_file();
    arguments.into_iter().skip(1).map(|a| folder.map_or_else(|| PathBuf::from(&a), |f| f.join(&a))).find(is_deck)
}

/// Appen kører allerede, og nogen har dobbeltklikket på en fil.
fn open_later(app: &AppHandle, path: Option<PathBuf>) {
    if let Some(path) = path {
        *app.state::<AppState>().waiting.lock().unwrap() = Some(path);
        let _ = app.emit_to("main", "file-waiting", ());
    }
    // Under en præsentation må editoren ikke komme foran slides.
    if app.state::<AppState>().session.lock().unwrap().is_none() {
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.unminimize();
            let _ = main.set_focus();
        }
    }
}

#[tauri::command]
fn file_waiting(state: State<AppState>) -> Option<PathBuf> {
    state.waiting.lock().unwrap().take()
}

#[tauri::command]
fn has_recovery(app: AppHandle) -> bool {
    recovery_path(&app).is_ok_and(|p| p.exists())
}

#[tauri::command(async)]
fn open_recovery(app: AppHandle, state: State<AppState>) -> Result<Opened, String> {
    Ok(Opened { deck: open_from(&state, &recovery_path(&app)?)?, path: None })
}

/// Startes af Claude, Cursor eller en anden MCP-klient.
pub fn run_mcp() {
    mcp::run()
}

/// macOS viser kun røde streger under stavefejl i en app, der har bedt om det. Brugeren kan stadig slå det fra i højrekliksmenuen.
#[cfg(target_os = "macos")]
fn allow_spelling() {
    use objc2_foundation::{ns_string, NSUserDefaults};
    let settings = NSUserDefaults::standardUserDefaults();
    let name = ns_string!("WebContinuousSpellCheckingEnabled");
    if settings.objectForKey(name).is_none() {
        settings.setBool_forKey(true, name);
    }
}

pub fn run() {
    #[cfg(target_os = "macos")]
    allow_spelling();
    let builder = tauri::Builder::default();
    // Skal være det første plugin. På Mac sørger systemet selv for, at appen kun åbner én gang.
    #[cfg(not(target_os = "macos"))]
    let builder = if std::env::var_os("OFFSTAGE_SIM").is_some() {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, arguments, folder| open_later(app, deck_among(arguments, Some(Path::new(&folder))))))
    };
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            waiting: Mutex::new(deck_among(std::env::args(), None)),
            open: Mutex::default(),
            draft: Mutex::default(),
            displays: display::create(),
            session: Mutex::default(),
            prototype: Mutex::default(),
            last_session: Mutex::default(),
            switching: Mutex::default(),
            awake: Mutex::default(),
            ai: ai::Ai::default(),
            phone: Mutex::default(),
            collab: Mutex::default(),
            arrived: Condvar::new(),
        })
        .register_asynchronous_uri_scheme_protocol("slide", |context, request, responder| {
            let app = context.app_handle().clone();
            if protocol::is_preview(&request) {
                // Læses fra disken, så det må ikke holde vinduet tilbage.
                std::thread::spawn(move || responder.respond(protocol::preview(&app, &request)));
            } else if protocol::must_wait(&app.state::<AppState>(), &request) {
                std::thread::spawn(move || responder.respond(protocol::respond(&app.state::<AppState>(), &request, true)));
            } else {
                responder.respond(protocol::respond(&app.state::<AppState>(), &request, false));
            }
        })
        .invoke_handler(tauri::generate_handler![
            import::import_open,
            import::import_rendered,
            import::import_split,
            import::import_own,
            import::import_commit,
            import::import_cancel,
            import_text,
            create_id,
            add_media_file,
            add_media,
            share_assets,
            slides::slides_copy,
            slides::slides_paste,
            snippets::snippet_list,
            snippets::snippet_save,
            snippets::snippet_delete,
            snippets::snippet_export,
            snippets::snippet_read,
            clipboard::clipboard_read,
            clipboard::clipboard_write,
            localize_fonts,
            get_deck,
            set_deck,
            new_deck,
            open_deck,
            save_deck,
            get_shared,
            set_shared,
            library::start_page,
            library::recent_favorite,
            library::recent_remove,
            library::template_save,
            library::template_delete,
            library::template_use,
            has_recovery,
            history::history_list,
            history::history_restore,
            file_waiting,
            update::update_check,
            update::update_fetch,
            update::update_resume,
            update::update_begin,
            update::update_log,
            update::update_install,
            update::update_guide,
            ai::ai_enable,
            ai::ai_program,
            ai::ai_reply,
            data::data_read,
            data::data_list,
            data::data_save,
            data::data_delete,
            snapshot::snapshot_open,
            snapshot::snapshot_take,
            snapshot::snapshot_close,
            snapshot::export_write,
            snapshot::export_folder,
            collab::collab_host,
            collab::collab_deck,
            collab::collab_join,
            collab::collab_send,
            collab::collab_stop,
            open_recovery,
            prototype::prototype_prepare,
            prototype::prototype_open,
            prototype::prototype_close,
            prototype::prototype_input,
            prototype::prototype_go,
            prototype::prototype_frame,
            prototype::prototype_try,
            prototype::prototype_shoot,
            phone::phone_start,
            phone::phone_stop,
            phone::phone_info,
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
            } else if ["presenter", "audience"].contains(&window.label()) {
                // Lukkes et af vinduerne med Alt+F4, stopper hele præsentationen.
                std::thread::spawn(move || present::stop(&app));
            }
        })
        .build(tauri::generate_context!())
        .expect("Offstage kunne ikke starte");

    app.run(|app, event| {
        #[cfg(all(debug_assertions, target_os = "macos"))]
        if matches!(event, RunEvent::Ready) && std::env::var_os("OFFSTAGE_TASTATUR").is_some() {
            let app = app.clone();
            std::thread::spawn(move || present::try_keyboard(app));
        }
        #[cfg(target_os = "macos")]
        if let RunEvent::Opened { urls } = &event {
            open_later(app, urls.iter().find_map(|u| u.to_file_path().ok()));
        }
        if let RunEvent::Exit = event {
            present::on_exit(app);
            ai::close(&app.state::<AppState>().ai);
            tauri::async_runtime::block_on(collab::end(app));
        }
    });
}
