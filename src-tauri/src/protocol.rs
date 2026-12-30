//! slide://localhost/s/<source>/<sti>: serverer kun indhold fra den åbne præsentation.

use crate::{deck, html, library, AppState};
use percent_encoding::percent_decode_str;
use std::time::{Duration, Instant};
use tauri::http::{header, Request, Response, StatusCode};

const SLIDE_PREFIX: &str = "__slide-";

fn mime(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or("").to_lowercase().as_str() {
        "html" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "aac" => "audio/aac",
        "flac" => "audio/flac",
        _ => "application/octet-stream",
    }
}

/// "bytes=a-b" som (start, slut), begge inklusive. Safari kræver det for video.
fn range(value: &str, length: usize) -> Option<(usize, usize)> {
    let (start, end) = value.strip_prefix("bytes=")?.split_once('-')?;
    let last = length.checked_sub(1)?;
    let (start, end) = match (start, end) {
        ("", suffix) => (length.saturating_sub(suffix.parse().ok()?), last),
        (start, "") => (start.parse().ok()?, last),
        (start, end) => (start.parse().ok()?, end.parse::<usize>().ok()?.min(last)),
    };
    (start <= end).then_some((start, end))
}

/// Uforudsigelig, så et slide ikke kan gætte den og køre sine egne scripts i editoren.
fn nonce() -> String {
    use std::hash::{BuildHasher, RandomState};
    format!("{:016x}{:016x}", RandomState::new().hash_one(0), RandomState::new().hash_one(1))
}

fn key_of(request: &Request<Vec<u8>>) -> Option<String> {
    let path = percent_decode_str(request.uri().path()).decode_utf8_lossy().into_owned();
    path.strip_prefix("/s/").filter(|p| deck::valid_asset_path(p)).map(str::to_string)
}

fn slide_id(key: &str) -> Option<&str> {
    key.rsplit('/').next()?.strip_prefix(SLIDE_PREFIX)?.strip_suffix(".html")
}

/// /p/<slags>/<id>/<source>/<sti>: forhåndsvisninger på startsiden.
pub fn is_preview(request: &Request<Vec<u8>>) -> bool {
    request.uri().path().starts_with("/p/")
}

pub fn preview(app: &tauri::AppHandle, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = percent_decode_str(request.uri().path()).decode_utf8_lossy().into_owned();
    let key = path.strip_prefix("/p/").filter(|p| deck::valid_asset_path(p));
    let found = key.and_then(|key| Some((key, library::preview(app, key, slide_id(key))?)));
    let response = Response::builder().header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*").header(header::CACHE_CONTROL, "no-store");
    let body = found.and_then(|(key, found)| match found {
        library::Preview::Asset(bytes) => Some((key, bytes)),
        library::Preview::Slide(found) => {
            let (deck, id) = *found;
            let slide = deck.slides.iter().find(|s| s.id == id)?;
            Some((key, html::render(deck.sources.get(&slide.source)?, slide, html::Mode::Still, &nonce(), deck.look.as_ref(), "", deck.foot(&slide.id).as_ref()).into_bytes()))
        }
    });
    match body {
        Some((key, bytes)) => response.header(header::CONTENT_TYPE, mime(key)).body(bytes).unwrap(),
        None => response.status(StatusCode::NOT_FOUND).body(Vec::new()).unwrap(),
    }
}

/// Et billede fra en anden deltager kan være på vej, når slidet allerede vises.
pub fn must_wait(state: &AppState, request: &Request<Vec<u8>>) -> bool {
    let Some(key) = key_of(request) else { return false };
    // Låsene tages hver for sig, fordi wait_for tager dem i modsat rækkefølge.
    let active = state.collab.lock().unwrap().is_some();
    if state.draft.lock().unwrap().as_ref().is_some_and(|d| d.assets.contains_key(&key)) {
        return false;
    }
    active && slide_id(&key).is_none() && !state.open.lock().unwrap().assets.contains_key(&key)
}

fn wait_for(state: &AppState, key: &str) {
    let start = Instant::now();
    let mut open = state.open.lock().unwrap();
    while !open.assets.contains_key(key) {
        let Some(session) = state.collab.lock().unwrap().clone() else { return };
        // Er filen annonceret, er den på vej. Ellers ventes kun kort på besked om den.
        let patience = if session.expected.lock().unwrap().contains_key(key) { 120 } else { 4 };
        if start.elapsed() > Duration::from_secs(patience) {
            return;
        }
        open = state.arrived.wait_timeout(open, Duration::from_millis(300)).unwrap().0;
    }
}

pub fn respond(state: &AppState, request: &Request<Vec<u8>>, wait: bool) -> Response<Vec<u8>> {
    // Iframes er isolerede og har ingen origin, så skrifttyper og moduler kræver CORS.
    let base = || {
        Response::builder()
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(header::CACHE_CONTROL, "no-store")
            .header(header::ACCEPT_RANGES, "bytes")
    };
    let not_found = || base().status(StatusCode::NOT_FOUND).body(Vec::new()).unwrap();

    let Some(key) = key_of(request) else { return not_found() };
    let file = key.rsplit('/').next().unwrap_or_default();
    if let Some(id) = slide_id(&key) {
        let draft = state.draft.lock().unwrap();
        let open = state.open.lock().unwrap();
        let decks = [Some(&open.deck), open.showing.as_ref(), draft.as_ref().map(|d| &d.deck)];
        let found = decks.into_iter().flatten().find_map(|d| {
            let slide = d.slides.iter().find(|s| s.id == id)?;
            Some((slide, d.sources.get(&slide.source)?, d.look.as_ref(), d.foot(id)))
        });
        let Some((slide, source, look, foot)) = found else { return not_found() };
        let query = request.uri().query().unwrap_or_default();
        let mode = match query {
            q if q.contains("&probe") => html::Mode::Probe,
            q if q.contains("&capture") => html::Mode::Capture,
            q if q.contains("&inspect") => html::Mode::Inspect,
            q if q.contains("&code") => html::Mode::Code,
            q if q.contains("&edit") => html::Mode::Edit,
            q if q.contains("&still") => html::Mode::Still,
            q if q.contains("&steps") => html::Mode::Steps,
            _ => html::Mode::Live,
        };
        let only = query.split("&only=").nth(1).unwrap_or_default().split('&').next().filter(|id| deck::valid_id(id)).unwrap_or_default();
        let body = html::render(source, slide, mode, &nonce(), look, only, foot.as_ref()).into_bytes();
        return base().header(header::CONTENT_TYPE, mime(file)).body(body).unwrap();
    }

    if wait {
        wait_for(state, &key);
    }
    let draft = || state.draft.lock().unwrap().as_ref()?.assets.get(&key).cloned();
    let opened = state.open.lock().unwrap().assets.get(&key).cloned();
    let Some(bytes) = opened.or_else(draft) else { return not_found() };
    let response = base().header(header::CONTENT_TYPE, mime(file));
    let wanted = request.headers().get(header::RANGE).and_then(|v| v.to_str().ok());
    match wanted.and_then(|v| range(v, bytes.len())) {
        Some((start, end)) => response
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{}", bytes.len()))
            .body(bytes[start..=end].to_vec())
            .unwrap(),
        None => response.body(bytes.to_vec()).unwrap(),
    }
}

#[cfg(test)]
mod tests {
    use super::range;

    #[test]
    fn ranges() {
        assert_eq!(range("bytes=0-1", 10), Some((0, 1)));
        assert_eq!(range("bytes=5-", 10), Some((5, 9)));
        assert_eq!(range("bytes=-3", 10), Some((7, 9)));
        assert_eq!(range("bytes=2-99", 10), Some((2, 9)));
        assert_eq!(range("bytes=10-", 10), None);
        assert_eq!(range("bytes=0-", 0), None);
    }
}
