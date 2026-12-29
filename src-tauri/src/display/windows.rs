//! Windows via CCD-API'et (QueryDisplayConfig / SetDisplayConfig).

use super::{Display, DisplayManager, Topology};
use std::collections::HashSet;
use std::sync::Mutex;
use windows::Win32::Devices::Display::*;
use windows::Win32::Foundation::{ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS};

const PATH_ACTIVE: u32 = 1;

struct Config {
    paths: Vec<DISPLAYCONFIG_PATH_INFO>,
    modes: Vec<DISPLAYCONFIG_MODE_INFO>,
}

struct Before {
    config: Config,
    topology: Topology,
}

#[derive(Default)]
pub struct WindowsDisplays {
    before: Mutex<Option<Before>>,
}

fn query(flags: QUERY_DISPLAY_CONFIG_FLAGS) -> Result<Config, String> {
    // Antallet kan ændre sig mellem de to kald, så prøv et par gange.
    for _ in 0..5 {
        let (mut path_count, mut mode_count) = (0u32, 0u32);
        let error = unsafe { GetDisplayConfigBufferSizes(flags, &mut path_count, &mut mode_count) };
        if error != ERROR_SUCCESS {
            return Err(format!("Windows kunne ikke finde skærmene (fejl {}).", error.0));
        }
        let mut paths = vec![DISPLAYCONFIG_PATH_INFO::default(); path_count as usize];
        let mut modes = vec![DISPLAYCONFIG_MODE_INFO::default(); mode_count as usize];
        let error = unsafe {
            QueryDisplayConfig(flags, &mut path_count, paths.as_mut_ptr(), &mut mode_count, modes.as_mut_ptr(), None)
        };
        if error == ERROR_INSUFFICIENT_BUFFER {
            continue;
        }
        if error != ERROR_SUCCESS {
            return Err(format!("Windows kunne ikke læse skærmopsætningen (fejl {}).", error.0));
        }
        paths.truncate(path_count as usize);
        modes.truncate(mode_count as usize);
        return Ok(Config { paths, modes });
    }
    Err("Skærmopsætningen blev ved med at ændre sig.".into())
}

fn source_key(path: &DISPLAYCONFIG_PATH_INFO) -> (i32, u32, u32) {
    let source = &path.sourceInfo;
    (source.adapterId.HighPart, source.adapterId.LowPart, source.id)
}

fn target_key(path: &DISPLAYCONFIG_PATH_INFO) -> (i32, u32, u32) {
    let target = &path.targetInfo;
    (target.adapterId.HighPart, target.adapterId.LowPart, target.id)
}

fn is_builtin(path: &DISPLAYCONFIG_PATH_INFO) -> bool {
    [
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_LVDS,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_UDI_EMBEDDED,
    ]
    .contains(&path.targetInfo.outputTechnology)
}

fn target_name(path: &DISPLAYCONFIG_PATH_INFO) -> Option<String> {
    let mut request = DISPLAYCONFIG_TARGET_DEVICE_NAME::default();
    request.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME;
    request.header.size = std::mem::size_of::<DISPLAYCONFIG_TARGET_DEVICE_NAME>() as u32;
    request.header.adapterId = path.targetInfo.adapterId;
    request.header.id = path.targetInfo.id;
    if unsafe { DisplayConfigGetDeviceInfo(&mut request.header) } != 0 {
        return None;
    }
    let raw = &request.monitorFriendlyDeviceName;
    let end = raw.iter().position(|c| *c == 0).unwrap_or(raw.len());
    let name = String::from_utf16_lossy(&raw[..end]);
    (!name.trim().is_empty()).then_some(name)
}

fn apply_topology(topology: SET_DISPLAY_CONFIG_FLAGS) -> Result<(), String> {
    match unsafe { SetDisplayConfig(None, None, SDC_APPLY | topology) } {
        0 => Ok(()),
        error => Err(format!("Windows afviste skærmskiftet (fejl {error}).")),
    }
}

impl DisplayManager for WindowsDisplays {
    fn displays(&self) -> Result<Vec<Display>, String> {
        let config = query(QDC_ONLY_ACTIVE_PATHS)?;
        let mut seen = HashSet::new();
        let mut all = Vec::new();
        for path in &config.paths {
            if !seen.insert(source_key(path)) {
                continue;
            }
            let index = unsafe { path.sourceInfo.Anonymous.modeInfoIdx } as usize;
            let Some(mode) = config.modes.get(index) else { continue };
            if mode.infoType != DISPLAYCONFIG_MODE_INFO_TYPE_SOURCE {
                continue;
            }
            let source = unsafe { mode.Anonymous.sourceMode };
            let builtin = is_builtin(path);
            let fallback = if builtin { "Indbygget skærm" } else { "Ekstern skærm" };
            let (a, b, c) = target_key(path);
            all.push(Display {
                id: format!("{a}:{b}:{c}"),
                name: target_name(path).unwrap_or_else(|| fallback.into()),
                x: source.position.x as f64,
                y: source.position.y as f64,
                width: source.width as f64,
                height: source.height as f64,
                builtin,
                primary: source.position.x == 0 && source.position.y == 0,
            });
        }
        Ok(all)
    }

    fn topology(&self) -> Result<Topology, String> {
        let active = query(QDC_ONLY_ACTIVE_PATHS)?.paths;
        let sources: HashSet<_> = active.iter().map(source_key).collect();
        if sources.len() < active.len() {
            return Ok(Topology::Mirrored);
        }
        if active.len() > 1 {
            return Ok(Topology::Extended);
        }
        let connected: HashSet<_> = query(QDC_ALL_PATHS)?
            .paths
            .iter()
            .filter(|p| p.targetInfo.targetAvailable.as_bool() || p.flags & PATH_ACTIVE != 0)
            .map(target_key)
            .collect();
        Ok(if connected.len() > 1 { Topology::Inactive } else { Topology::Single })
    }

    fn extend(&self) -> Result<(), String> {
        let before = Before { config: query(QDC_ONLY_ACTIVE_PATHS)?, topology: self.topology()? };
        apply_topology(SDC_TOPOLOGY_EXTEND)?;
        self.before.lock().unwrap().get_or_insert(before);
        Ok(())
    }

    fn restore(&self) -> Result<(), String> {
        let Some(before) = self.before.lock().unwrap().take() else { return Ok(()) };
        if self.topology()? == Topology::Single {
            // Kablet er væk. Windows husker selv opsætningen pr. skærm, så bed om den gamle næste gang.
            return Ok(());
        }
        let flags = SDC_APPLY | SDC_USE_SUPPLIED_DISPLAY_CONFIG | SDC_ALLOW_CHANGES | SDC_SAVE_TO_DATABASE;
        let error = unsafe { SetDisplayConfig(Some(&before.config.paths), Some(&before.config.modes), flags) };
        if error == 0 {
            return Ok(());
        }
        apply_topology(match before.topology {
            Topology::Mirrored => SDC_TOPOLOGY_CLONE,
            _ => SDC_TOPOLOGY_INTERNAL,
        })
    }

    fn mirror_again(&self) -> Result<(), String> {
        apply_topology(SDC_TOPOLOGY_CLONE)
    }
}
