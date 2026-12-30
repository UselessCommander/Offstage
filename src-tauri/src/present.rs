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
    /// Hvor mange klik der er vist på slidet, og hvor mange hvert slide har.
    step: usize,
    steps: Vec<usize>,
    hidden: Vec<bool>,
    minutes: Option<u32>,
    laser: bool,
    /// Punktet (0-1) der er zoomet ind på, og hvor meget.
    zoom: Option<[f64; 3]>,
    /// Sidste skift gik fremad, så slidets overgang skal vises.
    forward: bool,
    black: bool,
    /// Noter på den eneste skærm. Skjult fra start.
    notes: bool,
    dual: bool,
    swapped: bool,
    connected: bool,
    elapsed: Duration,
    running_since: Option<Instant>,
    /// En øvelse: tiden på hvert slide bliver vist bagefter.
    rehearse: bool,
    spent: Vec<Duration>,
    /// Så meget af uret er lagt til et slide.
    counted: Duration,
}

#[derive(Clone, Serialize)]
pub struct View {
    index: usize,
    count: usize,
    step: usize,
    steps: usize,
    /// Det slide, næste klik fører til, når alt er vist på det her.
    next: Option<usize>,
    previous: Option<usize>,
    minutes: Option<u32>,
    laser: bool,
    zoom: Option<[f64; 3]>,
    forward: bool,
    black: bool,
    notes: bool,
    dual: bool,
    connected: bool,
    elapsed: u64,
    running: bool,
    rehearse: bool,
    /// Tiden på slidet indtil nu.
    spent: u64,
}

#[derive(Clone, Serialize)]
struct Rehearsed {
    spent: Vec<u64>,
    total: u64,
    minutes: Option<u32>,
}

impl Session {
    fn count(&self) -> usize {
        self.steps.len()
    }
    /// Skjulte slides springes over, men kan stadig vælges i oversigten.
    fn after(&self) -> Option<usize> {
        (self.index + 1..self.count()).find(|i| !self.hidden[*i])
    }
    fn before(&self) -> Option<usize> {
        (0..self.index).rev().find(|i| !self.hidden[*i])
    }
    fn go(&mut self, index: usize, forward: bool) {
        if index != self.index && index < self.count() {
            self.index = index;
            self.step = 0;
            self.zoom = None;
            self.forward = forward;
        }
    }

    /// Lægger tiden siden sidst til det slide, der er fremme.
    fn count_time(&mut self) {
        let now = self.time();
        self.spent[self.index] += now.saturating_sub(self.counted);
        self.counted = now;
    }

    fn act(&mut self, action: &str) {
        self.count_time();
        let (name, value) = action.split_once(':').unwrap_or((action, ""));
        match name {
            "next" if self.black => self.black = false,
            "next" if self.step < self.steps[self.index] => self.step += 1,
            "next" => {
                if let Some(next) = self.after() {
                    self.go(next, true);
                }
            }
            "previous" if self.step > 0 => self.step -= 1,
            "previous" => {
                if let Some(before) = self.before() {
                    self.go(before, false);
                    // Tilbage til slidet, som det så ud, da det blev forladt.
                    self.step = self.steps[before];
                }
            }
            "first" => self.go(self.hidden.iter().position(|h| !h).unwrap_or(0), false),
            "last" => self.go(self.hidden.iter().rposition(|h| !h).unwrap_or(0), false),
            "goto" => {
                if let Ok(index) = value.parse() {
                    self.go(index, false);
                    self.black = false;
                }
            }
            "black" => self.black = !self.black,
            "notes" => self.notes = !self.notes && !self.dual,
            "laser" => {
                self.laser = match value {
                    "on" => true,
                    "off" => false,
                    _ => !self.laser,
                }
            }
            "zoom" => {
                let numbers: Vec<f64> = value.split(',').filter_map(|n| n.parse().ok()).collect();
                self.zoom = match numbers[..] {
                    [x, y, scale] if scale > 1.01 => Some([x.clamp(0.0, 1.0), y.clamp(0.0, 1.0), scale.min(6.0)]),
                    _ => None,
                };
            }
            "minutes" => self.minutes = value.parse().ok().filter(|m| (1..=600).contains(m)),
            "pause" => match self.running_since.take() {
                Some(since) => self.elapsed += since.elapsed(),
                None => self.running_since = Some(Instant::now()),
            },
            "reset" => {
                self.elapsed = Duration::ZERO;
                self.counted = Duration::ZERO;
                self.spent.fill(Duration::ZERO);
                self.running_since = self.running_since.map(|_| Instant::now());
            }
            _ => {}
        }
    }

    fn time(&self) -> Duration {
        self.elapsed + self.running_since.map(|s| s.elapsed()).unwrap_or_default()
    }

    fn view(&self) -> View {
        View {
            index: self.index,
            count: self.count(),
            step: self.step,
            steps: self.steps[self.index],
            next: self.after(),
            previous: self.before(),
            minutes: self.minutes,
            laser: self.laser,
            zoom: self.zoom,
            forward: self.forward,
            black: self.black,
            notes: self.notes,
            dual: self.dual,
            connected: self.connected,
            elapsed: self.time().as_millis() as u64,
            running: self.running_since.is_some(),
            rehearse: self.rehearse,
            spent: (self.spent[self.index] + self.time().saturating_sub(self.counted)).as_millis() as u64,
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

/// Lægger vinduet forrest og giver siden i det tastaturet.
/// På Mac flytter fuld skærm tastaturet til en tom flade bag siden, så vinduets eget fokus er ikke nok.
pub fn focus(window: &WebviewWindow) {
    let _ = window.set_focus();
    let page: &tauri::Webview = window.as_ref();
    let _ = page.set_focus();
}

/// OFFSTAGE_TASTATUR=1 cargo run: prøver på en rigtig Mac, at tastaturet ender i siden og ikke bag den.
#[cfg(all(debug_assertions, target_os = "macos"))]
pub fn try_keyboard(app: AppHandle) {
    use objc2_app_kit::NSWindow;
    let holder = |window: &WebviewWindow| {
        let (send, receive) = std::sync::mpsc::channel();
        let _ = window.with_webview(move |page| {
            // Kører på hovedtråden, mens vinduet findes.
            let window = unsafe { &*page.ns_window().cast::<NSWindow>() };
            let name = window.firstResponder().map(|r| r.class().name().to_string_lossy().into_owned());
            let _ = send.send(name.unwrap_or_default());
        });
        receive.recv_timeout(Duration::from_secs(5)).unwrap_or_default()
    };
    let mut good = true;
    for label in ["audience", "presenter"] {
        let screen = app.state::<AppState>().displays.displays().unwrap().remove(0);
        let window = window(&app, label, "Offstage").unwrap();
        std::thread::sleep(Duration::from_secs(2));
        // Anden gang svarer til at bytte skærme eller sætte kablet i igen.
        for _ in 0..2 {
            cover(&window, &screen).unwrap();
            let _ = window.set_focus();
            let before = holder(&window);
            focus(&window);
            let after = holder(&window);
            println!("{label}: tastaturet var hos {before} og er nu hos {after}");
            good &= after.contains("WebView");
        }
    }
    std::process::exit(if good { 0 } else { 1 });
}

fn place(app: &AppHandle, displays: &[Display], swapped: bool) -> Result<(), String> {
    let (own, audience) = display::choose(displays, swapped).ok_or("Den eksterne skærm forsvandt.")?;
    cover(&window(app, "audience", "Offstage – præsentation")?, &audience)?;
    let presenter = window(app, "presenter", "Offstage – noter")?;
    cover(&presenter, &own)?;
    focus(&presenter);
    Ok(())
}

/// Den skærm, publikum ser på lige nu.
pub fn audience_display(app: &AppHandle) -> Option<Display> {
    let state = app.state::<AppState>();
    let (dual, swapped) = state.session.lock().unwrap().as_ref().map(|s| (s.dual, s.swapped))?;
    let displays = state.displays.displays().ok()?;
    if dual { display::choose(&displays, swapped).map(|(_, audience)| audience) } else { displays.into_iter().next() }
}

fn open_windows(app: &AppHandle, displays: &Option<Vec<Display>>, rehearse: bool) -> Result<(), String> {
    match displays {
        Some(displays) => place(app, displays, false),
        // En øvelse på én skærm er din egen visning med noter og ur. Der er intet publikum.
        None if rehearse => {
            let found = app.state::<AppState>().displays.displays()?;
            let own = display::choose(&found, false).map(|(own, _)| own).or_else(|| found.into_iter().next()).ok_or("Fandt ingen skærm.")?;
            let presenter = window(app, "presenter", "Offstage – øvelse")?;
            cover(&presenter, &own)?;
            focus(&presenter);
            Ok(())
        }
        None => {
            let audience = window(app, "audience", "Offstage – præsentation")?;
            let only = app.state::<AppState>().displays.displays()?.into_iter().next().ok_or("Fandt ingen skærm.")?;
            cover(&audience, &only)?;
            focus(&audience);
            Ok(())
        }
    }
}

#[tauri::command(async)]
pub fn present_start(app: AppHandle, state: State<AppState>, index: usize, single: bool, rehearse: bool, steps: Vec<usize>) -> Result<(), String> {
    let _busy = state.switching.lock().unwrap();
    if state.session.lock().unwrap().is_some() {
        return Ok(());
    }
    let shown = state.open.lock().unwrap().deck.clone();
    let count = shown.slides.len();
    if count == 0 {
        return Err("Der er ingen slides at vise.".into());
    }
    let mut steps = steps;
    steps.resize(count, 0);
    let hidden = shown.slides.iter().map(|s| s.hidden).collect();
    let minutes = shown.minutes;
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
        step: 0,
        steps,
        hidden,
        minutes,
        laser: false,
        zoom: None,
        forward: false,
        black: false,
        notes: false,
        dual: displays.is_some(),
        swapped: false,
        connected: displays.is_some(),
        elapsed: Duration::ZERO,
        running_since: Some(Instant::now()),
        rehearse,
        spent: vec![Duration::ZERO; count],
        counted: Duration::ZERO,
    });
    if let Err(error) = open_windows(&app, &displays, rehearse) {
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
                    focus(&presenter);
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
    let mut session = state.session.lock().unwrap().take();
    match session.as_mut() {
        // Uret standser her, og ikke når vinduerne er lukket.
        Some(s) => {
            s.count_time();
            s.elapsed = s.time();
            s.running_since = None;
        }
        None => return,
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
        focus(&main);
    }
    let _ = app.emit("present", None::<View>);
    if let Some(session) = session {
        let _ = app.emit("present-ended", session.index);
        if session.rehearse {
            let spent = session.spent.iter().map(|t| t.as_millis() as u64).collect();
            let _ = app.emit_to("main", "rehearsed", Rehearsed { spent, total: session.time().as_millis() as u64, minutes: session.minutes });
        }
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
        s.act(action);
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

#[cfg(test)]
mod tests {
    use super::*;

    fn session(steps: &[usize], hidden: &[usize]) -> Session {
        Session {
            number: 1,
            index: 0,
            step: 0,
            steps: steps.to_vec(),
            hidden: (0..steps.len()).map(|i| hidden.contains(&i)).collect(),
            minutes: None,
            laser: false,
            zoom: None,
            forward: false,
            black: false,
            notes: false,
            dual: true,
            swapped: false,
            connected: true,
            elapsed: Duration::ZERO,
            running_since: None,
            rehearse: true,
            spent: vec![Duration::ZERO; steps.len()],
            counted: Duration::ZERO,
        }
    }

    #[test]
    fn time_is_counted_on_the_slide_that_is_shown() {
        let mut s = session(&[1, 0, 0], &[]);
        let seconds = |s: &Session| s.spent.iter().map(|t| t.as_secs()).collect::<Vec<_>>();
        for (time, action) in [(10, "next"), (15, "next"), (40, "next"), (45, "previous"), (50, "black")] {
            s.elapsed = Duration::from_secs(time);
            s.act(action);
        }
        // To besøg på slide 2 bliver lagt sammen.
        assert_eq!(seconds(&s), [15, 30, 5]);
        s.elapsed = Duration::from_secs(52);
        assert_eq!(s.view().spent, 32_000);
        s.act("reset");
        assert_eq!((seconds(&s), s.view().spent), (vec![0, 0, 0], 0));
        s.elapsed = Duration::from_secs(3);
        s.act("next");
        assert_eq!(seconds(&s), [0, 3, 0]);
    }

    #[test]
    fn clicks_come_before_the_next_slide_and_hidden_slides_are_skipped() {
        let mut s = session(&[2, 0, 1], &[1]);
        let mut seen = vec![];
        for _ in 0..5 {
            s.act("next");
            seen.push((s.index, s.step));
        }
        assert_eq!(seen, [(0, 1), (0, 2), (2, 0), (2, 1), (2, 1)]);
        s.act("previous");
        s.act("previous");
        assert_eq!((s.index, s.step), (0, 2));
        s.act("goto:1");
        assert_eq!((s.index, s.after(), s.before()), (1, Some(2), Some(0)));
        s.act("goto:99");
        assert_eq!(s.index, 1);
    }

    #[test]
    fn first_and_last_are_visible_slides() {
        let mut s = session(&[0, 0, 0, 0], &[0, 3]);
        s.act("last");
        assert_eq!(s.index, 2);
        s.act("next");
        assert_eq!(s.index, 2);
        s.act("first");
        assert_eq!(s.index, 1);
    }

    #[test]
    fn zoom_ends_with_the_slide_and_bad_values_are_ignored() {
        let mut s = session(&[0, 0], &[]);
        s.act("zoom:0.2,3,2");
        assert_eq!(s.zoom, Some([0.2, 1.0, 2.0]));
        s.act("next");
        assert_eq!(s.zoom, None);
        s.act("zoom:x");
        s.act("minutes:0");
        assert_eq!((s.zoom, s.minutes), (None, None));
        s.act("minutes:10");
        assert_eq!(s.minutes, Some(10));
    }
}
