//! Finder nye versioner på GitHub, henter dem og skifter appen ud, mens den er åben. Så genstarter den.
//! Installationsguiden bruges kun, hvis det ikke kan lade sig gøre.
//! Adresse og kontrolsum kommer kun herfra og aldrig fra frontend.

use sha2::{Digest, Sha256};
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const REPO: &str = "UselessCommander/Offstage";
const LARGEST: u64 = 300 * 1024 * 1024;
const KIND: &str = if cfg!(windows) { ".exe" } else { ".pkg" };

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    body: Option<String>,
    assets: Vec<Asset>,
}

#[derive(Deserialize, Clone)]
struct Asset {
    name: String,
    size: u64,
    digest: Option<String>,
    browser_download_url: String,
}

#[derive(Clone)]
struct Found {
    version: String,
    asset: Asset,
}

#[derive(Serialize)]
pub struct Update {
    version: String,
    notes: String,
    megabytes: u64,
}

static FOUND: Mutex<Option<Found>> = Mutex::new(None);

/// Kun til test: en lokal server i stedet for GitHub. Findes ikke i den udgivne app.
fn test_server() -> Option<String> {
    if cfg!(debug_assertions) { std::env::var("OFFSTAGE_UPDATES").ok() } else { None }
}

static AGENT: LazyLock<ureq::Agent> = LazyLock::new(|| {
    ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_recv_response(Some(Duration::from_secs(20)))
        .timeout_global(Some(Duration::from_secs(900)))
        .https_only(test_server().is_none())
        .user_agent(concat!("Offstage/", env!("CARGO_PKG_VERSION")))
        .tls_config(ureq::tls::TlsConfig::builder().root_certs(ureq::tls::RootCerts::PlatformVerifier).build())
        .build()
        .into()
});

fn parts(version: &str) -> Option<[u32; 3]> {
    let mut numbers = version.trim().trim_start_matches('v').splitn(3, '.').map(|n| n.parse().ok());
    Some([numbers.next()??, numbers.next()??, numbers.next()??])
}

fn newer(candidate: &str, current: &str) -> bool {
    matches!((parts(candidate), parts(current)), (Some(a), Some(b)) if a > b)
}

fn choose(release: &Release, current: &str, from: &str) -> Option<Found> {
    let asset = release.assets.iter().find(|a| a.name.ends_with(KIND))?;
    let checked = asset.digest.as_deref().is_some_and(|d| d.strip_prefix("sha256:").is_some_and(|h| h.len() == 64));
    let fits = newer(&release.tag_name, current) && checked && asset.size <= LARGEST && asset.browser_download_url.starts_with(from);
    fits.then(|| Found { version: release.tag_name.trim_start_matches('v').to_string(), asset: asset.clone() })
}

#[tauri::command(async)]
pub fn update_check() -> Result<Option<Update>, String> {
    let (api, from) = match test_server() {
        Some(server) => (format!("{server}/latest"), server),
        None => (format!("https://api.github.com/repos/{REPO}/releases/latest"), format!("https://github.com/{REPO}/releases/download/")),
    };
    let mut response = match AGENT.get(&api).header("Accept", "application/vnd.github+json").call() {
        Ok(response) => response,
        // Der er ikke udgivet noget endnu.
        Err(ureq::Error::StatusCode(404)) => return Ok(None),
        Err(ureq::Error::StatusCode(403 | 429)) => return Err("GitHub har fået for mange spørgsmål fra dit netværk. Prøv igen om en time.".into()),
        Err(_) => return Err("Offstage kunne ikke få kontakt til GitHub. Tjek internettet, og prøv igen.".into()),
    };
    let body = response.body_mut().with_config().limit(2 * 1024 * 1024).read_to_vec().map_err(|e| e.to_string())?;
    let release: Release = serde_json::from_slice(&body).map_err(|_| "Svaret fra GitHub kunne ikke læses.")?;
    let found = choose(&release, env!("CARGO_PKG_VERSION"), &from);
    let update = found.as_ref().map(|f| Update {
        version: f.version.clone(),
        notes: release.body.unwrap_or_default(),
        megabytes: f.asset.size.div_ceil(1024 * 1024),
    });
    *FOUND.lock().unwrap() = found;
    Ok(update)
}

/// Hvor opdateringen er nået til. Vises i vinduet og skrives ned, så man kan se, hvor det gik galt.
fn step(app: &AppHandle, text: &str) {
    note(text);
    let _ = app.emit_to("main", "update-step", text);
}
static LOG: Mutex<Option<PathBuf>> = Mutex::new(None);
fn note(text: &str) {
    eprintln!("opdatering: {text}");
    let Some(path) = LOG.lock().unwrap_or_else(|e| e.into_inner()).clone() else { return };
    if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{} {text}", now());
    }
}

fn matches(path: &Path, digest: Option<&str>) -> bool {
    let mut hasher = Sha256::new();
    let read = std::fs::File::open(path).and_then(|mut f| std::io::copy(&mut f, &mut hasher));
    read.is_ok() && digest == Some(&format!("sha256:{}", data_encoding::HEXLOWER.encode(&hasher.finalize())))
}

fn download(app: &AppHandle, found: &Found) -> Result<PathBuf, String> {
    // Hentes den allerede i baggrunden, ventes der på den.
    static BUSY: Mutex<()> = Mutex::new(());
    let folder = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("opdatering");
    let path = folder.join(format!("Offstage {}{KIND}", found.version));
    if matches(&path, found.asset.digest.as_deref()) {
        return Ok(path);
    }
    let _one = BUSY.lock().unwrap_or_else(|e| e.into_inner());
    if matches(&path, found.asset.digest.as_deref()) {
        return Ok(path);
    }
    // Gamle filer herfra skal ikke hobe sig op.
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let partial = folder.join("henter");
    let mut file = std::fs::File::create(&partial).map_err(|e| format!("Der kunne ikke gemmes på disken: {e}"))?;
    let mut response = AGENT.get(&found.asset.browser_download_url).call().map_err(|_| "Opdateringen kunne ikke hentes. Prøv igen.")?;
    let mut reader = response.body_mut().with_config().limit(found.asset.size + 1).reader();
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 16];
    let (mut done, mut told) = (0u64, 0u64);
    loop {
        let n = reader.read(&mut buffer).map_err(|_| "Forbindelsen blev afbrudt. Prøv igen.")?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
        file.write_all(&buffer[..n]).map_err(|e| format!("Der kunne ikke gemmes på disken: {e}"))?;
        done += n as u64;
        let percent = done * 100 / found.asset.size.max(1);
        if percent != told {
            told = percent;
            let _ = app.emit_to("main", "update-progress", percent);
        }
    }
    drop(file);
    let sum = data_encoding::HEXLOWER.encode(&hasher.finalize());
    if found.asset.digest.as_deref() != Some(&format!("sha256:{sum}")) {
        let _ = std::fs::remove_file(&partial);
        return Err("Filen blev ikke hentet rigtigt og er slettet. Prøv igen.".into());
    }
    std::fs::rename(&partial, &path).map_err(|e| e.to_string())?;
    Ok(path)
}

/// Henter på forhånd, så det kun er genstarten, man mærker.
#[tauri::command(async)]
pub fn update_fetch(app: AppHandle) -> Result<(), String> {
    let found = FOUND.lock().unwrap().clone().ok_or("Der er ingen opdatering lige nu.")?;
    download(&app, &found).map(|_| ())
}

/// Hvor man var, da appen genstartede.
#[derive(Serialize, Deserialize, Default)]
pub struct Place {
    path: Option<String>,
    slide: String,
    /// Var editoren åben, eller var man på startsiden?
    editing: bool,
    #[serde(default)]
    from: String,
    #[serde(default)]
    at: u64,
}

fn place_file(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    Ok(folder.join("genoptag.json"))
}

fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs()
}

#[derive(Serialize)]
pub struct Resumed {
    #[serde(flatten)]
    place: Place,
    version: String,
    updated: bool,
}

/// Virker kun én gang og kun lige efter en opdatering.
#[tauri::command]
pub fn update_resume(app: AppHandle) -> Option<Resumed> {
    let file = place_file(&app).ok()?;
    let text = std::fs::read_to_string(&file).ok()?;
    let _ = std::fs::remove_file(file);
    let place: Place = serde_json::from_str(&text).ok()?;
    let version = env!("CARGO_PKG_VERSION").to_string();
    let updated = newer(&version, &place.from);
    (now().saturating_sub(place.at) < 1800).then_some(Resumed { place, version, updated })
}

/// Kaldes, så snart der bliver trykket, så loggen også dækker det, der sker, før installationen begynder.
#[tauri::command]
pub fn update_begin(app: AppHandle) -> Result<(), String> {
    let folder = app.path().app_log_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let log = folder.join("opdatering.log");
    let _ = std::fs::write(&log, "");
    *LOG.lock().unwrap_or_else(|e| e.into_inner()) = Some(log);
    note(&format!("fra {} på {}, {}", env!("CARGO_PKG_VERSION"), std::env::consts::OS, std::env::current_exe().unwrap_or_default().display()));
    Ok(())
}

/// Det, der er sket indtil nu. Vises, når det trækker ud, så ingen skal lede efter en fil.
#[tauri::command]
pub fn update_log(text: Option<String>) -> String {
    if let Some(text) = text {
        note(&text);
    }
    let path = LOG.lock().unwrap_or_else(|e| e.into_inner()).clone();
    path.and_then(|p| std::fs::read_to_string(p).ok()).unwrap_or_default()
}

/// Lukker appen. Hænger oprydningen, bliver den lukket alligevel, for ellers kan den nye ikke komme til.
fn quit(app: &AppHandle) {
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_secs(6));
        note("lukkede ikke selv og bliver lukket");
        std::process::exit(0);
    });
    app.exit(0);
}

/// Skifter appen ud og genstarter den. Kan det ikke lade sig gøre, åbner guiden som før.
#[tauri::command(async)]
pub fn update_install(app: AppHandle, place: Place) -> Result<(), String> {
    let found = FOUND.lock().unwrap().clone().ok_or("Der er ingen opdatering lige nu.")?;
    note(&format!("til {}", found.version));
    let path = download(&app, &found).inspect_err(|e| note(e))?;
    let _ = app.emit_to("main", "update-progress", 100);
    note("filen er klar");
    let place = Place { from: env!("CARGO_PKG_VERSION").into(), at: now(), ..place };
    let file = place_file(&app)?;
    std::fs::write(&file, serde_json::to_vec(&place).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    if let Err(e) = replace(&app, &path, &found.version) {
        note(&e);
        let _ = std::fs::remove_file(file);
        return Err(e);
    }
    step(&app, "Genstarter");
    quit(&app);
    Ok(())
}

/// Udvejen, hvis det trækker ud: guiden kan altid installere den, der er hentet.
#[tauri::command(async)]
pub fn update_guide(app: AppHandle) -> Result<(), String> {
    let found = FOUND.lock().unwrap().clone().ok_or("Der er ingen opdatering lige nu.")?;
    let path = download(&app, &found)?;
    note("guiden åbnes i stedet");
    open_guide(&path)?;
    std::thread::sleep(Duration::from_millis(600));
    quit(&app);
    Ok(())
}
fn open_guide(path: &Path) -> Result<(), String> {
    let mut command = if cfg!(target_os = "macos") { std::process::Command::new("/usr/bin/open") } else { std::process::Command::new(path) };
    if cfg!(target_os = "macos") {
        command.arg(path);
    }
    command.spawn().map(|_| ()).map_err(|e| format!("Installationsguiden kunne ikke åbnes: {e}"))
}

/// Installationen kører usynligt og åbner Offstage igen bagefter.
#[cfg(windows)]
fn replace(app: &AppHandle, installer: &Path, _version: &str) -> Result<(), String> {
    step(app, "Starter installationen");
    let (sender, started) = std::sync::mpsc::channel();
    let program = installer.to_path_buf();
    // Et antivirusprogram kan holde starten tilbage, mens det ser filen igennem.
    std::thread::spawn(move || sender.send(std::process::Command::new(program).args(["/S", "/R", "/UPDATE"]).spawn().map(|_| ())));
    match started.recv_timeout(Duration::from_secs(60)) {
        Ok(Ok(())) => note("installationen er i gang"),
        Ok(Err(e)) => return Err(format!("Windows ville ikke starte installationen: {e}")),
        Err(_) => return Err("Windows holder installationen tilbage. Det er ofte et antivirusprogram.".into()),
    }
    std::thread::sleep(Duration::from_millis(300));
    Ok(())
}

#[cfg(target_os = "macos")]
fn replace(handle: &AppHandle, package: &Path, version: &str) -> Result<(), String> {
    let folder = package.parent().ok_or("Mappen mangler.")?;
    let done = mac::installed().ok_or(mac::Failed::Impossible).and_then(|app| {
        step(handle, "Pakker den nye version ud");
        let fresh = mac::unpack(package, &folder.join("pakket ud"), "dk.floweffekt.offstage", version)?;
        step(handle, "Skifter appen ud");
        let old = mac::swap(&fresh, &app)?;
        Ok((app, old))
    });
    match done {
        Ok((app, old)) => mac::reopen(&app, old.as_deref()),
        Err(mac::Failed::Refused) => Err("Opdateringen blev afbrudt. Offstage er, som det var.".into()),
        Err(mac::Failed::Impossible) => {
            step(handle, "Åbner installationsguiden");
            open_guide(package)?;
            std::thread::sleep(Duration::from_millis(600));
            Ok(())
        }
    }
}

/// Offstage udgives ikke til Linux. Her genstarter den kun, så resten kan prøves af.
#[cfg(not(any(windows, target_os = "macos")))]
fn replace(_app: &AppHandle, _file: &Path, _version: &str) -> Result<(), String> {
    let program = std::env::current_exe().map_err(|e| e.to_string())?;
    let wait = "while kill -0 \"$1\" 2>/dev/null; do sleep 0.1; done; exec \"$2\"";
    std::process::Command::new("/bin/sh").args(["-c", wait, "sh", &std::process::id().to_string()]).arg(program).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(target_os = "macos")]
mod mac {
    use std::os::unix::fs::MetadataExt;
    use std::os::unix::process::CommandExt;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};
    use std::io::Read;
    use std::time::{Duration, Instant};

    #[derive(Debug, PartialEq)]
    pub enum Failed {
        /// Der blev trykket Annullér, da Mac'en spurgte.
        Refused,
        Impossible,
    }

    fn run(program: &str, arguments: &[&std::ffi::OsStr]) -> Result<String, Failed> {
        // Ved adgangskoden skal der være tid til at skrive.
        run_within(if program.ends_with("osascript") { 120 } else { 45 }, program, arguments)
    }
    /// Et program, der ikke svarer, må ikke få opdateringen til at stå stille for altid.
    fn run_within(seconds: u64, program: &str, arguments: &[&std::ffi::OsStr]) -> Result<String, Failed> {
        let begun = Instant::now();
        let mut child = Command::new(program)
            .args(arguments)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|_| Failed::Impossible)?;
        let status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break status,
                Ok(None) if begun.elapsed() < Duration::from_secs(seconds) => std::thread::sleep(Duration::from_millis(20)),
                _ => {
                    super::note(&format!("{program} svarede ikke i {seconds} sekunder"));
                    let _ = child.kill();
                    return Err(Failed::Impossible);
                }
            }
        };
        let read = |from: Option<&mut dyn Read>| {
            let mut bytes = Vec::new();
            if let Some(from) = from {
                let _ = from.read_to_end(&mut bytes);
            }
            String::from_utf8_lossy(&bytes).trim().to_string()
        };
        let output = read(child.stdout.as_mut().map(|s| s as &mut dyn Read));
        let error = read(child.stderr.as_mut().map(|s| s as &mut dyn Read));
        super::note(&format!("{program}: {status} efter {} ms {error}", begun.elapsed().as_millis()));
        if status.success() {
            return Ok(output);
        }
        // -128 er "User canceled".
        Err(if error.contains("(-128)") { Failed::Refused } else { Failed::Impossible })
    }

    /// Den Offstage.app, der kører nu. En kopi, som macOS kører fra et midlertidigt sted, kan ikke skiftes ud.
    pub fn installed() -> Option<PathBuf> {
        let program = std::env::current_exe().ok()?.canonicalize().ok()?;
        let app = program.ancestors().find(|p| p.extension().is_some_and(|e| e == "app"))?;
        let path = app.to_string_lossy();
        (!path.contains("/AppTranslocation/") && !path.starts_with("/Volumes/")).then(|| app.to_path_buf())
    }

    /// Pakker appen ud af installationsfilen og ser efter, at det er den rigtige, og at den er hel.
    pub fn unpack(package: &Path, folder: &Path, identifier: &str, version: &str) -> Result<PathBuf, Failed> {
        let _ = std::fs::remove_dir_all(folder);
        run("/usr/sbin/pkgutil", &["--expand-full".as_ref(), package.as_ref(), folder.as_ref()])?;
        let app = folder.join("offstage.pkg/Payload/Offstage.app");
        run("/usr/bin/codesign", &["--verify".as_ref(), "--deep".as_ref(), "--strict".as_ref(), app.as_ref()])?;
        let info = app.join("Contents/Info.plist");
        let read = |key: &str| run("/usr/libexec/PlistBuddy", &["-c".as_ref(), format!("Print :{key}").as_ref(), info.as_ref()]);
        let right = read("CFBundleIdentifier")? == identifier && read("CFBundleShortVersionString")? == version;
        right.then_some(app).ok_or(Failed::Impossible)
    }

    /// Lægger den nye app på den gamles plads. Giver den gamle, som skal slettes, når den er lukket.
    pub fn swap(fresh: &Path, app: &Path) -> Result<Option<PathBuf>, Failed> {
        let parent = app.parent().ok_or(Failed::Impossible)?;
        let mark = std::process::id();
        let ready = parent.join(format!(".Offstage-ny-{mark}.app"));
        let old = parent.join(format!(".Offstage-gammel-{mark}.app"));
        let owner = |p: &Path| std::fs::metadata(p).map(|m| m.uid()).map_err(|_| Failed::Impossible);
        let me = owner(fresh)?;
        if owner(app)? == me {
            // macOS kan holde flytningen tilbage, mens den tænker sig om, så den sker i et program, der kan stoppes.
            let moved = |from: &Path, to: &Path| run_within(20, "/bin/mv", &[from.as_ref(), to.as_ref()]).is_ok();
            if run("/usr/bin/ditto", &[fresh.as_ref(), ready.as_ref()]).is_ok() && moved(app, &old) && moved(&ready, app) {
                return Ok(Some(old));
            }
            if !app.exists() && old.exists() {
                let _ = std::fs::rename(&old, app);
            }
            let _ = std::fs::remove_dir_all(&ready);
        }
        as_administrator(fresh, app, &ready, &old, me).map(|_| None)
    }

    /// Guiden har lagt appen der som administrator, så den må ikke røres uden en adgangskode.
    /// Bagefter er den brugerens egen, så der kun bliver spurgt én gang.
    fn as_administrator(fresh: &Path, app: &Path, ready: &Path, old: &Path, me: u32) -> Result<(), Failed> {
        const SWAP: &str = r#"/usr/bin/ditto "$1" "$3" && /usr/sbin/chown -R "$5" "$3" && /bin/mv "$2" "$4" && { /bin/mv "$3" "$2" || { /bin/mv "$4" "$2"; exit 1; }; } && /bin/rm -rf "$4""#;
        const ASK: &str = r#"on run argv
set theCommand to "/bin/sh -c " & quoted form of (item 1 of argv) & " sh"
repeat with i from 2 to count of argv
set theCommand to theCommand & " " & quoted form of (item i of argv)
end repeat
do shell script theCommand with prompt "Offstage vil opdatere sig selv. Der bliver kun spurgt denne ene gang." with administrator privileges
end run"#;
        let me = me.to_string();
        run("/usr/bin/osascript", &["-e".as_ref(), ASK.as_ref(), SWAP.as_ref(), fresh.as_ref(), app.as_ref(), ready.as_ref(), old.as_ref(), me.as_ref()]).map(|_| ())
    }

    /// Venter, til denne udgave er lukket, og åbner den nye.
    pub fn reopen(app: &Path, old: Option<&Path>) -> Result<(), String> {
        // Lukker den ikke selv inden for 8 sekunder, bliver den lukket. Arbejdet er gemt.
        let wait = r#"n=0; while /bin/kill -0 "$1" 2>/dev/null; do n=$((n+1)); [ $n -gt 80 ] && /bin/kill -9 "$1"; /bin/sleep 0.1; done; [ -n "$3" ] && /bin/rm -rf "$3"; exec /usr/bin/open "$2""#;
        Command::new("/bin/sh")
            .args(["-c", wait, "sh", &std::process::id().to_string()])
            .arg(app)
            .arg(old.unwrap_or(Path::new("")))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn make(folder: &Path, version: &str) -> PathBuf {
            let app = folder.join("Offstage.app");
            std::fs::create_dir_all(app.join("Contents/MacOS")).unwrap();
            std::fs::copy("/usr/bin/true", app.join("Contents/MacOS/offstage")).unwrap();
            std::fs::write(
                app.join("Contents/Info.plist"),
                format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><plist version=\"1.0\"><dict><key>CFBundleExecutable</key><string>offstage</string><key>CFBundleIdentifier</key><string>dk.test.offstage</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>{version}</string></dict></plist>"),
            )
            .unwrap();
            run("/usr/bin/codesign", &["--force".as_ref(), "--sign".as_ref(), "-".as_ref(), app.as_ref()]).unwrap();
            app
        }
        fn version(app: &Path) -> String {
            run("/usr/libexec/PlistBuddy", &["-c".as_ref(), "Print :CFBundleShortVersionString".as_ref(), app.join("Contents/Info.plist").as_ref()]).unwrap()
        }

        #[test]
        fn a_new_version_takes_the_place_of_the_old() {
            let folder = std::env::temp_dir().join(format!("offstage opdatering {}", std::process::id()));
            let _ = std::fs::remove_dir_all(&folder);
            let content = folder.join("indhold");
            make(&content, "2.0.0");
            run("/usr/bin/pkgbuild", &["--root".as_ref(), content.as_ref(), "--identifier".as_ref(), "dk.test.pkg".as_ref(), "--version".as_ref(), "2.0.0".as_ref(), "--install-location".as_ref(), "/Applications".as_ref(), folder.join("offstage.pkg").as_ref()]).unwrap();
            let package = folder.join("Offstage 2.0.0.pkg");
            run("/usr/bin/productbuild", &["--package".as_ref(), folder.join("offstage.pkg").as_ref(), package.as_ref()]).unwrap();

            let place = folder.join("Programmer");
            let app = make(&place, "1.0.0");
            assert_eq!(unpack(&package, &folder.join("ud"), "dk.test.offstage", "3.0.0"), Err(Failed::Impossible));
            assert_eq!(unpack(&package, &folder.join("ud"), "dk.test.andet", "2.0.0"), Err(Failed::Impossible));
            let fresh = unpack(&package, &folder.join("ud"), "dk.test.offstage", "2.0.0").unwrap();
            let old = swap(&fresh, &app).unwrap().unwrap();
            assert_eq!((version(&app).as_str(), version(&old).as_str()), ("2.0.0", "1.0.0"));
            run("/usr/bin/codesign", &["--verify".as_ref(), "--strict".as_ref(), app.as_ref()]).unwrap();

            // Er der pillet ved filen, bliver den ikke brugt.
            std::fs::write(fresh.join("Contents/Info.plist"), "x").unwrap();
            assert!(run("/usr/bin/codesign", &["--verify".as_ref(), "--strict".as_ref(), fresh.as_ref()]).is_err());
            std::fs::remove_dir_all(folder).unwrap();
        }

        #[test]
        fn a_program_that_hangs_is_stopped() {
            let begun = Instant::now();
            assert_eq!(run_within(1, "/bin/sleep", &["30".as_ref()]), Err(Failed::Impossible));
            assert!(begun.elapsed() < Duration::from_secs(5));
        }

        /// Den rigtige installationsfil, efter at den er bygget: OFFSTAGE_PKG=… cargo test -- --ignored
        #[test]
        #[ignore]
        fn the_real_package_can_be_unpacked_and_swapped_in() {
            let package = PathBuf::from(std::env::var("OFFSTAGE_PKG").unwrap());
            let folder = std::env::temp_dir().join(format!("offstage rigtig {}", std::process::id()));
            std::fs::create_dir_all(&folder).unwrap();
            let fresh = unpack(&package, &folder.join("ud"), "dk.floweffekt.offstage", env!("CARGO_PKG_VERSION")).unwrap();
            let app = Path::new("/Applications/Offstage.app");
            // Guiden har gjort appen til brugerens egen, så der skal ikke spørges om adgangskode.
            assert_eq!(std::fs::metadata(app).unwrap().uid(), std::fs::metadata(&folder).unwrap().uid());
            let old = swap(&fresh, app).unwrap().unwrap();
            assert_eq!(version(app), env!("CARGO_PKG_VERSION"));
            std::fs::remove_dir_all(old).unwrap();
            std::fs::remove_dir_all(folder).unwrap();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_newer_and_checked_files_from_the_right_place() {
        assert!(newer("v1.10.0", "1.9.3") && newer("2.0.0", "1.99.99"));
        assert!(!newer("v1.1.0", "1.1.0") && !newer("1.0.9", "1.1.0") && !newer("v1.2", "1.1.0") && !newer("v1.2.0-test", "1.1.0"));
        let from = "https://github.com/UselessCommander/Offstage/releases/download/";
        let release = |url: &str, digest: Option<String>| Release {
            tag_name: "v1.2.0".into(),
            body: None,
            assets: vec![Asset { name: format!("Offstage.1.2.0{KIND}"), size: 10, digest, browser_download_url: url.into() }],
        };
        let sum = Some(format!("sha256:{}", "a".repeat(64)));
        let good = format!("{from}v1.2.0/x");
        assert_eq!(choose(&release(&good, sum.clone()), "1.1.0", from).unwrap().version, "1.2.0");
        assert!(choose(&release(&good, None), "1.1.0", from).is_none());
        assert!(choose(&release("https://example.com/x", sum.clone()), "1.1.0", from).is_none());
        assert!(choose(&release(&good, sum), "1.2.0", from).is_none());
    }
}
