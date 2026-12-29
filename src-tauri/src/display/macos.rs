//! macOS via Quartz Display Services.

use super::{Display, DisplayManager, Topology};
use std::ffi::c_void;
use std::sync::Mutex;

type DisplayId = u32;
type CgError = i32;
type ConfigRef = *mut c_void;

const NULL_DISPLAY: DisplayId = 0;
/// Ændringen gælder kun, mens appen kører, så macOS selv rydder op efter et nedbrud.
const CONFIGURE_FOR_APP_ONLY: u32 = 0;

#[repr(C)]
#[derive(Clone, Copy)]
struct CgRect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGGetOnlineDisplayList(max: u32, displays: *mut DisplayId, count: *mut u32) -> CgError;
    fn CGDisplayMirrorsDisplay(display: DisplayId) -> DisplayId;
    fn CGDisplayIsBuiltin(display: DisplayId) -> u32;
    fn CGDisplayIsMain(display: DisplayId) -> u32;
    fn CGDisplayBounds(display: DisplayId) -> CgRect;
    fn CGBeginDisplayConfiguration(config: *mut ConfigRef) -> CgError;
    fn CGConfigureDisplayMirrorOfDisplay(config: ConfigRef, display: DisplayId, master: DisplayId) -> CgError;
    fn CGCompleteDisplayConfiguration(config: ConfigRef, option: u32) -> CgError;
    fn CGCancelDisplayConfiguration(config: ConfigRef) -> CgError;
    fn CGRestorePermanentDisplayConfiguration();
}

#[derive(Default)]
pub struct MacDisplays {
    /// (skærm, den skærm den spejlede) fra før vi ændrede noget.
    before: Mutex<Option<Vec<(DisplayId, DisplayId)>>>,
}

/// Online-listen har dublerede skærme med. Det har den aktive liste ikke.
fn online() -> Result<Vec<DisplayId>, String> {
    let mut ids = [0u32; 16];
    let mut count = 0u32;
    let error = unsafe { CGGetOnlineDisplayList(ids.len() as u32, ids.as_mut_ptr(), &mut count) };
    if error != 0 {
        return Err(format!("macOS kunne ikke finde skærmene (fejl {error})."));
    }
    Ok(ids[..count as usize].to_vec())
}

fn mirrors() -> Result<Vec<(DisplayId, DisplayId)>, String> {
    Ok(online()?
        .into_iter()
        .map(|id| (id, unsafe { CGDisplayMirrorsDisplay(id) }))
        .filter(|(_, master)| *master != NULL_DISPLAY)
        .collect())
}

fn configure(pairs: &[(DisplayId, DisplayId)]) -> Result<(), String> {
    unsafe {
        let mut config: ConfigRef = std::ptr::null_mut();
        let error = CGBeginDisplayConfiguration(&mut config);
        if error != 0 {
            return Err(format!("macOS afviste skærmskiftet (fejl {error})."));
        }
        for (display, master) in pairs {
            let error = CGConfigureDisplayMirrorOfDisplay(config, *display, *master);
            if error != 0 {
                CGCancelDisplayConfiguration(config);
                return Err(format!("macOS kunne ikke ændre dubleringen (fejl {error})."));
            }
        }
        let error = CGCompleteDisplayConfiguration(config, CONFIGURE_FOR_APP_ONLY);
        if error != 0 {
            return Err(format!("macOS kunne ikke gennemføre skærmskiftet (fejl {error})."));
        }
    }
    Ok(())
}

impl DisplayManager for MacDisplays {
    fn displays(&self) -> Result<Vec<Display>, String> {
        let ids = online()?;
        let mirrored = mirrors()?;
        Ok(ids
            .iter()
            .filter(|id| !mirrored.iter().any(|(display, _)| display == *id))
            .enumerate()
            .map(|(i, &id)| {
                let bounds = unsafe { CGDisplayBounds(id) };
                let builtin = unsafe { CGDisplayIsBuiltin(id) } != 0;
                Display {
                    id: id.to_string(),
                    name: if builtin { "Indbygget skærm".into() } else { format!("Ekstern skærm {}", i + 1) },
                    x: bounds.x,
                    y: bounds.y,
                    width: bounds.width,
                    height: bounds.height,
                    builtin,
                    primary: unsafe { CGDisplayIsMain(id) } != 0,
                }
            })
            .collect())
    }

    fn topology(&self) -> Result<Topology, String> {
        Ok(if !mirrors()?.is_empty() {
            Topology::Mirrored
        } else if online()?.len() > 1 {
            Topology::Extended
        } else {
            Topology::Single
        })
    }

    fn extend(&self) -> Result<(), String> {
        let current = mirrors()?;
        let separate: Vec<_> = current.iter().map(|(id, _)| (*id, NULL_DISPLAY)).collect();
        configure(&separate)?;
        self.before.lock().unwrap().get_or_insert(current);
        Ok(())
    }

    fn restore(&self) -> Result<(), String> {
        let Some(before) = self.before.lock().unwrap().take() else { return Ok(()) };
        let connected = online()?;
        let pairs: Vec<_> = before
            .into_iter()
            .filter(|(a, b)| connected.contains(a) && connected.contains(b))
            .collect();
        if pairs.is_empty() || configure(&pairs).is_err() {
            unsafe { CGRestorePermanentDisplayConfiguration() };
        }
        Ok(())
    }
}
