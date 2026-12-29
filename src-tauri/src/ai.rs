//! Lader en AI på samme computer rette i den åbne præsentation. Slået fra, til du selv slår det til.
//! Forbindelsen lytter kun lokalt og kræver en nøgle, som kun din egen bruger kan læse.

use crate::AppState;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

const IDENTIFIER: &str = "dk.floweffekt.offstage";
const MAX_REQUEST: u64 = 20 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Serialize, Deserialize)]
struct Door {
    port: u16,
    key: String,
}

#[derive(Default)]
pub struct Ai {
    open: Mutex<Option<(u16, Arc<AtomicBool>)>>,
    waiting: Mutex<HashMap<u64, Sender<Result<Value, String>>>>,
    next: AtomicU64,
}

fn door_path() -> Option<PathBuf> {
    // Samme mappe som Tauris app_data_dir, men uden at appen skal være startet.
    dirs::data_dir().map(|dir| dir.join(IDENTIFIER).join("ai.json"))
}

fn write_door(door: &Door) -> std::io::Result<()> {
    let path = door_path().ok_or(std::io::ErrorKind::NotFound)?;
    std::fs::create_dir_all(path.parent().unwrap())?;
    let _ = std::fs::remove_file(&path);
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options.open(path)?.write_all(&serde_json::to_vec(door)?)
}

/// Kører i `--mcp`-processen.
pub fn call_app(tool: &str, arguments: &Value) -> Result<Value, String> {
    const CLOSED: &str = "Offstage is not open, or AI access is off. Ask the person to open Offstage, press AI at the top and turn it on.";
    let door: Door = door_path()
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .ok_or(CLOSED)?;
    let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, door.port)).map_err(|_| CLOSED)?;
    let _ = stream.set_read_timeout(Some(TIMEOUT + Duration::from_secs(5)));
    writeln!(stream, "{}", json!({ "key": door.key, "tool": tool, "arguments": arguments })).map_err(|_| CLOSED)?;
    let mut reply = String::new();
    BufReader::new(stream).read_line(&mut reply).map_err(|_| "Offstage did not answer in time.")?;
    let reply: Value = serde_json::from_str(&reply).map_err(|_| CLOSED)?;
    match reply["error"].as_str() {
        Some(error) => Err(error.into()),
        None => Ok(reply["content"].clone()),
    }
}

fn serve(app: &AppHandle, stream: TcpStream, key: &str) -> Option<()> {
    stream.set_read_timeout(Some(Duration::from_secs(10))).ok()?;
    let mut line = String::new();
    BufReader::new((&stream).take(MAX_REQUEST)).read_line(&mut line).ok()?;
    let request: Value = serde_json::from_str(&line).ok()?;
    let given = request["key"].as_str()?;
    let wrong = given.len() != key.len() || given.bytes().zip(key.bytes()).fold(0, |sum, (a, b)| sum | (a ^ b)) != 0;
    if wrong {
        return None;
    }

    let state = app.state::<AppState>();
    let id = state.ai.next.fetch_add(1, Ordering::Relaxed);
    let (sender, receiver) = channel();
    state.ai.waiting.lock().unwrap().insert(id, sender);
    let call = json!({ "id": id, "tool": request["tool"], "arguments": request["arguments"] });
    let result = match app.emit_to("main", "ai-call", call) {
        Ok(()) => receiver.recv_timeout(TIMEOUT).unwrap_or_else(|_| Err("Offstage did not answer in time.".into())),
        Err(error) => Err(error.to_string()),
    };
    state.ai.waiting.lock().unwrap().remove(&id);
    let reply = match result {
        Ok(content) => json!({ "content": content }),
        Err(error) => json!({ "error": error }),
    };
    writeln!(&stream, "{reply}").ok()
}

#[tauri::command]
pub fn ai_reply(state: State<AppState>, id: u64, content: Option<Value>, error: Option<String>) {
    if let Some(waiting) = state.ai.waiting.lock().unwrap().remove(&id) {
        let _ = waiting.send(match error {
            Some(error) => Err(error),
            None => Ok(content.unwrap_or_else(|| json!([]))),
        });
    }
}

#[tauri::command(async)]
pub fn ai_enable(app: AppHandle, state: State<AppState>, on: bool) -> Result<(), String> {
    close(&state.ai);
    if !on {
        return Ok(());
    }
    let failed = |e: std::io::Error| format!("Kunne ikke åbne for AI: {e}");
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(failed)?;
    let port = listener.local_addr().map_err(failed)?.port();
    let key = data_encoding::HEXLOWER.encode(&iroh::SecretKey::generate().to_bytes());
    write_door(&Door { port, key: key.clone() }).map_err(failed)?;
    let closed = Arc::new(AtomicBool::new(false));
    *state.ai.open.lock().unwrap() = Some((port, closed.clone()));
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            if closed.load(Ordering::Relaxed) {
                return;
            }
            let Ok(stream) = stream else { continue };
            let (app, key) = (app.clone(), key.clone());
            std::thread::spawn(move || serve(&app, stream, &key));
        }
    });
    Ok(())
}

pub fn close(ai: &Ai) {
    if let Some((port, closed)) = ai.open.lock().unwrap().take() {
        closed.store(true, Ordering::Relaxed);
        // Vækker tråden, så den opdager, at den skal stoppe.
        let _ = TcpStream::connect((Ipv4Addr::LOCALHOST, port));
        if let Some(path) = door_path() {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// Programmet, som AI-klienten skal starte.
#[tauri::command]
pub fn ai_program() -> Result<String, String> {
    std::env::current_exe().map(|p| p.to_string_lossy().into_owned()).map_err(|e| e.to_string())
}
