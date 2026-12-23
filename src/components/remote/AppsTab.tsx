import { ChevronRight, Plus, RefreshCw, Search, Star, Trash2, X, XCircle } from 'lucide-react';
import { api } from '../../api';
import type { AppItem, RunningAppItem } from '../../types';

function appInitials(name: string) {
  const cleaned = name.replace(/^launch\s+/i, '').trim();
  const parts = cleaned.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && cleaned.length > 10) return (parts[0][0] + parts[1][0]).toUpperCase();
  return cleaned.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'AP';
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
            style={{ paddingLeft: 38, paddingRight: query ? 36 : 15 }}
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
        <button className="icon-circle-btn" onClick={() => loadApps(true)} title="Refresh apps">
          <RefreshCw size={16} />
        </button>
        <button className="icon-circle-btn" onClick={() => setAddingApp((v) => !v)} title="Add custom app">
          <Plus size={18} />
        </button>
      </div>

      {addingApp && (
        <form className="glass-panel stack-sm" onSubmit={handleAddCustom} style={{ padding: 14 }}>
          <div className="row-between">
            <strong style={{ fontSize: 13.5 }}>Add Custom App, Protocol, or URL</strong>
            <button type="button" className="section-link" onClick={() => setAddingApp(false)}>
              Close
            </button>
          </div>
          <input
            className="input-field"
            placeholder="Name (e.g., Netflix, VS Code)"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            required
          />
          <input
            className="input-field"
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
            <div key={app.id} className="app-tile" onClick={() => handleLaunch(app)} role="button" tabIndex={0}>
              <button
                className={`app-fav-btn ${app.isFavorite ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleFav(app);
                }}
                title={app.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
              >
                <Star size={12} fill={app.isFavorite ? '#d4a13e' : 'none'} />
              </button>
              {app.isCustom && (
                <button
                  className="app-del-btn"
                  onClick={async (e) => {
                    e.stopPropagation();
                    await api.removeCustomApp(app.id);
                    setApps((prev) => prev.filter((x) => x.id !== app.id));
                    setSearchResults((prev) => (prev ? prev.filter((x) => x.id !== app.id) : prev));
                  }}
                  title="Remove from menu"
                >
                  <Trash2 size={11} />
                </button>
              )}
              <div className="app-icon-squircle" style={{ background: app.color }}>
                {appInitials(app.name)}
              </div>
              <span className="app-name">{app.name}</span>
            </div>
          ))}
        </div>
      )}

      {running.length > 0 && (
        <div>
          <div className="muted" style={{ fontWeight: 650, marginBottom: 8 }}>
            Open Windows ({running.length})
          </div>
          <div className="list-stack">
            {running.map((win) => (
              <div className="list-row" key={win.hwnd}>
                <div className="list-row-info">
                  <div className="list-row-title">{win.title}</div>
                  <div className="list-row-sub">{win.processName}</div>
                </div>
                <div className="row" style={{ gap: 8, flexShrink: 0 }}>
                  <button
                    className="pill-btn"
                    style={{ padding: '7px 13px', fontSize: 12.5 }}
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
                    aria-label={`Close and end task for ${win.processName}`}
                    title="Close & End Task"
                    onClick={() =>
                      api
                        .closeWindow(win.hwnd)
                        .then((res) => {
                          setRunning((prev) => prev.filter((x) => x.hwnd !== win.hwnd));
                          showToast(res.mode === 'ended' ? `Ended ${win.processName}` : `Closed ${win.processName}`, 'info');
                          window.setTimeout(refreshRunning, 550);
                        })
                        .catch(() => showToast('Could not close window', 'error'))
                    }
                  >
                    <X size={16} strokeWidth={2.4} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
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
