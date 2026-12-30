//! Deler HTML op i slides og samler et slide til et helt dokument igen.

use crate::deck::{Assets, Deck, Look, Own, Slide, Source};
use percent_encoding::percent_decode_str;
use regex::Regex;
use scraper::{ElementRef, Html, Node, Selector};
use serde::Serialize;
use std::collections::{BTreeSet, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};

/// HTML'en bor i en virtuel mappe fire niveauer nede, så "../billede.png" stadig virker.
pub const BASE: &str = "r/r/r/r/";

/// Kun almindelige webfiler kopieres med. Ellers kunne fremmed HTML pege på
/// private filer på computeren og læse dem fra et slide.
pub const ASSET_TYPES: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "ico", "css", "js", "mjs", "woff", "woff2", "ttf", "otf",
    "mp4", "webm", "mov", "m4v", "mp3", "wav", "ogg", "m4a", "aac", "flac",
];

static CSS_URL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"url\(\s*['"]?([^'")]+?)['"]?\s*\)|@import\s+['"]([^'"]+)['"]"#).unwrap());

#[derive(Serialize)]
pub struct Imported {
    pub deck: Deck,
    pub warnings: Vec<String>,
}

fn select(css: &str) -> Selector {
    Selector::parse(css).unwrap()
}

fn open_tag(element: &ElementRef) -> String {
    format!("<{}{}>", element.value().name(), attributes(element))
}

fn attributes(element: &ElementRef) -> String {
    element
        .value()
        .attrs()
        .map(|(name, value)| format!(" {name}=\"{}\"", value.replace('&', "&amp;").replace('"', "&quot;")))
        .collect()
}

/// Elementer, der matcher, og som ikke ligger inde i et andet match.
fn outermost<'a>(document: &'a Html, css: &str) -> Vec<ElementRef<'a>> {
    let selector = select(css);
    document
        .select(&selector)
        .filter(|e| !e.ancestors().filter_map(ElementRef::wrap).any(|a| selector.matches(&a)))
        .collect()
}

/// Tekst fra noter, hvor afsnit og linjeskift bevares.
fn notes_text(element: ElementRef) -> String {
    fn walk(element: ElementRef, out: &mut String) {
        for child in element.children() {
            match child.value() {
                Node::Text(text) => {
                    let words: Vec<_> = text.split_whitespace().collect();
                    if text.starts_with(char::is_whitespace) && !out.ends_with(['\n', ' ']) && !out.is_empty() {
                        out.push(' ');
                    }
                    out.push_str(&words.join(" "));
                    if text.ends_with(char::is_whitespace) && !words.is_empty() {
                        out.push(' ');
                    }
                }
                Node::Element(tag) => {
                    let block = matches!(tag.name(), "p" | "div" | "li" | "ul" | "ol" | "br" | "h1" | "h2" | "h3" | "h4");
                    if block && tag.name() != "br" && !out.is_empty() && !out.ends_with('\n') {
                        out.push('\n');
                    }
                    if tag.name() == "li" {
                        out.push_str("• ");
                    }
                    walk(ElementRef::wrap(child).unwrap(), out);
                    if block && !out.ends_with('\n') {
                        out.push('\n');
                    }
                }
                _ => {}
            }
        }
    }
    let mut out = String::new();
    walk(element, &mut out);
    out.lines().map(str::trim).collect::<Vec<_>>().join("\n").trim().to_string()
}

/// `new_id` giver id'er, der er unikke i resten af præsentationen.
#[derive(Clone, Copy)]
pub enum Split<'a> {
    /// `<section>`, ellers `.slide`, ellers hele siden.
    Auto,
    Page,
    By(&'a str),
}

pub fn import(html: &str, title: &str, split: Split, mut new_id: impl FnMut() -> String) -> Deck {
    let mut document = Html::parse_document(html);

    // <base> ville ødelægge stierne, og en indbygget CSP ville blokere tastaturet.
    let unwanted: Vec<_> = document
        .select(&select("base, meta[http-equiv]"))
        .filter(|e| {
            let kind = e.value().attr("http-equiv").unwrap_or("content-security-policy").to_lowercase();
            kind == "content-security-policy" || kind == "refresh"
        })
        .map(|e| e.id())
        .collect();
    for id in unwanted {
        document.tree.get_mut(id).unwrap().detach();
    }

    let css = match split {
        Split::Page => None,
        Split::By(css) => Selector::parse(css).is_ok().then_some(css),
        Split::Auto if document.select(&select("section")).next().is_none() && outermost(&document, ".slide").len() > 1 => Some(".slide"),
        Split::Auto => Some("section"),
    };
    let roots: Vec<_> = css.iter().flat_map(|css| outermost(&document, css)).map(|e| e.id()).collect();

    // Noterne trækkes ud, før slidens HTML gemmes.
    let notes_selector = select("aside.notes");
    let holders = if roots.is_empty() { vec![document.root_element().id()] } else { roots.clone() };
    let mut all_notes = Vec::new();
    for holder in holders {
        let element = ElementRef::wrap(document.tree.get(holder).unwrap()).unwrap();
        let found: Vec<_> = element.select(&notes_selector).map(|e| (e.id(), notes_text(e))).collect();
        all_notes.push(found.iter().map(|(_, t)| t.as_str()).collect::<Vec<_>>().join("\n\n"));
        for (id, _) in found {
            document.tree.get_mut(id).unwrap().detach();
        }
    }

    // Bliver siden ét slide, skal fælles CSS og scripts stadig ligge i kilden og ikke på slidet.
    let mut shared = (String::new(), String::new());
    if roots.is_empty() {
        let found: Vec<_> = document.select(&select("body script, body style, body link")).map(|e| e.id()).collect();
        for id in found {
            let element = ElementRef::wrap(document.tree.get(id).unwrap()).unwrap();
            // CSS inde i en tegning hører til den.
            if element.ancestors().filter_map(ElementRef::wrap).any(|a| a.value().name() == "svg") {
                continue;
            }
            let target = if element.value().name() == "script" { &mut shared.1 } else { &mut shared.0 };
            target.push_str(&element.html());
            document.tree.get_mut(id).unwrap().detach();
        }
    }

    let one = |css: &str| document.select(&select(css)).next();
    let (head, body) = (one("head"), one("body"));
    let mut source = Source {
        html_attrs: attributes(&document.root_element()),
        body_attrs: body.map(|b| attributes(&b)).unwrap_or_default(),
        head: head.map(|h| h.inner_html()).unwrap_or_default() + &shared.0,
        scripts: shared.1,
        page: String::new(),
    };
    let title = one("title")
        .map(|t| t.text().collect::<String>().trim().to_string())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| title.to_string());

    let source_id = new_id();
    let mut slides = Vec::new();
    let mut notes = all_notes.into_iter();
    let mut add = |html: String, before: String, after: String| {
        slides.push(Slide {
            id: new_id(),
            source: source_id.clone(),
            notes: notes.next().unwrap_or_default(),
            before,
            after,
            html: html.trim().to_string(),
            width: None,
            scroll: false,
            hidden: false,
            bare: false,
            transition: None,
            own: None,
            comments: Vec::new(),
            codes: Default::default(),
        })
    };

    if roots.is_empty() {
        add(body.map(|b| b.inner_html()).unwrap_or_default(), String::new(), String::new());
    } else {
        let root_set: HashSet<_> = roots.iter().copied().collect();
        for shared in document.select(&select("body script, body style, body link")) {
            if shared.ancestors().any(|a| root_set.contains(&a.id())) {
                continue;
            }
            let target = if shared.value().name() == "script" { &mut source.scripts } else { &mut source.head };
            target.push_str(&shared.html());
        }
        for id in roots {
            let element = ElementRef::wrap(document.tree.get(id).unwrap()).unwrap();
            let mut wrappers: Vec<_> = element
                .ancestors()
                .filter_map(ElementRef::wrap)
                .take_while(|a| a.value().name() != "body")
                .collect();
            wrappers.reverse();
            let before = wrappers.iter().map(open_tag).collect();
            let after = wrappers.iter().rev().map(|w| format!("</{}>", w.value().name())).collect();
            add(element.html(), before, after);
        }
    }

    let mut deck = Deck { title, slides, ..Deck::default() };
    deck.sources.insert(source_id, source);
    deck
}

fn marks(at: usize) -> (String, String) {
    (format!("<!--sf-part-{at}-->"), format!("<!--/sf-part-{at}-->"))
}

/// Hele siden med sine scripts. Slides er mærket, så ét af dem kan skiftes ud, når det er rettet.
pub fn own_page(html: &str, css: &str) -> Option<String> {
    let mut document = Html::parse_document(html);
    Selector::parse(css).ok()?;
    let roots: Vec<_> = outermost(&document, css).iter().map(|e| e.id()).collect();
    if roots.is_empty() {
        return None;
    }
    let comment = |text: String| Node::Comment(scraper::node::Comment { comment: text.into() });
    for (i, id) in roots.iter().enumerate() {
        let mut node = document.tree.get_mut(*id)?;
        node.insert_before(comment(format!("sf-part-{i}")));
        node.insert_after(comment(format!("/sf-part-{i}")));
    }
    // Fælles CSS er flyttet til kildens <head>, så en ny stil også når herind.
    let inside: HashSet<_> = roots.into_iter().collect();
    let gone: Vec<_> = document
        .select(&select("body style, body link, base, meta"))
        .filter(|e| !e.ancestors().any(|a| inside.contains(&a.id()) || ElementRef::wrap(a).is_some_and(|a| a.value().name() == "svg")))
        .map(|e| e.id())
        .collect();
    for id in gone {
        document.tree.get_mut(id)?.detach();
    }
    let body = document.select(&select("body")).next()?;
    Some(body.inner_html())
}

/// Et slides HTML på den oprindelige side.
pub fn part(page: &str, at: usize) -> Option<&str> {
    let (start, end) = marks(at);
    let from = page.find(&start)? + start.len();
    Some(&page[from..from + page[from..].find(&end)?])
}

pub fn classes(html: &str) -> Vec<String> {
    let fragment = Html::parse_fragment(html);
    let first = fragment.root_element().child_elements().next();
    first.map(|e| e.value().classes().map(str::to_string).collect()).unwrap_or_default()
}

pub fn text_length(html: &str) -> usize {
    let fragment = Html::parse_fragment(html);
    fragment.root_element().text().flat_map(str::split_whitespace).map(|w| w.chars().count() + 1).sum()
}

/// Slidet, som koden har udfyldt det, men med de klasser det havde fra begyndelsen.
pub fn without_notes(html: &str, names: &[String]) -> String {
    let mut fragment = Html::parse_fragment(html);
    let gone: Vec<_> = fragment.select(&select("aside.notes")).map(|e| e.id()).collect();
    for id in gone {
        fragment.tree.get_mut(id).unwrap().detach();
    }
    static CLASS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"^(<[^>]*?\sclass=")[^"]*"#).unwrap());
    let html = fragment.root_element().inner_html();
    CLASS.replace(html.trim(), |c: &regex::Captures| format!("{}{}", &c[1], names.join(" "))).into_owned()
}

/// Skriver på hver tegnet flade, hvor billedet af den ligger.
pub fn with_stills(html: &str, stills: &[Option<String>]) -> String {
    let mut next = stills.iter();
    static CANVAS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"<canvas\b").unwrap());
    CANVAS
        .replace_all(html, |_: &regex::Captures| match next.next() {
            Some(Some(path)) => format!("<canvas data-still=\"{path}\""),
            _ => "<canvas".to_string(),
        })
        .into_owned()
}

pub fn mark(html: &str) -> String {
    let sum = html.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x100_0000_01b3));
    format!("{sum:x}")
}

/// Sætter en attribut på det første element.
fn tag(html: &str, attribute: &str) -> String {
    static FIRST: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"<[a-zA-Z][\w-]*").unwrap());
    FIRST.replace(html, |c: &regex::Captures| format!("{} {attribute}", &c[0])).into_owned()
}

/// Den oprindelige side med det rettede slide sat ind.
fn page_with(page: &str, slide: &Slide, own: &Own) -> String {
    let mut out = String::with_capacity(page.len() + slide.html.len());
    let mut rest = page;
    let mut mine = String::new();
    let mut first = None;
    for at in 0.. {
        let (start, end) = marks(at);
        let Some(from) = rest.find(&start) else { break };
        let Some(length) = rest[from..].find(&end) else { break };
        out.push_str(&rest[..from]);
        first.get_or_insert(out.len());
        let original = &rest[from + start.len()..from + length];
        let html = if at == own.at && mark(&slide.html) != own.mark { &slide.html } else { original };
        let html = tag(html, &format!("data-sf-part=\"{at}\""));
        if at == own.at && own.key.is_empty() {
            mine = html;
        } else {
            out.push_str(&html);
        }
        rest = &rest[from + length + end.len()..];
    }
    out.push_str(rest);
    // Kan oplægget ikke bladres med tasterne, er det første slide det, der bliver vist.
    out.insert_str(first.unwrap_or(0), &mine);
    out
}

/// Tegnede flader er tomme, når koden ikke kører. Så vises et billede, der blev taget ved import.
fn stills(html: &str) -> String {
    static STILL_IMAGE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"data-still="([\w./-]+)""#).unwrap());
    let rules: String = STILL_IMAGE
        .captures_iter(html)
        .map(|c| format!("canvas[data-still=\"{0}\"]{{background:url(\"{0}\") center/100% 100% no-repeat}}", &c[1]))
        .collect();
    if rules.is_empty() { rules } else { format!("<style>{rules}</style>") }
}

pub fn extension(path: &str) -> String {
    path.rsplit('/').next().unwrap_or("").rsplit_once('.').map(|(_, e)| e.to_lowercase()).unwrap_or_default()
}

/// Henviser stien til noget, der skal kopieres med? Adresser på nettet samles for sig.
fn sort_reference(reference: &str, local: &mut BTreeSet<String>, external: &mut BTreeSet<String>) {
    let reference = reference.trim();
    let lower = reference.to_lowercase();
    if let Some(rest) = lower.strip_prefix("https://").or(lower.strip_prefix("http://")).or(lower.strip_prefix("//")) {
        external.insert(rest.split(['/', '?', '#']).next().unwrap_or(rest).to_string());
        return;
    }
    static SCHEME: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[a-zA-Z][a-zA-Z0-9+.-]*:").unwrap());
    if reference.is_empty() || reference.starts_with('#') || SCHEME.is_match(reference) {
        return;
    }
    let path = reference.split(['?', '#']).next().unwrap_or_default();
    local.insert(percent_decode_str(path).decode_utf8_lossy().into_owned());
}

fn css_references(css: &str, local: &mut BTreeSet<String>, external: &mut BTreeSet<String>) {
    for found in CSS_URL.captures_iter(css) {
        if let Some(reference) = found.get(1).or(found.get(2)) {
            sort_reference(reference.as_str(), local, external);
        }
    }
}

fn html_references(html: &str) -> (BTreeSet<String>, BTreeSet<String>) {
    let (mut local, mut external) = (BTreeSet::new(), BTreeSet::new());
    let document = Html::parse_document(html);
    for element in document.select(&select("*")) {
        let value = element.value();
        let skip_href = match value.name() {
            "a" | "area" | "base" => true,
            "link" => !matches!(value.attr("rel"), Some(r) if r.contains("stylesheet") || r.contains("load")),
            _ => false,
        };
        for name in ["src", "poster", "href", "xlink:href", "data-src", "data-background-image"] {
            if !(name.ends_with("href") && skip_href) {
                if let Some(reference) = value.attr(name) {
                    sort_reference(reference, &mut local, &mut external);
                }
            }
        }
        if let Some(set) = value.attr("srcset").filter(|s| !s.contains("data:")) {
            for part in set.split(',') {
                sort_reference(part.split_whitespace().next().unwrap_or(""), &mut local, &mut external);
            }
        }
        if let Some(style) = value.attr("style") {
            css_references(style, &mut local, &mut external);
        }
        if value.name() == "style" {
            css_references(&element.text().collect::<String>(), &mut local, &mut external);
        }
    }
    (local, external)
}

/// Løser en sti ud fra den virtuelle mappe. `None`, hvis den går for langt op.
fn resolve(base: &str, reference: &str) -> Option<String> {
    if reference.starts_with('/') || reference.contains(['\\', ':', '\0']) {
        return None;
    }
    let mut parts: Vec<&str> = base.split('/').filter(|p| !p.is_empty()).collect();
    for part in reference.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            name => parts.push(name),
        }
    }
    (!parts.is_empty()).then(|| parts.join("/"))
}

/// Finder filen på disken for en virtuel sti ved at gå tilbage fra HTML-filens mappe.
fn on_disk(folder: &Path, virtual_path: &str) -> PathBuf {
    let base: Vec<_> = BASE.split('/').filter(|p| !p.is_empty()).collect();
    let parts: Vec<_> = virtual_path.split('/').collect();
    let common = base.iter().zip(&parts).take_while(|(a, b)| a == b).count();
    let mut path = folder.to_path_buf();
    for _ in common..base.len() {
        path.push("..");
    }
    path.extend(&parts[common..]);
    path
}

/// Kopierer relative filer ind i præsentationen og beskriver det, der ikke kunne komme med.
pub fn collect_assets(html: &str, folder: Option<&Path>, source: &str, assets: &mut Assets) -> Vec<String> {
    let (local, mut external) = html_references(html);
    let mut missing = BTreeSet::new();
    let mut queue: Vec<(String, String)> = local.into_iter().map(|r| (BASE.to_string(), r)).collect();
    let mut seen = HashSet::new();

    while let Some((base, reference)) = queue.pop() {
        let kind = extension(&reference);
        let found = resolve(&base, &reference).filter(|_| ASSET_TYPES.contains(&kind.as_str()));
        let (Some(folder), Some(path)) = (folder, found) else {
            missing.insert(reference);
            continue;
        };
        if !seen.insert(path.clone()) {
            continue;
        }
        let Ok(bytes) = std::fs::read(on_disk(folder, &path)) else {
            missing.insert(reference);
            continue;
        };
        if kind == "css" {
            let mut nested = BTreeSet::new();
            css_references(&String::from_utf8_lossy(&bytes), &mut nested, &mut external);
            let base = path.rsplit_once('/').map(|(b, _)| b.to_string()).unwrap_or_default();
            queue.extend(nested.into_iter().map(|r| (base.clone(), r)));
        }
        assets.insert(format!("{source}/{path}"), Arc::new(bytes));
    }

    let list = |set: BTreeSet<String>| {
        let total = set.len();
        let mut text = set.into_iter().take(6).collect::<Vec<_>>().join(", ");
        if total > 6 {
            text.push_str(&format!(" og {} mere", total - 6));
        }
        text
    };
    let mut warnings = Vec::new();
    if !missing.is_empty() {
        let hint = if folder.is_none() { " Importér HTML-filen i stedet for at indsætte koden, så kommer de med." } else { "" };
        warnings.push(format!("Disse filer kom ikke med: {}.{hint}", list(missing)));
    }
    // Skrifttyper hentes ned lige efter import (fonts.rs), så dem skal der ikke advares om.
    // Tailwinds CSS bliver gemt ved importen.
    external.retain(|host| !crate::fonts::HOSTS.contains(&host.as_str()) && host != "cdn.tailwindcss.com");
    if !external.is_empty() {
        warnings.push(format!("Hentes fra nettet og virker ikke offline: {}.", list(external)));
    }
    warnings
}

/// Slidets bredde i CSS-pixels. Højden følger af 16:9, og appen skalerer det hele op eller ned.
const WIDTH: u32 = 1920;

fn reset(width: u32, height: u32) -> String {
    format!(
        "<style>:where(html,body){{margin:0;width:{width}px;height:{height}px;overflow:hidden}}\
:where(body>section){{box-sizing:border-box;width:100%;height:100%}}</style>"
    )
}
/// Sider, der må være højere end skærmen.
const PAGE_RESET: &str = "<style>:where(body){margin:0}</style>";

/// Statiske miniaturer kører uden scripts, så animationer springes til slutningen.
const STILL: &str = "<style>*,*::before,*::after{animation-duration:1ms!important;animation-delay:0s!important;\
animation-iteration-count:1!important;animation-fill-mode:both!important;transition:none!important}</style>";

const BRIDGE: &str = include_str!("bridge.js");

/// Afspilleren til en lyd kan være skjult for publikum.
const QUIET: &str = "<style>audio[data-quiet]{visibility:hidden!important}</style>";

/// En tom plads til et billede ses kun, mens man redigerer.
const SPOT: &str = "<style>[data-placeholder]{visibility:hidden!important}</style>";
const SPOT_EDIT: &str = "<style>:where([data-placeholder]){background:repeating-linear-gradient(135deg,rgb(128 128 128/.16) 0 14px,rgb(128 128 128/.08) 14px 28px);outline:3px dashed rgb(128 128 128/.55);outline-offset:-3px}\
[data-placeholder]::after{content:'Dobbeltklik for at vælge et billede';position:absolute;inset:0;display:grid;place-items:center;padding:20px;text-align:center;font:600 30px/1.3 system-ui,sans-serif;color:rgb(110 110 110)}</style>";

const OWN: &str = include_str!("own.js");
/// Kun slides kan ses. Knapper og menuer uden om dem findes stadig, for koden kan have brug for dem.
const ALONE: &str = "<style>body *:not([data-sf-part]):not([data-sf-part] *):not(:has([data-sf-part])):not(svg:has(symbol,defs)):not(svg:has(symbol,defs) *){display:none!important}\
svg:has(symbol,defs):not([data-sf-part] *){position:absolute!important;width:0!important;height:0!important;overflow:hidden!important}\
[data-sf-part] aside.notes{display:none!important}*{scroll-behavior:auto!important}html:not([data-sf-ready]):not([data-sf-probe]){opacity:0!important}</style>";

const CAPTURE: &str = include_str!("capture.js");
const INSPECT: &str = include_str!("inspect.js");
const REVEAL: &str = include_str!("reveal.js");
const EDIT: &str = include_str!("edit.js");
static CODE: LazyLock<String> = LazyLock::new(|| include_str!("code.js").replace("export function", "function").replace("</script", "<\\/script"));
/// Skrevet som moduler, fordi frontend også bruger dem.
static ALIGN: LazyLock<String> = LazyLock::new(|| format!("{}\n{}", include_str!("align.js"), include_str!("words.js")).replace("export function", "function"));

static FOOT: LazyLock<String> = LazyLock::new(|| include_str!("foot.js").replace("export function", "function"));

static STEP: LazyLock<String> =
    LazyLock::new(|| format!("{}\n{}", include_str!("steps.js"), include_str!("motion.js")).replace("export function", "function"));
/// Skjuler det, der venter på et klik, også før scriptet er klar.
const WAITING: &str = "<style>html:not([data-sf-ready]) [data-step]:not([data-enter=code]),[data-sf-off]{opacity:0!important;pointer-events:none!important}\
html:not([data-sf-shown]) *,html:not([data-sf-shown]) *::before,html:not([data-sf-shown]) *::after{animation-play-state:paused!important}\
html:not([data-sf-shown]) [data-enter]:not([data-step]):not([data-enter=none]){opacity:0!important}</style>";
/// En bevægelse, der er valgt i Offstage, kommer i stedet for den, der stod i filens CSS.
const MOVED: &str = "<style>[data-enter]:not([data-enter=none]){animation:none!important}</style>";

/// Midlertidige markeringer fra reveal.js. De gemmes aldrig.
const REVEALED: &str = "<style>[data-sf-show]{opacity:1!important;visibility:visible!important}\
[data-sf-block]{display:block!important}[contenteditable]{outline:none!important;cursor:text}</style>";

#[derive(Clone, Copy, PartialEq)]
pub enum Mode {
    /// Som publikum ser det.
    Live,
    /// Som Live, men det, der først skal frem ved et klik, er skjult, til appen siger til.
    Steps,
    /// Import: et oplæg med sin egen kode, mens Offstage finder ud af, hvordan det bladrer.
    Probe,
    /// Miniature.
    Still,
    /// Lærredet i editoren.
    Edit,
    /// En tom side uden CSP, som et kodeelement i editoren kører i.
    Code,
    /// Import: siden med sine egne scripts, så det, de laver, kan gemmes.
    Capture,
    /// Import: siden uden scripts, så blokkene kan måles og deles op.
    Inspect,
}

/// Skrifttyperne fra oplægget. Kodeelementer får dem med, men ikke resten af slidets CSS.
fn faces(head: &str) -> String {
    static FACES: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?is)@font-face\s*\{[^}]*\}"#).unwrap());
    static LINKS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?i)<link\b[^>]*fonts\.googleapis\.com[^>]*>"#).unwrap());
    let rules: String = FACES.find_iter(head).map(|m| m.as_str()).collect();
    let links: String = LINKS.find_iter(head).map(|m| m.as_str()).collect();
    if rules.is_empty() { links } else { format!("{links}<style>{rules}</style>") }
}

/// En værdi, der kan stå i et script uden at slutte det.
fn literal(value: &serde_json::Value) -> String {
    value.to_string().replace('<', "\\u003c").replace('\u{2028}', "\\u2028").replace('\u{2029}', "\\u2029")
}

/// Slidets kode til afspilning. Tom, når der ikke er nogen, så almindelige slides er som før.
fn setup(source: &Source, slide: &Slide, look: Option<&Look>) -> String {
    if slide.codes.is_empty() {
        return "null".into();
    }
    literal(&serde_json::json!({
        "codes": slide.codes,
        "vars": look.map(|l| l.vars.as_str()).unwrap_or_default(),
        "run": look.is_some_and(|l| l.run),
        "faces": faces(&source.head),
    }))
}

#[cfg(test)]
pub fn document(source: &Source, slide: &Slide, mode: Mode, nonce: &str) -> String {
    render(source, slide, mode, nonce, None, "", None)
}

pub fn render(source: &Source, slide: &Slide, mode: Mode, nonce: &str, look: Option<&Look>, only: &str, foot: Option<&serde_json::Value>) -> String {
    if mode == Mode::Code {
        let faces = literal(&serde_json::Value::String(faces(&source.head)));
        return format!("<!doctype html><html><head><meta charset=\"utf-8\"><style>html,body{{margin:0;background:transparent;overflow:hidden}}</style></head><body><script>{}\nsfCodeHost({faces})</script></body></html>", *CODE);
    }
    let codes = setup(source, slide, look);
    let width = slide.width.unwrap_or(WIDTH).clamp(320, 16000);
    let height = (width * 9 + 8) / 16;
    let reset = if slide.scroll || matches!(mode, Mode::Capture | Mode::Inspect) { PAGE_RESET.to_string() } else { reset(width, height) };
    let reset = if slide.html.contains("data-placeholder") { reset + if mode == Mode::Edit { SPOT_EDIT } else { SPOT } } else { reset };
    let sized = |script: &str| {
        script.replacen("const W = 1920", &format!("const W = {width}"), 1).replacen("const H = 1080", &format!("const H = {height}"), 1)
    };
    let footer = match foot {
        _ if matches!(mode, Mode::Probe | Mode::Capture | Mode::Inspect) => String::new(),
        None if mode != Mode::Edit => String::new(),
        _ => format!("{}\nsfFoot({},{width},{})", *FOOT, foot.map_or("null".into(), literal), mode == Mode::Edit),
    };
    let own = slide.own.as_ref().filter(|_| !source.page.is_empty() && matches!(mode, Mode::Live | Mode::Steps | Mode::Probe));
    let live = |own: &str| {
        let bridge = sized(BRIDGE).replacen("const SCROLL = false", &format!("const SCROLL = {}", slide.scroll), 1)
            .replacen("const STEPS = false", &format!("const STEPS = {}", mode == Mode::Steps), 1)
            .replacen("const OWN = null", &format!("const OWN = {own}"), 1)
            .replacen("const ONLY = ''", &format!("const ONLY = '{only}'"), 1)
            .replacen("const CODES = null", &format!("const CODES = {codes}"), 1);
        let code = if slide.codes.is_empty() { "" } else { CODE.as_str() };
        format!("{}{MOVED}{QUIET}<script data-sf-own>{}\n{OWN}\n{code}\n{bridge}\n{footer}</script>", if mode == Mode::Steps { WAITING } else { "" }, *STEP)
    };
    if let Some(own) = own.filter(|o| !o.off) {
        let Source { html_attrs, body_attrs, head, page, .. } = source;
        let probe = mode == Mode::Probe;
        let how = serde_json::json!({ "at": own.at, "key": own.key, "presses": own.presses, "steps": own.steps, "probe": probe });
        // Offstages eget script skal stå først, så det hører tasterne før oplægget.
        return format!(
            "<!doctype html><html{html_attrs}{}><head><meta charset=\"utf-8\">{reset}{}{head}{ALONE}</head><body{body_attrs}>{}</body></html>",
            if probe { " data-sf-probe" } else { "" },
            live(&how.to_string()),
            page_with(page, slide, own),
        );
    }
    let (first, last, scripts) = if let Some(own) = own {
        // Koden er slået fra. Klasserne bliver sat på alligevel, så animationer i CSS stadig kører.
        let class = serde_json::to_string(&own.class).unwrap_or_default();
        let add = format!("<script>addEventListener('DOMContentLoaded',()=>document.querySelector('[data-sf-part]')?.classList.add(...{class}.split(' ').filter(Boolean)))</script>");
        (live("null") + &add, stills(&slide.html), "")
    } else if mode == Mode::Capture {
        (format!("<script data-sf-own>{CAPTURE}</script>"), String::new(), source.scripts.as_str())
    } else if matches!(mode, Mode::Live | Mode::Steps) {
        (String::new(), live("null"), source.scripts.as_str())
    } else {
        // Kun appens eget script må køre. Ellers ville slidens scripts ændre den HTML, der gemmes.
        let policy = format!("<meta http-equiv=\"Content-Security-Policy\" content=\"script-src 'nonce-{nonce}'\">");
        let run = match mode {
            Mode::Edit => format!("{}\n{}\n{}\n{}", *ALIGN, *STEP, *CODE, sized(EDIT)),
            Mode::Inspect => INSPECT.to_string(),
            _ if slide.codes.is_empty() => "addEventListener('load',()=>sfReveal(sfNodes().filter(n=>n.nodeType===1)))".to_string(),
            _ => format!("{}\naddEventListener('load',()=>{{sfReveal(sfNodes().filter(n=>n.nodeType===1));sfCodeBoxes({codes},()=>document.body).still()}})", *CODE),
        };
        (policy, format!("{}{STILL}{REVEALED}<script nonce=\"{nonce}\">{REVEAL}\n{run}\n{footer}</script>", stills(&slide.html)), "")
    };
    let Source { html_attrs, body_attrs, head, .. } = source;
    let Slide { before, after, .. } = slide;
    let html = if own.is_some() { tag(&slide.html, "data-sf-part=\"0\"") } else { slide.html.clone() };
    format!(
        "<!doctype html><html{html_attrs}><head><meta charset=\"utf-8\">{first}{reset}{head}{last}</head>\
<body{body_attrs}>{before}<!--sf-start-->{html}<!--sf-end-->{after}{scripts}</body></html>"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(html: &str) -> Deck {
        let mut n = 0;
        import(html, "Uden titel", Split::Auto, || {
            n += 1;
            format!("id{n}")
        })
    }

    #[test]
    fn sections_become_slides_with_shared_head() {
        let deck = run("<title>Min tale</title><style>h1{color:red}</style><body class=x><main id=m>\
<section><h1>A</h1></section><section><h1>B</h1><section>indre</section></section></main><script>go()</script>");
        assert_eq!(deck.title, "Min tale");
        assert_eq!(deck.slides.len(), 2);
        assert!(deck.slides[1].html.contains("indre"));
        assert_eq!(deck.slides[0].before, "<main id=\"m\">");
        assert_eq!(deck.slides[0].after, "</main>");
        let source = deck.sources.values().next().unwrap();
        assert!(source.head.contains("color:red") && source.scripts.contains("go()"));
        assert_eq!(source.body_attrs, " class=\"x\"");
    }

    #[test]
    fn notes_are_extracted_and_removed() {
        let deck = run("<section>Synlig<aside class=\"notes\"><p>Første</p><p>Anden <b>linje</b> her</p></aside></section>");
        assert_eq!(deck.slides[0].notes, "Første\nAnden linje her");
        assert!(!deck.slides[0].html.contains("Første"));
        assert!(deck.slides[0].html.contains("Synlig"));
    }

    #[test]
    fn without_sections_it_is_one_slide() {
        let deck = run("<h1>Hej</h1><aside class=notes>Note</aside>");
        assert_eq!(deck.slides.len(), 1);
        assert_eq!(deck.slides[0].notes, "Note");
        assert_eq!(deck.slides[0].html, "<h1>Hej</h1>");
    }

    #[test]
    fn a_whole_page_keeps_css_and_scripts_in_the_source() {
        let html = "<style>a{}</style><section>1</section><script>go()</script><style>b{}</style><section>2</section>";
        let deck = import(html, "x", Split::Page, || "id".into());
        assert_eq!(deck.slides[0].html, "<section>1</section><section>2</section>");
        assert!(deck.sources["id"].head.contains("a{}") && deck.sources["id"].head.contains("b{}"));
        assert_eq!(deck.sources["id"].scripts, "<script>go()</script>");
        let pages = import("<div class=page>1</div><p>x</p><div class=page>2</div>", "x", Split::By("div.page"), || "id".into());
        assert_eq!(pages.slides.len(), 2);
    }

    #[test]
    fn slides_can_have_their_own_width() {
        let mut deck = run("<section>x</section>");
        deck.slides[0].width = Some(1280);
        let source = deck.sources.values().next().unwrap();
        let live = document(source, &deck.slides[0], Mode::Live, "n");
        assert!(live.contains("width:1280px;height:720px") && live.contains("const W = 1280") && live.contains("const H = 720"));
        assert!(document(source, &deck.slides[0], Mode::Edit, "n").contains("const W = 1280"));
        deck.slides[0].scroll = true;
        let live = document(source, &deck.slides[0], Mode::Live, "n");
        assert!(live.contains("const SCROLL = true") && !live.contains("overflow:hidden}"));
    }

    #[test]
    fn slide_divs_are_a_fallback() {
        assert_eq!(run("<div class=slide>1</div><div class='slide active'>2</div>").slides.len(), 2);
    }

    #[test]
    fn script_text_is_not_escaped() {
        let deck = run("<section><script>if (a < b && c) {}</script></section>");
        assert!(deck.slides[0].html.contains("a < b && c"));
    }

    #[test]
    fn assets_are_copied_and_private_files_are_not() {
        let root = std::env::temp_dir().join(format!("offstage-assets-{}", std::process::id()));
        let web = root.join("web");
        std::fs::create_dir_all(web.join("css")).unwrap();
        std::fs::create_dir_all(root.join("img")).unwrap();
        std::fs::write(web.join("css/a.css"), "body{background:url(../bg.png)}").unwrap();
        std::fs::write(web.join("bg.png"), "bg").unwrap();
        std::fs::write(root.join("img/æ b.png"), "x").unwrap();
        std::fs::write(root.join("id_rsa"), "hemmelig").unwrap();
        let mut assets = Assets::new();
        let warnings = collect_assets(
            "<link rel=stylesheet href=css/a.css><img src='../img/%C3%A6%20b.png'><img src=../id_rsa>\
<a href=https://link.dk>x</a><img src=https://cdn.dk/x.png>",
            Some(&web),
            "k",
            &mut assets,
        );
        let mut keys: Vec<_> = assets.keys().cloned().collect();
        keys.sort();
        assert_eq!(keys, ["k/r/r/r/img/æ b.png", "k/r/r/r/r/bg.png", "k/r/r/r/r/css/a.css"]);
        assert!(warnings[0].contains("id_rsa"));
        assert!(warnings[1].contains("cdn.dk") && !warnings[1].contains("link.dk"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn still_slides_have_no_shared_scripts() {
        let deck = run("<section class=a>x</section><script>go()</script>");
        let still = document(deck.sources.values().next().unwrap(), &deck.slides[0], Mode::Still, "abc");
        assert!(!still.contains("go()"));
        assert!(still.contains("script-src 'nonce-abc'"));
    }

    #[test]
    fn a_deck_with_its_own_code_keeps_it() {
        let html = "<head><style>h1{}</style></head><body><div id=d><style>p{}</style><section class=s><h1>A</h1><aside class=notes>n</aside></section>\
<section class=s><h1>B</h1></section></div><button id=b>x</button><script>if (1 < 2) go()</script></body>";
        let mut deck = run(html);
        let page = own_page(html, "section").unwrap();
        assert!(page.contains("1 < 2") && page.contains("id=\"b\"") && !page.contains("p{}"));
        assert_eq!(part(&page, 1), Some("<section class=\"s\"><h1>B</h1></section>"));
        assert_eq!(classes(part(&page, 0).unwrap()), ["s"]);
        for (at, slide) in deck.slides.iter_mut().enumerate() {
            slide.own = Some(Own { at, key: "ArrowRight".into(), presses: 1, mark: mark(&slide.html), ..Own::default() });
        }
        let source = deck.sources.values_mut().next().unwrap();
        source.page = page;
        let live = document(source, &deck.slides[1], Mode::Steps, "n");
        assert!(live.contains("\"presses\":1") && live.contains("data-sf-part=\"0\"") && live.contains("<h1>B</h1>") && live.contains("go()"));
        // Det, der er rettet, kommer med. Resten er, som det var.
        deck.slides[1].html = "<section class=\"s\"><h1>Ny</h1></section>".into();
        let live = document(source, &deck.slides[1], Mode::Live, "n");
        assert!(live.contains("<h1>Ny</h1>") && live.contains("<h1>A</h1>") && !live.contains("<h1>B</h1>"));
        // Uden tast ligger slidet forrest.
        deck.slides[1].own.as_mut().unwrap().key.clear();
        let live = document(source, &deck.slides[1], Mode::Live, "n");
        assert!(live.find("<h1>Ny</h1>") < live.find("<h1>A</h1>"));
        // Slået fra kører kun Offstages egen kode.
        deck.slides[1].own.as_mut().unwrap().off = true;
        let live = document(source, &deck.slides[1], Mode::Live, "n");
        assert!(live.contains("<h1>Ny</h1>") && !live.contains("go()") && live.contains("const OWN = null"));
        assert!(!document(source, &deck.slides[1], Mode::Edit, "n").contains("go()"));
    }

    #[test]
    fn drawn_canvases_get_a_picture() {
        let html = with_stills("<canvas id=a></canvas><canvas></canvas>", &[Some("m/x.png".into()), None]);
        assert_eq!(html, "<canvas data-still=\"m/x.png\" id=a></canvas><canvas></canvas>");
        assert!(stills(&html).contains("url(\"m/x.png\")"));
    }
}
