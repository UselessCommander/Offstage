//! Kopierer hele slides, også mellem to præsentationer. Billeder og skrifttyper følger med.

use crate::deck::{Assets, Deck};
use crate::AppState;
use std::sync::Mutex;
use tauri::State;

static COPIED: Mutex<Option<(Deck, Assets)>> = Mutex::new(None);

fn take(deck: &Deck, assets: &Assets, ids: &[String]) -> (Deck, Assets) {
    let slides: Vec<_> = deck.slides.iter().filter(|s| ids.contains(&s.id)).cloned().collect();
    let sources = deck.sources.iter().filter(|(id, _)| slides.iter().any(|s| &s.source == *id)).map(|(a, b)| (a.clone(), b.clone())).collect();
    let files = assets.iter().filter(|(key, _)| slides.iter().any(|s| key.split('/').next() == Some(&s.source))).map(|(a, b)| (a.clone(), b.clone())).collect();
    (Deck { slides, sources, look: None, ..deck.clone() }, files)
}

#[tauri::command(async)]
pub fn slides_copy(state: State<AppState>, ids: Vec<String>) -> usize {
    let open = state.open.lock().unwrap();
    let copy = take(&open.deck, &open.assets, &ids);
    let count = copy.0.slides.len();
    *COPIED.lock().unwrap() = Some(copy);
    count
}

/// De kopierede slides med nye id'er. Filerne lægges i den åbne præsentation med det samme.
#[tauri::command(async)]
pub fn slides_paste(state: State<AppState>) -> Option<Deck> {
    let (mut deck, assets) = COPIED.lock().unwrap().clone()?;
    for slide in &mut deck.slides {
        slide.id = crate::new_id();
        slide.comments.clear();
    }
    let mut open = state.open.lock().unwrap();
    for (key, bytes) in assets {
        open.assets.entry(key).or_insert(bytes);
    }
    Some(deck)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::deck::{Slide, Source};
    use std::sync::Arc;

    #[test]
    fn only_what_the_slides_need() {
        let slide = |id: &str, source: &str| -> Slide {
            serde_json::from_value(serde_json::json!({ "id": id, "source": source, "notes": "", "before": "", "after": "" })).unwrap()
        };
        let mut deck = Deck { slides: vec![slide("s1", "a"), slide("s2", "b"), slide("s3", "a")], ..Deck::default() };
        deck.sources.insert("a".into(), Source::default());
        deck.sources.insert("b".into(), Source::default());
        let assets = Assets::from([("a/r/1.png".into(), Arc::new(vec![1])), ("b/r/2.png".into(), Arc::new(vec![2])), ("ab/r/3.png".into(), Arc::new(vec![3]))]);
        let (copy, files) = take(&deck, &assets, &["s3".into(), "s1".into()]);
        assert_eq!(copy.slides.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), ["s1", "s3"]);
        assert_eq!(copy.sources.keys().collect::<Vec<_>>(), ["a"]);
        assert_eq!(files.keys().collect::<Vec<_>>(), ["a/r/1.png"]);
    }
}
