//! Samarbejde direkte mellem computere. Værtens Mac er midtpunktet, og alt er krypteret af iroh.
//! Rust flytter kun beskeder og billeder. Selve fletningen sker i src/collab.

use crate::{deck, html, AppState};
use iroh::endpoint::{presets, Connection, RecvStream, SendStream};
use iroh::{Endpoint, EndpointAddr};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::ipc::{Channel, InvokeBody, InvokeResponseBody, Request};
use tauri::{AppHandle, Manager, State};
use tokio::sync::mpsc::{unbounded_channel, UnboundedReceiver, UnboundedSender};

const ALPN: &[u8] = b"offstage/1";
const PREFIX: &str = "offstage-";
const MAX_FRAME: usize = 64 * 1024 * 1024;
const MAX_ASSET: usize = 300 * 1024 * 1024;

const CLOSED_BY_HOST: u32 = 1;
const WRONG_CODE: u32 = 2;

/// Beskeder på ledningen. De to første sendes uændret videre til frontend.
mod kind {
    pub const SYNC: u8 = 1;
    pub const PRESENCE: u8 = 2;
    pub const LEFT: u8 = 3;
    pub const ANNOUNCE: u8 = 4;
    pub const REQUEST: u8 = 5;
    // Kun fra Rust til frontend:
    pub const JOINED: u8 = 10;
    pub const CONNECTED: u8 = 11;
    pub const RECONNECTING: u8 = 12;
    pub const ENDED: u8 = 13;
}

#[derive(Serialize, Deserialize)]
struct Invitation {
    address: EndpointAddr,
    secret: [u8; 16],
    /// Præsentationens id, så en gæst med en kopi kan få sine ændringer flettet ind.
    deck: String,
    /// Koden giver kun lov til at se med.
    view: bool,
}

#[derive(Serialize)]
pub struct Codes {
    edit: String,
    view: String,
}

#[derive(Serialize)]
pub struct Target {
    deck: String,
    view: bool,
}

#[derive(Clone, Serialize, Deserialize, PartialEq)]
pub struct Asset {
    key: String,
    length: u64,
    mark: u64,
}

type Frame = Arc<Vec<u8>>;

struct Peer {
    out: UnboundedSender<Frame>,
    connection: Connection,
}

pub struct Session {
    endpoint: Endpoint,
    host: bool,
    secret: [u8; 16],
    /// Den, der har den her i stedet, må kun se med.
    view_secret: [u8; 16],
    peers: Mutex<HashMap<u32, Peer>>,
    next_peer: AtomicU32,
    stopped: AtomicBool,
    frontend: Channel<InvokeResponseBody>,
    /// Filer, de andre har fået besked om. Pointeren afslører, om indholdet er skiftet ud.
    announced: Mutex<HashMap<String, usize>>,
    /// Filer, der er på vej hertil.
    pub expected: Mutex<HashMap<String, Asset>>,
}

/// Billigt fingeraftryk. Det skal kun afsløre, at en fil er skiftet ud.
fn mark(bytes: &[u8]) -> u64 {
    let ends = bytes.iter().take(4096).chain(bytes.iter().rev().take(4096));
    ends.fold(0xcbf2_9ce4_8422_2325, |hash, byte| (hash ^ u64::from(*byte)).wrapping_mul(0x0100_0000_01b3))
}

fn frame(kind: u8, from: u32, payload: &[u8]) -> Frame {
    let mut bytes = Vec::with_capacity(payload.len() + 5);
    bytes.push(kind);
    bytes.extend(from.to_le_bytes());
    bytes.extend(payload);
    Arc::new(bytes)
}

impl Session {
    fn tell_frontend(&self, frame: &Frame) {
        let _ = self.frontend.send(InvokeResponseBody::Raw(frame.to_vec()));
    }

    /// `to`: én deltager, eller 0 for alle. `except` får den ikke.
    fn send(&self, frame: Frame, to: u32, except: u32) {
        for (id, peer) in self.peers.lock().unwrap().iter() {
            if *id != except && (to == 0 || *id == to) {
                let _ = peer.out.send(frame.clone());
            }
        }
    }

    fn list_assets(&self, app: &AppHandle, only_new: bool) -> Vec<Asset> {
        let state = app.state::<AppState>();
        let open = state.open.lock().unwrap();
        let mut announced = self.announced.lock().unwrap();
        let mut list = Vec::new();
        for (key, bytes) in &open.assets {
            let pointer = Arc::as_ptr(bytes) as usize;
            if announced.insert(key.clone(), pointer) == Some(pointer) && only_new {
                continue;
            }
            list.push(Asset { key: key.clone(), length: bytes.len() as u64, mark: mark(bytes) });
        }
        list
    }

    /// Hvad mangler vi af det, den anden har? Værtens udgave af en fil vinder altid.
    fn wanted(&self, app: &AppHandle, offered: Vec<Asset>) -> Vec<Asset> {
        let state = app.state::<AppState>();
        let open = state.open.lock().unwrap();
        offered
            .into_iter()
            .filter(|a| {
                let allowed = deck::valid_asset_path(&a.key)
                    && html::ASSET_TYPES.contains(&html::extension(&a.key).as_str())
                    && a.length <= MAX_ASSET as u64;
                let have = open.assets.get(&a.key);
                allowed && have.is_none_or(|b| !self.host && (b.len() as u64 != a.length || mark(b) != a.mark))
            })
            .collect()
    }
}

async fn read_frame(stream: &mut RecvStream) -> Result<Vec<u8>, ()> {
    let mut length = [0u8; 4];
    stream.read_exact(&mut length).await.map_err(|_| ())?;
    let length = u32::from_le_bytes(length) as usize;
    if !(5..=MAX_FRAME).contains(&length) {
        return Err(());
    }
    let mut bytes = vec![0; length];
    stream.read_exact(&mut bytes).await.map_err(|_| ())?;
    Ok(bytes)
}

async fn write_frames(mut stream: SendStream, mut frames: UnboundedReceiver<Frame>) {
    while let Some(frame) = frames.recv().await {
        let length = (frame.len() as u32).to_le_bytes();
        if stream.write_all(&length).await.is_err() || stream.write_all(&frame).await.is_err() {
            return;
        }
    }
    let _ = stream.finish();
}

/// Hver fil får sin egen strøm, så et stort billede ikke bremser det, I skriver.
async fn send_assets(app: AppHandle, connection: Connection, wanted: Vec<Asset>) {
    for asset in wanted {
        let bytes = app.state::<AppState>().open.lock().unwrap().assets.get(&asset.key).cloned();
        let Some(bytes) = bytes else { continue };
        let Ok(mut stream) = connection.open_uni().await else { return };
        let head = (asset.key.len() as u16).to_le_bytes();
        let sent = stream.write_all(&head).await.is_ok()
            && stream.write_all(asset.key.as_bytes()).await.is_ok()
            && stream.write_all(&bytes).await.is_ok();
        if !sent || stream.finish().is_err() {
            return;
        }
    }
}

async fn receive_assets(app: AppHandle, session: Arc<Session>, connection: Connection) {
    while let Ok(mut stream) = connection.accept_uni().await {
        let (app, session) = (app.clone(), session.clone());
        tauri::async_runtime::spawn(async move {
            let mut length = [0u8; 2];
            stream.read_exact(&mut length).await.ok()?;
            let mut key = vec![0; u16::from_le_bytes(length) as usize];
            stream.read_exact(&mut key).await.ok()?;
            let key = String::from_utf8(key).ok()?;
            // Kun filer, vi selv har bedt om.
            let asset = session.expected.lock().unwrap().get(&key).cloned()?;
            let bytes = stream.read_to_end(MAX_ASSET).await.ok();
            session.expected.lock().unwrap().remove(&key);
            let bytes = bytes.filter(|b| b.len() as u64 == asset.length && mark(b) == asset.mark)?;
            if !session.stopped.load(Ordering::Relaxed) {
                let state = app.state::<AppState>();
                state.open.lock().unwrap().assets.insert(key, Arc::new(bytes));
                state.arrived.notify_all();
            }
            Some(())
        });
    }
}

/// Kører, til forbindelsen ryger. `me` er deltagerens nummer hos værten, og 0 hos en gæst.
async fn talk(app: &AppHandle, session: &Arc<Session>, peer: u32, viewer: bool, connection: Connection, send: SendStream, mut recv: RecvStream) {
    let (out, frames) = unbounded_channel();
    let writer = tauri::async_runtime::spawn(write_frames(send, frames));
    let receiver = tauri::async_runtime::spawn(receive_assets(app.clone(), session.clone(), connection.clone()));
    let offer = serde_json::to_vec(&session.list_assets(app, false)).unwrap_or_default();
    let _ = out.send(frame(kind::ANNOUNCE, 0, &offer));
    session.peers.lock().unwrap().insert(peer, Peer { out: out.clone(), connection: connection.clone() });
    session.tell_frontend(&frame(if session.host { kind::JOINED } else { kind::CONNECTED }, peer, &[]));

    while let Ok(mut bytes) = read_frame(&mut recv).await {
        match bytes[0] {
            // Den, der kun ser med, kan hente og vise sin markør, men aldrig ændre noget.
            kind::SYNC | kind::ANNOUNCE if viewer => {}
            kind::SYNC | kind::PRESENCE | kind::LEFT => {
                if session.host {
                    if bytes[0] == kind::LEFT {
                        continue;
                    }
                    // En gæst må ikke udgive sig for at være en anden.
                    bytes[1..5].copy_from_slice(&peer.to_le_bytes());
                }
                let message = Arc::new(bytes);
                if session.host {
                    session.send(message.clone(), 0, peer);
                }
                session.tell_frontend(&message);
            }
            kind::ANNOUNCE => {
                let wanted = session.wanted(app, serde_json::from_slice(&bytes[5..]).unwrap_or_default());
                if !wanted.is_empty() {
                    session.expected.lock().unwrap().extend(wanted.iter().map(|a| (a.key.clone(), a.clone())));
                    let _ = out.send(frame(kind::REQUEST, 0, &serde_json::to_vec(&wanted).unwrap_or_default()));
                }
            }
            kind::REQUEST => {
                let wanted = serde_json::from_slice(&bytes[5..]).unwrap_or_default();
                tauri::async_runtime::spawn(send_assets(app.clone(), connection.clone(), wanted));
            }
            _ => {}
        }
    }
    session.peers.lock().unwrap().remove(&peer);
    session.expected.lock().unwrap().clear();
    app.state::<AppState>().arrived.notify_all();
    writer.abort();
    receiver.abort();
}

async fn welcome(app: AppHandle, session: Arc<Session>, incoming: iroh::endpoint::Incoming) {
    let Ok(connection) = incoming.await else { return };
    let greeting = tokio::time::timeout(Duration::from_secs(10), async {
        let (send, mut recv) = connection.accept_bi().await.ok()?;
        let mut secret = [0u8; 16];
        recv.read_exact(&mut secret).await.ok()?;
        // Sammenlign alle bytes, så svartiden ikke røber noget.
        let is = |right: [u8; 16]| secret.iter().zip(right).fold(0, |sum, (a, b)| sum | (a ^ b)) == 0;
        let (edit, view) = (is(session.secret), is(session.view_secret));
        (edit || view).then_some((send, recv, !edit))
    });
    let Ok(Some((mut send, recv, viewer))) = greeting.await else {
        connection.close(WRONG_CODE.into(), b"");
        return;
    };
    if send.write_all(&[1]).await.is_err() {
        return;
    }
    let peer = session.next_peer.fetch_add(1, Ordering::Relaxed);
    talk(&app, &session, peer, viewer, connection, send, recv).await;
    let left = frame(kind::LEFT, peer, &[]);
    session.send(left.clone(), 0, 0);
    session.tell_frontend(&left);
}

async fn connect(endpoint: &Endpoint, invitation: &Invitation) -> Result<(Connection, SendStream, RecvStream), String> {
    let attempt = async {
        let connection = endpoint.connect(invitation.address.clone(), ALPN).await.map_err(|e| e.to_string())?;
        let (mut send, mut recv) = connection.open_bi().await.map_err(|e| e.to_string())?;
        send.write_all(&invitation.secret).await.map_err(|e| e.to_string())?;
        let mut answer = [0u8; 1];
        if recv.read_exact(&mut answer).await.is_err() {
            return Err(closed_code(&connection).map_or("Forbindelsen røg.".into(), |code| match code {
                WRONG_CODE => "Koden passer ikke længere. Bed om en ny.".into(),
                _ => "Værten har stoppet samarbejdet.".to_string(),
            }));
        }
        Ok((connection, send, recv))
    };
    match tokio::time::timeout(Duration::from_secs(20), attempt).await {
        Ok(result) => result,
        Err(_) => Err("Kunne ikke få forbindelse. Er værtens Offstage åben, og har I begge internet?".into()),
    }
}

fn closed_code(connection: &Connection) -> Option<u32> {
    match connection.close_reason() {
        Some(iroh::endpoint::ConnectionError::ApplicationClosed(close)) => u64::from(close.error_code).try_into().ok(),
        _ => None,
    }
}

/// Nye billeder kommer mange steder fra (import, skrifttyper, udklipsholder), så de findes ved at kigge efter.
async fn watch_assets(app: AppHandle, session: Arc<Session>) {
    while !session.stopped.load(Ordering::Relaxed) {
        tokio::time::sleep(Duration::from_millis(250)).await;
        let fresh = session.list_assets(&app, true);
        if !fresh.is_empty() {
            session.send(frame(kind::ANNOUNCE, 0, &serde_json::to_vec(&fresh).unwrap_or_default()), 0, 0);
        }
    }
}

fn activate(app: &AppHandle, session: Arc<Session>) {
    *app.state::<AppState>().collab.lock().unwrap() = Some(session.clone());
    tauri::async_runtime::spawn(watch_assets(app.clone(), session));
}

fn new_session(endpoint: Endpoint, host: bool, secret: [u8; 16], view_secret: [u8; 16], frontend: Channel<InvokeResponseBody>) -> Arc<Session> {
    Arc::new(Session {
        endpoint,
        host,
        secret,
        view_secret,
        peers: Mutex::default(),
        next_peer: AtomicU32::new(1),
        stopped: AtomicBool::new(false),
        frontend,
        announced: Mutex::default(),
        expected: Mutex::default(),
    })
}

fn random_secret() -> [u8; 16] {
    let key = iroh::SecretKey::generate().to_bytes();
    key[..16].try_into().unwrap()
}

#[tauri::command]
pub async fn collab_host(app: AppHandle, deck: String, channel: Channel<InvokeResponseBody>) -> Result<Codes, String> {
    end(&app).await;
    let endpoint = Endpoint::builder(presets::N0)
        .alpns(vec![ALPN.to_vec()])
        .bind()
        .await
        .map_err(|e| format!("Kunne ikke starte samarbejdet: {e}"))?;
    // Uden internet virker koden stadig på samme netværk.
    let _ = tokio::time::timeout(Duration::from_secs(6), endpoint.online()).await;
    let address = endpoint.addr();
    let invitation = Invitation { address: address.clone(), secret: random_secret(), deck: deck.clone(), view: false };
    let viewing = Invitation { address, secret: random_secret(), deck, view: true };
    let session = new_session(endpoint.clone(), true, invitation.secret, viewing.secret, channel);
    activate(&app, session.clone());
    tauri::async_runtime::spawn(async move {
        while let Some(incoming) = endpoint.accept().await {
            tauri::async_runtime::spawn(welcome(app.clone(), session.clone(), incoming));
        }
    });
    Ok(Codes { edit: encode(&invitation)?, view: encode(&viewing)? })
}

fn encode(invitation: &Invitation) -> Result<String, String> {
    let bytes = postcard::to_allocvec(invitation).map_err(|e| e.to_string())?;
    Ok(format!("{PREFIX}{}", data_encoding::BASE64URL_NOPAD.encode(&bytes)))
}

fn decode(code: &str) -> Result<Invitation, String> {
    let clean: String = code.split_whitespace().collect();
    clean
        .strip_prefix(PREFIX)
        .and_then(|c| data_encoding::BASE64URL_NOPAD.decode(c.as_bytes()).ok())
        .and_then(|bytes| postcard::from_bytes(&bytes).ok())
        .ok_or_else(|| "Det ligner ikke en kode fra Offstage. Kopiér hele koden, og tjek, at I har den samme version.".into())
}

#[tauri::command]
pub fn collab_deck(code: String) -> Result<Target, String> {
    decode(&code).map(|i| Target { deck: i.deck, view: i.view })
}

#[tauri::command]
pub async fn collab_join(app: AppHandle, code: String, fresh: bool, channel: Channel<InvokeResponseBody>) -> Result<(), String> {
    let invitation = decode(&code)?;
    end(&app).await;
    let endpoint = Endpoint::bind(presets::N0).await.map_err(|e| format!("Kunne ikke starte samarbejdet: {e}"))?;
    let first = match connect(&endpoint, &invitation).await {
        Ok(first) => first,
        Err(error) => {
            endpoint.close().await;
            return Err(error);
        }
    };
    if fresh {
        // Ellers ville billeder fra det, du havde åbent, blive delt med de andre.
        *app.state::<AppState>().open.lock().unwrap() = Default::default();
    }
    let session = new_session(endpoint.clone(), false, invitation.secret, invitation.secret, channel);
    activate(&app, session.clone());
    tauri::async_runtime::spawn(async move {
        let mut next = Some(first);
        loop {
            if let Some((connection, send, recv)) = next.take() {
                talk(&app, &session, 0, false, connection.clone(), send, recv).await;
                if closed_code(&connection).is_some() {
                    break;
                }
            }
            if session.stopped.load(Ordering::Relaxed) {
                return;
            }
            session.tell_frontend(&frame(kind::RECONNECTING, 0, &[]));
            tokio::time::sleep(Duration::from_secs(2)).await;
            if session.stopped.load(Ordering::Relaxed) {
                return;
            }
            next = connect(&endpoint, &invitation).await.ok();
        }
        session.tell_frontend(&frame(kind::ENDED, 0, &[]));
    });
    Ok(())
}

/// Rå bytes: [slags][til, 4 bytes][indhold].
#[tauri::command]
pub fn collab_send(state: State<AppState>, request: Request<'_>) {
    let InvokeBody::Raw(bytes) = request.body() else { return };
    let (Some(kind), Some(to)) = (bytes.first(), bytes.get(1..5)) else { return };
    if let Some(session) = state.collab.lock().unwrap().as_ref() {
        let to = u32::from_le_bytes(to.try_into().unwrap());
        session.send(frame(*kind, 0, &bytes[5..]), to, u32::MAX);
    }
}

#[tauri::command]
pub async fn collab_stop(app: AppHandle) {
    end(&app).await;
}

pub async fn end(app: &AppHandle) {
    let session = app.state::<AppState>().collab.lock().unwrap().take();
    let Some(session) = session else { return };
    session.stopped.store(true, Ordering::Relaxed);
    app.state::<AppState>().arrived.notify_all();
    for (_, peer) in session.peers.lock().unwrap().drain() {
        peer.connection.close(CLOSED_BY_HOST.into(), b"");
    }
    let _ = tokio::time::timeout(Duration::from_secs(3), session.endpoint.close()).await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_survives_line_breaks() {
        let invitation = Invitation { address: EndpointAddr::new(iroh::SecretKey::generate().public()), secret: [7; 16], deck: "d".into(), view: true };
        let code = encode(&invitation).unwrap();
        let (a, b) = code.split_at(30);
        assert!(decode(&format!(" {a}\n{b} ")).unwrap().address == invitation.address);
        assert!(decode(&code).unwrap().view);
        assert!(decode("offstage-abc").is_err() && decode("https://x.dk").is_err());
    }

    #[test]
    fn marks_follow_content() {
        assert_eq!(mark(b"abc"), mark(b"abc"));
        assert_ne!(mark(b"abc"), mark(b"abd"));
    }
}
