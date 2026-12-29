//! Tager et billede af et slide, så en AI kan se, hvad den har lavet.
//! Slidet vises i et lille vindue uden for skærmen, i samme isolerede iframe som ellers.

use std::sync::mpsc::channel;
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "snapshot";

type Picture = Result<(Vec<u8>, &'static str), String>;

#[tauri::command(async)]
pub fn snapshot_open(app: AppHandle) -> Result<(), String> {
    snapshot_close(app.clone());
    WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("index.html".into()))
        .title("Offstage – forhåndsvisning")
        .inner_size(960.0, 540.0)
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
pub fn snapshot_take(app: AppHandle) -> Result<String, String> {
    let window = app.get_webview_window(LABEL).ok_or("The preview window is gone.")?;
    let (sender, receiver) = channel::<Picture>();
    window.with_webview(move |webview| take(webview, move |picture| drop(sender.send(picture)))).map_err(|e| e.to_string())?;
    let (bytes, mime) = receiver.recv_timeout(Duration::from_secs(10)).map_err(|_| "The picture took too long.")??;
    Ok(format!("data:{mime};base64,{}", data_encoding::BASE64.encode(&bytes)))
}

#[cfg(target_os = "macos")]
fn take(webview: tauri::webview::PlatformWebview, done: impl Fn(Picture) + 'static) {
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_foundation::{NSDictionary, NSError};
    use objc2_web_kit::WKWebView;

    let handler = block2::RcBlock::new(move |image: *mut NSImage, _error: *mut NSError| {
        let picture = unsafe { image.as_ref() }
            .and_then(|image| image.TIFFRepresentation())
            .and_then(|tiff| NSBitmapImageRep::imageRepWithData(&tiff))
            .and_then(|bitmap| unsafe {
                bitmap.representationUsingType_properties(NSBitmapImageFileType::JPEG, &NSDictionary::new())
            })
            .map(|data| (data.to_vec(), "image/jpeg"))
            .ok_or_else(|| "macOS could not make a picture.".to_string());
        done(picture);
    });
    // with_webview kører på hovedtråden, og pointeren er gyldig, mens den kører.
    unsafe {
        let webview = &*webview.inner().cast::<WKWebView>();
        webview.takeSnapshotWithConfiguration_completionHandler(None, &handler);
    }
}

#[cfg(target_os = "linux")]
fn take(webview: tauri::webview::PlatformWebview, done: impl Fn(Picture) + 'static) {
    use webkit2gtk::{gio, SnapshotOptions, SnapshotRegion, WebViewExt};
    webview.inner().snapshot(SnapshotRegion::Visible, SnapshotOptions::NONE, None::<&gio::Cancellable>, move |result| {
        done(result.map_err(|e| e.to_string()).and_then(|surface| {
            let mut bytes = Vec::new();
            surface.write_to_png(&mut bytes).map_err(|e| e.to_string())?;
            Ok((bytes, "image/png"))
        }));
    });
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn take(_webview: tauri::webview::PlatformWebview, done: impl Fn(Picture) + 'static) {
    done(Err("Pictures are not supported on Windows yet.".into()));
}
