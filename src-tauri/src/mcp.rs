//! `offstage --mcp`: en MCP-server over stdin/stdout, som Claude, Cursor og andre selv starter.
//! Den viser værktøjerne og sender hvert kald videre til den åbne app (ai.rs).

use crate::ai;
use serde_json::{json, Value};
use std::io::{BufRead, Write};

/// Nyere klienter sender versionen med i hver besked. Ældre bruger `initialize`.
const MODERN: &str = "2026-07-28";
const LEGACY: &[&str] = &["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const VERSION_KEY: &str = "io.modelcontextprotocol/protocolVersion";

const INSTRUCTIONS: &str = include_str!("mcp-instructions.md");

fn tools() -> Value {
    serde_json::from_str(include_str!("mcp-tools.json")).expect("mcp-tools.json")
}

fn server_info() -> Value {
    json!({ "name": "offstage", "title": "Offstage", "version": env!("CARGO_PKG_VERSION") })
}

fn error(id: Value, code: i32, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

fn answer(message: &Value, call: &dyn Fn(&str, &Value) -> Result<Value, String>) -> Option<Value> {
    // Beskeder uden id er notifikationer og skal ikke besvares.
    let id = message.get("id").filter(|id| !id.is_null())?.clone();
    let Some(method) = message["method"].as_str() else { return Some(error(id, -32600, "Invalid request")) };
    let params = &message["params"];
    let version = params["_meta"][VERSION_KEY].as_str();
    if let Some(requested) = version.filter(|v| *v != MODERN && !LEGACY.contains(v)) {
        let mut supported = vec![MODERN];
        supported.extend(LEGACY);
        let mut reply = error(id, -32022, "Unsupported protocol version");
        reply["error"]["data"] = json!({ "supported": supported, "requested": requested });
        return Some(reply);
    }

    let mut result = match method {
        "server/discover" => json!({
            "supportedVersions": [MODERN, LEGACY[0]],
            "capabilities": { "tools": {} },
            "instructions": INSTRUCTIONS,
            "ttlMs": 3_600_000,
            "cacheScope": "public",
            "_meta": { "io.modelcontextprotocol/serverInfo": server_info() },
        }),
        "initialize" => {
            let requested = params["protocolVersion"].as_str().unwrap_or_default();
            json!({
                "protocolVersion": LEGACY.iter().find(|v| **v == requested).unwrap_or(&LEGACY[0]),
                "capabilities": { "tools": {} },
                "serverInfo": server_info(),
                "instructions": INSTRUCTIONS,
            })
        }
        "ping" => json!({}),
        "tools/list" => json!({ "tools": tools(), "ttlMs": 3_600_000, "cacheScope": "public" }),
        "tools/call" => {
            let name = params["name"].as_str().unwrap_or_default();
            if !tools().as_array().unwrap().iter().any(|t| t["name"] == name) {
                return Some(error(id, -32602, &format!("Unknown tool: {name}")));
            }
            match call(name, &params["arguments"]) {
                Ok(content) => json!({ "content": content, "isError": false }),
                Err(text) => json!({ "content": [{ "type": "text", "text": text }], "isError": true }),
            }
        }
        _ => return Some(error(id, -32601, "Method not found")),
    };
    if version == Some(MODERN) {
        result["resultType"] = "complete".into();
    }
    Some(json!({ "jsonrpc": "2.0", "id": id, "result": result }))
}

pub fn run() {
    let mut out = std::io::stdout().lock();
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { return };
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(message) => answer(&message, &ai::call_app),
            Err(_) => Some(error(Value::Null, -32700, "Parse error")),
        };
        if let Some(reply) = reply {
            if writeln!(out, "{reply}").and_then(|_| out.flush()).is_err() {
                return;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(message: Value) -> Option<Value> {
        answer(&message, &|name, _| if name == "get_slide" { Err("nej".into()) } else { Ok(json!([])) })
    }

    #[test]
    fn older_clients_use_initialize() {
        let reply = ask(json!({ "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18" } })).unwrap();
        assert_eq!(reply["result"]["protocolVersion"], "2025-06-18");
        assert!(reply["result"].get("resultType").is_none());
        assert!(ask(json!({ "method": "notifications/initialized" })).is_none());
    }

    #[test]
    fn newer_clients_send_the_version_each_time() {
        let meta = |v: &str| json!({ "_meta": { VERSION_KEY: v }, "name": "get_presentation", "arguments": {} });
        let reply = ask(json!({ "id": "a", "method": "server/discover", "params": meta(MODERN) })).unwrap();
        assert_eq!(reply["result"]["supportedVersions"][0], MODERN);
        let reply = ask(json!({ "id": 2, "method": "tools/call", "params": meta(MODERN) })).unwrap();
        assert_eq!(reply["result"]["resultType"], "complete");
        let reply = ask(json!({ "id": 3, "method": "tools/list", "params": meta("1900-01-01") })).unwrap();
        assert_eq!(reply["error"]["code"], -32022);
    }

    #[test]
    fn errors_reach_the_model() {
        let call = |name: &str| ask(json!({ "id": 1, "method": "tools/call", "params": { "name": name } })).unwrap();
        assert_eq!(call("get_slide")["result"]["isError"], true);
        assert_eq!(call("findes_ikke")["error"]["code"], -32602);
        assert_eq!(ask(json!({ "id": 1, "method": "x" })).unwrap()["error"]["code"], -32601);
    }
}
