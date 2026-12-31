import { ChevronRight, Plus, RefreshCw, Search, Star, Trash2, X, XCircle } from 'lucide-react';
import { api } from '../../api';
import type { AppItem, RunningAppItem } from '../../types';

function appInitials(name: string) {
  const cleaned = name.replace(/^launch\s+/i, '').trim();
  const parts = cleaned.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && cleaned.length > 10) return (parts[0][0] + parts[1][0]).toUpperCase();
  return cleaned.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'AP';
}

const PROCESS_LABELS: Record<string, string> = {
  brave: 'Brave',
  chrome: 'Google Chrome',
  msedge: 'Microsoft Edge',
  firefox: 'Mozilla Firefox',
  explorer: 'File Explorer',
  code: 'Visual Studio Code',
  spotify: 'Spotify',
  discord: 'Discord',
  steam: 'Steam',
  epicgameslauncher: 'Epic Games',
  telegram: 'Telegram',
  whatsapp: 'WhatsApp',
  notepad: 'Notepad',
  windowsterminal: 'Windows Terminal',
  cmd: 'Command Prompt',
  powershell: 'PowerShell',
  applicationframehost: 'Windows App',
};

function friendlyProcessName(processName: string) {
  const key = processName.trim().toLowerCase().replace(/\.exe$/, '');
  return PROCESS_LABELS[key] || processName.replace(/\.exe$/i, '');
}

export function AppsTab({
  apps,
  searchResults,
  searching,
  running,
  appsLoading,
  query,
  addingApp,
  newName,
  newTarget,
  setQuery,
  setAddingApp,
  setNewName,
  setNewTarget,
  setApps,
  setSearchResults,
  setRunning,
  loadApps,
  refreshRunning,
  handleLaunch,
  handleFav,
  handleAddCustom,
  onRequestCloseAll,
  showToast,
}: {
  apps: AppItem[];
  searchResults: AppItem[] | null;
  searching: boolean;
  running: RunningAppItem[];
  appsLoading: boolean;
  query: string;
  addingApp: boolean;
  newName: string;
  newTarget: string;
  setQuery: (q: string) => void;
  setAddingApp: React.Dispatch<React.SetStateAction<boolean>>;
  setNewName: (v: string) => void;
  setNewTarget: (v: string) => void;
  setApps: React.Dispatch<React.SetStateAction<AppItem[]>>;
  setSearchResults: React.Dispatch<React.SetStateAction<AppItem[] | null>>;
  setRunning: React.Dispatch<React.SetStateAction<RunningAppItem[]>>;
  loadApps: (force?: boolean) => void;
  refreshRunning: () => void;
  handleLaunch: (app: AppItem) => void;
  handleFav: (app: AppItem) => void;
  handleAddCustom: (e: React.FormEvent) => void;
  onRequestCloseAll: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const isSearching = query.trim().length > 0;
  const visibleApps = isSearching ? searchResults || [] : apps;
  const sortedApps = [...visibleApps].sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite));

  return (
    <div className="stack-md">
      <div className="row">
        <div style={{ position: 'relative', flex: 1 }}>
          <Search size={16} style={{ position: 'absolute', left: 13, top: 14, opacity: 0.55 }} />
          <input
            className="input-field"
            aria-label="Search all apps on your laptop"
            style={{ paddingLeft: 38, paddingRight: query ? 44 : 15 }}
            placeholder="Search all apps on your laptop..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button type="button" className="input-clear-btn" onClick={() => setQuery('')} aria-label="Clear search">
              <X size={13} strokeWidth={2} />
            </button>
          )}
        </div>
        <button type="button" className="icon-circle-btn" onClick={() => loadApps(true)} title="Refresh apps" aria-label="Refresh apps">
          <RefreshCw size={16} />
        </button>
        <button
          type="button"
          className="icon-circle-btn"
          onClick={() => setAddingApp((v) => !v)}
          title="Add custom app"
          aria-label={addingApp ? 'Close add custom app form' : 'Add custom app'}
          aria-expanded={addingApp}
        >
          <Plus size={18} />
        </button>
      </div>

      {addingApp && (
        <form className="glass-panel stack-sm" onSubmit={handleAddCustom} style={{ padding: 14 }}>
          <div className="row-between">
            <h3 className="panel-heading">Add Custom App, Protocol, or URL</h3>
            <button type="button" className="section-link" onClick={() => setAddingApp(false)}>
              Close
            </button>
          </div>
          <input
            className="input-field"
            aria-label="Custom app display name"
            placeholder="Name (e.g., Netflix, VS Code)"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            required
          />
          <input
            className="input-field"
            aria-label="Custom app target URL, protocol, or executable path"
            placeholder="https://..., spotify:, or C:\\path\\app.exe"
            value={newTarget}
            onChange={(e) => setNewTarget(e.target.value)}
            required
          />
          <button className="pill-btn primary" type="submit">
            Save Launcher
          </button>
        </form>
      )}

      {(appsLoading && !isSearching && apps.length === 0) || (isSearching && searching && !searchResults) ? (
        <div className="empty-box">{isSearching ? 'Searching all installed apps...' : 'Loading favorite apps...'}</div>
      ) : sortedApps.length === 0 ? (
        <div className="empty-box">
          {isSearching
            ? `No apps matched “${query.trim()}”.`
            : 'No favorite apps yet. Search all laptop apps above and tap ★ to add them here.'}
        </div>
      ) : (
        <div className="app-grid">
          {sortedApps.slice(0, 60).map((app) => (
            <div key={app.id} className="app-tile">
              <button
                type="button"
                className="app-tile-launch"
                onClick={() => handleLaunch(app)}
                aria-label={`Launch ${app.name}`}
              >
                <span className="app-icon-squircle" style={{ background: app.color }} aria-hidden="true">
                  {appInitials(app.name)}
                </span>
                <span className="app-name">{app.name}</span>
              </button>
              <button
                type="button"
                className={`app-fav-btn ${app.isFavorite ? 'active' : ''}`}
                onClick={() => handleFav(app)}
                title={app.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
                aria-label={app.isFavorite ? `Remove ${app.name} from Favorites` : `Add ${app.name} to Favorites`}
                aria-pressed={app.isFavorite}
              >
                <Star size={12} fill={app.isFavorite ? '#d4a13e' : 'none'} />
              </button>
              {app.isCustom && (
                <button
                  type="button"
                  className="app-del-btn"
                  onClick={async () => {
                    await api.removeCustomApp(app.id);
                    setApps((prev) => prev.filter((x) => x.id !== app.id));
                    setSearchResults((prev) => (prev ? prev.filter((x) => x.id !== app.id) : prev));
                  }}
                  title="Remove from menu"
                  aria-label={`Remove custom app ${app.name}`}
                >
                  <Trash2 size={11} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {running.length > 0 && (
        <section aria-labelledby="open-windows-title">
          <h3 id="open-windows-title" className="panel-heading" style={{ marginBottom: 8 }}>
            Open Windows ({running.length})
          </h3>
          <div className="list-stack">
            {running.map((win) => {
              const friendlyName = friendlyProcessName(win.processName);
              const windowName = win.title?.trim() || friendlyName;
              return (
                <div className="list-row" key={win.hwnd}>
                  <div className="list-row-info">
                    <div className="list-row-title">{windowName}</div>
                    <div className="list-row-sub">{friendlyName}</div>
                  </div>
                  <div className="row" style={{ gap: 8, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="pill-btn"
                      style={{ padding: '7px 13px', fontSize: 12.5 }}
                      aria-label={`Focus ${windowName}`}
                      onClick={() =>
                        api
                          .focusWindow(win.hwnd)
                          .then(() => {
                            showToast('Window focused', 'success');
                            window.setTimeout(refreshRunning, 400);
                          })
                          .catch(() => showToast('Could not focus window', 'error'))
                      }
                    >
                      Focus
                    </button>
                    <button
                      type="button"
                      className="window-close-btn"
                      aria-label={`Close and end task for ${windowName}`}
                      title="Close & End Task"
                      onClick={() =>
                        api
                          .closeWindow(win.hwnd)
                          .then((res) => {
                            setRunning((prev) => prev.filter((x) => x.hwnd !== win.hwnd));
                            showToast(res.mode === 'ended' ? `Ended ${friendlyName}` : `Closed ${friendlyName}`, 'info');
                            window.setTimeout(refreshRunning, 550);
                          })
                          .catch(() => showToast('Could not close window', 'error'))
                      }
                    >
                      <X size={16} strokeWidth={2.4} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="sheet-group" style={{ marginTop: 4 }}>
        <button type="button" className="sheet-row" onClick={onRequestCloseAll}>
          <span className="sheet-row-icon tone-danger">
            <XCircle size={18} strokeWidth={1.8} />
          </span>
          <span className="sheet-row-text">
            <span className="sheet-row-title tone-danger-text">Close All Open Apps</span>
            <span className="sheet-row-sub">End open windows and background tray tasks</span>
          </span>
          <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
        </button>
      </div>
    </div>
  );
}
