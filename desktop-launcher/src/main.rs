#![windows_subsystem = "windows"]

mod server;
mod ui;
mod win_util;

use std::env;
use std::path::PathBuf;
use std::process::Child;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use tao::dpi::LogicalSize;
use tao::event::{Event, StartCause, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
use tao::platform::windows::IconExtWindows;
use tao::window::{Icon as WindowIcon, Window, WindowBuilder};
use tray_icon::menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{Icon as TrayIconImg, MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use wry::{WebContext, WebView, WebViewBuilder};

use server::ServerState;

const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone)]
enum UserEvent {
    OpenWindow,
    HideToTray,
    StartServer,
    StopServer,
    RestartServer,
    ToggleAutostart,
    SetupFirewall,
    CopyLan,
    OpenBrowser,
    CheckUpdates,
    UpdateUiSync,
    UpdateAvailable(String, String),
    QuitApp,
    ServerStatusChanged(ServerState),
    Tick,
}

struct SharedState {
    base_dir: PathBuf,
    node_exe: Option<PathBuf>,
    child: Option<Child>,
    status: ServerState,
    port: u16,
    use_tls: bool,
    autostart: bool,
    lan_url: String,
    update_tag: Option<String>,
    update_url: Option<String>,
    manual_stop: bool,
}

struct ActiveUi {
    window: Window,
    webview: WebView,
    showing_app: bool,
}

fn load_tray_icon() -> TrayIconImg {
    if let Ok(icon) = TrayIconImg::from_resource(1, Some((32, 32))) {
        return icon;
    }
    let mut rgba = Vec::with_capacity(16 * 16 * 4);
    for y in 0..16i32 {
        for x in 0..16i32 {
            let dx = (x as f32) - 7.5;
            let dy = (y as f32) - 7.5;
            let d = (dx * dx + dy * dy).sqrt();
            if d < 3.0 {
                rgba.extend_from_slice(&[245, 245, 247, 255]);
            } else if d < 6.8 {
                rgba.extend_from_slice(&[28, 28, 32, 255]);
            } else {
                rgba.extend_from_slice(&[0, 0, 0, 0]);
            }
        }
    }
    TrayIconImg::from_rgba(rgba, 16, 16).expect("fallback tray icon")
}

fn load_window_icon() -> Option<WindowIcon> {
    WindowIcon::from_resource(1, Some(tao::dpi::PhysicalSize::new(64, 64))).ok()
}

fn handle_ipc_message(body: &str, proxy: &EventLoopProxy<UserEvent>) {
    let cmd = serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|v| v.get("cmd").and_then(|c| c.as_str()).map(String::from));
    match cmd.as_deref() {
        Some("start_server") => { let _ = proxy.send_event(UserEvent::StartServer); }
        Some("stop_server") => { let _ = proxy.send_event(UserEvent::StopServer); }
        Some("restart_server") => { let _ = proxy.send_event(UserEvent::RestartServer); }
        Some("toggle_autostart") => { let _ = proxy.send_event(UserEvent::ToggleAutostart); }
        Some("setup_firewall") => { let _ = proxy.send_event(UserEvent::SetupFirewall); }
        Some("copy_lan") => { let _ = proxy.send_event(UserEvent::CopyLan); }
        Some("open_browser") => { let _ = proxy.send_event(UserEvent::OpenBrowser); }
        Some("check_updates") | Some("open_update") => { let _ = proxy.send_event(UserEvent::CheckUpdates); }
        Some("hide_to_tray") => { let _ = proxy.send_event(UserEvent::HideToTray); }
        Some("quit_app") => { let _ = proxy.send_event(UserEvent::QuitApp); }
        _ => {}
    }
}

fn start_server_async(shared: Arc<Mutex<SharedState>>, proxy: EventLoopProxy<UserEvent>) {
    thread::spawn(move || {
        let (base_dir, port, use_tls) = {
            let mut s = shared.lock().unwrap();
            if matches!(s.status, ServerState::Starting | ServerState::Bootstrapping(_)) {
                return;
            }
            let (cfg_port, cfg_tls) = server::read_config_port_and_tls(&s.base_dir);
            s.port = cfg_port;
            s.use_tls = cfg_tls;
            s.manual_stop = false;
            s.status = ServerState::Starting;
            (s.base_dir.clone(), s.port, s.use_tls)
        };
        let _ = proxy.send_event(UserEvent::ServerStatusChanged(ServerState::Starting));

        if server::is_server_up(port) {
            let mut lan = server::get_lan_url(port);
            if use_tls && lan.starts_with("http://") {
                lan = lan.replacen("http://", "https://", 1);
            }
            {
                let mut s = shared.lock().unwrap();
                s.lan_url = lan;
                s.status = ServerState::Running;
            }
            let _ = proxy.send_event(UserEvent::ServerStatusChanged(ServerState::Running));
            return;
        }

        let mut node_exe = server::find_node_exe();
        if node_exe.is_none() {
            let _ = proxy.send_event(UserEvent::ServerStatusChanged(ServerState::Bootstrapping(
                "Node.js LTS is required. Please accept the install prompt to download Node.js automatically.".into(),
            )));
            let yes = win_util::ask_yes_no(
                "Node.js Required",
                "Node.js (v18+ LTS) is required to run Unified Control System.\n\nClick Yes to install Node.js LTS automatically with Windows winget.\nClick No to cancel.",
                false,
            );
            if !yes {
                let err = ServerState::Error("Node.js installation canceled.".into());
                shared.lock().unwrap().status = err.clone();
                let _ = proxy.send_event(UserEvent::ServerStatusChanged(err));
                return;
            }
            let _ = proxy.send_event(UserEvent::ServerStatusChanged(ServerState::Bootstrapping(
                "Installing Node.js LTS via winget…".into(),
            )));
            let _ = server::install_node_via_winget();
            node_exe = server::find_node_exe();
            if node_exe.is_none() {
                if win_util::ask_yes_no(
                    "Node.js Setup",
                    "Automatic install did not finish or Node.js is not on PATH yet.\n\nOpen https://nodejs.org/ to download Node.js LTS manually?",
                    true,
                ) {
                    win_util::open_external("https://nodejs.org/");
                }
                let err = ServerState::Error("Node.js LTS was not found. Install it and click Start Server.".into());
                shared.lock().unwrap().status = err.clone();
                let _ = proxy.send_event(UserEvent::ServerStatusChanged(err));
                return;
            }
        }
        let node_exe = node_exe.unwrap();
        shared.lock().unwrap().node_exe = Some(node_exe.clone());

        let (needs_install, needs_native, needs_web) = server::needs_bootstrap(&base_dir);
        if needs_install || needs_native || needs_web {
            let msg = if needs_install {
                "First-time setup: downloading npm packages and preparing helpers… (this takes ~30–60s once)".to_string()
            } else {
                "First-time setup: compiling interface and Windows helpers…".to_string()
            };
            shared.lock().unwrap().status = ServerState::Bootstrapping(msg.clone());
            let _ = proxy.send_event(UserEvent::ServerStatusChanged(ServerState::Bootstrapping(msg)));
            if let Err(err_msg) = server::run_bootstrap(&base_dir, &node_exe, needs_install, needs_native, needs_web) {
                let err = ServerState::Error(err_msg);
                shared.lock().unwrap().status = err.clone();
                let _ = proxy.send_event(UserEvent::ServerStatusChanged(err));
                return;
            }
        }

        let _ = proxy.send_event(UserEvent::ServerStatusChanged(ServerState::Starting));
        match server::spawn_server(&base_dir, &node_exe) {
            Ok(child) => {
                shared.lock().unwrap().child = Some(child);
                let deadline = Instant::now() + Duration::from_secs(18);
                while Instant::now() < deadline {
                    if server::is_server_up(port) {
                        let mut lan = server::get_lan_url(port);
                        if use_tls && lan.starts_with("http://") {
                            lan = lan.replacen("http://", "https://", 1);
                        }
                        {
                            let mut s = shared.lock().unwrap();
                            s.lan_url = lan;
                            s.status = ServerState::Running;
                        }
                        let _ = proxy.send_event(UserEvent::ServerStatusChanged(ServerState::Running));
                        return;
                    }
                    thread::sleep(Duration::from_millis(220));
                }
                let err = ServerState::Error(format!(
                    "Server did not respond on port {}. Check the log below.",
                    port
                ));
                shared.lock().unwrap().status = err.clone();
                let _ = proxy.send_event(UserEvent::ServerStatusChanged(err));
            }
            Err(e) => {
                let err = ServerState::Error(e);
                shared.lock().unwrap().status = err.clone();
                let _ = proxy.send_event(UserEvent::ServerStatusChanged(err));
            }
        }
    });
}

fn build_active_ui(
    event_loop: &tao::event_loop::EventLoopWindowTarget<UserEvent>,
    web_ctx: &mut WebContext,
    shared: &Arc<Mutex<SharedState>>,
    proxy: &EventLoopProxy<UserEvent>,
) -> Result<ActiveUi, String> {
    let mut wb = WindowBuilder::new()
        .with_title(win_util::WINDOW_TITLE)
        .with_inner_size(LogicalSize::new(1080.0, 760.0))
        .with_min_inner_size(LogicalSize::new(420.0, 560.0))
        .with_focused(true);
    if let Some(icon) = load_window_icon() {
        wb = wb.with_window_icon(Some(icon));
    }
    let window = wb.build(event_loop).map_err(|e| e.to_string())?;

    let (status, port, use_tls, lan_url, autostart, base_dir, update_tag) = {
        let s = shared.lock().unwrap();
        (
            s.status.clone(),
            s.port,
            s.use_tls,
            s.lan_url.clone(),
            s.autostart,
            s.base_dir.clone(),
            s.update_tag.clone(),
        )
    };
    let show_app = status == ServerState::Running;
    let ipc_proxy = proxy.clone();
    let init_script = ui::desktop_bar_init_script(&lan_url, autostart);
    let url = server::local_url(port, use_tls);

    let mut builder = WebViewBuilder::new_with_web_context(web_ctx)
        .with_initialization_script(&init_script)
        .with_ipc_handler(move |req| {
            handle_ipc_message(req.body(), &ipc_proxy);
        })
        .with_background_color((11, 17, 32, 255));

    if show_app {
        builder = builder.with_url(&url);
    } else {
        let log_tail = server::read_log_tail(&base_dir, 24);
        builder = builder.with_html(ui::status_html(&status, &lan_url, autostart, &log_tail));
    }

    let webview = builder.build(&window).map_err(|e| e.to_string())?;
    if show_app {
        if let Some(tag) = update_tag {
            let tag_json = serde_json::to_string(&tag).unwrap_or_else(|_| "\"\"".to_string());
            let _ = webview.evaluate_script(&format!(
                "setTimeout(()=>{{window.__UCS_SET_UPDATE__&&window.__UCS_SET_UPDATE__({});}},1200);",
                tag_json
            ));
        }
    }

    Ok(ActiveUi {
        window,
        webview,
        showing_app: show_app,
    })
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let start_in_tray = args.iter().any(|a| a.eq_ignore_ascii_case("--tray"));
    let data_dir = win_util::app_local_data_dir();

    let _guard = win_util::SingleInstanceGuard::acquire();
    if _guard.already_running {
        if !start_in_tray {
            win_util::signal_show_via_file(&data_dir);
            win_util::signal_existing_instance();
        }
        return;
    }

    let base_dir = server::detect_base_dir();
    if !base_dir.join("server").join("index.js").exists() {
        win_util::show_error(
            "Unified Control System",
            "Could not find server\\index.js next to UnifiedControlSystem.exe.\n\nKeep UnifiedControlSystem.exe inside the extracted Unified Control System folder.",
        );
        return;
    }

    let (initial_port, initial_tls) = server::read_config_port_and_tls(&base_dir);
    let autostart = win_util::ensure_default_autostart();

    let mut has_webview2 = win_util::is_webview2_installed();
    if !has_webview2 && !start_in_tray {
        if win_util::ask_yes_no(
            "WebView2 Runtime Needed",
            "Microsoft Edge WebView2 Runtime is needed to display the built-in Control Center window.\n\nClick Yes to download and install it now, or No to open the Control Center in your default web browser instead.",
            false,
        ) {
            has_webview2 = win_util::try_install_webview2();
        }
    }

    let initial_status = if server::is_server_up(initial_port) {
        ServerState::Running
    } else {
        ServerState::Stopped
    };
    let mut initial_lan = server::get_lan_url(initial_port);
    if initial_tls && initial_lan.starts_with("http://") {
        initial_lan = initial_lan.replacen("http://", "https://", 1);
    }

    let shared = Arc::new(Mutex::new(SharedState {
        base_dir: base_dir.clone(),
        node_exe: server::find_node_exe(),
        child: None,
        status: initial_status.clone(),
        port: initial_port,
        use_tls: initial_tls,
        autostart,
        lan_url: initial_lan.clone(),
        update_tag: None,
        update_url: None,
        manual_stop: false,
    }));

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    // Non-blocking GitHub repo update check on startup
    let upd_proxy = proxy.clone();
    let upd_base = base_dir.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(4));
        if let Ok(status) = win_util::check_repo_updates(&upd_base, APP_VERSION) {
            if status.updates_available {
                let label = if status.mode == "git" {
                    format!("Update ({})", status.behind_count)
                } else {
                    status.summary.clone()
                };
                let _ = upd_proxy.send_event(UserEvent::UpdateAvailable(label, status.repo_url));
            }
        }
    });

    // Build System Tray icon & menu
    let menu = Menu::new();
    let item_open = MenuItem::new("Open Control Center", true, None);
    let item_status = MenuItem::new(
        if initial_status == ServerState::Running {
            "Status: Running"
        } else {
            "Status: Starting…"
        },
        false,
        None,
    );
    let item_start = MenuItem::new("Start Server", initial_status != ServerState::Running, None);
    let item_stop = MenuItem::new("Stop Server", initial_status == ServerState::Running, None);
    let item_restart = MenuItem::new("Restart Server", true, None);
    let item_copy = MenuItem::new(format!("Copy Phone URL ({})", initial_lan), true, None);
    let item_firewall = MenuItem::new("Configure Windows Firewall…", true, None);
    let item_browser = MenuItem::new("Open in Browser", true, None);
    let item_update = MenuItem::new("Check for Updates…", true, None);
    let item_autostart = CheckMenuItem::new("Start on Windows Login", true, autostart, None);
    let item_quit = MenuItem::new("Quit App (Keep Server On)", true, None);

    let _ = menu.append(&item_open);
    let _ = menu.append(&item_status);
    let _ = menu.append(&PredefinedMenuItem::separator());
    let _ = menu.append(&item_start);
    let _ = menu.append(&item_stop);
    let _ = menu.append(&item_restart);
    let _ = menu.append(&PredefinedMenuItem::separator());
    let _ = menu.append(&item_copy);
    let _ = menu.append(&item_firewall);
    let _ = menu.append(&item_browser);
    let _ = menu.append(&item_update);
    let _ = menu.append(&item_autostart);
    let _ = menu.append(&PredefinedMenuItem::separator());
    let _ = menu.append(&item_quit);

    let id_open = item_open.id().clone();
    let id_start = item_start.id().clone();
    let id_stop = item_stop.id().clone();
    let id_restart = item_restart.id().clone();
    let id_copy = item_copy.id().clone();
    let id_firewall = item_firewall.id().clone();
    let id_browser = item_browser.id().clone();
    let id_update = item_update.id().clone();
    let id_autostart = item_autostart.id().clone();
    let id_quit = item_quit.id().clone();

    let tray_proxy = proxy.clone();
    MenuEvent::set_event_handler(Some(Arc::new(move |ev: MenuEvent| {
        if ev.id == id_open {
            let _ = tray_proxy.send_event(UserEvent::OpenWindow);
        } else if ev.id == id_start {
            let _ = tray_proxy.send_event(UserEvent::StartServer);
        } else if ev.id == id_stop {
            let _ = tray_proxy.send_event(UserEvent::StopServer);
        } else if ev.id == id_restart {
            let _ = tray_proxy.send_event(UserEvent::RestartServer);
        } else if ev.id == id_copy {
            let _ = tray_proxy.send_event(UserEvent::CopyLan);
        } else if ev.id == id_firewall {
            let _ = tray_proxy.send_event(UserEvent::SetupFirewall);
        } else if ev.id == id_browser {
            let _ = tray_proxy.send_event(UserEvent::OpenBrowser);
        } else if ev.id == id_update {
            let _ = tray_proxy.send_event(UserEvent::CheckUpdates);
        } else if ev.id == id_autostart {
            let _ = tray_proxy.send_event(UserEvent::ToggleAutostart);
        } else if ev.id == id_quit {
            let _ = tray_proxy.send_event(UserEvent::QuitApp);
        }
    })));

    let click_proxy = proxy.clone();
    TrayIconEvent::set_event_handler(Some(move |ev: TrayIconEvent| {
        if let TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        }
        | TrayIconEvent::DoubleClick {
            button: MouseButton::Left,
            ..
        } = ev
        {
            let _ = click_proxy.send_event(UserEvent::OpenWindow);
        }
    }));

    let tray: TrayIcon = TrayIconBuilder::new()
        .with_menu(Box::new(menu))
        .with_tooltip("Unified Control System")
        .with_icon(load_tray_icon())
        .build()
        .expect("Failed to create system tray icon");

    let mon_shared = shared.clone();
    let mon_proxy = proxy.clone();
    let mon_data_dir = data_dir.clone();
    thread::spawn(move || {
        let mut last_tick = Instant::now();
        loop {
            thread::sleep(Duration::from_millis(350));
            if win_util::consume_show_flag(&mon_data_dir) {
                let _ = mon_proxy.send_event(UserEvent::OpenWindow);
            }
            if last_tick.elapsed() >= Duration::from_secs(3) {
                last_tick = Instant::now();
                let port = mon_shared.lock().unwrap().port;
                let up = server::is_server_up(port);
                let change = {
                    let mut s = mon_shared.lock().unwrap();
                    match (&s.status, up) {
                        (ServerState::Running, false) => {
                            s.status = ServerState::Stopped;
                            if let Some(mut c) = s.child.take() {
                                let _ = c.try_wait();
                            }
                            Some(ServerState::Stopped)
                        }
                        (ServerState::Stopped, true) => {
                            let mut lan = server::get_lan_url(s.port);
                            if s.use_tls && lan.starts_with("http://") {
                                lan = lan.replacen("http://", "https://", 1);
                            }
                            s.lan_url = lan;
                            s.status = ServerState::Running;
                            Some(ServerState::Running)
                        }
                        _ => None,
                    }
                };
                if let Some(next) = change {
                    let _ = mon_proxy.send_event(UserEvent::ServerStatusChanged(next));
                } else {
                    let _ = mon_proxy.send_event(UserEvent::Tick);
                }
            }
        }
    });

    if initial_status != ServerState::Running {
        start_server_async(shared.clone(), proxy.clone());
    }

    let mut web_ctx = WebContext::new(Some(win_util::webview2_user_data_dir()));
    let mut active_ui: Option<ActiveUi> = None;

    let sync_tray = move |status: &ServerState, lan: &str, autostart: bool, update_tag: &Option<String>| {
        let (label, tip, can_start, can_stop) = match status {
            ServerState::Running => ("Status: Running", format!("Unified Control System — Running ({})", lan), false, true),
            ServerState::Starting => ("Status: Starting…", "Unified Control System — Starting…".to_string(), false, true),
            ServerState::Bootstrapping(_) => ("Status: Setting up…", "Unified Control System — First-time setup…".to_string(), false, false),
            ServerState::Stopped => ("Status: Stopped", "Unified Control System — Stopped".to_string(), true, false),
            ServerState::Error(_) => ("Status: Error", "Unified Control System — Error".to_string(), true, false),
        };
        item_status.set_text(label);
        item_start.set_enabled(can_start);
        item_stop.set_enabled(can_stop);
        item_copy.set_text(format!("Copy Phone URL ({})", lan));
        item_autostart.set_checked(autostart);
        if let Some(tag) = update_tag {
            item_update.set_text(format!("{} — Pull…", tag));
            item_update.set_enabled(true);
        } else {
            item_update.set_text("Check for Updates…");
            item_update.set_enabled(true);
        }
        let _ = tray.set_tooltip(Some(tip));
    };

    let sync_webview = |ui_opt: &mut Option<ActiveUi>,
                        status: &ServerState,
                        port: u16,
                        use_tls: bool,
                        lan: &str,
                        autostart: bool,
                        update_tag: &Option<String>,
                        base_dir: &PathBuf| {
        let Some(ui) = ui_opt.as_mut() else { return };
        match status {
            ServerState::Running => {
                if !ui.showing_app {
                    let url = server::local_url(port, use_tls);
                    let _ = ui.webview.load_url(&url);
                    ui.showing_app = true;
                } else {
                    let lan_json = serde_json::to_string(lan).unwrap_or_else(|_| "\"\"".to_string());
                    let upd_call = match update_tag {
                        Some(tag) => format!(
                            "window.__UCS_SET_UPDATE__&&window.__UCS_SET_UPDATE__({});",
                            serde_json::to_string(tag).unwrap_or_else(|_| "\"\"".to_string())
                        ),
                        None => "window.__UCS_SET_UPDATE__&&window.__UCS_SET_UPDATE__('');".to_string(),
                    };
                    let _ = ui.webview.evaluate_script(&format!(
                        "window.__UCS_SET_AUTOSTART__&&window.__UCS_SET_AUTOSTART__({});window.__UCS_SET_LAN_URL__&&window.__UCS_SET_LAN_URL__({});{}",
                        if autostart { "true" } else { "false" },
                        lan_json,
                        upd_call
                    ));
                }
            }
            _ => {
                let tail = server::read_log_tail(base_dir, 24);
                let _ = ui.webview.load_html(&ui::status_html(status, lan, autostart, &tail));
                ui.showing_app = false;
            }
        }
    };

    sync_tray(&initial_status, &initial_lan, autostart, &None);

    event_loop.run(move |event, target, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::NewEvents(StartCause::Init) => {
                if !start_in_tray {
                    if has_webview2 || win_util::is_webview2_installed() {
                        has_webview2 = true;
                        match build_active_ui(target, &mut web_ctx, &shared, &proxy) {
                            Ok(ui) => active_ui = Some(ui),
                            Err(e) => {
                                let (p, t) = {
                                    let s = shared.lock().unwrap();
                                    (s.port, s.use_tls)
                                };
                                win_util::show_info(
                                    "Unified Control System",
                                    &format!("Embedded window unavailable ({}). Opening in your browser instead.", e),
                                );
                                win_util::open_external(&server::local_url(p, t));
                            }
                        }
                    } else {
                        let (p, t) = {
                            let s = shared.lock().unwrap();
                            (s.port, s.use_tls)
                        };
                        win_util::open_external(&server::local_url(p, t));
                    }
                }
            }
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                active_ui = None;
            }
            Event::UserEvent(user_ev) => match user_ev {
                UserEvent::OpenWindow => {
                    if let Some(ui) = active_ui.as_ref() {
                        ui.window.set_visible(true);
                        ui.window.set_minimized(false);
                        ui.window.set_focus();
                    } else if has_webview2 || win_util::is_webview2_installed() {
                        has_webview2 = true;
                        match build_active_ui(target, &mut web_ctx, &shared, &proxy) {
                            Ok(ui) => active_ui = Some(ui),
                            Err(_) => {
                                let (p, t) = {
                                    let s = shared.lock().unwrap();
                                    (s.port, s.use_tls)
                                };
                                win_util::open_external(&server::local_url(p, t));
                            }
                        }
                    } else {
                        let (p, t) = {
                            let s = shared.lock().unwrap();
                            (s.port, s.use_tls)
                        };
                        win_util::open_external(&server::local_url(p, t));
                    }
                }
                UserEvent::HideToTray => {
                    active_ui = None;
                }
                UserEvent::StartServer => {
                    start_server_async(shared.clone(), proxy.clone());
                }
                UserEvent::StopServer => {
                    let (port, use_tls, lan, autostart, upd, base_dir) = {
                        let mut s = shared.lock().unwrap();
                        s.manual_stop = true;
                        let p = s.port;
                        server::kill_server_process(&mut s.child, p);
                        s.status = ServerState::Stopped;
                        (s.port, s.use_tls, s.lan_url.clone(), s.autostart, s.update_tag.clone(), s.base_dir.clone())
                    };
                    sync_tray(&ServerState::Stopped, &lan, autostart, &upd);
                    sync_webview(&mut active_ui, &ServerState::Stopped, port, use_tls, &lan, autostart, &upd, &base_dir);
                }
                UserEvent::RestartServer => {
                    let (port, use_tls, lan, autostart, upd, base_dir) = {
                        let mut s = shared.lock().unwrap();
                        let p = s.port;
                        server::kill_server_process(&mut s.child, p);
                        let (cfg_port, cfg_tls) = server::read_config_port_and_tls(&s.base_dir);
                        s.port = cfg_port;
                        s.use_tls = cfg_tls;
                        s.status = ServerState::Starting;
                        (s.port, s.use_tls, s.lan_url.clone(), s.autostart, s.update_tag.clone(), s.base_dir.clone())
                    };
                    sync_tray(&ServerState::Starting, &lan, autostart, &upd);
                    sync_webview(&mut active_ui, &ServerState::Starting, port, use_tls, &lan, autostart, &upd, &base_dir);
                    start_server_async(shared.clone(), proxy.clone());
                }
                UserEvent::ToggleAutostart => {
                    let (next, status, port, use_tls, lan, upd, base_dir) = {
                        let mut s = shared.lock().unwrap();
                        let desired = !s.autostart;
                        if win_util::set_autostart(desired) {
                            s.autostart = desired;
                        }
                        (s.autostart, s.status.clone(), s.port, s.use_tls, s.lan_url.clone(), s.update_tag.clone(), s.base_dir.clone())
                    };
                    sync_tray(&status, &lan, next, &upd);
                    sync_webview(&mut active_ui, &status, port, use_tls, &lan, next, &upd, &base_dir);
                }
                UserEvent::SetupFirewall => {
                    let port = shared.lock().unwrap().port;
                    if win_util::configure_windows_firewall(port) {
                        win_util::show_info(
                            "Windows Firewall",
                            &format!(
                                "Requested administrator permission to allow inbound TCP port {} on Private Wi-Fi and Mobile Hotspot (192.168.137.0/24).",
                                port
                            ),
                        );
                    } else {
                        win_util::show_error("Windows Firewall", "Could not launch the firewall helper (UAC prompt canceled).");
                    }
                }
                UserEvent::CopyLan => {
                    let lan = shared.lock().unwrap().lan_url.clone();
                    win_util::copy_to_clipboard(&lan);
                }
                UserEvent::OpenBrowser => {
                    let (p, t) = {
                        let s = shared.lock().unwrap();
                        (s.port, s.use_tls)
                    };
                    win_util::open_external(&server::local_url(p, t));
                }
                UserEvent::CheckUpdates => {
                    let chk_shared = shared.clone();
                    let chk_proxy = proxy.clone();
                    thread::spawn(move || {
                        let (base_dir, node_exe) = {
                            let s = chk_shared.lock().unwrap();
                            (s.base_dir.clone(), s.node_exe.clone())
                        };
                        match win_util::check_repo_updates(&base_dir, APP_VERSION) {
                            Err(err) => {
                                win_util::show_error("Check for Updates", &format!("Could not check GitHub for updates:\n\n{}", err));
                            }
                            Ok(status) => {
                                if !status.updates_available {
                                    {
                                        let mut s = chk_shared.lock().unwrap();
                                        s.update_tag = None;
                                        s.update_url = None;
                                    }
                                    let _ = chk_proxy.send_event(UserEvent::UpdateUiSync);
                                    win_util::show_info("Check for Updates", &status.summary);
                                    return;
                                }
                                let badge = if status.mode == "git" {
                                    format!("Update ({})", status.behind_count)
                                } else {
                                    "Update Available".to_string()
                                };
                                let _ = chk_proxy.send_event(UserEvent::UpdateAvailable(badge, status.repo_url.clone()));

                                let mut detail = format!("{}\n", status.summary);
                                if !status.commits.is_empty() {
                                    detail.push('\n');
                                    for c in &status.commits {
                                        detail.push_str(&format!("• {}\n", c));
                                    }
                                }

                                if status.mode != "git" {
                                    detail.push_str("\nOpen GitHub in your browser to download the update?");
                                    if win_util::ask_yes_no("Update Available", &detail, false) {
                                        win_util::open_external(&status.repo_url);
                                    }
                                    return;
                                }

                                if status.exe_changed {
                                    detail.push_str("\nNote: This update includes a new UnifiedControlSystem.exe, which cannot overwrite itself while running.\n\nOpen the GitHub repo in your browser instead?");
                                    if win_util::ask_yes_no("Update Available", &detail, true) {
                                        win_util::open_external(&status.repo_url);
                                    }
                                    return;
                                }

                                detail.push_str("\nPull and apply these updates now? (The server will pause and restart automatically.)");
                                if !win_util::ask_yes_no("Update Available", &detail, false) {
                                    return;
                                }

                                // Stop server first so WinControl.exe / MediaBridge.exe are unlocked
                                let was_running = {
                                    let mut s = chk_shared.lock().unwrap();
                                    let running = s.status == ServerState::Running;
                                    let p = s.port;
                                    server::kill_server_process(&mut s.child, p);
                                    s.status = ServerState::Bootstrapping("Pulling updates from GitHub…".into());
                                    running
                                };
                                let _ = chk_proxy.send_event(UserEvent::ServerStatusChanged(
                                    ServerState::Bootstrapping("Pulling updates from GitHub…".into()),
                                ));

                                match win_util::pull_repo_updates(&base_dir, &status.branch, node_exe.as_deref()) {
                                    Ok(msg) => {
                                        {
                                            let mut s = chk_shared.lock().unwrap();
                                            s.update_tag = None;
                                            s.update_url = None;
                                            s.status = ServerState::Stopped;
                                        }
                                        let _ = chk_proxy.send_event(UserEvent::ServerStatusChanged(ServerState::Stopped));
                                        win_util::show_info("Update Complete", &msg);
                                        if was_running {
                                            let _ = chk_proxy.send_event(UserEvent::StartServer);
                                        }
                                    }
                                    Err(err) => {
                                        {
                                            let mut s = chk_shared.lock().unwrap();
                                            s.status = ServerState::Stopped;
                                        }
                                        let _ = chk_proxy.send_event(UserEvent::ServerStatusChanged(ServerState::Stopped));
                                        win_util::show_error("Update Failed", &err);
                                        if was_running {
                                            let _ = chk_proxy.send_event(UserEvent::StartServer);
                                        }
                                    }
                                }
                            }
                        }
                    });
                }
                UserEvent::UpdateUiSync => {
                    let (status, port, use_tls, lan, autostart, upd, base_dir) = {
                        let s = shared.lock().unwrap();
                        (s.status.clone(), s.port, s.use_tls, s.lan_url.clone(), s.autostart, s.update_tag.clone(), s.base_dir.clone())
                    };
                    sync_tray(&status, &lan, autostart, &upd);
                    sync_webview(&mut active_ui, &status, port, use_tls, &lan, autostart, &upd, &base_dir);
                }
                UserEvent::UpdateAvailable(tag, url) => {
                    let (status, port, use_tls, lan, autostart, base_dir) = {
                        let mut s = shared.lock().unwrap();
                        s.update_tag = Some(tag.clone());
                        s.update_url = Some(url);
                        (s.status.clone(), s.port, s.use_tls, s.lan_url.clone(), s.autostart, s.base_dir.clone())
                    };
                    let upd = Some(tag);
                    sync_tray(&status, &lan, autostart, &upd);
                    sync_webview(&mut active_ui, &status, port, use_tls, &lan, autostart, &upd, &base_dir);
                }
                UserEvent::QuitApp => {
                    let _ = shared.lock().unwrap().child.take();
                    active_ui = None;
                    *control_flow = ControlFlow::Exit;
                }
                UserEvent::ServerStatusChanged(status) => {
                    let (port, use_tls, lan, autostart, upd, base_dir) = {
                        let s = shared.lock().unwrap();
                        (s.port, s.use_tls, s.lan_url.clone(), s.autostart, s.update_tag.clone(), s.base_dir.clone())
                    };
                    sync_tray(&status, &lan, autostart, &upd);
                    sync_webview(&mut active_ui, &status, port, use_tls, &lan, autostart, &upd, &base_dir);
                }
                UserEvent::Tick => {
                    let (status, lan, autostart, upd) = {
                        let s = shared.lock().unwrap();
                        (s.status.clone(), s.lan_url.clone(), s.autostart, s.update_tag.clone())
                    };
                    sync_tray(&status, &lan, autostart, &upd);
                }
            },
            _ => {}
        }
    });
}
