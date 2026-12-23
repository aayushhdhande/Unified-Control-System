use std::env;
use std::ffi::OsStr;
use std::fs;
use std::io::Write;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::ptr;

use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE};
use windows_sys::Win32::System::Registry::{
    RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW, HKEY,
    HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WRITE, REG_SZ,
};
use windows_sys::Win32::UI::Shell::ShellExecuteW;

extern "system" {
    fn CreateMutexW(
        lp_mutex_attributes: *const core::ffi::c_void,
        b_initial_owner: i32,
        lp_name: *const u16,
    ) -> HANDLE;
}
use windows_sys::Win32::UI::WindowsAndMessaging::{
    FindWindowW, MessageBoxW, SetForegroundWindow, ShowWindow, MB_ICONERROR, MB_ICONINFORMATION,
    MB_ICONWARNING, MB_OK, MB_YESNO, IDYES, SW_RESTORE, SW_SHOW,
};

pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const RUN_SUBKEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const RUN_VALUE_NAME: &str = "UnifiedControlSystem";
const WEBVIEW2_SUBKEY_WOW: &str =
    r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
const WEBVIEW2_SUBKEY_NATIVE: &str =
    r"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
const WEBVIEW2_SUBKEY_USER: &str =
    r"Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";

pub const WINDOW_TITLE: &str = "Unified Control System";

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
}

pub struct SingleInstanceGuard {
    handle: HANDLE,
    pub already_running: bool,
}

impl SingleInstanceGuard {
    pub fn acquire() -> Self {
        let name = to_wide("Local\\UnifiedControlSystem_Desktop_Mutex");
        unsafe {
            let handle = CreateMutexW(ptr::null(), 0, name.as_ptr());
            let already_running = GetLastError() == ERROR_ALREADY_EXISTS;
            Self {
                handle,
                already_running,
            }
        }
    }
}

impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        if !self.handle.is_null() {
            unsafe {
                CloseHandle(self.handle);
            }
        }
    }
}

pub fn signal_existing_instance() {
    let title = to_wide(WINDOW_TITLE);
    unsafe {
        let hwnd = FindWindowW(ptr::null(), title.as_ptr());
        if !hwnd.is_null() {
            ShowWindow(hwnd, SW_SHOW);
            ShowWindow(hwnd, SW_RESTORE);
            SetForegroundWindow(hwnd);
        }
    }
}

pub fn signal_show_via_file(data_dir: &Path) {
    let _ = fs::create_dir_all(data_dir);
    let flag = data_dir.join(".show-window");
    let _ = fs::write(flag, b"1");
}

pub fn consume_show_flag(data_dir: &Path) -> bool {
    let flag = data_dir.join(".show-window");
    if flag.exists() {
        let _ = fs::remove_file(flag);
        return true;
    }
    false
}

pub fn show_info(title: &str, text: &str) {
    let t = to_wide(title);
    let m = to_wide(text);
    unsafe {
        MessageBoxW(ptr::null_mut(), m.as_ptr(), t.as_ptr(), MB_OK | MB_ICONINFORMATION);
    }
}

pub fn show_error(title: &str, text: &str) {
    let t = to_wide(title);
    let m = to_wide(text);
    unsafe {
        MessageBoxW(ptr::null_mut(), m.as_ptr(), t.as_ptr(), MB_OK | MB_ICONERROR);
    }
}

pub fn ask_yes_no(title: &str, text: &str, warning: bool) -> bool {
    let t = to_wide(title);
    let m = to_wide(text);
    let flags = MB_YESNO | if warning { MB_ICONWARNING } else { MB_ICONINFORMATION };
    unsafe { MessageBoxW(ptr::null_mut(), m.as_ptr(), t.as_ptr(), flags) == IDYES }
}

pub fn open_external(target: &str) {
    let op = to_wide("open");
    let tgt = to_wide(target);
    unsafe {
        ShellExecuteW(
            ptr::null_mut(),
            op.as_ptr(),
            tgt.as_ptr(),
            ptr::null(),
            ptr::null(),
            SW_SHOW,
        );
    }
}

pub fn configure_windows_firewall(port: u16) -> bool {
    let script = format!(
        "$p={0};$r1='Unified Control System (TCP '+$p+')';$r2='Unified Control System (Hotspot TCP '+$p+')';\
if (-not (Get-NetFirewallRule -DisplayName $r1 -ErrorAction SilentlyContinue)) {{\
New-NetFirewallRule -DisplayName $r1 -Direction Inbound -Protocol TCP -LocalPort $p -Profile Private -Action Allow | Out-Null }};\
if (-not (Get-NetFirewallRule -DisplayName $r2 -ErrorAction SilentlyContinue)) {{\
New-NetFirewallRule -DisplayName $r2 -Direction Inbound -Protocol TCP -LocalPort $p -RemoteAddress 192.168.137.0/24 -Action Allow | Out-Null }}",
        port
    );
    let op = to_wide("runas");
    let exe = to_wide("powershell.exe");
    let args = to_wide(&format!(
        "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command \"{}\"",
        script.replace('"', "\\\"")
    ));
    unsafe {
        let rc = ShellExecuteW(
            ptr::null_mut(),
            op.as_ptr(),
            exe.as_ptr(),
            args.as_ptr(),
            ptr::null(),
            0, // SW_HIDE
        );
        (rc as isize) > 32
    }
}

pub struct RepoUpdateStatus {
    pub mode: String, // "git" or "github-api"
    pub branch: String,
    pub behind_count: usize,
    pub updates_available: bool,
    pub commits: Vec<String>,
    pub exe_changed: bool,
    pub repo_url: String,
    pub summary: String,
}

fn find_git_exe() -> Option<PathBuf> {
    for c in [
        r"C:\Program Files\Git\cmd\git.exe",
        r"C:\Program Files\Git\bin\git.exe",
    ] {
        let p = PathBuf::from(c);
        if p.exists() {
            return Some(p);
        }
    }
    if Command::new("git")
        .arg("--version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
    {
        return Some(PathBuf::from("git"));
    }
    None
}

fn run_git(git: &Path, base_dir: &Path, args: &[&str]) -> Result<String, String> {
    let out = Command::new(git)
        .args(args)
        .current_dir(base_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to run git: {}", e))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if err.is_empty() {
            "git command failed".to_string()
        } else {
            err
        })
    }
}

pub fn check_repo_updates(base_dir: &Path, current_version: &str) -> Result<RepoUpdateStatus, String> {
    const REPO_URL: &str = "https://github.com/aayushhdhande/Unified-Control-System";

    if base_dir.join(".git").exists() {
        if let Some(git) = find_git_exe() {
            let branch_raw = run_git(&git, base_dir, &["rev-parse", "--abbrev-ref", "HEAD"])
                .unwrap_or_else(|_| "main".to_string());
            let branch = if branch_raw == "HEAD" || branch_raw.is_empty() {
                "main".to_string()
            } else {
                branch_raw
            };
            let local_commit = run_git(&git, base_dir, &["rev-parse", "--short", "HEAD"])
                .unwrap_or_default();
            run_git(&git, base_dir, &["fetch", "--quiet", "origin", &branch])?;
            let remote_ref = format!("origin/{}", branch);
            let range = format!("HEAD..{}", remote_ref);
            let count_str = run_git(&git, base_dir, &["rev-list", "--count", &range])
                .unwrap_or_else(|_| "0".to_string());
            let behind_count = count_str.parse::<usize>().unwrap_or(0);
            let commits: Vec<String> = if behind_count > 0 {
                run_git(&git, base_dir, &["log", "--format=%h %s", "-n", "6", &range])
                    .unwrap_or_default()
                    .lines()
                    .map(|l| l.trim().to_string())
                    .filter(|l| !l.is_empty())
                    .collect()
            } else {
                Vec::new()
            };
            let exe_changed = if behind_count > 0 {
                run_git(&git, base_dir, &["diff", "--name-only", &range])
                    .unwrap_or_default()
                    .lines()
                    .any(|l| l.trim().eq_ignore_ascii_case("UnifiedControlSystem.exe"))
            } else {
                false
            };
            let summary = if behind_count > 0 {
                format!(
                    "{} new update{} available on origin/{}.",
                    behind_count,
                    if behind_count == 1 { "" } else { "s" },
                    branch
                )
            } else {
                format!("Already up to date ({} @ {}).", branch, local_commit)
            };
            return Ok(RepoUpdateStatus {
                mode: "git".to_string(),
                branch,
                behind_count,
                updates_available: behind_count > 0,
                commits,
                exe_changed,
                repo_url: REPO_URL.to_string(),
                summary,
            });
        }
    }

    // Fallback for non-git installs: check latest GitHub release
    if let Some((tag, url)) = check_latest_github_release(current_version) {
        return Ok(RepoUpdateStatus {
            mode: "github-api".to_string(),
            branch: "main".to_string(),
            behind_count: 1,
            updates_available: true,
            commits: vec![format!("Latest release: {}", tag)],
            exe_changed: true,
            repo_url: url,
            summary: format!("Release {} is available on GitHub.", tag),
        });
    }

    Ok(RepoUpdateStatus {
        mode: "github-api".to_string(),
        branch: "main".to_string(),
        behind_count: 0,
        updates_available: false,
        commits: Vec::new(),
        exe_changed: false,
        repo_url: REPO_URL.to_string(),
        summary: format!("No newer release found (v{}).", current_version),
    })
}

pub fn pull_repo_updates(base_dir: &Path, branch: &str, node_exe: Option<&Path>) -> Result<String, String> {
    let git = find_git_exe().ok_or_else(|| "Git was not found on this PC.".to_string())?;
    let prev = run_git(&git, base_dir, &["rev-parse", "--short", "HEAD"]).unwrap_or_default();
    let remote_ref = format!("origin/{}", branch);
    let range = format!("HEAD..{}", remote_ref);
    let incoming: Vec<String> = run_git(&git, base_dir, &["diff", "--name-only", &range])
        .unwrap_or_default()
        .lines()
        .map(|l| l.trim().replace('\\', "/"))
        .filter(|l| !l.is_empty())
        .collect();

    if incoming.iter().any(|f| f.eq_ignore_ascii_case("UnifiedControlSystem.exe")) {
        return Err(
            "This update includes a new UnifiedControlSystem.exe, which cannot overwrite itself while running.\n\nQuit the app from the tray and run `git pull` (or download the updated exe from GitHub)."
                .to_string(),
        );
    }

    run_git(&git, base_dir, &["pull", "--ff-only", "origin", branch])?;

    let deps_changed = incoming.iter().any(|f| f == "package.json" || f == "package-lock.json");
    let native_changed = incoming.iter().any(|f| f.starts_with("server/native/") && !f.ends_with(".exe"));
    let web_changed = incoming.iter().any(|f| {
        f.starts_with("src/")
            || f.starts_with("public/")
            || f == "index.html"
            || f == "vite.config.ts"
            || f == "tsconfig.json"
            || f == "package.json"
    });

    let npm_cmd = node_exe
        .and_then(|n| n.parent())
        .map(|d| d.join("npm.cmd"))
        .filter(|p| p.exists())
        .unwrap_or_else(|| PathBuf::from("npm.cmd"));

    let mut notes: Vec<&str> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();

    if deps_changed {
        let ok = Command::new(&npm_cmd)
            .args(["install", "--no-audit", "--no-fund"])
            .current_dir(base_dir)
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if ok { notes.push("dependencies installed"); } else { warnings.push("npm install failed".to_string()); }
    }
    if web_changed {
        let ok = Command::new(&npm_cmd)
            .args(["run", "build:web"])
            .current_dir(base_dir)
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if ok { notes.push("web UI rebuilt"); } else { warnings.push("web rebuild failed".to_string()); }
    }
    if native_changed {
        let ok = Command::new(&npm_cmd)
            .args(["run", "build:native"])
            .current_dir(base_dir)
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if ok { notes.push("native helpers rebuilt"); } else { warnings.push("native rebuild failed".to_string()); }
    }

    let cur = run_git(&git, base_dir, &["rev-parse", "--short", "HEAD"]).unwrap_or_default();
    let mut msg = format!("Updated {} → {}.", prev, cur);
    if !notes.is_empty() {
        msg.push_str(&format!("\nCompleted: {}.", notes.join(", ")));
    }
    if !warnings.is_empty() {
        msg.push_str(&format!("\nWarnings: {}.", warnings.join(", ")));
    }
    Ok(msg)
}

pub fn check_latest_github_release(current_version: &str) -> Option<(String, String)> {
    let ps = "try { $r = Invoke-RestMethod -Uri 'https://api.github.com/repos/aayushhdhande/Unified-Control-System/releases/latest' -Headers @{'User-Agent'='UCS-Desktop'} -TimeoutSec 6; if ($r.tag_name) { Write-Output ($r.tag_name + '|' + $r.html_url) } } catch {}";
    let out = Command::new("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let line = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let (tag, url) = line.split_once('|')?;
    let clean_latest = tag.trim().trim_start_matches(['v', 'V']);
    let clean_cur = current_version.trim().trim_start_matches(['v', 'V']);
    if is_semver_newer(clean_latest, clean_cur) {
        Some((tag.trim().to_string(), url.trim().to_string()))
    } else {
        None
    }
}

fn is_semver_newer(candidate: &str, current: &str) -> bool {
    let parse = |s: &str| -> (u32, u32, u32) {
        let mut parts = s.split('.').map(|p| p.parse::<u32>().unwrap_or(0));
        (
            parts.next().unwrap_or(0),
            parts.next().unwrap_or(0),
            parts.next().unwrap_or(0),
        )
    };
    parse(candidate) > parse(current)
}

pub fn copy_to_clipboard(text: &str) {
    if let Ok(mut child) = Command::new("clip.exe")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
    {
        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(text.as_bytes());
        }
        let _ = child.wait();
    }
}

pub fn app_local_data_dir() -> PathBuf {
    let base = env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| env::temp_dir());
    let dir = base.join("UnifiedControlSystem");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn webview2_user_data_dir() -> PathBuf {
    let dir = app_local_data_dir().join("WebView2");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn reg_key_has_nonempty_pv(root: HKEY, subkey: &str) -> bool {
    let key_w = to_wide(subkey);
    let val_w = to_wide("pv");
    let mut hkey: HKEY = ptr::null_mut();
    unsafe {
        if RegOpenKeyExW(root, key_w.as_ptr(), 0, KEY_READ, &mut hkey) != 0 {
            return false;
        }
        let mut buf = [0u16; 64];
        let mut size = (buf.len() * 2) as u32;
        let mut kind = 0u32;
        let ok = RegQueryValueExW(
            hkey,
            val_w.as_ptr(),
            ptr::null_mut(),
            &mut kind,
            buf.as_mut_ptr() as *mut u8,
            &mut size,
        ) == 0;
        RegCloseKey(hkey);
        if !ok || size <= 2 {
            return false;
        }
        let slice_len = ((size as usize) / 2).saturating_sub(1);
        let ver = String::from_utf16_lossy(&buf[..slice_len]);
        !ver.trim().is_empty() && ver.trim() != "0.0.0.0"
    }
}

pub fn is_webview2_installed() -> bool {
    reg_key_has_nonempty_pv(HKEY_LOCAL_MACHINE, WEBVIEW2_SUBKEY_WOW)
        || reg_key_has_nonempty_pv(HKEY_LOCAL_MACHINE, WEBVIEW2_SUBKEY_NATIVE)
        || reg_key_has_nonempty_pv(HKEY_CURRENT_USER, WEBVIEW2_SUBKEY_USER)
}

pub fn try_install_webview2() -> bool {
    let ps = concat!(
        "$u='https://go.microsoft.com/fwlink/p/?LinkId=2124703';",
        "$p=Join-Path $env:TEMP 'MicrosoftEdgeWebview2Setup.exe';",
        "Invoke-WebRequest -Uri $u -OutFile $p -UseBasicParsing;",
        "Start-Process -FilePath $p -ArgumentList '/silent','/install' -Wait"
    );
    Command::new("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps])
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
        && is_webview2_installed()
}

pub fn is_autostart_enabled() -> bool {
    let key_w = to_wide(RUN_SUBKEY);
    let val_w = to_wide(RUN_VALUE_NAME);
    let mut hkey: HKEY = ptr::null_mut();
    unsafe {
        if RegOpenKeyExW(HKEY_CURRENT_USER, key_w.as_ptr(), 0, KEY_READ, &mut hkey) != 0 {
            return false;
        }
        let mut size = 0u32;
        let ok = RegQueryValueExW(
            hkey,
            val_w.as_ptr(),
            ptr::null_mut(),
            ptr::null_mut(),
            ptr::null_mut(),
            &mut size,
        ) == 0;
        RegCloseKey(hkey);
        ok && size > 2
    }
}

pub fn set_autostart(enabled: bool) -> bool {
    let key_w = to_wide(RUN_SUBKEY);
    let val_w = to_wide(RUN_VALUE_NAME);
    let mut hkey: HKEY = ptr::null_mut();
    unsafe {
        if RegOpenKeyExW(HKEY_CURRENT_USER, key_w.as_ptr(), 0, KEY_WRITE, &mut hkey) != 0 {
            return false;
        }
        let ok = if enabled {
            let exe = match env::current_exe() {
                Ok(p) => p,
                Err(_) => {
                    RegCloseKey(hkey);
                    return false;
                }
            };
            let cmd = format!("\"{}\" --tray", exe.to_string_lossy());
            let data = to_wide(&cmd);
            RegSetValueExW(
                hkey,
                val_w.as_ptr(),
                0,
                REG_SZ,
                data.as_ptr() as *const u8,
                (data.len() * 2) as u32,
            ) == 0
        } else {
            let rc = RegDeleteValueW(hkey, val_w.as_ptr());
            rc == 0 || rc == 2 // ERROR_FILE_NOT_FOUND
        };
        RegCloseKey(hkey);

        if enabled && ok {
            remove_legacy_startup_shortcut();
        }
        ok
    }
}

/// Remove the old start-silent.vbs shortcut so Windows doesn't spawn two copies on login.
pub fn remove_legacy_startup_shortcut() {
    if let Some(appdata) = env::var_os("APPDATA") {
        let lnk = PathBuf::from(appdata)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("Startup")
            .join("Unified Control System.lnk");
        if lnk.exists() {
            let _ = fs::remove_file(lnk);
        }
    }
}

pub fn ensure_default_autostart() -> bool {
    let prefs_path = app_local_data_dir().join("prefs.json");
    let initialized = fs::read_to_string(&prefs_path)
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.get("autostartInitialized").and_then(|b| b.as_bool()))
        .unwrap_or(false);

    if !initialized {
        let ok = set_autostart(true);
        let obj = serde_json::json!({
            "autostartInitialized": true,
            "autostart": ok
        });
        let _ = fs::write(prefs_path, obj.to_string());
        return ok;
    }

    // Keep Run key path synced if user moved the folder while autostart is enabled
    if is_autostart_enabled() {
        let _ = set_autostart(true);
        return true;
    }
    false
}
