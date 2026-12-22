import { useEffect, useState } from 'react';
import { Plus, RefreshCw, Search, Star, Trash2, X } from 'lucide-react';
import { api } from '../api';
import type { AppItem, RunningAppItem } from '../types';

function appInitials(name: string) {
  const cleaned = name.replace(/^launch\s+/i, '').trim();
  const parts = cleaned.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && cleaned.length > 10) return (parts[0][0] + parts[1][0]).toUpperCase();
  return cleaned.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'AP';
}

export function AppsView({
  showToast,
}: {
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [apps, setApps] = useState<AppItem[]>([]);
  const [running, setRunning] = useState<RunningAppItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTarget, setNewTarget] = useState('');

  const load = async (refresh = false) => {
    setLoading(true);
    try {
      const res = await api.getApps(refresh);
      setApps(res.apps);
      setRunning(res.running);
    } catch {
      showToast('Failed to load laptop apps', 'error');
    } finally {
      setLoading(false);
    }
  };

  const refreshRunning = async () => {
    try {
      const res = await api.getRunningWindows();
      setRunning(res.running);
    } catch {
      // Ignore transient poll errors
    }
  };

  useEffect(() => {
    load(false);
    const timer = window.setInterval(refreshRunning, 3000);
    return () => window.clearInterval(timer);
  }, []);

  const categories = ['All', 'Favorites', ...Array.from(new Set(apps.map((a) => a.category)))];

  const visible = apps.filter((a) => {
    const q = query.trim().toLowerCase();
    const matchesQ = !q || a.name.toLowerCase().includes(q) || a.category.toLowerCase().includes(q);
    if (!matchesQ) return false;
    if (category === 'All') return true;
    if (category === 'Favorites') return a.isFavorite;
    return a.category === category;
  });

  const handleLaunch = async (app: AppItem) => {
    try {
      const res = await api.launchApp(app.id);
      showToast(`Launching ${res.name}`, 'success');
      window.setTimeout(() => load(false), 1600);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Launch failed', 'error');
    }
  };

  const handleFav = async (appId: string) => {
    try {
      const res = await api.toggleFavorite(appId);
      setApps((prev) => prev.map((a) => (a.id === appId ? { ...a, isFavorite: res.isFavorite } : a)));
    } catch {
      showToast('Failed to update favorite', 'error');
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.addCustomApp({ name: newName, target: newTarget });
      setApps((prev) => [res.app, ...prev]);
      setNewName('');
      setNewTarget('');
      setShowAdd(false);
      showToast(`Added ${res.app.name}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add app', 'error');
    }
  };

  return (
    <div className="stack-md">
      <div className="row">
        <div style={{ position: 'relative', flex: 1 }}>
          <Search size={17} style={{ position: 'absolute', left: 14, top: 14, opacity: 0.55 }} />
          <input
            className="input-field"
            style={{ paddingLeft: 42 }}
            placeholder="Search selected apps..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button className="icon-circle-btn" onClick={() => load(true)} title="Refresh apps & windows">
          <RefreshCw size={16} />
        </button>
        <button className="icon-circle-btn" onClick={() => setShowAdd((v) => !v)} title="Add app or URL">
          <Plus size={18} />
        </button>
      </div>

      {showAdd && (
        <form className="glass-panel stack-sm" onSubmit={handleAdd}>
          <div className="row-between">
            <strong>Add Custom App or Link</strong>
            <button type="button" className="icon-circle-btn" style={{ width: 32, height: 32 }} onClick={() => setShowAdd(false)}>
              <X size={15} />
            </button>
          </div>
          <div className="stack-sm">
            <input
              className="input-field"
              placeholder="Display name (e.g., Prime Video)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
            />
            <input
              className="input-field"
              placeholder="https://..., spotify:, vscode:, or C:\\path\\file.exe"
              value={newTarget}
              onChange={(e) => setNewTarget(e.target.value)}
              required
            />
            <button className="pill-btn primary" type="submit">
              Save Custom Launcher
            </button>
          </div>
        </form>
      )}

      <div className="filter-row">
        {categories.map((cat) => (
          <button
            key={cat}
            className={`filter-pill ${category === cat ? 'active' : ''}`}
            onClick={() => setCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      {loading && apps.length === 0 ? (
        <div className="empty-box">Discovering apps installed on your laptop...</div>
      ) : visible.length === 0 ? (
        <div className="empty-box">No matching apps found.</div>
      ) : (
        <div className="app-grid">
          {visible.map((app) => (
            <div key={app.id} className="app-tile" role="button" tabIndex={0} onClick={() => handleLaunch(app)}>
              <button
                className={`app-fav-btn ${app.isFavorite ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleFav(app.id);
                }}
                aria-label="Favorite"
              >
                <Star size={12} fill={app.isFavorite ? '#fbbf24' : 'none'} />
              </button>
              {app.isCustom && (
                <button
                  className="app-del-btn"
                  onClick={async (e) => {
                    e.stopPropagation();
                    await api.removeCustomApp(app.id);
                    setApps((prev) => prev.filter((x) => x.id !== app.id));
                  }}
                  aria-label="Remove"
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
        <div className="glass-panel stack-sm">
          <div className="row-between">
            <strong style={{ fontSize: 16 }}>Running Windows</strong>
            <span className="muted">{running.length} active</span>
          </div>
          <div className="list-stack">
            {running.map((win) => (
              <div className="list-row" key={win.hwnd}>
                <div className="list-row-info">
                  <div className="list-row-title">{win.title}</div>
                  <div className="list-row-sub">{win.processName}</div>
                </div>
                <div className="row">
                  <button
                    className="pill-btn"
                    style={{ padding: '6px 12px', fontSize: 12 }}
                    onClick={() =>
                      api
                        .focusProcess(win.hwnd)
                        .then(() => {
                          showToast('Focused window', 'success');
                          window.setTimeout(refreshRunning, 400);
                        })
                        .catch(() => showToast('Could not focus window', 'error'))
                    }
                  >
                    Focus
                  </button>
                  <button
                    className="pill-btn"
                    style={{ padding: '6px 12px', fontSize: 12, color: '#fca5a5' }}
                    onClick={() =>
                      api
                        .closeProcess(win.hwnd)
                        .then(() => {
                          showToast('Closed window', 'info');
                          setRunning((prev) => prev.filter((x) => x.hwnd !== win.hwnd));
                          window.setTimeout(refreshRunning, 600);
                        })
                        .catch(() => showToast('Could not close window', 'error'))
                    }
                  >
                    Close
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
