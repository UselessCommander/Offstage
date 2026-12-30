//! Telefonen som fjernbetjening. En lille side på det lokale netværk, som kun virker med den hemmelige adresse i QR-koden.
//! Telefonen kan skifte slide, pege og læse noter, men aldrig røre filer eller resten af appen.

use crate::{present, snapshot, AppState};
use serde::Serialize;
use std::io::{Read, Write};
use std::net::{IpAddr, TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

const PAGE: &str = include_str!("phone.html");
const MOST_CONNECTIONS: usize = 24;
const ACTIONS: &[&str] = &["next", "previous", "black", "pause", "laser:on", "laser:off"];

pub struct Phone {
    address: String,
    stopped: Arc<AtomicBool>,
}

#[derive(Serialize)]
pub struct Info {
    address: String,
    /// QR-koden som SVG.
    picture: String,
}

/// Den adresse, computeren har på netværket. Der bliver ikke sendt noget.
fn own_address() -> Option<IpAddr> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:9").ok()?;
    socket.local_addr().ok().map(|a| a.ip()).filter(|ip| !ip.is_loopback() && !ip.is_unspecified())
}

fn info(address: &str) -> Result<Info, String> {
    let code = qrcode::QrCode::new(address).map_err(|e| e.to_string())?;
    let picture = code.render::<qrcode::render::svg::Color>().min_dimensions(260, 260).build();
    Ok(Info { address: address.into(), picture: picture[picture.find("<svg").unwrap_or(0)..].to_string() })
}

#[tauri::command(async)]
pub fn phone_start(app: AppHandle, state: State<AppState>) -> Result<Info, String> {
    let mut phone = state.phone.lock().unwrap();
    if let Some(phone) = phone.as_ref() {
        return info(&phone.address);
    }
    let ip = own_address().ok_or("Computeren er ikke på et netværk. Slå wi-fi til, og prøv igen.")?;
    let listener = TcpListener::bind("0.0.0.0:0").map_err(|e| format!("Kunne ikke starte fjernbetjeningen: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let token = snapshot::secret();
    let address = format!("http://{ip}:{port}/{token}");
    let stopped = Arc::new(AtomicBool::new(false));
    let result = info(&address)?;
    *phone = Some(Phone { address, stopped: stopped.clone() });
    std::thread::spawn(move || {
        let open = Arc::new(AtomicUsize::new(0));
        for stream in listener.incoming().flatten() {
            if stopped.load(Ordering::Relaxed) {
                return;
            }
            if open.load(Ordering::Relaxed) >= MOST_CONNECTIONS {
                continue;
            }
            open.fetch_add(1, Ordering::Relaxed);
            let (app, token, stopped, open) = (app.clone(), token.clone(), stopped.clone(), open.clone());
            std::thread::spawn(move || {
                let _ = serve(&app, stream, &token, &stopped);
                open.fetch_sub(1, Ordering::Relaxed);
            });
        }
    });
    Ok(result)
}

#[tauri::command(async)]
pub fn phone_stop(state: State<AppState>) {
    if let Some(phone) = state.phone.lock().unwrap().take() {
        phone.stopped.store(true, Ordering::Relaxed);
        // Vækker tråden, så porten bliver lukket nu.
        let port = phone.address.rsplit(':').next().and_then(|p| p.split('/').next()).unwrap_or_default().to_string();
        let _ = TcpStream::connect(format!("127.0.0.1:{port}"));
    }
}

#[tauri::command]
pub fn phone_info(state: State<AppState>) -> Option<Info> {
    state.phone.lock().unwrap().as_ref().and_then(|p| info(&p.address).ok())
}

struct Request {
    method: String,
    path: String,
    body: String,
}

fn read(stream: &mut TcpStream) -> Option<Request> {
    stream.set_read_timeout(Some(Duration::from_secs(5))).ok()?;
    let mut bytes = Vec::new();
    let mut buffer = [0u8; 2048];
    let end = loop {
        let n = stream.read(&mut buffer).ok().filter(|n| *n > 0)?;
        bytes.extend_from_slice(&buffer[..n]);
        if let Some(at) = bytes.windows(4).position(|w| w == b"\r\n\r\n") {
            break at;
        }
        if bytes.len() > 16 * 1024 {
            return None;
        }
    };
    let head = String::from_utf8_lossy(&bytes[..end]).into_owned();
    let mut lines = head.lines();
    let mut first = lines.next()?.split(' ');
    let (method, path) = (first.next()?.to_string(), first.next()?.to_string());
    let length = lines
        .filter_map(|l| l.split_once(':'))
        .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
        .and_then(|(_, v)| v.trim().parse::<usize>().ok())
        .unwrap_or(0);
    if length > 200 {
        return None;
    }
    let mut body = bytes[end + 4..].to_vec();
    while body.len() < length {
        let n = stream.read(&mut buffer).ok().filter(|n| *n > 0)?;
        body.extend_from_slice(&buffer[..n]);
    }
    Some(Request { method, path, body: String::from_utf8_lossy(&body[..length]).into_owned() })
}

fn answer(stream: &mut TcpStream, status: &str, kind: &str, body: &str) -> std::io::Result<()> {
    let policy = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'";
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nContent-Security-Policy: {policy}\r\nReferrer-Policy: no-referrer\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
}

/// Den del af adressen, der kommer efter nøglen.
fn after_token<'a>(path: &'a str, token: &str) -> Option<&'a str> {
    let rest = path.strip_prefix('/')?;
    let (given, rest) = rest.split_at_checked(token.len())?;
    // Sammenlign alle bytes, så svartiden ikke røber noget.
    let wrong = given.bytes().zip(token.bytes()).fold(0, |sum, (a, b)| sum | (a ^ b));
    (wrong == 0 && (rest.is_empty() || rest.starts_with('/'))).then_some(rest)
}

fn point(text: &str) -> Option<(f64, f64)> {
    let (x, y) = text.split_once(',')?;
    let inside = |v: &str| v.parse::<f64>().ok().filter(|v| (0.0..=1.0).contains(v));
    Some((inside(x)?, inside(y)?))
}

fn serve(app: &AppHandle, mut stream: TcpStream, token: &str, stopped: &AtomicBool) -> std::io::Result<()> {
    stream.set_write_timeout(Some(Duration::from_secs(10)))?;
    let Some(request) = read(&mut stream) else { return Ok(()) };
    let Some(rest) = after_token(&request.path, token) else { return answer(&mut stream, "404 Not Found", "text/plain", "") };
    match (request.method.as_str(), rest) {
        ("GET", "" | "/") => answer(&mut stream, "200 OK", "text/html; charset=utf-8", PAGE),
        ("GET", "/events") => events(app, stream, stopped),
        ("POST", "/act") => {
            if let Some((x, y)) = request.body.strip_prefix("point:").and_then(point) {
                let _ = app.emit("laser", serde_json::json!({ "from": "phone", "at": { "x": x, "y": y } }));
            } else if ACTIONS.contains(&request.body.as_str()) {
                present::act(app, &request.body);
            }
            answer(&mut stream, "204 No Content", "text/plain", "")
        }
        _ => answer(&mut stream, "404 Not Found", "text/plain", ""),
    }
}

fn events(app: &AppHandle, mut stream: TcpStream, stopped: &AtomicBool) -> std::io::Result<()> {
    write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n")?;
    let mut last = String::new();
    let mut told = Instant::now();
    while !stopped.load(Ordering::Relaxed) {
        let (mark, state) = state(app);
        if mark != last || told.elapsed() > Duration::from_secs(8) {
            write!(stream, "data: {state}\n\n")?;
            stream.flush()?;
            last = mark;
            told = Instant::now();
        }
        std::thread::sleep(Duration::from_millis(80));
    }
    Ok(())
}

/// Tiden ændrer sig hele tiden, så den første tekst siger, om der er sket noget andet.
fn state(app: &AppHandle) -> (String, String) {
    let state = app.state::<AppState>();
    let Some(view) = present::present_view(state.clone()) else { return (String::new() + "-", "{\"active\":false}".into()) };
    let open = state.open.lock().unwrap();
    let slides = open.showing.as_ref().map_or(&[][..], |d| &d.slides);
    let mut value = serde_json::to_value(&view).unwrap_or_default();
    value["active"] = true.into();
    value["notes"] = slides.get(value["index"].as_u64().unwrap_or(0) as usize).map_or("", |s| s.notes.as_str()).into();
    value["next"] = value["next"].as_u64().and_then(|i| slides.get(i as usize)).map(|s| title(&s.html)).into();
    let text = value.to_string();
    value["elapsed"] = 0.into();
    (value.to_string(), text)
}

/// Overskriften, eller de første ord.
fn title(html: &str) -> String {
    use scraper::{Html, Selector};
    let document = Html::parse_fragment(html);
    let heading = document.select(&Selector::parse("h1, h2, h3").unwrap()).next().map(|h| h.text().collect::<String>());
    let text = heading.filter(|h| !h.trim().is_empty()).unwrap_or_else(|| document.root_element().text().collect());
    let short: String = text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(60).collect();
    if short.is_empty() { "Slide uden tekst".into() } else { short }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_whole_token_opens() {
        assert_eq!(after_token("/abc", "abc"), Some(""));
        assert_eq!(after_token("/abc/act", "abc"), Some("/act"));
        for wrong in ["/abd", "/ab", "/", "abc", "/abcd", "/æbc"] {
            assert_eq!(after_token(wrong, "abc"), None, "{wrong}");
        }
    }

    #[test]
    fn points_must_be_on_the_slide() {
        assert_eq!(point("0.5,1"), Some((0.5, 1.0)));
        assert!(point("2,0").is_none() && point("NaN,0").is_none() && point("1").is_none());
    }

    #[test]
    fn titles_are_short() {
        assert_eq!(title("<section><p>x</p><h2>En  <b>god</b> titel</h2></section>"), "En god titel");
        assert_eq!(title("<section></section>"), "Slide uden tekst");
    }
}
