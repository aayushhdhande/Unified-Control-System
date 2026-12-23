import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { configStore } from './configStore.js';
import { winControl } from './audio.js';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'spotify:', 'vscode:', 'ms-settings:', 'steam:', 'discord:', 'slack:', 'notion:']);

const BROWSER_CANDIDATES = {
  brave: {
    processName: 'brave',
    label: 'Brave',
    paths: [
      'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
      'C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe') : '',
    ].filter(Boolean),
  },
  chrome: {
    processName: 'chrome',
    label: 'Google Chrome',
    paths: [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
    ].filter(Boolean),
  },
  edge: {
    processName: 'msedge',
    label: 'Microsoft Edge',
    paths: [
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ],
  },
  firefox: {
    processName: 'firefox',
    label: 'Firefox',
    paths: [
      'C:\\Program Files\\Mozilla Firefox\\firefox.exe',
      'C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe',
    ],
  },
};

function findBrowserExe(browserId) {
  const entry = BROWSER_CANDIDATES[browserId];
  if (!entry) return null;
  for (const candidate of entry.paths) {
    if (fs.existsSync(candidate)) {
      return { exe: candidate, processName: entry.processName, label: entry.label };
    }
  }
  return null;
}

const CATEGORY_PATTERNS = [
  { category: 'Browsers', match: /chrome|edge|firefox|brave|opera|arc|safari/i, color: '#3b82f6' },
  { category: 'Media', match: /spotify|vlc|netflix|itunes|music|video|obs|audacity|media|youtube|plex|prime/i, color: '#ec4899' },
  { category: 'Developer', match: /code|visual studio|git|terminal|powershell|cmd|node|python|anaconda|docker|postman|wsl|antigravity|cursor|intellij/i, color: '#8b5cf6' },
  { category: 'Productivity', match: /word|excel|powerpoint|onenote|outlook|notion|obsidian|acrobat|pdf|teams|zoom|slack|discord|mail|calendar|notes/i, color: '#10b981' },
  { category: 'Gaming', match: /steam|epic|xbox|riot|battle|ea |ubisoft|discord|geforce|alienware|nvidia|game|valorant/i, color: '#f59e0b' },
  { category: 'System', match: /settings|control panel|task manager|explorer|calculator|paint|notepad|snip|store|defender|registry|command|awcc/i, color: '#64748b' },
];

function classifyApp(name) {
  for (const rule of CATEGORY_PATTERNS) {
    if (rule.match.test(name)) {
      return { category: rule.category, color: rule.color };
    }
  }
  const palette = ['#6366f1', '#0ea5e9', '#14b8a6', '#f97316', '#ef4444', '#84cc16'];
  let sum = 0;
  for (let i = 0; i < name.length; i += 1) sum += name.charCodeAt(i);
  return { category: 'Apps', color: palette[sum % palette.length] };
}

function stableId(raw) {
  return `app-${crypto.createHash('sha1').update(String(raw)).digest('hex').slice(0, 12)}`;
}

function runPowerShellJson(script, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: timeoutMs, maxBuffer: 6 * 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout.trim()) return resolve(null);
        try {
          resolve(JSON.parse(stdout.trim()));
        } catch {
          resolve(null);
        }
      }
    );
  });
}

class AppsService {
  constructor() {
    this.cachedInstalled = [];
    this.lastScan = 0;
    this.scanPromise = null;
  }

  async scanInstalled(force = false) {
    if (!force && this.cachedInstalled.length > 0 && Date.now() - this.lastScan < 10 * 60 * 1000) {
      return this.cachedInstalled;
    }
    if (this.scanPromise) return this.scanPromise;

    this.scanPromise = (async () => {
      try {
        const psScript = `
          $items = Get-StartApps | Where-Object { $_.Name -and $_.AppID } | Sort-Object Name -Unique
          $out = foreach ($it in $items) {
            if ($it.Name -match '(?i)uninstall|readme|help$|documentation|website|manual|release notes|license') { continue }
            [PSCustomObject]@{ name = [string]$it.Name; appId = [string]$it.AppID }
          }
          $out | ConvertTo-Json -Compress -Depth 2
        `;
        const result = await runPowerShellJson(psScript, 15000);
        const list = Array.isArray(result) ? result : result ? [result] : [];
        const seenNames = new Set();
        const mapped = [];

        for (const item of list) {
          if (!item?.name || !item?.appId) continue;
          const cleanName = String(item.name).trim();
          const key = cleanName.toLowerCase();
          if (seenNames.has(key)) continue;
          seenNames.add(key);
          const { category, color } = classifyApp(cleanName);
          mapped.push({
            id: stableId(item.appId),
            name: cleanName,
            appId: String(item.appId),
            kind: 'startapp',
            category,
            color,
          });
        }

        this.cachedInstalled = mapped;
        this.lastScan = Date.now();
        return this.cachedInstalled;
      } finally {
        this.scanPromise = null;
      }
    })();

    return this.scanPromise;
  }

  async getRunningApps() {
    const res = await winControl.listWindows();
    const list = Array.isArray(res?.windows) ? res.windows : [];
    return list.map((w) => ({
      hwnd: String(w.hwnd || ''),
      pid: Number(w.pid) || 0,
      processName: String(w.processName || ''),
      title: String(w.title || ''),
      color: classifyApp(w.processName || w.title || '').color,
    }));
  }

  async getCatalog({ includeAll = false } = {}) {
    const cfg = configStore.get();
    const favIds = Array.isArray(cfg.favoriteAppIds) ? cfg.favoriteAppIds : [];
    const favSet = new Set(favIds);
    const customList = Array.isArray(cfg.customApps) ? cfg.customApps : [];

    if (includeAll) {
      return customList.map((c) => ({
        id: c.id,
        name: c.name,
        target: c.target || c.appId || '',
        kind: c.kind || 'url',
        category: c.category || 'Custom',
        color: c.color || '#6366f1',
        isCustom: c.id.startsWith('custom-'),
        isFavorite: favSet.has(c.id),
      }));
    }

    // Default Apps menu shows ONLY favorited apps, in the order they were starred.
    const byId = new Map(customList.map((c) => [c.id, c]));
    const favorites = [];
    for (const id of favIds) {
      const c = byId.get(id);
      if (!c) continue;
      favorites.push({
        id: c.id,
        name: c.name,
        target: c.target || c.appId || '',
        kind: c.kind || 'url',
        category: c.category || 'Custom',
        color: c.color || '#6366f1',
        isCustom: c.id.startsWith('custom-'),
        isFavorite: true,
      });
    }
    return favorites;
  }

  async searchAllApps(rawQuery, force = false) {
    const q = String(rawQuery || '').trim().toLowerCase();
    if (!q) return this.getCatalog();

    const cfg = configStore.get();
    const favSet = new Set(cfg.favoriteAppIds || []);
    const [storedApps, installed] = await Promise.all([
      this.getCatalog({ includeAll: true }),
      this.scanInstalled(force),
    ]);

    const seenIds = new Set();
    const seenAppIds = new Set();
    const seenNames = new Set();
    const matches = [];

    for (const app of storedApps) {
      if (app.name.toLowerCase().includes(q) || app.category.toLowerCase().includes(q)) {
        seenIds.add(app.id);
        if (app.target) seenAppIds.add(app.target.toLowerCase());
        seenNames.add(app.name.toLowerCase());
        matches.push({ ...app, isFavorite: favSet.has(app.id) });
      }
    }

    for (const app of installed) {
      if (seenIds.has(app.id) || seenAppIds.has(app.appId.toLowerCase()) || seenNames.has(app.name.toLowerCase())) {
        continue;
      }
      if (app.name.toLowerCase().includes(q) || app.category.toLowerCase().includes(q)) {
        matches.push({
          id: app.id,
          name: app.name,
          kind: app.kind,
          category: app.category,
          color: app.color,
          isCustom: false,
          isFavorite: favSet.has(app.id),
        });
      }
    }

    return matches.slice(0, 60);
  }

  async toggleFavorite(appId) {
    const cfg = configStore.get();
    const favList = Array.isArray(cfg.favoriteAppIds) ? [...cfg.favoriteAppIds] : [];
    const favSet = new Set(favList);

    let isFavorite = false;
    let pinnedToMenu = false;

    if (favSet.has(appId)) {
      cfg.favoriteAppIds = favList.filter((id) => id !== appId);
      isFavorite = false;
    } else {
      let customMatch = (cfg.customApps || []).find((a) => a.id === appId);
      if (!customMatch) {
        if (this.cachedInstalled.length === 0) {
          await this.scanInstalled(false);
        }
        const installedMatch = this.cachedInstalled.find((a) => a.id === appId);
        if (!installedMatch) {
          return { ok: false, error: 'App not found. Try searching again.' };
        }
        cfg.customApps.push({
          id: installedMatch.id,
          name: installedMatch.name,
          appId: installedMatch.appId,
          kind: 'startapp',
          category: installedMatch.category,
          color: installedMatch.color,
        });
        customMatch = installedMatch;
        pinnedToMenu = true;
      }
      favList.push(customMatch.id);
      cfg.favoriteAppIds = favList;
      isFavorite = true;
    }

    configStore.save();
    const apps = await this.getCatalog();
    return {
      ok: true,
      appId,
      isFavorite,
      pinnedToMenu,
      favoriteAppIds: cfg.favoriteAppIds,
      apps,
    };
  }

  validateCustomTarget(target, kind) {
    const trimmed = String(target || '').trim();
    if (!trimmed || trimmed.length > 512) {
      return { ok: false, error: 'Target must be between 1 and 512 characters.' };
    }
    if (kind === 'path') {
      if (!path.isAbsolute(trimmed)) {
        return { ok: false, error: 'Executable path must be an absolute path.' };
      }
      if (!fs.existsSync(trimmed)) {
        return { ok: false, error: 'File path does not exist on the laptop.' };
      }
      return { ok: true, target: trimmed, kind: 'path' };
    }

    try {
      const parsed = new URL(trimmed);
      if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
        return { ok: false, error: `Unsupported protocol "${parsed.protocol}". Use https, http, spotify, vscode, ms-settings, steam, discord, slack, or notion.` };
      }
      return {
        ok: true,
        target: parsed.toString(),
        kind: parsed.protocol === 'http:' || parsed.protocol === 'https:' ? 'url' : 'protocol',
      };
    } catch {
      if (/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+/.test(trimmed)) {
        return { ok: true, target: `https://${trimmed}`, kind: 'url' };
      }
      return { ok: false, error: 'Enter a valid URL (https://...), app protocol (spotify:), or absolute file path.' };
    }
  }

  addCustomApp({ name, target, kind, category, color }) {
    const cleanName = String(name || '').trim().slice(0, 48);
    if (!cleanName) return { ok: false, error: 'App name is required.' };
    const validated = this.validateCustomTarget(target, kind);
    if (!validated.ok) return validated;

    const app = {
      id: `custom-${crypto.randomBytes(5).toString('hex')}`,
      name: cleanName,
      target: validated.target,
      kind: validated.kind,
      category: String(category || 'Custom').trim().slice(0, 24) || 'Custom',
      color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : classifyApp(cleanName).color,
    };

    const cfg = configStore.get();
    cfg.customApps.unshift(app);
    cfg.favoriteAppIds = [app.id, ...(cfg.favoriteAppIds || []).filter((id) => id !== app.id)];
    configStore.save();
    return { ok: true, app: { ...app, isCustom: true, isFavorite: true } };
  }

  removeCustomApp(id) {
    const cfg = configStore.get();
    const before = cfg.customApps.length;
    cfg.customApps = cfg.customApps.filter((a) => a.id !== id);
    cfg.favoriteAppIds = (cfg.favoriteAppIds || []).filter((fid) => fid !== id);
    configStore.save();
    return cfg.customApps.length < before;
  }

  openUrl(rawUrl, options = {}) {
    const validated = this.validateCustomTarget(rawUrl, 'url');
    if (!validated.ok) return validated;
    const parsed = new URL(validated.target);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'Only http:// and https:// links can be opened in a browser.' };
    }

    const cfg = configStore.get();
    const requested = String(options.browser || cfg.preferredBrowser || 'brave').toLowerCase();
    const match = requested !== 'default' ? findBrowserExe(requested) : null;

    if (match) {
      const args = [];
      if (match.processName === 'firefox') {
        if (options.newWindow || options.fullscreen) args.push('-new-window');
        args.push(validated.target);
      } else {
        if (options.newWindow || options.fullscreen) args.push('--new-window');
        if (options.fullscreen) args.push('--start-fullscreen');
        args.push(validated.target);
      }
      const child = spawn(match.exe, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();

      if (options.fullscreen) {
        const hint = String(options.titleHint || parsed.hostname.split('.')[0] || '').trim();
        const timer = setTimeout(() => {
          winControl.ensureFullscreenBrowser(match.processName, hint).catch(() => {});
        }, 1700);
        if (timer.unref) timer.unref();
      }
      return { ok: true, opened: validated.target, browser: match.label };
    }

    // Automatic fallback to the Windows default browser (ShellExecute / explorer.exe)
    const child = spawn('explorer.exe', [validated.target], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();

    if (options.fullscreen) {
      const hint = String(options.titleHint || parsed.hostname.split('.')[0] || '').trim();
      const timer = setTimeout(() => {
        winControl.ensureFullscreenBrowser('', hint).catch(() => {});
      }, 1700);
      if (timer.unref) timer.unref();
    }

    return { ok: true, opened: validated.target, browser: 'Default Browser' };
  }

  openInBrave(rawUrl, options = {}) {
    return this.openUrl(rawUrl, { ...options, browser: options.browser || 'brave' });
  }

  openValidatedUrl(rawUrl) {
    return this.openUrl(rawUrl, { browser: 'brave', newWindow: false, fullscreen: false });
  }

  async launchById(appId) {
    const cfg = configStore.get();
    const custom = (cfg.customApps || []).find((c) => c.id === appId);
    if (custom) {
      if (custom.kind === 'startapp' && custom.appId) {
        const child = spawn('explorer.exe', [`shell:AppsFolder\\${custom.appId}`], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        });
        child.unref();
        return { ok: true, name: custom.name };
      }

      if (custom.kind === 'path') {
        const child = spawn(custom.target, [], { detached: true, stdio: 'ignore', windowsHide: false });
        child.unref();
        return { ok: true, name: custom.name };
      }

      if (custom.kind === 'url') {
        const res = this.openUrl(custom.target, { browser: 'brave', newWindow: false, fullscreen: false });
        return res.ok ? { ok: true, name: custom.name } : res;
      }

      const child = spawn('explorer.exe', [custom.target], { detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
      return { ok: true, name: custom.name };
    }

    if (this.cachedInstalled.length === 0) {
      await this.scanInstalled();
    }
    const installed = this.cachedInstalled.find((a) => a.id === appId);
    if (!installed) {
      return { ok: false, error: 'App not found on this laptop.' };
    }

    const child = spawn('explorer.exe', [`shell:AppsFolder\\${installed.appId}`], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    return { ok: true, name: installed.name };
  }

  async focusProcess(hwnd) {
    const clean = String(hwnd || '').trim();
    if (!/^\d+$/.test(clean)) {
      return { ok: false, error: 'Invalid window handle.' };
    }
    const res = await winControl.focusWindow(clean);
    if (!res?.ok) return { ok: false, error: 'Window could not be focused.' };
    return { ok: true, hwnd: clean };
  }

  async closeProcess(hwnd) {
    const clean = String(hwnd || '').trim();
    if (!/^\d+$/.test(clean)) {
      return { ok: false, error: 'Invalid window handle.' };
    }
    const res = await winControl.closeWindow(clean);
    if (!res?.ok) return { ok: false, error: 'Window could not be closed.' };
    return {
      ok: true,
      hwnd: clean,
      mode: res.mode || 'ended',
      processName: res.processName || '',
    };
  }

  async closeAllApps(includeTray = true) {
    const res = await winControl.closeAllApps(Boolean(includeTray));
    if (!res?.ok) {
      return { ok: false, error: res?.error || 'Could not close open apps.' };
    }
    const names = Array.isArray(res.names) ? res.names : [];
    const summary = names.length > 0
      ? `Closed ${names.length} app${names.length === 1 ? '' : 's'} (${names.slice(0, 4).join(', ')}${names.length > 4 ? '...' : ''}).`
      : 'No open apps or tray leftovers found.';
    return {
      ok: true,
      closedCount: Number(res.closedCount) || names.length,
      killedProcesses: Number(res.killedProcesses) || 0,
      explorerWindowsClosed: Number(res.explorerWindowsClosed) || 0,
      names,
      message: summary,
    };
  }
}

export const appsService = new AppsService();
