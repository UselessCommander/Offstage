//! Finder skærme og skifter mellem dubleret og udvidet visning.

use serde::Serialize;
use std::time::{Duration, Instant};

#[cfg(target_os = "macos")]
mod macos;
#[cfg(not(any(target_os = "macos", windows)))]
mod simulated;
#[cfg(windows)]
mod windows;

/// Koordinater er i systemets egen enhed: punkter på macOS, pixels på Windows.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Display {
    pub id: String,
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub builtin: bool,
    pub primary: bool,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Topology {
    /// Kun én skærm er tilsluttet.
    Single,
    /// Skærmene viser det samme.
    Mirrored,
    /// En ekstra skærm er tilsluttet, men slukket ("Kun pc-skærm").
    #[cfg_attr(not(windows), allow(dead_code))]
    Inactive,
    Extended,
}

pub trait DisplayManager: Send + Sync {
    /// Selvstændige skærmflader. Et dubleret sæt tæller som én.
    fn displays(&self) -> Result<Vec<Display>, String>;
    fn topology(&self) -> Result<Topology, String>;
    /// Gemmer den nuværende opsætning og skifter til udvidet skærm.
    fn extend(&self) -> Result<(), String>;
    /// Lægger den gemte opsætning tilbage. Gør intet, hvis der ikke er en.
    fn restore(&self) -> Result<(), String>;
    /// Slår dublering til igen efter et nedbrud, hvor den gemte opsætning er tabt.
    fn mirror_again(&self) -> Result<(), String> {
        Ok(())
    }
}

pub fn create() -> Box<dyn DisplayManager> {
    #[cfg(target_os = "macos")]
    return Box::new(macos::MacDisplays::default());
    #[cfg(windows)]
    return Box::new(windows::WindowsDisplays::default());
    #[cfg(not(any(target_os = "macos", windows)))]
    return Box::new(simulated::Simulated::from_env());
}

/// Sørger for udvidet skærm og venter, til systemet har meldt et stabilt layout.
/// Returnerer `None`, når der kun er én skærm.
pub fn ensure_extended(
    manager: &dyn DisplayManager,
    timeout: Duration,
) -> Result<Option<Vec<Display>>, String> {
    match manager.topology()? {
        Topology::Single => return Ok(None),
        Topology::Extended => return manager.displays().map(Some),
        Topology::Mirrored | Topology::Inactive => manager.extend()?,
    }

    let start = Instant::now();
    let mut previous: Vec<Display> = Vec::new();
    while start.elapsed() < timeout {
        std::thread::sleep(Duration::from_millis(150));
        // Fejl midt i skiftet er normale, så dem prøver vi bare igen.
        let Ok(current) = manager.displays() else { continue };
        if current.len() >= 2 && current == previous {
            return Ok(Some(current));
        }
        previous = current;
    }
    let _ = manager.restore();
    Err("Skærmene skiftede ikke til udvidet visning i tide.".into())
}

/// (din skærm, publikums skærm)
pub fn choose(displays: &[Display], swapped: bool) -> Option<(Display, Display)> {
    let own = displays
        .iter()
        .find(|d| d.builtin)
        .or_else(|| displays.iter().find(|d| d.primary))
        .or_else(|| displays.first())?;
    let audience = displays.iter().find(|d| d.id != own.id)?;
    Some(if swapped {
        (audience.clone(), own.clone())
    } else {
        (own.clone(), audience.clone())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    fn display(id: &str, builtin: bool, primary: bool) -> Display {
        Display { id: id.into(), name: id.into(), x: 0.0, y: 0.0, width: 10.0, height: 10.0, builtin, primary }
    }

    struct Fake {
        topology: Mutex<Topology>,
        works: bool,
        restored: Mutex<bool>,
    }

    impl Fake {
        fn new(topology: Topology, works: bool) -> Self {
            Self { topology: Mutex::new(topology), works, restored: Mutex::new(false) }
        }
    }

    impl DisplayManager for Fake {
        fn displays(&self) -> Result<Vec<Display>, String> {
            let mut all = vec![display("intern", true, true)];
            if *self.topology.lock().unwrap() == Topology::Extended {
                all.push(display("projektor", false, false));
            }
            Ok(all)
        }
        fn topology(&self) -> Result<Topology, String> {
            Ok(*self.topology.lock().unwrap())
        }
        fn extend(&self) -> Result<(), String> {
            if self.works {
                *self.topology.lock().unwrap() = Topology::Extended;
            }
            Ok(())
        }
        fn restore(&self) -> Result<(), String> {
            *self.restored.lock().unwrap() = true;
            Ok(())
        }
    }

    #[test]
    fn mirrored_becomes_extended() {
        let fake = Fake::new(Topology::Mirrored, true);
        let found = ensure_extended(&fake, Duration::from_secs(2)).unwrap().unwrap();
        assert_eq!(found.len(), 2);
    }

    #[test]
    fn one_display_is_not_an_error() {
        let fake = Fake::new(Topology::Single, true);
        assert!(ensure_extended(&fake, Duration::from_secs(1)).unwrap().is_none());
    }

    #[test]
    fn failed_switch_reports_and_restores() {
        let fake = Fake::new(Topology::Mirrored, false);
        assert!(ensure_extended(&fake, Duration::from_millis(400)).is_err());
        assert!(*fake.restored.lock().unwrap());
    }

    #[test]
    fn notes_go_to_builtin_even_when_projector_is_primary() {
        let all = [display("projektor", false, true), display("intern", true, false)];
        let (own, audience) = choose(&all, false).unwrap();
        assert_eq!((own.id.as_str(), audience.id.as_str()), ("intern", "projektor"));
        let (own, _) = choose(&all, true).unwrap();
        assert_eq!(own.id, "projektor");
    }
}
