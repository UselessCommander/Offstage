//! Datamodel og .deck-filen: en zip med manifest.json, slides/ og assets/.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::Arc;
use zip::write::SimpleFileOptions;

/// Det fælles dokument fra et samarbejde (Yjs).
const SHARED: &str = "shared.bin";

pub const VERSION: u32 = 1;
const MAX_UNPACKED: u64 = 2 * 1024 * 1024 * 1024;

/// Det, som alle slides fra samme HTML-fil deler.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    pub html_attrs: String,
    pub body_attrs: String,
    pub head: String,
    /// Scripts, der lå uden for slides.
    pub scripts: String,
    /// Hele siden, som den blev importeret, når den har sin egen kode. Hvert slide står mellem to kommentarer.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub page: String,
}

/// Slidet hører til et oplæg med sin egen kode, som får lov at køre under præsentationen.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Own {
    /// Slidets plads i det oprindelige oplæg.
    pub at: usize,
    /// Tasten, der bladrer, og hvor mange tryk der skal til. Uden tast bliver slidet lagt forrest.
    #[serde(default)]
    pub key: String,
    #[serde(default)]
    pub presses: u32,
    /// Klik, som oplægget selv bruger på slidet, før det går videre.
    #[serde(default)]
    pub steps: u32,
    /// Klasser, som koden sætter på slidet.
    #[serde(default)]
    pub class: String,
    /// Kendetegn for HTML'en ved import. Er den ændret, bruges den nye i stedet for den oprindelige.
    #[serde(default)]
    pub mark: String,
    /// Koden er slået fra, så alt på slidet kan rettes.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub off: bool,
}

/// Afstand til kanten i 1920 × 1080, som indhold holdes inden for.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Margin {
    pub x: u32,
    pub y: u32,
    #[serde(default)]
    pub on: bool,
}

/// Bunden på alle slides. Mangler den, er den slået fra.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Footer {
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub number: bool,
    #[serde(default)]
    pub date: bool,
    /// Vises ikke på det første slide, som tit er en forside.
    #[serde(default)]
    pub skip: bool,
}

/// En kommentar på et slide. Et svar peger på den første i tråden.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Comment {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<String>,
    pub author: String,
    pub text: String,
    pub at: u64,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub done: bool,
}

/// HTML, CSS og JavaScript til et element. Elementet peger på den med data-code.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Code {
    #[serde(default)]
    pub html: String,
    #[serde(default)]
    pub css: String,
    #[serde(default)]
    pub js: String,
    /// Hvornår koden på et almindeligt element begynder: "show", "next", "click" eller "hover".
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub start: String,
}

/// Præsentationens farver og skrifttyper til koden, og om den må køre. Regnes ud i editoren og gemmes aldrig i filen.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Look {
    pub vars: String,
    /// Falsk, til brugeren har godkendt kode fra andre.
    pub run: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Slide {
    pub id: String,
    pub source: String,
    pub notes: String,
    /// Åbne- og lukketags for de elementer, sliden lå i. CSS kan afhænge af dem.
    pub before: String,
    pub after: String,
    /// Ligger i sin egen fil i .deck, så manifestet er til at læse.
    #[serde(default)]
    pub html: String,
    /// Lærredets bredde. Uden er den 1920. Sider lavet til en mindre skærm bliver så store nok til at læse.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    /// En hel side, der kan scrolles under præsentationen.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub scroll: bool,
    /// Springes over under præsentationen.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
    /// Uden den fælles bund.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub bare: bool,
    /// Hvordan slidet kommer frem: "fade", "push" eller "morph".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transition: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub own: Option<Own>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub comments: Vec<Comment>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub codes: BTreeMap<String, Code>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Deck {
    pub version: u32,
    pub title: String,
    pub sources: BTreeMap<String, Source>,
    pub slides: Vec<Slide>,
    /// Hvor lang tid der er til oplægget.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub minutes: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub margin: Option<Margin>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub footer: Option<Footer>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub look: Option<Look>,
}

impl Default for Deck {
    fn default() -> Self {
        Self { version: VERSION, title: "Uden titel".into(), sources: BTreeMap::new(), slides: Vec::new(), minutes: None, margin: None, footer: None, look: None }
    }
}

impl Deck {
    /// Det, der skal stå i bunden af et slide.
    pub fn foot(&self, id: &str) -> Option<serde_json::Value> {
        let footer = self.footer.as_ref()?;
        let at = self.slides.iter().position(|s| s.id == id)?;
        let shown = !self.slides[at].bare && !(footer.skip && at == 0);
        shown.then(|| serde_json::json!({ "text": footer.text, "date": footer.date, "number": footer.number.then_some(at + 1) }))
    }
}

/// Mappe til billeder, der er sat ind i editoren.
pub const MEDIA: &str = "offstage-media";

/// Nøgle: "<source>/<sti>".
pub type Assets = HashMap<String, Arc<Vec<u8>>>;

/// Id'er bliver til filnavne og URL'er, så de må kun være simple.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

pub fn valid_asset_path(path: &str) -> bool {
    !path.contains(['\\', ':', '\0']) && path.split('/').all(|p| !p.is_empty() && p != "." && p != "..")
}

pub fn validate(deck: &Deck) -> Result<(), String> {
    let mut seen = HashSet::new();
    for slide in &deck.slides {
        if !valid_id(&slide.id) || !seen.insert(&slide.id) {
            return Err("Filen har et ugyldigt slide-id.".into());
        }
        if !deck.sources.contains_key(&slide.source) {
            return Err("Filen mangler opsætningen til et slide.".into());
        }
    }
    if !deck.sources.keys().all(|id| valid_id(id)) {
        return Err("Filen har et ugyldigt kilde-id.".into());
    }
    Ok(())
}

pub fn save(path: &Path, deck: &Deck, assets: &Assets, shared: &[u8]) -> Result<(), String> {
    validate(deck)?;
    let mut temporary = path.as_os_str().to_owned();
    temporary.push(".tmp");
    let temporary = std::path::PathBuf::from(temporary);
    let result = write_zip(&temporary, deck, assets, shared)
        .and_then(|_| std::fs::rename(&temporary, path).map_err(|e| e.to_string()));
    if result.is_err() {
        let _ = std::fs::remove_file(&temporary);
    }
    result.map_err(|e| format!("Kunne ikke gemme: {e}"))
}

fn write_zip(path: &Path, deck: &Deck, assets: &Assets, shared: &[u8]) -> Result<(), String> {
    let text = |e: &dyn std::fmt::Display| e.to_string();
    let mut zip = zip::ZipWriter::new(File::create(path).map_err(|e| text(&e))?);
    let options = SimpleFileOptions::default().large_file(false);
    let mut add = |name: String, bytes: &[u8]| -> Result<(), String> {
        zip.start_file(name, options).map_err(|e| text(&e))?;
        zip.write_all(bytes).map_err(|e| text(&e))
    };

    let mut manifest = deck.clone();
    manifest.version = VERSION;
    manifest.look = None;
    // Kilder, der ikke længere bruges af noget slide, ryger ud ved gem.
    manifest.sources.retain(|id, _| deck.slides.iter().any(|s| &s.source == id));
    for slide in &mut manifest.slides {
        add(format!("slides/{}.html", slide.id), slide.html.as_bytes())?;
        // Kode til elementer, der er slettet igen.
        let html = std::mem::take(&mut slide.html);
        slide.codes.retain(|id, _| html.contains(&format!("data-code=\"{id}\"")));
    }
    add("manifest.json".into(), &serde_json::to_vec_pretty(&manifest).map_err(|e| text(&e))?)?;
    if !shared.is_empty() {
        add(SHARED.into(), shared)?;
    }
    for (key, bytes) in assets {
        let source = key.split('/').next().unwrap_or_default();
        // Indsatte billeder, der er slettet igen, skal ikke fylde i filen.
        let unused = key.split_once(&format!("/{MEDIA}/")).is_some_and(|(_, name)| {
            !deck.slides.iter().any(|s| s.source == source && s.html.contains(name))
        });
        if manifest.sources.contains_key(source) && !unused {
            add(format!("assets/{key}"), bytes)?;
        }
    }
    zip.finish().and_then(|file| file.sync_all().map_err(Into::into)).map_err(|e| text(&e))
}

pub fn open(path: &Path) -> Result<(Deck, Assets, Vec<u8>), String> {
    let broken = |e: &dyn std::fmt::Display| format!("Kunne ikke åbne filen: {e}");
    let mut zip = zip::ZipArchive::new(File::open(path).map_err(|e| broken(&e))?).map_err(|e| broken(&e))?;
    let mut manifest = None;
    let mut slides = HashMap::new();
    let mut assets = Assets::new();
    let mut shared = Vec::new();
    let mut remaining = MAX_UNPACKED;

    for i in 0..zip.len() {
        let entry = zip.by_index(i).map_err(|e| broken(&e))?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().map_err(|e| broken(&e))?.into_owned();
        if !valid_asset_path(&name) {
            return Err(format!("Filen har en ugyldig sti: {name}"));
        }
        let mut bytes = Vec::new();
        entry.take(remaining + 1).read_to_end(&mut bytes).map_err(|e| broken(&e))?;
        if bytes.len() as u64 > remaining {
            return Err("Filen er for stor til at åbne.".into());
        }
        remaining -= bytes.len() as u64;
        if name == "manifest.json" {
            manifest = Some(serde_json::from_slice::<Deck>(&bytes).map_err(|e| broken(&e))?);
        } else if name == SHARED {
            shared = bytes;
        } else if let Some(id) = name.strip_prefix("slides/").and_then(|n| n.strip_suffix(".html")) {
            slides.insert(id.to_string(), String::from_utf8(bytes).map_err(|e| broken(&e))?);
        } else if let Some(key) = name.strip_prefix("assets/") {
            assets.insert(key.to_string(), Arc::new(bytes));
        }
    }

    let mut deck = manifest.ok_or("Det er ikke en .deck-fil.")?;
    // En fil må ikke selv kunne sige, at dens kode er godkendt.
    deck.look = None;
    if deck.version > VERSION {
        return Err("Filen er lavet med en nyere version af Offstage.".into());
    }
    validate(&deck)?;
    for slide in &mut deck.slides {
        slide.html = slides.remove(&slide.id).ok_or("Filen mangler et slide.")?;
    }
    Ok((deck, assets, shared))
}

fn entry(path: &Path, name: &str) -> Option<Vec<u8>> {
    let mut zip = zip::ZipArchive::new(File::open(path).ok()?).ok()?;
    let mut bytes = Vec::new();
    zip.by_name(name).ok()?.take(MAX_UNPACKED).read_to_end(&mut bytes).ok()?;
    Some(bytes)
}

/// Kun manifestet, uden slides' HTML. Hurtigt nok til at vise en hel liste.
pub fn read_manifest(path: &Path) -> Option<Deck> {
    let deck: Deck = serde_json::from_slice(&entry(path, "manifest.json")?).ok()?;
    validate(&deck).ok().map(|_| deck)
}

pub fn read_slide(path: &Path, id: &str) -> Option<Deck> {
    let mut deck = read_manifest(path)?;
    let html = String::from_utf8(entry(path, &format!("slides/{id}.html"))?).ok()?;
    deck.slides.iter_mut().find(|s| s.id == id)?.html = html;
    Some(deck)
}

/// `key`: "<source>/<sti>".
pub fn read_asset(path: &Path, key: &str) -> Option<Vec<u8>> {
    valid_asset_path(key).then(|| entry(path, &format!("assets/{key}")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn footer_counts_and_skips() {
        let (mut deck, _) = sample();
        assert_eq!(deck.foot("s1"), None);
        deck.footer = Some(Footer { text: "Hej".into(), number: true, skip: true, ..Footer::default() });
        deck.slides[0].bare = false;
        let mut second = deck.slides[0].clone();
        second.id = "s2".into();
        deck.slides.push(second);
        assert_eq!(deck.foot("s1"), None);
        assert_eq!(deck.foot("s2").unwrap()["number"], 2);
        deck.slides[1].bare = true;
        assert_eq!(deck.foot("s2"), None);
    }

    fn sample() -> (Deck, Assets) {
        let mut deck = Deck { title: "Prøve æøå".into(), ..Deck::default() };
        deck.sources.insert("a1".into(), Source { head: "<style>h1{}</style>".into(), ..Source::default() });
        deck.slides.push(Slide {
            id: "s1".into(),
            source: "a1".into(),
            notes: "Husk\nat smile".into(),
            before: "<main>".into(),
            after: "</main>".into(),
            html: "<section data-code=\"k1\">Hej</section>".into(),
            width: Some(1280),
            scroll: true,
            hidden: true,
            bare: true,
            transition: Some("morph".into()),
            own: Some(Own { at: 3, key: "ArrowRight".into(), presses: 4, ..Own::default() }),
            comments: vec![Comment { id: "c1".into(), author: "Åse".into(), text: "Hej".into(), at: 5, ..Comment::default() }],
            codes: BTreeMap::from([("k1".into(), Code { html: "<b>Hej</b>".into(), js: "go()".into(), ..Code::default() })]),
        });
        let assets = Assets::from([("a1/r/billede.png".into(), Arc::new(vec![1, 2, 3]))]);
        (deck, assets)
    }

    fn temp(name: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!("offstage-{}-{name}", std::process::id()))
    }

    #[test]
    fn save_and_open_gives_the_same_deck() {
        let (deck, assets) = sample();
        let path = temp("rundtur.deck");
        save(&path, &deck, &assets, b"yjs").unwrap();
        save(&path, &deck, &assets, b"yjs").unwrap();
        assert_eq!(open(&path).unwrap(), (deck, assets, b"yjs".to_vec()));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn deleted_media_is_left_out() {
        let (mut deck, mut assets) = sample();
        deck.slides[0].html = format!("<img src=\"{MEDIA}/a.png\">");
        assets.insert(format!("a1/r/r/r/r/{MEDIA}/a.png"), Arc::new(vec![1]));
        assets.insert(format!("a1/r/r/r/r/{MEDIA}/b.png"), Arc::new(vec![2]));
        let path = temp("medier.deck");
        save(&path, &deck, &assets, b"yjs").unwrap();
        let (_, saved, _) = open(&path).unwrap();
        assert!(saved.keys().any(|k| k.ends_with("a.png")) && !saved.keys().any(|k| k.ends_with("b.png")));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn rejects_escaping_paths() {
        let path = temp("ond.deck");
        let mut zip = zip::ZipWriter::new(File::create(&path).unwrap());
        zip.start_file("assets/../../ond.sh", SimpleFileOptions::default()).unwrap();
        zip.write_all(b"x").unwrap();
        zip.finish().unwrap();
        assert!(open(&path).unwrap_err().contains("ugyldig sti"));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn failed_save_keeps_the_old_file() {
        let (mut deck, assets) = sample();
        let path = temp("gammel.deck");
        save(&path, &deck, &assets, b"yjs").unwrap();
        deck.slides[0].id = "../x".into();
        assert!(save(&path, &deck, &assets, b"yjs").is_err());
        assert_eq!(open(&path).unwrap().0.slides[0].id, "s1");
        std::fs::remove_file(path).unwrap();
    }
}
