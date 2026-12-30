//! Import af HTML. Siden bor i en kladde, mens den bliver undersøgt, så den åbne
//! præsentation er urørt, til man har valgt, hvad der skal ske.

use crate::deck::{Assets, Deck, Own};
use crate::html::{self, Split};
use crate::{new_id, AppState};
use regex::Regex;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::LazyLock;
use tauri::State;

pub struct Draft {
    source: String,
    text: String,
    folder: Option<PathBuf>,
    title: String,
    /// CSS, som sidens scripts har lavet, fx Tailwind.
    styles: Vec<String>,
    pub deck: Deck,
    pub assets: Assets,
}

#[derive(Serialize)]
pub struct Read {
    /// Hele siden som ét slide.
    deck: Deck,
    warnings: Vec<String>,
    scripts: bool,
    /// Kildekode, som en browser ikke kan vise.
    code: bool,
    text: String,
}

static FENCE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)```[ \t]*[\w-]*[ \t]*\r?\n(.*?)\r?\n?[ \t]*```").unwrap());
static MODULE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"^\s*(import\s+[\w{*'"]|export\s+(default|const|function)|(const|let|function)\s+\w+|['"]use client['"]|<template[\s>]|<script setup)"#).unwrap());

/// Chatbots pakker ofte koden ind i ``` og lidt snak.
fn unfence(text: &str) -> &str {
    if text.trim_start().starts_with('<') {
        return text;
    }
    let longest = FENCE.captures_iter(text).filter_map(|c| c.get(1)).max_by_key(|m| m.len());
    longest.map_or(text, |m| m.as_str())
}

fn split(draft: &Draft, how: Split) -> Deck {
    // Det første id går til kilden. Den er den samme hver gang, for filerne hører til den.
    let mut first = Some(draft.source.clone());
    let mut deck = html::import(&draft.text, &draft.title, how, || first.take().unwrap_or_else(new_id));
    if let Some(source) = deck.sources.get_mut(&draft.source) {
        for css in &draft.styles {
            source.head.push_str(&format!("<style>{}</style>", css.replace("</style", "<\\/style")));
        }
    }
    deck
}

fn read(state: &AppState, mut draft: Draft) -> Read {
    let warnings = html::collect_assets(&draft.text, draft.folder.as_deref(), &draft.source, &mut draft.assets);
    draft.deck = split(&draft, Split::Page);
    let source = &draft.deck.sources[&draft.source];
    let read = Read {
        deck: draft.deck.clone(),
        warnings,
        scripts: format!("{}{}{}", source.head, source.scripts, draft.deck.slides[0].html).contains("<script"),
        code: MODULE.is_match(&draft.text),
        text: draft.text.clone(),
    };
    *state.draft.lock().unwrap() = Some(draft);
    read
}

#[tauri::command(async)]
pub fn import_open(state: State<AppState>, path: Option<PathBuf>, html: Option<String>) -> Result<Read, String> {
    let (text, title) = match (&path, html) {
        (Some(path), _) => {
            let bytes = std::fs::read(path).map_err(|e| format!("Kunne ikke læse filen: {e}"))?;
            (String::from_utf8_lossy(&bytes).into_owned(), path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default())
        }
        (None, Some(html)) => (html, "Uden titel".into()),
        (None, None) => return Err("Der var ikke noget at importere.".into()),
    };
    let draft = Draft {
        source: new_id(),
        text: unfence(&text).to_string(),
        folder: path.and_then(|p| p.parent().map(Into::into)),
        title,
        styles: Vec::new(),
        deck: Deck::default(),
        assets: Assets::new(),
    };
    Ok(read(&state, draft))
}

/// Siden, som den så ud, efter at dens scripts havde kørt.
#[tauri::command(async)]
pub fn import_rendered(state: State<AppState>, html: Option<String>, styles: Vec<String>) -> Result<Read, String> {
    let mut draft = state.draft.lock().unwrap().take().ok_or("Importen er afbrudt.")?;
    if let Some(html) = html {
        draft.text = html;
    }
    draft.styles = styles;
    Ok(read(&state, draft))
}

/// Det, oplægget viste om ét slide, mens det blev bladret igennem.
#[derive(serde::Deserialize)]
pub struct Seen {
    at: usize,
    presses: u32,
    steps: u32,
    html: String,
    text: usize,
    names: Vec<String>,
    /// Billeder af tegnede flader som data-URL, i samme rækkefølge som på slidet.
    canvases: Vec<String>,
}

/// Deler et oplæg op og beholder dets egen kode. Første gang uden `seen`, så siden kan bladres igennem.
#[tauri::command(async)]
pub fn import_own(state: State<AppState>, css: String, key: String, seen: Vec<Seen>) -> Result<Deck, String> {
    let mut draft = state.draft.lock().unwrap();
    let draft = draft.as_mut().ok_or("Importen er afbrudt.")?;
    let mut deck = split(draft, Split::By(&css));
    let page = html::own_page(&draft.text, &css).ok_or("Oplægget har ingen slides.")?;
    let mut pictures = Vec::new();
    for (at, slide) in deck.slides.iter_mut().enumerate() {
        let original = html::part(&page, at).unwrap_or_default().trim();
        let mut own = Own { at, ..Own::default() };
        if let Some(found) = seen.iter().find(|s| s.at == at) {
            let names = html::classes(original);
            own = Own {
                key: key.clone(),
                presses: found.presses,
                steps: found.steps,
                class: found.names.iter().filter(|n| !names.contains(n)).cloned().collect::<Vec<_>>().join(" "),
                ..own
            };
            // Er teksten først kommet frem med koden, skal den også kunne ses i editoren.
            if found.text as f32 > html::text_length(original) as f32 * 1.2 + 30.0 {
                slide.html = html::without_notes(&found.html, &names);
            }
            let stills = found.canvases.iter().map(|data| {
                let bytes = data.strip_prefix("data:image/png;base64,").and_then(|b| data_encoding::BASE64.decode(b.as_bytes()).ok())?;
                let path = format!("{}/{}.png", crate::deck::MEDIA, new_id());
                pictures.push((format!("{}/{}{path}", draft.source, html::BASE), bytes));
                Some(path)
            });
            slide.html = html::with_stills(&slide.html, &stills.collect::<Vec<_>>());
        }
        own.mark = html::mark(&slide.html);
        slide.own = Some(own);
    }
    if let Some(source) = deck.sources.get_mut(&draft.source) {
        source.page = page;
    }
    draft.assets.extend(pictures.into_iter().map(|(key, bytes)| (key, std::sync::Arc::new(bytes))));
    draft.deck = deck.clone();
    Ok(deck)
}

#[tauri::command(async)]
pub fn import_split(state: State<AppState>, css: String) -> Result<Deck, String> {
    let draft = state.draft.lock().unwrap();
    Ok(split(draft.as_ref().ok_or("Importen er afbrudt.")?, Split::By(&css)))
}

/// Filerne flytter ind i den åbne præsentation. Frontend lægger selv slides ind, så det kan fortrydes.
#[tauri::command]
pub fn import_commit(state: State<AppState>) {
    if let Some(draft) = state.draft.lock().unwrap().take() {
        state.open.lock().unwrap().assets.extend(draft.assets);
    }
}

#[tauri::command]
pub fn import_cancel(state: State<AppState>) {
    state.draft.lock().unwrap().take();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_from_a_chat_is_unpacked() {
        assert_eq!(unfence("Her er den:\n```html\n<h1>Hej</h1>\n```\nGod fornøjelse"), "<h1>Hej</h1>");
        assert_eq!(unfence("<pre>```\nx\n```</pre>"), "<pre>```\nx\n```</pre>");
        assert_eq!(unfence("bare tekst"), "bare tekst");
    }

    #[test]
    fn source_code_is_recognised() {
        for code in ["import React from 'react'", "export default function App() {", "'use client'\n", "const Deck = () => <div/>"] {
            assert!(MODULE.is_match(code), "{code}");
        }
        for html in ["<!doctype html><script>import x from 'y'</script>", "<section>const</section>", "Vigtig import af varer", "important"] {
            assert!(!MODULE.is_match(html), "{html}");
        }
    }
}
