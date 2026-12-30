//! Udklipsholderen til højrekliksmenuen. Der kan siden ikke selv læse den uden at spørge om lov hver gang.

use arboard::Clipboard;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;

/// På Linux forsvinder det kopierede, hvis den bliver lukket.
static CLIPBOARD: Mutex<Option<Clipboard>> = Mutex::new(None);

fn with<T>(work: impl FnOnce(&mut Clipboard) -> Result<T, arboard::Error>) -> Result<T, String> {
    let mut held = CLIPBOARD.lock().unwrap_or_else(|e| e.into_inner());
    let run = || -> Result<T, arboard::Error> {
        if held.is_none() {
            *held = Some(Clipboard::new()?);
        }
        work(held.as_mut().unwrap())
    };
    run().map_err(|e| format!("Udklipsholderen svarede ikke: {e}"))
}

#[derive(Serialize)]
pub struct Copied {
    html: String,
    text: String,
    files: Vec<PathBuf>,
    /// PNG som base64.
    image: String,
}

fn png(image: &arboard::ImageData) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut encoder = png::Encoder::new(&mut bytes, image.width as u32, image.height as u32);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().ok()?;
    writer.write_image_data(&image.bytes).ok()?;
    writer.finish().ok()?;
    Some(bytes)
}

#[tauri::command(async)]
pub fn clipboard_read() -> Result<Copied, String> {
    with(|c| {
        let mut found = Copied {
            html: c.get().html().unwrap_or_default(),
            text: c.get().text().unwrap_or_default(),
            files: c.get().file_list().unwrap_or_default(),
            image: String::new(),
        };
        // Et billede er tungt at læse, så det sker kun, når der ikke er andet.
        if found.text.trim().is_empty() && found.files.is_empty() && !found.html.contains("data-offstage") {
            found.image = c.get_image().ok().and_then(|i| png(&i)).map(|b| data_encoding::BASE64.encode(&b)).unwrap_or_default();
        }
        Ok(found)
    })
}

#[tauri::command(async)]
pub fn clipboard_write(html: String, text: String) -> Result<(), String> {
    with(|c| c.set_html(html, Some(text)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_becomes_png() {
        let image = arboard::ImageData { width: 2, height: 1, bytes: vec![255, 0, 0, 255, 0, 0, 255, 255].into() };
        assert!(png(&image).unwrap().starts_with(b"\x89PNG"));
    }

    /// Kræver en rigtig skærm, så den kører hos GitHub på Mac og Windows.
    #[cfg(not(target_os = "linux"))]
    #[test]
    fn copied_things_come_back() {
        clipboard_write("<div data-offstage=\"a\"><p>Blåbær</p></div>".into(), "Blåbær".into()).unwrap();
        let found = clipboard_read().unwrap();
        assert!(found.html.contains("data-offstage") && found.html.contains("Blåbær"), "{}", found.html);
        assert_eq!(found.text, "Blåbær");
    }
}
