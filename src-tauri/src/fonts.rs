//! Lægger webskrifttyper ind i præsentationen, så slides ser rigtige ud uden internet.

use crate::deck::Assets;
use crate::html::{extension, BASE};
use regex::Regex;
use std::collections::BTreeMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

const FOLDER: &str = "suffloer-fonts";
const MAX_FILE: u64 = 30 * 1024 * 1024;

/// Kun kendte skrifttypetjenester. Fremmed HTML må ikke få appen til at hente alt muligt.
static STYLESHEET: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?:https?:)?//(?:fonts\.googleapis\.com/(?:css2?|icon)|fonts\.bunny\.net/css2?)\?[^"'()\s<>]+"#).unwrap()
});
static FONT_FILE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?:https?:)?//(?:fonts\.gstatic\.com|fonts\.bunny\.net)/[^"'()\s<>?]+\.(?:woff2?|ttf|otf)"#).unwrap());
static CSS_FILE_URL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?:https?:)?//(?:fonts\.gstatic\.com|fonts\.bunny\.net)/[^"'()\s<>]+"#).unwrap()
});

pub const HOSTS: &[&str] = &["fonts.googleapis.com", "fonts.gstatic.com", "fonts.bunny.net"];

pub struct Localized {
    /// Adressen, som den står i teksten, og stien, der skal stå i stedet.
    pub replacements: BTreeMap<String, String>,
    pub assets: Assets,
    pub failed: bool,
}

fn absolute(url: &str) -> String {
    let url = url.replace("&amp;", "&");
    format!("https://{}", url.split_once("//").map_or(url.as_str(), |(_, rest)| rest))
}

pub fn fetch(url: &str) -> Result<Vec<u8>, String> {
    static AGENT: LazyLock<ureq::Agent> = LazyLock::new(|| {
        ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(20)))
            .https_only(true)
            .max_redirects(0)
            // Google sender kun woff2 til browsere, den kender.
            .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15")
            .tls_config(ureq::tls::TlsConfig::builder().root_certs(ureq::tls::RootCerts::PlatformVerifier).build())
            .build()
            .into()
    });
    let mut response = AGENT.get(url).call().map_err(|e| e.to_string())?;
    response.body_mut().with_config().limit(MAX_FILE).read_to_vec().map_err(|e| e.to_string())
}

/// Henter flere filer på én gang. Rækkefølgen er den samme som i `urls`.
fn fetch_all(urls: &[String], fetch: &(dyn Fn(&str) -> Result<Vec<u8>, String> + Sync)) -> Vec<Result<Vec<u8>, String>> {
    let next = Mutex::new(0);
    let results = Mutex::new(vec![Err(String::new()); urls.len()]);
    std::thread::scope(|scope| {
        for _ in 0..urls.len().min(8) {
            scope.spawn(|| loop {
                let i = {
                    let mut next = next.lock().unwrap();
                    *next += 1;
                    *next - 1
                };
                let Some(url) = urls.get(i) else { return };
                let result = fetch(url);
                results.lock().unwrap()[i] = result;
            });
        }
    });
    results.into_inner().unwrap()
}

pub fn localize(
    source: &str,
    texts: &[String],
    fetch: &(dyn Fn(&str) -> Result<Vec<u8>, String> + Sync),
    mut new_id: impl FnMut() -> String,
) -> Localized {
    let mut out = Localized { replacements: BTreeMap::new(), assets: Assets::new(), failed: false };
    let key = |name: &str| format!("{source}/{BASE}{FOLDER}/{name}");
    // Den samme fil bruges ofte af flere tykkelser.
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    let mut get_files = |urls: Vec<String>, assets: &mut Assets, files: &mut BTreeMap<String, String>| -> bool {
        let mut wanted: Vec<_> = urls.into_iter().filter(|u| !files.contains_key(u)).collect();
        wanted.sort();
        wanted.dedup();
        let mut complete = true;
        for (url, result) in wanted.iter().zip(fetch_all(&wanted, fetch)) {
            let Ok(bytes) = result else {
                complete = false;
                continue;
            };
            let kind = extension(url.split('?').next().unwrap_or(url));
            let kind = if ["woff", "ttf", "otf"].contains(&kind.as_str()) { kind } else { "woff2".into() };
            let name = format!("{}.{kind}", new_id());
            assets.insert(key(&name), Arc::new(bytes));
            files.insert(url.clone(), name);
        }
        complete
    };

    let mut sheets: Vec<&str> = texts.iter().flat_map(|t| STYLESHEET.find_iter(t)).map(|m| m.as_str()).collect();
    sheets.sort();
    sheets.dedup();
    let mut names = Vec::new();
    for sheet in sheets {
        let css = fetch(&absolute(sheet)).ok().and_then(|b| String::from_utf8(b).ok()).filter(|c| c.contains("@font-face"));
        let Some(css) = css else {
            out.failed = true;
            continue;
        };
        let urls = CSS_FILE_URL.find_iter(&css).map(|m| absolute(m.as_str())).collect();
        // Mangler bare én fil, beholdes linket, så der prøves igen næste gang.
        if !get_files(urls, &mut out.assets, &mut files) {
            out.failed = true;
            continue;
        }
        let css = CSS_FILE_URL.replace_all(&css, |m: &regex::Captures| files[&absolute(&m[0])].clone());
        names.push((sheet.to_string(), css.into_owned()));
    }

    let mut direct: Vec<&str> = texts.iter().flat_map(|t| FONT_FILE.find_iter(t)).map(|m| m.as_str()).collect();
    direct.sort();
    direct.dedup();
    if !get_files(direct.iter().map(|u| absolute(u)).collect(), &mut out.assets, &mut files) {
        out.failed = true;
    }
    for url in direct {
        if let Some(name) = files.get(&absolute(url)) {
            out.replacements.insert(url.to_string(), format!("{FOLDER}/{name}"));
        }
    }
    for (sheet, css) in names {
        let name = format!("{}.css", new_id());
        out.assets.insert(key(&name), Arc::new(css.into_bytes()));
        out.replacements.insert(sheet, format!("{FOLDER}/{name}"));
    }
    out
}

/// Skifter adresserne ud. De længste først, så én adresse ikke rammer starten af en anden.
pub fn replace(text: &str, replacements: &BTreeMap<String, String>, prefix: &str) -> String {
    let mut pairs: Vec<_> = replacements.iter().collect();
    pairs.sort_by_key(|(url, _)| std::cmp::Reverse(url.len()));
    pairs.into_iter().fold(text.to_string(), |text, (url, path)| text.replace(url.as_str(), &format!("{prefix}{path}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    const LINK: &str = "https://fonts.googleapis.com/css2?family=Inter:wght@400;700&amp;family=DM+Sans&amp;display=swap";

    fn run(texts: &[&str], fetch: &(dyn Fn(&str) -> Result<Vec<u8>, String> + Sync)) -> Localized {
        let mut n = 0;
        let texts: Vec<_> = texts.iter().map(|t| t.to_string()).collect();
        localize("k", &texts, fetch, || {
            n += 1;
            format!("f{n}")
        })
    }

    fn google(url: &str) -> Result<Vec<u8>, String> {
        assert!(!url.contains("&amp;"), "{url}");
        Ok(if url.contains("googleapis") {
            b"@font-face{src:url(https://fonts.gstatic.com/s/a.woff2) format('woff2')}\
@font-face{src:url(https://fonts.gstatic.com/s/b.woff2)}@font-face{src:url(https://fonts.gstatic.com/s/a.woff2)}"
                .to_vec()
        } else {
            url.as_bytes().to_vec()
        })
    }

    #[test]
    fn google_fonts_end_up_in_the_deck() {
        let head = format!("<link rel=\"preconnect\" href=\"https://fonts.googleapis.com\"><link href=\"{LINK}\" rel=\"stylesheet\">");
        let found = run(&[&head], &google);
        assert!(!found.failed);
        assert_eq!(found.assets.len(), 3);
        let path = &found.replacements[LINK];
        let css = String::from_utf8(found.assets[&format!("k/{BASE}{path}")].to_vec()).unwrap();
        assert!(!css.contains("gstatic") && css.contains("url(f1.woff2)"), "{css}");
        assert!(replace(&head, &found.replacements, "").contains(&format!("href=\"{path}\"")));
    }

    #[test]
    fn imports_and_direct_files_work_too() {
        let css = "@import url('https://fonts.googleapis.com/css?family=Lora');@font-face{src:url(//fonts.gstatic.com/s/x.woff2)}";
        let found = run(&[css], &google);
        assert!(!replace(css, &found.replacements, "").contains("//fonts."));
    }

    #[test]
    fn without_internet_the_link_is_kept() {
        let offline = |url: &str| if url.contains("b.woff2") { Err("offline".into()) } else { google(url) };
        let found = run(&[LINK], &offline);
        assert!(found.failed && found.replacements.is_empty());
    }

    #[test]
    fn other_sites_are_never_fetched() {
        let evil = "https://fonts.googleapis.com.ond.dk/css?family=x https://ond.dk/x.woff2 http://127.0.0.1/a.woff2";
        assert!(run(&[evil], &|url| panic!("{url}")).replacements.is_empty());
    }
}
