//! Præsentationens tilstand bor her og sendes til begge vinduer, så de aldrig er uenige.

use crate::display::{self, Display, Topology};
use crate::{prototype, AppState};
use serde::Serialize;
use std::path::PathBuf;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const SWITCH_TIMEOUT: Duration = Duration::from_secs(8);
const WATCH_INTERVAL: Duration = Duration::from_millis(400);

pub struct Session {
    number: u64,
    index: usize,
    count: usize,
    black: bool,
    /// Noter på den eneste skærm. Skjult fra start.
    notes: bool,
    dual: bool,
    swapped: bool,
    connected: bool,
    elapsed: Duration,
    running_since: Option<Instant>,
}

#[derive(Clone, Serialize)]
pub struct View {
    index: usize,
    count: usize,
    black: bool,
    notes: bool,
    dual: bool,
    connected: bool,
    elapsed: u64,
    running: bool,
}

impl Session {
    fn time(&self) -> Duration {
        self.elapsed + self.running_since.map(|s| s.elapsed()).unwrap_or_default()
    }

    fn view(&self) -> View {
        View {
            index: self.index,
            count: self.count,
            black: self.black,
            notes: self.notes,
            dual: self.dual,
            connected: self.connected,
            elapsed: self.time().as_millis() as u64,
            running: self.running_since.is_some(),
        }
    }
}

/// Findes kun, mens appen har ændret skærmopsætningen. Overlever et nedbrud.
fn marker(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join("var-dubleret"))
}

fn publish(app: &AppHandle) {
    let view = app.state::<AppState>().session.lock().unwrap().as_ref().map(Session::view);
    let _ = app.emit("present", view);
}

/// Finder skærmene og slår dublering fra, hvis det er nødvendigt.
fn prepare(app: &AppHandle) -> Result<Option<Vec<Display>>, String> {
    let state = app.state::<AppState>();
    if state.displays.topology()? == Topology::Mirrored {
        if let Some(path) = marker(app) {
            let _ = std::fs::create_dir_all(path.parent().unwrap());
            let _ = std::fs::write(path, "");
        }
    }
    let found = display::ensure_extended(state.displays.as_ref(), SWITCH_TIMEOUT);
    if found.is_err() {
        clear_marker(app);
    }
    found
}

fn clear_marker(app: &AppHandle) {
    if let Some(path) = marker(app) {
        let _ = std::fs::remove_file(path);
    }
}

fn window(app: &AppHandle, label: &str, title: &str) -> Result<WebviewWindow, String> {
    if let Some(existing) = app.get_webview_window(label) {
        return Ok(existing);
    }
    WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
        .title(title)
        .decorations(false)
        .resizable(false)
        .shadow(false)
        .visible(false)
        .build()
        .map_err(|e| format!("Kunne ikke åbne vinduet: {e}"))
}

/// Lægger et vindue over en hel skærm. Undgår macOS' egne fuldskærms-Spaces.
fn cover(window: &WebviewWindow, display: &Display) -> Result<(), String> {
    let work = || -> tauri::Result<()> {
        #[cfg(target_os = "macos")]
        {
            window.set_simple_fullscreen(false)?;
            window.set_position(tauri::LogicalPosition::new(display.x, display.y))?;
            window.set_size(tauri::LogicalSize::new(display.width, display.height))?;
            window.show()?;
            window.set_simple_fullscreen(true)?;
        }
        #[cfg(not(target_os = "macos"))]
        {
            window.set_fullscreen(false)?;
            let position = tauri::PhysicalPosition::new(display.x as i32, display.y as i32);
            let size = tauri::PhysicalSize::new(display.width as u32, display.height as u32);
            window.set_position(position)?;
            window.set_size(size)?;
            // Skærmene kan have forskellig skalering, og så ændrer Windows størrelsen ved flytningen.
            window.set_position(position)?;
            window.set_size(size)?;
            window.show()?;
            window.set_fullscreen(true)?;
        }
        Ok(())
    };
    work().map_err(|e| format!("Kunne ikke placere vinduet: {e}"))
}

fn place(app: &AppHandle, displays: &[Display], swapped: bool) -> Result<(), String> {
    let (own, audience) = display::choose(displays, swapped).ok_or("Den eksterne skærm forsvandt.")?;
    cover(&window(app, "audience", "Offstage – præsentation")?, &audience)?;
    let presenter = window(app, "presenter", "Offstage – noter")?;
    cover(&presenter, &own)?;
    let _ = presenter.set_focus();
    Ok(())
}

/// Den skærm, publikum ser på lige nu.
pub fn audience_display(app: &AppHandle) -> Option<Display> {
    let state = app.state::<AppState>();
    let (dual, swapped) = state.session.lock().unwrap().as_ref().map(|s| (s.dual, s.swapped))?;
    let displays = state.displays.displays().ok()?;
    if dual { display::choose(&displays, swapped).map(|(_, audience)| audience) } else { displays.into_iter().next() }
}

fn open_windows(app: &AppHandle, displays: &Option<Vec<Display>>) -> Result<(), String> {
    match displays {
        Some(displays) => place(app, displays, false),
        None => {
            let audience = window(app, "audience", "Offstage – præsentation")?;
            let only = app.state::<AppState>().displays.displays()?.into_iter().next().ok_or("Fandt ingen skærm.")?;
            cover(&audience, &only)?;
            let _ = audience.set_focus();
            Ok(())
        }
    }
}

#[tauri::command(async)]
pub fn present_start(app: AppHandle, state: State<AppState>, index: usize, single: bool) -> Result<(), String> {
    let _busy = state.switching.lock().unwrap();
    if state.session.lock().unwrap().is_some() {
        return Ok(());
    }
    let shown = state.open.lock().unwrap().deck.clone();
    let count = shown.slides.len();
    if count == 0 {
        return Err("Der er ingen slides at vise.".into());
    }
    let displays = if single { None } else { prepare(&app)? };
    state.open.lock().unwrap().showing = Some(shown);
    let number = {
        let mut last = state.last_session.lock().unwrap();
        *last += 1;
        *last
    };
    *state.session.lock().unwrap() = Some(Session {
        number,
        index: index.min(count - 1),
        count,
        black: false,
        notes: false,
        dual: displays.is_some(),
        swapped: false,
        connected: displays.is_some(),
        elapsed: Duration::ZERO,
        running_since: Some(Instant::now()),
    });
    if let Err(error) = open_windows(&app, &displays) {
        finish(&app);
        return Err(error);
    }
    *state.awake.lock().unwrap() = keepawake::Builder::default()
        .display(true)
        .idle(true)
        .reason("Præsentation i gang")
        .app_name("Offstage")
        .app_reverse_domain("dk.floweffekt.offstage")
        .create()
        .ok();
    if displays.is_some() {
        let app = app.clone();
        std::thread::spawn(move || watch(app, number));
    }
    publish(&app);
    Ok(())
}

/// Holder øje med kablet. Ryger det, bliver noter, plads og ur stående.
fn watch(app: AppHandle, number: u64) {
    let state = app.state::<AppState>();
    let mut placed = state.displays.displays().unwrap_or_default();
    loop {
        std::thread::sleep(WATCH_INTERVAL);
        let _busy = state.switching.lock().unwrap();
        let (connected, swapped) = match state.session.lock().unwrap().as_ref() {
            Some(s) if s.number == number => (s.connected, s.swapped),
            _ => return,
        };
        let Ok(topology) = state.displays.topology() else { continue };
        if topology == Topology::Single {
            if connected {
                prototype::end(&app);
                if let Some(audience) = app.get_webview_window("audience") {
                    let _ = audience.hide();
                }
                let only = state.displays.displays().unwrap_or_default();
                if let (Some(presenter), Some(display)) = (app.get_webview_window("presenter"), only.first()) {
                    let _ = cover(&presenter, display);
                    let _ = presenter.set_focus();
                }
                set_connected(&app, false);
                placed = only;
            }
            continue;
        }
        let Ok(current) = state.displays.displays() else { continue };
        if connected && topology == Topology::Extended && current == placed {
            continue;
        }
        prototype::end(&app);
        if let Ok(Some(displays)) = prepare(&app) {
            if place(&app, &displays, swapped).is_ok() {
                placed = displays;
                set_connected(&app, true);
            }
        }
    }
}

fn set_connected(app: &AppHandle, connected: bool) {
    if let Some(session) = app.state::<AppState>().session.lock().unwrap().as_mut() {
        session.connected = connected;
    }
    publish(app);
}

/// Lukker vinduerne først og lægger så skærmopsætningen tilbage. Må gerne kaldes flere gange.
fn finish(app: &AppHandle) {
    let state = app.state::<AppState>();
    let session = state.session.lock().unwrap().take();
    if session.is_none() {
        return;
    }
    prototype::end(app);
    for label in ["audience", "presenter"] {
        if let Some(window) = app.get_webview_window(label) {
            #[cfg(target_os = "macos")]
            let _ = window.set_simple_fullscreen(false);
            let _ = window.destroy();
        }
    }
    state.open.lock().unwrap().showing = None;
    *state.awake.lock().unwrap() = None;
    if state.displays.restore().is_ok() {
        clear_marker(app);
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.set_focus();
    }
    let _ = app.emit("present", None::<View>);
    if let Some(session) = session {
        let _ = app.emit("present-ended", session.index);
    }
}

pub fn stop(app: &AppHandle) {
    let state = app.state::<AppState>();
    let _busy = state.switching.lock().unwrap();
    finish(app);
}

/// Når appen lukker: vinduerne forsvinder selv, men skærmene skal lægges tilbage.
pub fn on_exit(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.session.lock().unwrap().take().is_some() && state.displays.restore().is_ok() {
        clear_marker(app);
    }
}

#[tauri::command(async)]
pub fn present_stop(app: AppHandle) {
    stop(&app);
}

#[tauri::command]
pub fn present_view(state: State<AppState>) -> Option<View> {
    state.session.lock().unwrap().as_ref().map(Session::view)
}

#[tauri::command(async)]
pub fn present_action(app: AppHandle, action: String) {
    act(&app, &action);
}

pub fn act(app: &AppHandle, action: &str) {
    let state = app.state::<AppState>();
    let index = || state.session.lock().unwrap().as_ref().map(|s| s.index);
    let before = index();
    if let Some(s) = state.session.lock().unwrap().as_mut() {
        let last = s.count - 1;
        match action {
            "next" if s.black => s.black = false,
            "next" => s.index = (s.index + 1).min(last),
            "previous" => s.index = s.index.saturating_sub(1),
            "first" => s.index = 0,
            "last" => s.index = last,
            "black" => s.black = !s.black,
            "notes" => s.notes = !s.notes && !s.dual,
            "pause" => match s.running_since.take() {
                Some(since) => s.elapsed += since.elapsed(),
                None => s.running_since = Some(Instant::now()),
            },
            "reset" => {
                s.elapsed = Duration::ZERO;
                s.running_since = s.running_since.map(|_| Instant::now());
            }
            _ => {}
        }
    }
    if index() != before {
        prototype::end(app);
    }
    publish(app);
}

#[tauri::command(async)]
pub fn present_swap(app: AppHandle, state: State<AppState>) -> Result<(), String> {
    let _busy = state.switching.lock().unwrap();
    let swapped = match state.session.lock().unwrap().as_mut() {
        Some(s) if s.dual && s.connected => {
            s.swapped = !s.swapped;
            s.swapped
        }
        _ => return Ok(()),
    };
    prototype::end(&app);
    place(&app, &state.displays.displays()?, swapped)
}

#[derive(Serialize)]
pub struct DisplayReport {
    topology: Topology,
    displays: Vec<Display>,
    /// Appen lukkede uventet, mens dubleringen var slået fra.
    was_mirrored: bool,
}

#[tauri::command(async)]
pub fn display_report(app: AppHandle, state: State<AppState>) -> Result<DisplayReport, String> {
    let topology = state.displays.topology()?;
    let idle = state.session.lock().unwrap().is_none();
    let left_behind = marker(&app).is_some_and(|p| p.exists()) && idle;
    if left_behind && topology != Topology::Extended {
        clear_marker(&app);
    }
    Ok(DisplayReport {
        displays: state.displays.displays()?,
        was_mirrored: left_behind && topology == Topology::Extended,
        topology,
    })
}

/// Bruges af skærmtesten: "extend", "restore", "mirror" (efter nedbrud) eller "forget".
#[tauri::command(async)]
pub fn display_action(app: AppHandle, state: State<AppState>, action: String) -> Result<(), String> {
    let _busy = state.switching.lock().unwrap();
    if state.session.lock().unwrap().is_some() {
        return Err("Stop præsentationen først.".into());
    }
    match action.as_str() {
        "extend" => prepare(&app)?.map(|_| ()).ok_or_else(|| "Der er ingen ekstern skærm tilsluttet.".into()),
        "restore" => state.displays.restore().map(|_| clear_marker(&app)),
        "mirror" => state.displays.mirror_again().map(|_| clear_marker(&app)),
        "forget" => {
            clear_marker(&app);
            Ok(())
        }
        _ => Err("Ukendt handling.".into()),
    }
}
