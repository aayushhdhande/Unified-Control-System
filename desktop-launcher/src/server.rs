use std::env;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream, UdpSocket};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use crate::win_util::CREATE_NO_WINDOW;

pub const DEFAULT_PORT: u16 = 3847;

pub fn read_config_port_and_tls(base_dir: &Path) -> (u16, bool) {
    let cfg_path = base_dir.join("data").join("config.json");
    let Ok(raw) = fs::read_to_string(cfg_path) else {
        return (DEFAULT_PORT, false);
    };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return (DEFAULT_PORT, false);
    };
    let port = json
        .get("port")
        .and_then(|v| v.as_u64())
        .filter(|&p| p >= 1 && p <= 65535)
        .map(|p| p as u16)
        .unwrap_or(DEFAULT_PORT);
    let cert = json.get("tlsCertPath").and_then(|v| v.as_str()).unwrap_or("").trim();
    let key = json.get("tlsKeyPath").and_then(|v| v.as_str()).unwrap_or("").trim();
    let use_tls = !cert.is_empty() && !key.is_empty() && Path::new(cert).exists() && Path::new(key).exists();
    (port, use_tls)
}

pub fn local_url(port: u16, use_tls: bool) -> String {
    let scheme = if use_tls { "https" } else { "http" };
    format!("{}://127.0.0.1:{}", scheme, port)
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ServerState {
    Stopped,
    Bootstrapping(String),
    Starting,
    Running,
    Error(String),
}

pub fn detect_base_dir() -> PathBuf {
    env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf))
        .unwrap_or_else(|| env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
}

pub fn find_node_exe() -> Option<PathBuf> {
    let default = PathBuf::from(r"C:\Program Files\nodejs\node.exe");
    if default.exists() {
        return Some(default);
    }
    let alt = PathBuf::from(r"C:\Program Files (x86)\nodejs\node.exe");
    if alt.exists() {
        return Some(alt);
    }
    if let Some(local) = env::var_os("LOCALAPPDATA") {
        let p = PathBuf::from(local).join("Programs").join("nodejs").join("node.exe");
        if p.exists() {
            return Some(p);
        }
    }
    if let Ok(path_var) = env::var("PATH") {
        for dir in path_var.split(';') {
            let trimmed = dir.trim().trim_matches('"');
            if trimmed.is_empty() {
                continue;
            }
            let cand = Path::new(trimmed).join("node.exe");
            if cand.exists() {
                return Some(cand);
            }
        }
    }
    None
}

pub fn is_server_up(port: u16) -> bool {
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    let mut stream = match TcpStream::connect_timeout(&addr, Duration::from_millis(350)) {
        Ok(s) => s,
        Err(_) => return false,
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));
    let req = format!(
        "GET /api/ping HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
        port
    );
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut buf = [0u8; 512];
    let n = stream.read(&mut buf).unwrap_or(0);
    if n == 0 {
        return false;
    }
    let resp = String::from_utf8_lossy(&buf[..n]);
    resp.starts_with("HTTP/1.1 200") || resp.starts_with("HTTP/1.0 200")
}

pub fn get_lan_url(port: u16) -> String {
    // Prefer the server's own /api/endpoints when live (skips virtual WSL/VPN adapters).
    if let Some(url) = fetch_primary_lan_from_server(port) {
        return url;
    }
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(local) = sock.local_addr() {
                let ip = local.ip().to_string();
                if !ip.starts_with("127.") && !ip.starts_with("0.") {
                    return format!("http://{}:{}", ip, port);
                }
            }
        }
    }
    format!("http://127.0.0.1:{}", port)
}

fn fetch_primary_lan_from_server(port: u16) -> Option<String> {
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(300)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(400)));
    let req = format!(
        "GET /api/endpoints HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
        port
    );
    stream.write_all(req.as_bytes()).ok()?;
    let mut resp = String::new();
    let _ = stream.read_to_string(&mut resp);
    let (_, body) = resp.split_once("\r\n\r\n")?;
    let json: serde_json::Value = serde_json::from_str(body).ok()?;
    let endpoints = json.get("endpoints")?.as_array()?;
    for ep in endpoints {
        let transport = ep.get("transport").and_then(|v| v.as_str()).unwrap_or("");
        if transport == "wifi" || transport == "bluetooth" || transport == "hotspot" || transport == "usb" || transport == "ethernet" {
            if let Some(u) = ep.get("url").and_then(|v| v.as_str()) {
                return Some(u.to_string());
            }
        }
    }
    endpoints
        .first()
        .and_then(|e| e.get("url"))
        .and_then(|v| v.as_str())
        .map(String::from)
}

pub fn install_node_via_winget() -> bool {
    Command::new("cmd.exe")
        .args([
            "/c",
            "echo Installing Node.js LTS via winget... && winget install --id OpenJS.NodeJS.LTS --exact --accept-source-agreements --accept-package-agreements",
        ])
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub fn needs_bootstrap(base_dir: &Path) -> (bool, bool, bool) {
    let needs_install = !base_dir.join("node_modules").exists();
    let needs_native = !base_dir.join("server").join("native").join("WinControl.exe").exists()
        || !base_dir.join("server").join("native").join("MediaBridge.exe").exists();
    let needs_web = !base_dir.join("dist").join("index.html").exists();
    (needs_install, needs_native, needs_web)
}

pub fn run_bootstrap(
    base_dir: &Path,
    node_exe: &Path,
    needs_install: bool,
    needs_native: bool,
    needs_web: bool,
) -> Result<(), String> {
    let data_dir = base_dir.join("data");
    let _ = fs::create_dir_all(&data_dir);
    let log_path = data_dir.join("server.log");
    let node_dir = node_exe
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();

    let mut steps = Vec::new();
    if needs_install {
        steps.push("echo [Setup] Installing npm packages... && call npm install");
    }
    if needs_native {
        steps.push("echo [Setup] Building native Windows helpers... && call npm run build:native");
    }
    if needs_web {
        steps.push("echo [Setup] Building web interface... && call npm run build:web");
    }
    if steps.is_empty() {
        return Ok(());
    }

    let script = format!("set \"PATH={};%PATH%\" && {}", node_dir, steps.join(" && "));
    let log_file = File::create(&log_path).map_err(|e| format!("Failed to open log file: {}", e))?;
    let log_err = log_file.try_clone().map_err(|e| e.to_string())?;

    let status = Command::new("cmd.exe")
        .args(["/c", &script])
        .current_dir(base_dir)
        .stdout(Stdio::from(log_file))
        .stderr(Stdio::from(log_err))
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("First-time setup failed to launch: {}", e))?;

    if !status.success() {
        return Err(format!(
            "First-time setup exited with code {:?}. Check the log below.",
            status.code()
        ));
    }
    Ok(())
}

pub fn spawn_server(base_dir: &Path, node_exe: &Path) -> Result<Child, String> {
    let script = base_dir.join("server").join("index.js");
    if !script.exists() {
        return Err(format!("Missing server script at {}", script.display()));
    }
    let data_dir = base_dir.join("data");
    let _ = fs::create_dir_all(&data_dir);
    let log_path = data_dir.join("server.log");
    let stdout_file = File::create(&log_path).map_err(|e| format!("Log open failed: {}", e))?;
    let stderr_file = stdout_file.try_clone().map_err(|e| e.to_string())?;

    Command::new(node_exe)
        .arg(r"server\index.js")
        .current_dir(base_dir)
        .stdout(Stdio::from(stdout_file))
        .stderr(Stdio::from(stderr_file))
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Failed to start Node.js server: {}", e))
}

pub fn kill_server_process(owned_child: &mut Option<Child>, port: u16) {
    if let Some(mut child) = owned_child.take() {
        let pid = child.id();
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .status();
        let _ = child.kill();
        let _ = child.wait();
    }

    // If an external node.exe server is still holding the port (e.g. started before this exe), stop it safely.
    if is_server_up(port) {
        if let Some(pid) = find_listening_node_pid(port) {
            let _ = Command::new("taskkill")
                .args(["/PID", &pid.to_string(), "/T", "/F"])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW)
                .status();
        }
    }
}

fn find_listening_node_pid(port: u16) -> Option<u32> {
    let out = Command::new("netstat")
        .args(["-ano", "-p", "TCP"])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let needle = format!(":{}", port);
    for line in text.lines() {
        if !line.contains("LISTENING") || !line.contains(&needle) {
            continue;
        }
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() < 5 {
            continue;
        }
        if !cols[1].ends_with(&needle) {
            continue;
        }
        let pid: u32 = match cols[4].parse() {
            Ok(p) => p,
            Err(_) => continue,
        };
        if pid == 0 {
            continue;
        }
        // Confirm process is node.exe before killing
        if let Ok(chk) = Command::new("tasklist")
            .args(["/FI", &format!("PID eq {}", pid), "/FO", "CSV", "/NH"])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            let info = String::from_utf8_lossy(&chk.stdout).to_lowercase();
            if info.contains("node.exe") {
                return Some(pid);
            }
        }
    }
    None
}

pub fn read_log_tail(base_dir: &Path, max_lines: usize) -> String {
    let log_path = base_dir.join("data").join("server.log");
    let raw = match fs::read_to_string(log_path) {
        Ok(s) => s,
        Err(_) => return String::new(),
    };
    let lines: Vec<&str> = raw.lines().collect();
    let start = lines.len().saturating_sub(max_lines);
    lines[start..].join("\n")
}
