//! Prototyper fra et link. De kører i et rigtigt browservindue oven på publikums skærm.
//! Siden får altid den skærmstørrelse, den er lavet til. Vinduet zoomer kun resultatet,
//! så vh, vw og media queries er de samme på alle skærme.

use crate::snapshot::{self, Quality};
use crate::{present, AppState};
use serde::{Deserialize, Serialize};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const LIVE: &str = "prototype";
const TRY: &str = "prototype-try";
const SHOOT: &str = "prototype-shoot";
const AWAY: LogicalPosition<f64> = LogicalPosition::new(-9000.0, -9000.0);

#[derive(Clone, PartialEq, Deserialize)]
pub struct Page {
    url: String,
    width: f64,
    height: f64,
}

pub struct Prototype {
    page: Page,
    slide: String,
    number: u64,
    token: String,
    loaded: Arc<AtomicBool>,
    open: bool,
}

/// Det, begge vinduer skal vide. `rect` er pladsen på publikums skærm som brøkdele.
#[derive(Clone, Serialize)]
struct Status {
    state: &'static str,
    index: usize,
    rect: Option<[f64; 4]>,
}

fn number() -> u64 {
    static LAST: AtomicU64 = AtomicU64::new(0);
    LAST.fetch_add(1, Ordering::Relaxed) + 1
}

fn check(app: &AppHandle, page: &Page) -> Result<Url, String> {
    let url = Url::parse(&page.url).map_err(|_| "Linket er ikke gyldigt.".to_string())?;
    if !allowed(app, &url) || url.host_str().is_none() {
        return Err("Linket skal begynde med http:// eller https://.".into());
    }
    if !(200.0..=4000.0).contains(&page.width) || !(200.0..=4000.0).contains(&page.height) {
        return Err("Skærmen skal være mellem 200 og 4000 pixels på hver led.".into());
    }
    Ok(url)
}

/// Kun almindelige sider. Appens egne adresser skal aldrig kunne åbnes herfra.
fn allowed(app: &AppHandle, url: &Url) -> bool {
    let own = app.config().build.dev_url.as_ref().is_some_and(|dev| tauri::is_dev() && dev.origin() == url.origin());
    let internal = ["tauri.localhost", "ipc.localhost", "asset.localhost", "slide.localhost"].contains(&url.host_str().unwrap_or_default());
    matches!(url.scheme(), "http" | "https") && !own && !internal
}

struct Loading {
    window: WebviewWindow,
    loaded: Arc<AtomicBool>,
    token: String,
}

fn build(app: &AppHandle, label: &str, page: &Page, zoom: f64, own: bool) -> Result<Loading, String> {
    let url = check(app, page)?;
    if let Some(old) = app.get_webview_window(label) {
        let _ = old.destroy();
        // Navnet er først frit, når vinduet er helt væk.
        let start = Instant::now();
        while app.get_webview_window(label).is_some() && start.elapsed() < Duration::from_secs(2) {
            std::thread::sleep(Duration::from_millis(10));
        }
    }
    let loaded = Arc::new(AtomicBool::new(false));
    let token = snapshot::secret();
    let done = loaded.clone();
    let (nav, popup, name) = (app.clone(), app.clone(), label.to_string());
    let mut builder = WebviewWindowBuilder::new(app, label, WebviewUrl::External(url))
        .title("Offstage – prototype")
        .inner_size(page.width * zoom, page.height * zoom)
        .resizable(false)
        .on_navigation(move |url| {
            if url.scheme() == "offstage-signal" {
                signal(&nav, url.path());
                return false;
            }
            url.scheme() == "about" || url.scheme() == "blob" || url.scheme() == "data" || allowed(&nav, url)
        })
        .on_new_window(move |url, _| {
            // Under et login må siden åbne sit eget vindue. Ellers bliver alt i det samme.
            if name == TRY {
                return NewWindowResponse::Allow;
            }
            if allowed(&popup, &url) {
                if let Some(window) = popup.get_webview_window(&name) {
                    let _ = window.navigate(url);
                }
            }
            NewWindowResponse::Deny
        })
        .on_page_load(move |window, payload| {
            // Zoom kan nulstilles, når siden skifter.
            let _ = window.set_zoom(zoom);
            if payload.event() == PageLoadEvent::Finished {
                done.store(true, Ordering::Relaxed);
            }
        });
    if own {
        builder = builder.decorations(true).focused(true).center();
    } else {
        builder = builder
            .decorations(false)
            .shadow(false)
            .focused(false)
            .skip_taskbar(true)
            .initialization_script_for_all_frames(include_str!("remote.js").replace("__TOKEN__", &token));
        // Uden for skærmen og ikke skjult: et skjult vindue har ingen størrelse på nogle systemer,
        // og så ville siden regne forkert, når den bliver indlæst.
        builder = builder.position(AWAY.x, AWAY.y);
        if label == LIVE {
            builder = builder.always_on_top(true);
        }
    }
    if cfg!(target_os = "macos") {
        // Uden Safaris navn tror mange sider, at browseren er for gammel.
        builder = builder.user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15");
    }
    let window = builder.build().map_err(|e| format!("Kunne ikke åbne prototypen: {e}"))?;
    let _ = window.set_zoom(zoom);
    Ok(Loading { window, loaded, token })
}

/// Nogle systemer melder også en fejlside som indlæst.
fn reachable(url: &str) -> bool {
    let Some(url) = Url::parse(url).ok() else { return false };
    let (Some(host), Some(port)) = (url.host_str(), url.port_or_known_default()) else { return false };
    let host = host.trim_matches(['[', ']']);
    // Bag en proxy kan der ikke spørges direkte.
    if ["HTTPS_PROXY", "https_proxy", "ALL_PROXY"].iter().any(|name| std::env::var_os(name).is_some()) && host != "localhost" && host != "127.0.0.1" {
        return true;
    }
    (host, port).to_socket_addrs().is_ok_and(|mut all| all.any(|a| TcpStream::connect_timeout(&a, Duration::from_secs(3)).is_ok()))
}

/// Pladsen på publikums skærm. Telefoner får lidt luft, så de ligner en telefon og ikke en stribe.
fn place(audience: (f64, f64), page: &Page) -> (f64, [f64; 4]) {
    let room = if page.width < page.height { 0.9 } else { 1.0 };
    let fit = (audience.0 / page.width).min(audience.1 / page.height) * room;
    let (w, h) = ((page.width * fit).floor(), (page.height * fit).floor());
    // Vinduet har hele pixels. Zoomen rettes ind efter dem, så siden ikke mister den sidste pixel.
    let zoom = (w / (page.width + 0.05)).min(h / (page.height + 0.05));
    (zoom, [((audience.0 - w) / 2.0).round(), ((audience.1 - h) / 2.0).round(), w, h])
}

/// Skærmens egne mål. Et vindue, der lige er flyttet, kan stadig melde sin gamle størrelse.
fn audience(app: &AppHandle) -> Option<(LogicalPosition<f64>, LogicalSize<f64>)> {
    let display = present::audience_display(app)?;
    // macOS regner i punkter. De andre i skærmens pixels.
    let scale = if cfg!(target_os = "macos") { 1.0 } else { app.get_webview_window("audience")?.scale_factor().ok()? };
    Some((LogicalPosition::new(display.x / scale, display.y / scale), LogicalSize::new(display.width / scale, display.height / scale)))
}

fn publish(app: &AppHandle, state: &'static str, index: usize, rect: Option<[f64; 4]>) {
    let _ = app.emit("prototype", Status { state, index, rect });
}

/// Indlæser prototypen i det skjulte, så snart slidet vises.
#[tauri::command(async)]
pub fn prototype_prepare(app: AppHandle, state: State<AppState>, page: Page, slide: String) -> Result<(), String> {
    let mut current = state.prototype.lock().unwrap();
    if state.session.lock().unwrap().is_none() || current.as_ref().is_some_and(|p| p.page == page && p.slide == slide) {
        return Ok(());
    }
    if current.as_ref().is_some_and(|p| p.open) {
        return Ok(());
    }
    *current = Some(start(&app, page, slide)?);
    Ok(())
}

fn start(app: &AppHandle, page: Page, slide: String) -> Result<Prototype, String> {
    let (_, size) = audience(app).ok_or("Publikums skærm er ikke fundet.")?;
    let (zoom, _) = place((size.width, size.height), &page);
    let Loading { loaded, token, .. } = build(app, LIVE, &page, zoom, false)?;
    Ok(Prototype { page, slide, number: number(), token, loaded, open: false })
}

/// Viser prototypen for publikum.
#[tauri::command(async)]
pub fn prototype_open(app: AppHandle, state: State<AppState>, page: Page, slide: String, index: usize) -> Result<(), String> {
    let (loaded, id) = {
        let mut current = state.prototype.lock().unwrap();
        if state.session.lock().unwrap().is_none() || current.as_ref().is_some_and(|p| p.open) {
            return Ok(());
        }
        if !current.as_ref().is_some_and(|p| p.page == page && p.slide == slide) || app.get_webview_window(LIVE).is_none() {
            *current = None;
            *current = Some(start(&app, page.clone(), slide)?);
        }
        let p = current.as_mut().unwrap();
        p.open = true;
        (p.loaded.clone(), p.number)
    };
    let (origin, size) = audience(&app).ok_or("Publikums skærm er ikke fundet.")?;
    let (zoom, rect) = place((size.width, size.height), &page);
    let share = [rect[0] / size.width, rect[1] / size.height, rect[2] / size.width, rect[3] / size.height];
    publish(&app, "opening", index, Some(share));

    let start = Instant::now();
    let still = || state.prototype.lock().unwrap().as_ref().is_some_and(|p| p.open && p.number == id);
    let online = reachable(&page.url);
    let mut told = false;
    // Billedet på slidet vokser først op til fuld størrelse.
    while start.elapsed() < Duration::from_millis(420) || !online || !loaded.load(Ordering::Relaxed) {
        if !still() {
            return Ok(());
        }
        if !told && (!online || start.elapsed() > Duration::from_secs(12)) && start.elapsed() > Duration::from_millis(420) {
            publish(&app, "failed", index, Some(share));
            told = true;
        }
        if !online && told {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(30));
    }
    let window = app.get_webview_window(LIVE).ok_or("Prototypen blev lukket.")?;
    let work = || -> tauri::Result<()> {
        window.set_position(LogicalPosition::new(origin.x + rect[0], origin.y + rect[1]))?;
        window.set_size(LogicalSize::new(rect[2], rect[3]))?;
        window.set_zoom(zoom)?;
        window.set_position(LogicalPosition::new(origin.x + rect[0], origin.y + rect[1]))?;
        // Publikums vindue kan være kommet foran i mellemtiden.
        window.set_always_on_top(false)?;
        window.set_always_on_top(true)
    };
    work().map_err(|e| format!("Kunne ikke vise prototypen: {e}"))?;
    if !still() {
        let _ = window.set_position(AWAY);
        return Ok(());
    }
    // Med to skærme bliver tastaturet på din egen.
    let _ = match app.get_webview_window("presenter") {
        Some(presenter) => presenter.set_focus(),
        None => window.set_focus(),
    };
    publish(&app, "live", index, Some(share));
    Ok(())
}

/// Tilbage til slidet. Prototypen beholder sin plads, hvis den bliver åbnet igen.
pub fn close(app: &AppHandle) {
    let state = app.state::<AppState>();
    let was_open = state.prototype.lock().unwrap().as_mut().is_some_and(|p| std::mem::take(&mut p.open));
    if !was_open {
        return;
    }
    if let Some(window) = app.get_webview_window(LIVE) {
        let _ = window.eval("document.querySelectorAll('video,audio').forEach(m=>m.pause())");
        let _ = window.set_position(AWAY);
    }
    publish(app, "closed", 0, None);
    if let Some(window) = app.get_webview_window("presenter").or_else(|| app.get_webview_window("audience")) {
        let _ = window.set_focus();
    }
}

/// Når slidet skifter, eller præsentationen stopper.
pub fn end(app: &AppHandle) {
    close(app);
    app.state::<AppState>().prototype.lock().unwrap().take();
    if let Some(window) = app.get_webview_window(LIVE) {
        let _ = window.destroy();
    }
}

/// Esc og clicker, når vinduet selv har fokus.
fn signal(app: &AppHandle, word: &str) {
    let (app, word) = (app.clone(), word.to_string());
    std::thread::spawn(move || {
        let open = app.state::<AppState>().prototype.lock().unwrap().as_ref().is_some_and(|p| p.open);
        match word.as_str() {
            _ if !open => {}
            "Escape" => close(&app),
            "PageDown" => present::act(&app, "next"),
            "PageUp" => present::act(&app, "previous"),
            _ => {}
        }
    });
}

#[tauri::command(async)]
pub fn prototype_close(app: AppHandle) {
    close(&app);
}

#[derive(Deserialize, Serialize)]
pub struct Input {
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    x: f64,
    #[serde(default)]
    y: f64,
    #[serde(default)]
    dx: f64,
    #[serde(default)]
    dy: f64,
    #[serde(default)]
    key: String,
    #[serde(default)]
    code: String,
    #[serde(default)]
    shift: bool,
    #[serde(default)]
    alt: bool,
    #[serde(default)]
    meta: bool,
    #[serde(default)]
    ctrl: bool,
}

/// Det, der bliver gjort på livebilledet. Punktet er en brøkdel af billedet.
#[tauri::command]
pub fn prototype_input(app: AppHandle, state: State<AppState>, mut input: Input) -> Result<(), String> {
    let token = {
        let current = state.prototype.lock().unwrap();
        let Some(p) = current.as_ref().filter(|p| p.open) else { return Ok(()) };
        input.x *= p.page.width;
        input.y *= p.page.height;
        p.token.clone()
    };
    let Some(window) = app.get_webview_window(LIVE) else { return Ok(()) };
    let message = serde_json::to_string(&input).map_err(|e| e.to_string())?;
    window.eval(format!("window.__offstageRemote?.('{token}',{message})")).map_err(|e| e.to_string())
}

/// "reload" starter forfra på linket, "back" går en side tilbage.
#[tauri::command(async)]
pub fn prototype_go(app: AppHandle, state: State<AppState>, to: String) -> Result<(), String> {
    let Some(window) = app.get_webview_window(LIVE) else { return Ok(()) };
    if to == "back" {
        return window.eval("history.back()").map_err(|e| e.to_string());
    }
    let url = state.prototype.lock().unwrap().as_ref().map(|p| p.page.url.clone()).ok_or("Prototypen er lukket.")?;
    window.navigate(Url::parse(&url).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

/// Livebilledet til din egen skærm.
#[tauri::command(async)]
pub fn prototype_frame(app: AppHandle) -> Result<tauri::ipc::Response, String> {
    let window = app.get_webview_window(LIVE).ok_or("Prototypen er lukket.")?;
    snapshot::picture(&window, Quality::Mirror).map(|(bytes, _)| tauri::ipc::Response::new(bytes))
}

/// Åbner prototypen i et almindeligt vindue, så man kan logge ind og se efter.
#[tauri::command(async)]
pub fn prototype_try(app: AppHandle, page: Page) -> Result<(), String> {
    let monitor = app.get_webview_window("main").and_then(|w| w.current_monitor().ok().flatten());
    let room = monitor.map(|m| m.size().to_logical::<f64>(m.scale_factor())).unwrap_or(LogicalSize::new(1440.0, 900.0));
    let zoom = (room.width * 0.9 / page.width).min(room.height * 0.82 / page.height).min(1.0);
    build(&app, TRY, &page, zoom, true).map(|_| ())
}

/// Tager det billede, der ligger på slidet, og gemmer det i præsentationen.
#[tauri::command(async)]
pub fn prototype_shoot(app: AppHandle, state: State<AppState>, page: Page, source: String) -> Result<String, String> {
    check(&app, &page)?;
    if !reachable(&page.url) {
        return Err("Siden kan ikke nås lige nu.".into());
    }
    let Loading { window, loaded, .. } = build(&app, SHOOT, &page, 1.0, false)?;
    let work = || {
        let start = Instant::now();
        while !loaded.load(Ordering::Relaxed) {
            if start.elapsed() > Duration::from_secs(20) {
                return Err("Siden var for længe om at blive indlæst.".to_string());
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        // Skrifttyper og det, siden selv henter bagefter.
        std::thread::sleep(Duration::from_millis(2500));
        let (bytes, mime) = snapshot::picture(&window, Quality::Large)?;
        crate::store_media(&state, &source, if mime == "image/png" { "a.png" } else { "a.jpg" }, bytes)
    };
    let found = work();
    let _ = window.destroy();
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_keeps_its_shape_on_every_screen() {
        let desktop = Page { url: String::new(), width: 1440.0, height: 900.0 };
        for screen in [(1920.0, 1080.0), (1280.0, 720.0), (1024.0, 768.0), (3840.0, 2160.0)] {
            let (zoom, [x, y, w, h]) = place(screen, &desktop);
            assert!((1440.0..1442.0).contains(&(w / zoom)) && (900.0..902.0).contains(&(h / zoom)));
            assert!(x >= 0.0 && y >= 0.0 && x + w <= screen.0 + 1.0 && y + h <= screen.1 + 1.0);
        }
        let phone = Page { url: String::new(), width: 390.0, height: 844.0 };
        let (_, [_, y, _, h]) = place((1920.0, 1080.0), &phone);
        assert!(y > 50.0 && h < 980.0);
    }
}
