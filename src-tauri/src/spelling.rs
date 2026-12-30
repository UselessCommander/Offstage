//! Stavekontrol med egne ordbøger, så den virker ens på Mac og Windows uden at afhænge af systemets sprog.

use spellbook::Dictionary;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};
use tauri::{AppHandle, Manager};

macro_rules! dictionary {
    ($name:literal) => {
        Dictionary::new(include_str!(concat!("../dictionaries/", $name, ".aff")), include_str!(concat!("../dictionaries/", $name, ".dic"))).expect(concat!("ordbogen ", $name))
    };
}

/// Et ord er rigtigt, hvis bare ét af sprogene kender det. Dansk står først, så danske forslag vinder.
static BOOKS: LazyLock<Vec<Dictionary>> = LazyLock::new(|| {
    std::thread::scope(|s| {
        let all = [s.spawn(|| dictionary!("da")), s.spawn(|| dictionary!("en-us")), s.spawn(|| dictionary!("en-gb"))];
        all.map(|t| t.join().expect("ordbog")).into()
    })
});

/// Ord, brugeren selv har lært Offstage. Læses én gang.
static LEARNED: Mutex<Option<HashSet<String>>> = Mutex::new(None);

fn known(word: &str) -> bool {
    BOOKS.iter().any(|book| book.check(word))
}

fn right(word: &str, learned: &HashSet<String>) -> bool {
    let word = word.replace('’', "'");
    let fine = |w: &str| known(w) || learned.contains(&w.to_lowercase());
    if fine(&word) {
        return true;
    }
    if let Some(stem) = word.strip_suffix("'s").or_else(|| word.strip_suffix('\'')) {
        if fine(stem) {
            return true;
        }
    }
    // Ejefald af et ord, brugeren selv har lagt ind.
    if word.strip_suffix('s').is_some_and(|w| learned.contains(&w.to_lowercase())) {
        return true;
    }
    word.contains('-') && word.split('-').all(|part| part.chars().count() < 2 || part.chars().any(|c| c.is_numeric()) || fine(part))
}

/// Så mange tastefejl er der mellem to ord. To bogstaver, der er byttet om, tæller som én.
fn distance(a: &str, b: &str) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.to_lowercase().chars().collect(), b.to_lowercase().chars().collect());
    let mut rows = vec![vec![0; b.len() + 1]; a.len() + 1];
    for i in 0..=a.len() {
        for j in 0..=b.len() {
            rows[i][j] = if i == 0 || j == 0 {
                i + j
            } else {
                let mut best = (rows[i - 1][j] + 1).min(rows[i][j - 1] + 1).min(rows[i - 1][j - 1] + usize::from(a[i - 1] != b[j - 1]));
                if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                    best = best.min(rows[i - 2][j - 2] + 1);
                }
                best
            };
        }
    }
    rows[a.len()][b.len()]
}

fn suggestions(word: &str) -> Vec<String> {
    let word = word.replace('’', "'");
    let lists: Vec<Vec<String>> = std::thread::scope(|s| {
        let running: Vec<_> = BOOKS
            .iter()
            .map(|book| {
                let word = &word;
                s.spawn(move || {
                    let mut found = Vec::new();
                    book.suggest(word, &mut found);
                    found
                })
            })
            .collect();
        running.into_iter().map(|t| t.join().unwrap_or_default()).collect()
    });
    let mut seen = HashSet::new();
    let mut all: Vec<(usize, String)> = lists.into_iter().flatten().filter(|w| seen.insert(w.clone())).map(|w| (distance(&word, &w), w)).collect();
    // Sorteringen er stabil, så ordbogens egen rækkefølge afgør resten. Et delt ord er sjældent det, man mente.
    // Det første bogstav er næsten altid rigtigt.
    let first = |w: &str| w.chars().next().map(|c| c.to_lowercase().to_string());
    let score = |far: usize, w: &str| far * 2 + loose(w) + usize::from(first(w) != first(&word)) + usize::from(w.contains([' ', '-']) && !word.contains('-')) * 4;
    all.sort_by_key(|(far, w)| score(*far, w));
    let best = all.first().map_or(0, |(far, w)| score(*far, w));
    all.into_iter().filter(|(far, w)| score(*far, w) <= best + 2).map(|(_, w)| w).take(4).collect()
}

/// Opslagsordene. Bruges kun til at vælge mellem forslag.
static ENTRIES: LazyLock<HashSet<String>> = LazyLock::new(|| {
    let books = [include_str!("../dictionaries/da.dic"), include_str!("../dictionaries/en-us.dic")];
    books.iter().flat_map(|b| b.lines().skip(1)).filter_map(|l| l.split(['/', ' ', '\t']).next()).map(str::to_lowercase).collect()
});

/// Hvor langt et ord er fra et opslagsord. "rigtigt" er tæt på "rigtig", mens "rigstit" er sat sammen af ord, der ikke hører sammen.
fn loose(word: &str) -> usize {
    let word = word.to_lowercase();
    let ends: Vec<usize> = word.char_indices().map(|(i, _)| i).skip(2).chain([word.len()]).collect();
    ends.iter().rev().take(6).position(|end| ENTRIES.contains(&word[..*end])).unwrap_or(6)
}

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&folder).map_err(|e| format!("Kunne ikke oprette mappen: {e}"))?;
    Ok(folder.join("ordbog.txt"))
}

fn learned(app: &AppHandle) -> HashSet<String> {
    let mut kept = LEARNED.lock().unwrap();
    kept.get_or_insert_with(|| {
        let text = file(app).ok().and_then(|p| std::fs::read_to_string(p).ok()).unwrap_or_default();
        text.lines().map(|l| l.trim().to_lowercase()).filter(|l| !l.is_empty()).collect()
    })
    .clone()
}

/// Svarer med de ord, der er stavet forkert.
#[tauri::command(async)]
pub fn spell_check(app: AppHandle, words: Vec<String>) -> Vec<String> {
    let learned = learned(&app);
    words.into_iter().filter(|w| w.chars().count() < 100 && !right(w, &learned)).collect()
}

#[tauri::command(async)]
pub fn spell_suggest(word: String) -> Vec<String> {
    if word.chars().count() > 60 {
        return Vec::new();
    }
    suggestions(&word)
}

#[tauri::command(async)]
pub fn spell_learn(app: AppHandle, word: String) -> Result<(), String> {
    let mut all = learned(&app);
    all.insert(word.trim().to_lowercase());
    let mut lines: Vec<&str> = all.iter().map(String::as_str).collect();
    lines.sort_unstable();
    std::fs::write(file(&app)?, lines.join("\n") + "\n").map_err(|e| format!("Kunne ikke gemme ordet: {e}"))?;
    *LEARNED.lock().unwrap() = Some(all);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_mistakes_in_danish_and_english() {
        let none = HashSet::new();
        for word in ["præsentation", "Københavns", "virksomhedspraktik", "AI-kompetencer", "spørgeskemaundersøgelse", "OVERSKRIFT", "A/S", "colour", "color", "workflow", "don’t", "e-mail"] {
            assert!(right(word, &none), "{word}");
        }
        for word in ["præsentasjon", "kompetancer", "rigtit", "ikk", "recieve"] {
            assert!(!right(word, &none), "{word}");
        }
        assert!(right("Setpieces", &HashSet::from(["setpiece".to_string()])));
    }

    #[test]
    fn suggests_the_word_that_was_meant() {
        for (wrong, meant) in [("kompetancer", "kompetencer"), ("rigtit", "rigtigt"), ("ikk", "ikke"), ("medarbejdre", "medarbejdere"), ("recieve", "receive"), ("stavekontroll", "stavekontrol"), ("præsentasjonen", "præsentationen"), ("undervisningmateriale", "undervisningsmateriale"), ("intresse", "interesse"), ("faktist", "faktisk")] {
            let found = suggestions(wrong);
            println!("{wrong}: {found:?}");
            assert!(found.iter().take(3).any(|w| w == meant), "{wrong}: {found:?}");
        }
    }
}
