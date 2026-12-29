//! Linux understøttes ikke i v1. Med OFFSTAGE_SIM=mirrored|extended kan hele
//! præsentationsforløbet afprøves på to simulerede skærme side om side.
//! Filen i OFFSTAGE_SIM_FILE kan ændres undervejs for at efterligne et kabel.

use super::{Display, DisplayManager, Topology};
use std::sync::Mutex;

pub struct Simulated {
    topology: Mutex<Topology>,
    before: Mutex<Option<Topology>>,
}

impl Simulated {
    pub fn from_env() -> Self {
        let topology = parse(&std::env::var("OFFSTAGE_SIM").unwrap_or_default());
        Self { topology: Mutex::new(topology), before: Mutex::new(None) }
    }

    fn sync(&self) -> Topology {
        let mut topology = self.topology.lock().unwrap();
        if let Ok(path) = std::env::var("OFFSTAGE_SIM_FILE") {
            if let Ok(text) = std::fs::read_to_string(&path) {
                *topology = parse(text.trim());
                let _ = std::fs::remove_file(path);
            }
        }
        *topology
    }
}

fn parse(text: &str) -> Topology {
    match text {
        "mirrored" => Topology::Mirrored,
        "extended" => Topology::Extended,
        _ => Topology::Single,
    }
}

impl DisplayManager for Simulated {
    fn displays(&self) -> Result<Vec<Display>, String> {
        let make = |id: &str, x, builtin| Display {
            id: id.into(),
            name: id.into(),
            x,
            y: 0.0,
            width: 1280.0,
            height: 720.0,
            builtin,
            primary: builtin,
        };
        let mut all = vec![make("Indbygget (simuleret)", 0.0, true)];
        if self.sync() == Topology::Extended {
            all.push(make("Projektor (simuleret)", 1280.0, false));
        }
        Ok(all)
    }

    fn topology(&self) -> Result<Topology, String> {
        Ok(self.sync())
    }

    fn extend(&self) -> Result<(), String> {
        let mut topology = self.topology.lock().unwrap();
        self.before.lock().unwrap().get_or_insert(*topology);
        *topology = Topology::Extended;
        eprintln!("SIM extend");
        Ok(())
    }

    fn restore(&self) -> Result<(), String> {
        if let Some(before) = self.before.lock().unwrap().take() {
            *self.topology.lock().unwrap() = before;
            eprintln!("SIM restore {before:?}");
        }
        Ok(())
    }
}
