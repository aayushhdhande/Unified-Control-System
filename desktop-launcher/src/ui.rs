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
    background:
      radial-gradient(ellipse 90% 62% at 15% -6%, rgba(56, 114, 198, 0.44) 0%, transparent 60%),
      radial-gradient(ellipse 82% 58% at 92% 16%, rgba(40, 134, 168, 0.26) 0%, transparent 58%),
      radial-gradient(ellipse 88% 60% at 74% 96%, rgba(92, 66, 158, 0.34) 0%, transparent 62%),
      linear-gradient(155deg, #0c1426 0%, #0d1322 48%, #111122 100%);
    color: #f5f5f7;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "SF Pro Text", sans-serif;
    display: flex; align-items: center; justify-content: center;
    user-select: none;
  }}
  .card {{
    width: min(480px, calc(100vw - 36px));
    background: rgba(24, 28, 36, 0.72);
    backdrop-filter: blur(22px) saturate(140%);
    -webkit-backdrop-filter: blur(22px) saturate(140%);
    border: 1px solid rgba(255,255,255,0.10);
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
      :root {{ --ucs-bar-h: 48px; }}
      html {{ scroll-padding-top: calc(var(--ucs-bar-h) + 8px); }}
      body {{ padding-top: var(--ucs-bar-h) !important; }}
      .app-shell {{ min-height: calc(100dvh - var(--ucs-bar-h)) !important; }}
      .side-nav {{ top: var(--ucs-bar-h) !important; }}
      .toast-stack {{ top: calc(var(--ucs-bar-h) + 10px) !important; }}
      .skip-link {{ top: calc(var(--ucs-bar-h) + 8px) !important; }}
      .device-page, .trackpad-page {{
        top: var(--ucs-bar-h) !important;
        height: calc(100dvh - var(--ucs-bar-h)) !important;
      }}
      .modal-backdrop {{ top: var(--ucs-bar-h) !important; }}

      #__ucs_desktop_bar {{
        position: fixed;
        top: 0; left: 0; right: 0;
        height: var(--ucs-bar-h);
        z-index: 99999;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 0 14px;
        background: var(--nav-bg, rgba(20, 20, 22, 0.86));
        background: color-mix(in srgb, var(--nav-bg, #141416) 86%, transparent);
        -webkit-backdrop-filter: blur(26px) saturate(170%);
        backdrop-filter: blur(26px) saturate(170%);
        border-bottom: 1px solid var(--hairline-strong, rgba(255,255,255,0.12));
        box-shadow: 0 1px 0 rgba(0,0,0,0.16);
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
        font-size: 12.5px;
        font-weight: 500;
        letter-spacing: -0.006em;
        color: var(--ink, #f5f5f7);
        user-select: none;
        -webkit-user-select: none;
      }}
      #__ucs_desktop_bar *,
      #__ucs_desktop_bar *::before,
      #__ucs_desktop_bar *::after {{ box-sizing: border-box; }}
      #__ucs_desktop_bar .ucs-left {{
        display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 auto;
      }}
      #__ucs_desktop_bar .ucs-right {{
        display: flex; align-items: center; gap: 6px; flex: 0 0 auto;
      }}
      #__ucs_desktop_bar .ucs-status {{
        display: inline-flex; align-items: center; gap: 7px; flex: 0 0 auto;
      }}
      #__ucs_desktop_bar .ucs-dot {{
        width: 8px; height: 8px; border-radius: 999px; background: #30d158; flex-shrink: 0;
        box-shadow: 0 0 0 3px rgba(48, 209, 88, 0.18);
      }}
      #__ucs_desktop_bar .ucs-label {{
        font-weight: 600; white-space: nowrap;
      }}
      #__ucs_desktop_bar .ucs-sep {{
        width: 1px; height: 16px; margin: 0 2px; flex-shrink: 0;
        background: var(--hairline-strong, rgba(255,255,255,0.12));
      }}
      #__ucs_desktop_bar .ucs-url {{
        display: inline-flex; align-items: center;
        height: 28px;
        min-width: 0;
        max-width: 220px;
        flex: 0 1 auto;
        padding: 0 11px;
        border-radius: 999px;
        border: 1px solid var(--hairline, rgba(255,255,255,0.08));
        background: rgba(255,255,255,0.06);
        background: color-mix(in srgb, var(--ink, #f5f5f7) 6%, transparent);
        color: var(--ink-secondary, rgba(235,235,245,0.74));
        font-family: ui-monospace, "SF Mono", Consolas, monospace;
        font-size: 11.5px;
        letter-spacing: -0.01em;
        cursor: pointer;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
      }}
      #__ucs_desktop_bar .ucs-url:hover {{
        background: color-mix(in srgb, var(--ink, #f5f5f7) 11%, transparent);
        border-color: var(--hairline-strong, rgba(255,255,255,0.12));
        color: var(--ink, #f5f5f7);
      }}
      #__ucs_desktop_bar .ucs-title {{
        position: absolute;
        left: 50%; top: 50%;
        transform: translate(-50%, -50%);
        pointer-events: none;
        white-space: nowrap;
        font-size: 13px;
        font-weight: 600;
        letter-spacing: -0.01em;
        color: var(--ink-secondary, rgba(235,235,245,0.74));
      }}
      #__ucs_desktop_bar button.ucs-btn {{
        appearance: none;
        -webkit-appearance: none;
        position: relative;
        display: inline-flex; align-items: center; justify-content: center;
        height: 28px;
        padding: 0 11px;
        border-radius: 999px;
        border: 1px solid var(--hairline, rgba(255,255,255,0.08));
        background: rgba(255,255,255,0.06);
        background: color-mix(in srgb, var(--ink, #f5f5f7) 6%, transparent);
        color: var(--ink, #f5f5f7);
        font: inherit;
        font-size: 12px;
        font-weight: 600;
        letter-spacing: -0.004em;
        line-height: 1;
        white-space: nowrap;
        cursor: pointer;
        flex-shrink: 0;
        transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, transform 0.1s ease;
      }}
      #__ucs_desktop_bar button.ucs-icon-btn {{
        width: 28px;
        padding: 0;
        border-radius: 999px;
      }}
      #__ucs_desktop_bar button.ucs-btn svg {{
        width: 15px; height: 15px; display: block; flex-shrink: 0;
      }}
      #__ucs_desktop_bar button.ucs-btn:hover {{
        background: color-mix(in srgb, var(--ink, #f5f5f7) 12%, transparent);
        border-color: var(--hairline-strong, rgba(255,255,255,0.14));
      }}
      #__ucs_desktop_bar button.ucs-btn:active {{ transform: scale(0.96); }}
      #__ucs_desktop_bar button.ucs-btn:focus-visible,
      #__ucs_desktop_bar .ucs-url:focus-visible {{
        outline: 2px solid var(--ink, #f5f5f7);
        outline-offset: 2px;
      }}
      #__ucs_desktop_bar button.ucs-btn.ucs-stop {{
        background: rgba(255, 69, 58, 0.14);
        border-color: rgba(255, 69, 58, 0.28);
        color: #ff6961;
      }}
      #__ucs_desktop_bar button.ucs-btn.ucs-stop:hover {{
        background: rgba(255, 69, 58, 0.22);
        border-color: rgba(255, 69, 58, 0.38);
      }}
      #__ucs_desktop_bar button.ucs-btn.ucs-on {{
        background: rgba(48, 209, 88, 0.16);
        border-color: rgba(48, 209, 88, 0.3);
        color: #6ee790;
      }}
      #__ucs_desktop_bar button.ucs-icon-btn.ucs-on::after {{
        content: '';
        position: absolute;
        top: 4px; right: 4px;
        width: 6px; height: 6px;
        border-radius: 999px;
        background: #30d158;
        box-shadow: 0 0 0 1.5px var(--nav-bg, #141416);
      }}
      #__ucs_desktop_bar button.ucs-btn.ucs-has-update {{
        background: rgba(100, 181, 246, 0.16);
        border-color: rgba(100, 181, 246, 0.32);
        color: #64b5f6;
      }}
      #__ucs_desktop_bar button.ucs-icon-btn.ucs-has-update::after {{
        content: '';
        position: absolute;
        top: 4px; right: 4px;
        width: 6px; height: 6px;
        border-radius: 999px;
        background: #64b5f6;
        box-shadow: 0 0 0 1.5px var(--nav-bg, #141416);
      }}
      [data-appearance='light'] #__ucs_desktop_bar button.ucs-btn.ucs-stop {{ color: #c62828; }}
      [data-appearance='light'] #__ucs_desktop_bar button.ucs-btn.ucs-on {{ color: #1a7f37; }}
      [data-appearance='light'] #__ucs_desktop_bar button.ucs-btn.ucs-has-update {{ color: #1458a6; }}
      @media (max-width: 940px) {{
        #__ucs_desktop_bar .ucs-title {{ display: none; }}
      }}
      @media (max-width: 780px) {{
        #__ucs_desktop_bar .ucs-label {{ display: none !important; }}
        #__ucs_desktop_bar .ucs-hide-sm {{ display: none !important; }}
        #__ucs_desktop_bar .ucs-url {{ max-width: 170px; }}
      }}
      @media (prefers-reduced-motion: reduce) {{
        #__ucs_desktop_bar .ucs-btn,
        #__ucs_desktop_bar .ucs-url {{ transition: none; }}
      }}
    `;
    document.head.appendChild(style);

    const bar = document.createElement('div');
    bar.id = '__ucs_desktop_bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Desktop controls');
    bar.innerHTML = `
      <div class="ucs-left">
        <span class="ucs-status" title="Backend server is running">
          <span class="ucs-dot"></span>
          <span class="ucs-label">Server Running</span>
        </span>
        <span class="ucs-sep ucs-hide-sm" aria-hidden="true"></span>
        <button class="ucs-url" id="__ucs_copy_url" type="button" title="Copy phone URL">${{LAN_URL}}</button>
      </div>
      <div class="ucs-title" aria-hidden="true">Unified Control System</div>
      <div class="ucs-right">
        <button class="ucs-btn ucs-icon-btn ucs-hide-sm" id="__ucs_fw" type="button" aria-label="Allow LAN and Hotspot ports in Windows Firewall" title="Allow LAN and Hotspot ports in Windows Firewall">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
        </button>
        <button class="ucs-btn ucs-icon-btn ucs-hide-sm" id="__ucs_update" type="button" aria-label="Check GitHub repo for updates and pull" title="Check GitHub repo for updates and pull">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m8 11 4 4 4-4"/><path d="M5 21h14"/></svg>
        </button>
        <button class="ucs-btn ucs-icon-btn ucs-hide-sm" id="__ucs_autostart" type="button" aria-label="Start on Windows login" title="Start on Windows login">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v10"/><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/></svg>
        </button>
        <button class="ucs-btn ucs-icon-btn ucs-hide-sm" id="__ucs_browser" type="button" aria-label="Open in default browser" title="Open in default browser">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z"/></svg>
        </button>
        <span class="ucs-sep ucs-hide-sm" aria-hidden="true"></span>
        <button class="ucs-btn" id="__ucs_restart" type="button" title="Restart backend server">Restart</button>
        <button class="ucs-btn ucs-stop" id="__ucs_stop" type="button" title="Stop backend server">Stop Server</button>
        <button class="ucs-btn" id="__ucs_tray" type="button" title="Hide window to system tray to free RAM">Tray</button>
      </div>
    `;
    document.body.prepend(bar);

    const autoBtn = document.getElementById('__ucs_autostart');
    function syncAuto() {{
      autoBtn.classList.toggle('ucs-on', AUTO_START);
      autoBtn.setAttribute('aria-pressed', AUTO_START ? 'true' : 'false');
      autoBtn.setAttribute('aria-label', AUTO_START ? 'Start on Windows login: On' : 'Start on Windows login: Off');
      autoBtn.title = AUTO_START ? 'Start automatically on Windows login: On' : 'Start automatically on Windows login: Off';
    }}
    syncAuto();

    window.__UCS_SET_AUTOSTART__ = (val) => {{ AUTO_START = Boolean(val); syncAuto(); }};

    const updateBtn = document.getElementById('__ucs_update');
    window.__UCS_SET_UPDATE__ = (label) => {{
      if (!updateBtn) return;
      const has = Boolean(label);
      updateBtn.classList.toggle('ucs-has-update', has);
      updateBtn.setAttribute('aria-label', has ? `Updates available: ${{label}}` : 'Check GitHub repo for updates and pull');
      updateBtn.title = has ? `${{label}} — check for updates` : 'Check GitHub repo for updates and pull';
    }};
    window.__UCS_SET_LAN_URL__ = (u) => {{
      const el = document.getElementById('__ucs_copy_url');
      if (el && u) el.textContent = u;
    }};

    document.getElementById('__ucs_fw').onclick = () => post('setup_firewall');
    updateBtn.onclick = () => post('check_updates');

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
