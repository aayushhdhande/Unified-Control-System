use crate::server::ServerState;

fn html_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

pub fn status_html(state: &ServerState, lan_url: &str, autostart: bool, log_tail: &str) -> String {
    let (badge, badge_color, heading, sub, show_start, show_stop) = match state {
        ServerState::Stopped => (
            "Stopped",
            "#8e8e93",
            "Server is Stopped",
            "Start the server to control this laptop and connect your phone over Wi-Fi or Hotspot.",
            true,
            false,
        ),
        ServerState::Bootstrapping(msg) => (
            "Setting Up",
            "#f59e0b",
            "Preparing First-Time Setup",
            msg.as_str(),
            false,
            false,
        ),
        ServerState::Starting => (
            "Starting",
            "#38bdf8",
            "Starting Local Server…",
            "Launching Node.js backend and native Windows helpers.",
            false,
            true,
        ),
        ServerState::Running => (
            "Running",
            "#34c759",
            "Server is Running",
            "Opening the Control Center…",
            false,
            true,
        ),
        ServerState::Error(msg) => (
            "Error",
            "#ff453a",
            "Couldn't Start Server",
            msg.as_str(),
            true,
            false,
        ),
    };

    let primary_btn = if show_start {
        r#"<button class="btn primary" onclick="send('start_server')">Start Server</button>"#
    } else if show_stop {
        r#"<button class="btn danger" onclick="send('stop_server')">Stop Server</button>"#
    } else {
        ""
    };

    let log_section = if log_tail.trim().is_empty() {
        String::new()
    } else {
        format!(
            r#"<div class="log-box"><div class="log-label">Log</div><pre>{}</pre></div>"#,
            html_escape(log_tail)
        )
    };

    let autostart_checked = if autostart { "checked" } else { "" };

    format!(
        r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Unified Control System</title>
<style>
  * {{ box-sizing: border-box; }}
  html, body {{
    margin: 0; padding: 0; min-height: 100vh;
    background: radial-gradient(circle at 50% 0%, #1c1f29 0%, #09090b 65%);
    color: #f5f5f7;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "SF Pro Text", sans-serif;
    display: flex; align-items: center; justify-content: center;
    user-select: none;
  }}
  .card {{
    width: min(480px, calc(100vw - 36px));
    background: rgba(28, 28, 30, 0.88);
    border: 1px solid rgba(255,255,255,0.08);
    border-radius: 24px;
    padding: 28px;
    box-shadow: 0 24px 60px rgba(0,0,0,0.45);
  }}
  .top {{ display: flex; align-items: center; justify-content: space-between; margin-bottom: 18px; }}
  .brand {{ font-size: 13px; color: rgba(235,235,245,0.62); font-weight: 600; letter-spacing: 0.01em; }}
  .pill {{
    display: inline-flex; align-items: center; gap: 7px;
    padding: 5px 11px; border-radius: 999px;
    background: rgba(255,255,255,0.07);
    font-size: 12px; font-weight: 600;
  }}
  .dot {{ width: 8px; height: 8px; border-radius: 999px; background: {badge_color}; }}
  h1 {{ margin: 0 0 8px; font-size: 24px; font-weight: 700; letter-spacing: -0.02em; }}
  p {{ margin: 0 0 20px; color: rgba(235,235,245,0.66); font-size: 14px; line-height: 1.5; }}
  .actions {{ display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 18px; }}
  .btn {{
    appearance: none; border: 1px solid rgba(255,255,255,0.12);
    background: rgba(255,255,255,0.08); color: #f5f5f7;
    border-radius: 999px; padding: 10px 18px;
    font-size: 13.5px; font-weight: 600; cursor: pointer;
    transition: transform 120ms ease, background 120ms ease;
  }}
  .btn:hover {{ background: rgba(255,255,255,0.14); }}
  .btn:active {{ transform: scale(0.97); }}
  .btn.primary {{ background: #f5f5f7; color: #09090b; border-color: transparent; }}
  .btn.danger {{ background: rgba(255,69,58,0.18); color: #ff6961; border-color: rgba(255,69,58,0.32); }}
  .row {{
    display: flex; align-items: center; justify-content: space-between;
    padding: 12px 14px; border-radius: 14px;
    background: rgba(255,255,255,0.05);
    border: 1px solid rgba(255,255,255,0.06);
    margin-bottom: 10px; font-size: 13px;
  }}
  .url {{ color: rgba(235,235,245,0.85); font-family: ui-monospace, Consolas, monospace; user-select: text; }}
  .link-btn {{
    background: transparent; border: none; color: #64b5f6;
    font-size: 12.5px; font-weight: 600; cursor: pointer; padding: 4px 6px;
  }}
  .toggle {{ display: flex; align-items: center; gap: 8px; cursor: pointer; }}
  .log-box {{
    margin-top: 14px; background: #0d0d10;
    border: 1px solid rgba(255,255,255,0.07);
    border-radius: 14px; padding: 12px;
  }}
  .log-label {{ font-size: 11px; color: rgba(235,235,245,0.45); margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.06em; }}
  pre {{
    margin: 0; max-height: 150px; overflow: auto;
    font-size: 11.5px; line-height: 1.45;
    color: rgba(235,235,245,0.78);
    white-space: pre-wrap; word-break: break-word;
    user-select: text;
  }}
</style>
</head>
<body>
  <div class="card">
    <div class="top">
      <div class="brand">Unified Control System</div>
      <div class="pill"><span class="dot"></span>{badge}</div>
    </div>
    <h1>{heading}</h1>
    <p>{sub}</p>
    <div class="actions">
      {primary_btn}
      <button class="btn" onclick="send('check_updates')">Check for Updates</button>
      <button class="btn" onclick="send('hide_to_tray')">Minimize to Tray</button>
      <button class="btn" onclick="send('quit_app')">Quit</button>
    </div>
    <div class="row">
      <span class="url">{lan}</span>
      <button class="link-btn" onclick="send('copy_lan');const b=this;b.textContent='Copied!';setTimeout(()=>b.textContent='Copy',1200)">Copy</button>
    </div>
    <label class="row toggle">
      <span>Start automatically on Windows login</span>
      <input type="checkbox" {autostart_checked} onchange="send('toggle_autostart')" />
    </label>
    {log_section}
  </div>
  <script>
    function send(cmd) {{
      if (window.ipc && window.ipc.postMessage) {{
        window.ipc.postMessage(JSON.stringify({{ cmd }}));
      }}
    }}
  </script>
</body>
</html>"#,
        badge = badge,
        badge_color = badge_color,
        heading = html_escape(heading),
        sub = html_escape(sub),
        primary_btn = primary_btn,
        lan = html_escape(lan_url),
        autostart_checked = autostart_checked,
        log_section = log_section,
    )
}

/// Injected ONLY inside the Rust WebView2 desktop window on 127.0.0.1 / localhost.
/// Never modifies the web app or shows up on phones / external browsers.
pub fn desktop_bar_init_script(lan_url: &str, autostart: bool) -> String {
    let lan_json = serde_json::to_string(lan_url).unwrap_or_else(|_| "\"http://127.0.0.1:3847\"".to_string());
    let auto_bool = if autostart { "true" } else { "false" };
    format!(
        r#"(function() {{
  if (window.top !== window.self) return;
  if (location.hostname !== '127.0.0.1' && location.hostname !== 'localhost') return;
  if (document.getElementById('__ucs_desktop_bar')) return;

  const LAN_URL = {lan_json};
  let AUTO_START = {auto_bool};

  function post(cmd) {{
    try {{
      if (window.ipc && window.ipc.postMessage) {{
        window.ipc.postMessage(JSON.stringify({{ cmd }}));
      }}
    }} catch (_) {{}}
  }}

  function mountBar() {{
    if (!document.body || document.getElementById('__ucs_desktop_bar')) return;

    const style = document.createElement('style');
    style.id = '__ucs_desktop_bar_style';
    style.textContent = `
      html {{ scroll-padding-top: 48px; }}
      body {{ padding-top: 44px !important; }}
      .toast-stack {{ top: 58px !important; }}
      .device-page, .trackpad-page {{ top: 44px !important; height: calc(100dvh - 44px) !important; }}
      .modal-backdrop {{ top: 44px !important; }}
      #__ucs_desktop_bar {{
        position: fixed;
        top: 0; left: 0; right: 0;
        height: 44px;
        z-index: 99999;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 0 12px;
        background: rgba(16, 16, 19, 0.96);
        border-bottom: 1px solid rgba(255,255,255,0.08);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 12.5px;
        color: #f5f5f7;
        user-select: none;
      }}
      #__ucs_desktop_bar .ucs-left, #__ucs_desktop_bar .ucs-right {{
        display: flex; align-items: center; gap: 6px; min-width: 0;
      }}
      #__ucs_desktop_bar .ucs-dot {{
        width: 8px; height: 8px; border-radius: 999px; background: #34c759; flex-shrink: 0;
      }}
      #__ucs_desktop_bar .ucs-label {{
        font-weight: 600; white-space: nowrap;
      }}
      #__ucs_desktop_bar .ucs-url {{
        color: rgba(235,235,245,0.68);
        background: rgba(255,255,255,0.06);
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 999px;
        padding: 4px 10px;
        font-size: 11.5px;
        font-family: ui-monospace, Consolas, monospace;
        cursor: pointer;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 220px;
      }}
      #__ucs_desktop_bar button.ucs-btn {{
        appearance: none;
        border: 1px solid rgba(255,255,255,0.1);
        background: rgba(255,255,255,0.07);
        color: #f5f5f7;
        border-radius: 999px;
        padding: 5px 11px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
        line-height: 1.1;
      }}
      #__ucs_desktop_bar button.ucs-btn:hover {{ background: rgba(255,255,255,0.14); }}
      #__ucs_desktop_bar button.ucs-btn.ucs-stop {{
        background: rgba(255,69,58,0.16);
        color: #ff6961;
        border-color: rgba(255,69,58,0.3);
      }}
      #__ucs_desktop_bar button.ucs-btn.ucs-on {{
        background: rgba(52,199,89,0.16);
        color: #6ee790;
        border-color: rgba(52,199,89,0.3);
      }}
      @media (max-width: 640px) {{
        #__ucs_desktop_bar .ucs-label, #__ucs_desktop_bar .ucs-hide-sm {{ display: none; }}
      }}
    `;
    document.head.appendChild(style);

    const bar = document.createElement('div');
    bar.id = '__ucs_desktop_bar';
    bar.innerHTML = `
      <div class="ucs-left">
        <span class="ucs-dot"></span>
        <span class="ucs-label">Server Running</span>
        <button class="ucs-url" id="__ucs_copy_url" title="Copy phone URL">${{LAN_URL}}</button>
      </div>
      <div class="ucs-right">
        <button class="ucs-btn ucs-hide-sm" id="__ucs_fw" title="Allow LAN and Hotspot ports in Windows Firewall">Firewall</button>
        <button class="ucs-btn ucs-hide-sm" id="__ucs_update" title="Check GitHub repo for updates and pull">Updates</button>
        <button class="ucs-btn ucs-hide-sm" id="__ucs_autostart"></button>
        <button class="ucs-btn ucs-hide-sm" id="__ucs_browser" title="Open in default browser">Browser</button>
        <button class="ucs-btn" id="__ucs_restart" title="Restart backend server">Restart</button>
        <button class="ucs-btn ucs-stop" id="__ucs_stop" title="Stop backend server">Stop Server</button>
        <button class="ucs-btn" id="__ucs_tray" title="Hide window to system tray to free RAM">Tray</button>
      </div>
    `;
    document.body.prepend(bar);

    const autoBtn = document.getElementById('__ucs_autostart');
    function syncAuto() {{
      autoBtn.textContent = AUTO_START ? 'Startup: On' : 'Startup: Off';
      autoBtn.className = AUTO_START ? 'ucs-btn ucs-hide-sm ucs-on' : 'ucs-btn ucs-hide-sm';
    }}
    syncAuto();

    window.__UCS_SET_AUTOSTART__ = (val) => {{ AUTO_START = Boolean(val); syncAuto(); }};
    window.__UCS_SET_UPDATE__ = (label) => {{
      const el = document.getElementById('__ucs_update');
      if (!el) return;
      if (label) {{
        el.textContent = label;
        el.className = 'ucs-btn ucs-hide-sm ucs-on';
      }} else {{
        el.textContent = 'Updates';
        el.className = 'ucs-btn ucs-hide-sm';
      }}
    }};
    window.__UCS_SET_LAN_URL__ = (u) => {{
      const el = document.getElementById('__ucs_copy_url');
      if (el && u) el.textContent = u;
    }};

    document.getElementById('__ucs_fw').onclick = () => post('setup_firewall');
    document.getElementById('__ucs_update').onclick = () => post('check_updates');

    document.getElementById('__ucs_copy_url').onclick = (e) => {{
      post('copy_lan');
      const el = e.currentTarget;
      const prev = el.textContent;
      el.textContent = 'Copied!';
      setTimeout(() => {{ el.textContent = prev; }}, 1200);
    }};
    autoBtn.onclick = () => post('toggle_autostart');
    document.getElementById('__ucs_browser').onclick = () => post('open_browser');
    document.getElementById('__ucs_restart').onclick = () => post('restart_server');
    document.getElementById('__ucs_stop').onclick = () => post('stop_server');
    document.getElementById('__ucs_tray').onclick = () => post('hide_to_tray');
  }}

  if (document.readyState === 'loading') {{
    document.addEventListener('DOMContentLoaded', mountBar, {{ once: true }});
  }} else {{
    mountBar();
  }}
}})();"#,
        lan_json = lan_json,
        auto_bool = auto_bool
    )
}
