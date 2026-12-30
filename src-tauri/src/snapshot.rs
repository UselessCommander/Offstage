//! Tager et billede af et slide til eksport, og så en AI kan se, hvad den har lavet.
//! Slidet vises i et lille vindue uden for skærmen, i samme isolerede iframe som ellers.

use std::sync::mpsc::channel;
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "snapshot";

type Picture = Result<(Vec<u8>, &'static str), String>;

#[tauri::command(async)]
pub fn snapshot_open(app: AppHandle, large: bool) -> Result<(), String> {
    snapshot_close(app.clone());
    // macOS tegner selv billedet større, så dér er det lille vindue nok.
    let size = if large && !cfg!(target_os = "macos") { 2.0 } else { 1.0 };
    WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("index.html".into()))
        .title("Offstage – forhåndsvisning")
        .inner_size(960.0 * size, 540.0 * size)
        .position(-8000.0, -8000.0)
        .decorations(false)
        .resizable(false)
        .shadow(false)
        .focused(false)
        .skip_taskbar(true)
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn snapshot_close(app: AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.destroy();
    }
}

/// Giver en data-URL.
#[tauri::command(async)]
pub fn snapshot_take(app: AppHandle, large: bool) -> Result<String, String> {
    let window = app.get_webview_window(LABEL).ok_or("The preview window is gone.")?;
    let (bytes, mime) = picture(&window, if large { Quality::Large } else { Quality::Small })?;
    Ok(format!("data:{mime};base64,{}", data_encoding::BASE64.encode(&bytes)))
}

#[derive(Clone, Copy, PartialEq)]
pub enum Quality {
    /// Vinduets egen størrelse.
    Small,
    /// Til eksport.
    Large,
    /// Mange billeder i sekundet.
    Mirror,
}

/// Uforudsigelig tekst til nøgler, som fremmede sider ikke må kunne gætte.
pub fn secret() -> String {
    use std::hash::{BuildHasher, RandomState};
    format!("{:016x}{:016x}", RandomState::new().hash_one(0), RandomState::new().hash_one(1))
}

pub fn picture(window: &tauri::WebviewWindow, quality: Quality) -> Result<(Vec<u8>, &'static str), String> {
    let (sender, receiver) = channel::<Picture>();
    window.with_webview(move |webview| take(webview, quality, move |picture| drop(sender.send(picture)))).map_err(|e| e.to_string())?;
    receiver.recv_timeout(Duration::from_secs(10)).map_err(|_| "The picture took too long.")?
}

#[cfg(target_os = "macos")]
fn take(webview: tauri::webview::PlatformWebview, quality: Quality, done: impl Fn(Picture) + 'static) {
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_foundation::{MainThreadMarker, NSDictionary, NSError, NSNumber};
    use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};

    let (kind, mime) = if quality == Quality::Large { (NSBitmapImageFileType::PNG, "image/png") } else { (NSBitmapImageFileType::JPEG, "image/jpeg") };
    let handler = block2::RcBlock::new(move |image: *mut NSImage, _error: *mut NSError| {
        let picture = unsafe { image.as_ref() }
            .and_then(|image| image.TIFFRepresentation())
            .and_then(|tiff| NSBitmapImageRep::imageRepWithData(&tiff))
            .and_then(|bitmap| unsafe {
                bitmap.representationUsingType_properties(kind, &NSDictionary::new())
            })
            .map(|data| (data.to_vec(), mime))
            .ok_or_else(|| "macOS could not make a picture.".to_string());
        done(picture);
    });
    // with_webview kører på hovedtråden, og pointeren er gyldig, mens den kører.
    unsafe {
        let webview = &*webview.inner().cast::<WKWebView>();
        let width = match quality {
            Quality::Small => None,
            Quality::Large => Some(1920.0),
            // Bliver til dobbelt så mange pixels på en Retina-skærm.
            Quality::Mirror => Some(720.0),
        };
        let configuration = width.map(|width| {
            let configuration = WKSnapshotConfiguration::new(MainThreadMarker::new_unchecked());
            configuration.setSnapshotWidth(Some(&NSNumber::new_f64(width)));
            configuration
        });
        webview.takeSnapshotWithConfiguration_completionHandler(configuration.as_deref(), &handler);
    }
}

#[cfg(target_os = "linux")]
fn take(webview: tauri::webview::PlatformWebview, _quality: Quality, done: impl Fn(Picture) + 'static) {
    use webkit2gtk::{gio, SnapshotOptions, SnapshotRegion, WebViewExt};
    webview.inner().snapshot(SnapshotRegion::Visible, SnapshotOptions::NONE, None::<&gio::Cancellable>, move |result| {
        done(result.map_err(|e| e.to_string()).and_then(|surface| {
            let mut bytes = Vec::new();
            surface.write_to_png(&mut bytes).map_err(|e| e.to_string())?;
            Ok((bytes, "image/png"))
        }));
    });
}

#[cfg(windows)]
fn take(webview: tauri::webview::PlatformWebview, _quality: Quality, done: impl Fn(Picture) + 'static) {
    use std::rc::Rc;
    use webview2_com::{CapturePreviewCompletedHandler, Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG};
    use windows::Win32::System::Com::{IStream, STREAM_SEEK_SET};
    use windows::Win32::UI::Shell::SHCreateMemStream;

    fn read(stream: &IStream) -> windows::core::Result<Vec<u8>> {
        let mut bytes = Vec::new();
        let mut buffer = vec![0u8; 1 << 16];
        unsafe { stream.Seek(0, STREAM_SEEK_SET, None)? };
        loop {
            let mut count = 0u32;
            unsafe { stream.Read(buffer.as_mut_ptr().cast(), buffer.len() as u32, Some(&mut count)).ok()? };
            if count == 0 {
                return Ok(bytes);
            }
            bytes.extend_from_slice(&buffer[..count as usize]);
        }
    }

    let done = Rc::new(done);
    let finished = done.clone();
    let start = || -> windows::core::Result<()> {
        unsafe {
            let stream = SHCreateMemStream(None).ok_or_else(windows::core::Error::from_thread)?;
            let filled = stream.clone();
            let handler = CapturePreviewCompletedHandler::create(Box::new(move |result| {
                finished(result.and_then(|_| read(&filled)).map(|bytes| (bytes, "image/png")).map_err(|e| e.to_string()));
                Ok(())
            }));
            webview.controller().CoreWebView2()?.CapturePreview(COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG, &stream, &handler)
        }
    };
    if let Err(e) = start() {
        done(Err(e.to_string()));
    }
}

/// Skriver en eksporteret fil. Stien er valgt i systemets egen dialog.
#[tauri::command(async)]
pub fn export_write(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("Filen var tom.".into()) };
    let path = request.headers().get("x-path").and_then(|v| v.to_str().ok()).unwrap_or_default();
    let path = std::path::PathBuf::from(percent_encoding::percent_decode_str(path).decode_utf8_lossy().into_owned());
    if !path.extension().is_some_and(|e| ["pdf", "png", "pptx"].iter().any(|k| e.eq_ignore_ascii_case(k))) {
        return Err("Filen skal ende på .pdf, .png eller .pptx.".into());
    }
    std::fs::write(&path, bytes).map_err(|e| format!("Kunne ikke gemme filen: {e}"))
}

/// En ny mappe hver gang, så ældre billeder ikke bliver overskrevet.
#[tauri::command(async)]
pub fn export_folder(parent: std::path::PathBuf, name: String) -> Result<String, String> {
    for n in 1..1000 {
        let folder = parent.join(if n == 1 { name.clone() } else { format!("{name} {n}") });
        match std::fs::create_dir(&folder) {
            Ok(()) => return Ok(folder.to_string_lossy().into_owned()),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(format!("Kunne ikke lave en mappe: {e}")),
        }
    }
    Err("Der er allerede for mange mapper med det navn.".into())
}
