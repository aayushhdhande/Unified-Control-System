import { useEffect, useState } from 'react';
import {
  BatteryCharging,
  Bluetooth,
  Check,
  Cloud,
  Copy,
  Download,
  Globe,
  KeyRound,
  Laptop,
  Moon,
  Plus,
  QrCode,
  RefreshCw,
  Shield,
  Smartphone,
  Sun,
  Trash2,
  Wifi,
} from 'lucide-react';
import { api, getLocalDeviceName, getStoredToken, setLocalDeviceName } from '../api';
import {
  deleteHostProfile,
  getActiveProfileId,
  loadHostProfiles,
  setActiveProfileId,
  upsertHostProfile,
} from '../services/profiles';
import type {
  ApiKeyItem,
  BrowserId,
  ClientRole,
  ConnectionEndpoint,
  HostProfile,
  ThemeId,
  UnifiedState,
  UpdateCheckResult,
  UpdatePullResult,
  WakeDeviceItem,
} from '../types';
import { InstallSheet } from './HomeSheets';

export type AppearanceMode = 'dark' | 'light';

const THEMES: { id: ThemeId; label: string; bg: string }[] = [
  {
    id: 'oled',
    label: 'Deep Black',
    bg: '#000000',
  },
  {
    id: 'midnight',
    label: 'Titanium',
    bg: 'radial-gradient(circle at 22% 16%, #3872c6 0%, transparent 60%), radial-gradient(circle at 82% 86%, #5c429e 0%, transparent 62%), linear-gradient(155deg, #0c1426 0%, #111122 100%)',
  },
  {
    id: 'twilight',
    label: 'Slate',
    bg: 'radial-gradient(circle at 20% 14%, #367ee0 0%, transparent 60%), radial-gradient(circle at 84% 78%, #389ac4 0%, transparent 58%), linear-gradient(160deg, #0a1428 0%, #100f24 100%)',
  },
  {
    id: 'aurora',
    label: 'Mineral',
    bg: 'radial-gradient(circle at 18% 16%, #1c9a94 0%, transparent 60%), radial-gradient(circle at 82% 82%, #2c70b2 0%, transparent 62%), linear-gradient(160deg, #07191c 0%, #0a1418 100%)',
  },
  {
    id: 'dusk',
    label: 'Graphite',
    bg: 'radial-gradient(circle at 20% 16%, #a44e78 0%, transparent 60%), radial-gradient(circle at 82% 76%, #ba6c40 0%, transparent 58%), linear-gradient(160deg, #170e1c 0%, #0e0a14 100%)',
  },
  {
    id: 'morning',
    label: 'Silver',
    bg: 'radial-gradient(circle at 22% 18%, #ffffff 0%, transparent 58%), linear-gradient(140deg, #b8c2d6 0%, #dde2ec 54%, #ece6de 100%)',
  },
];

export interface PwaSettingsState {
  isStandalone: boolean;
  isIos: boolean;
  isSecure: boolean;
  swSupported: boolean;
  canPromptInstall: boolean;
  triggerInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

export interface ConnectionSettingsState {
  mode: 'direct' | 'relay' | 'fallback' | 'reconnecting' | 'offline';
  activeEndpoint: ConnectionEndpoint;
  endpoints: ConnectionEndpoint[];
  blockedLocalEndpoints: ConnectionEndpoint[];
  manualEndpoint: string;
  probing: boolean;
  probeAndSwitch: (notifySwitch?: boolean, includeRelay?: boolean) => Promise<ConnectionEndpoint | null>;
  selectEndpoint: (url: string) => Promise<void>;
  switchHostProfile?: (url: string, token: string) => Promise<void>;
}

function TransportIcon({ transport }: { transport: ConnectionEndpoint['transport'] }) {
  if (transport === 'bluetooth') return <Bluetooth size={15} strokeWidth={1.85} />;
  if (transport === 'relay') return <Cloud size={15} strokeWidth={1.85} />;
  if (transport === 'mdns' || transport === 'ethernet' || transport === 'other') return <Globe size={15} strokeWidth={1.85} />;
  return <Wifi size={15} strokeWidth={1.85} />;
}

export function SettingsView({
  state,
  isHost,
  appearance,
  pwa,
  connection,
  onAppearanceChange,
  onOpenPair,
  onThemeChange,
  onRenameThisDevice,
  onRefresh,
  showToast,
}: {
  state: UnifiedState;
  isHost: boolean;
  appearance: AppearanceMode;
  pwa: PwaSettingsState;
  connection: ConnectionSettingsState;
  onAppearanceChange: (mode: AppearanceMode) => void;
  onOpenPair: () => void;
  onThemeChange: (theme: ThemeId) => void;
  onRenameThisDevice: (name: string) => void;
  onRefresh: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [homeName, setHomeName] = useState(state.config.homeName);
  const [laptopName, setLaptopName] = useState(state.config.laptopDevice.name);
  const [thisDeviceName, setThisDeviceName] = useState(getLocalDeviceName());
  const [delaySec, setDelaySec] = useState(state.config.shutdownDelaySec);
  const [instantLock, setInstantLock] = useState(state.config.instantLock);
  const [preferredBrowser, setPreferredBrowser] = useState<BrowserId>(state.config.preferredBrowser || 'brave');
  const [relayUrl, setRelayUrl] = useState(state.config.relayUrl || '');
  const [batEnabled, setBatEnabled] = useState(Boolean(state.config.batteryAlerts?.enabled));
  const [batLow, setBatLow] = useState(state.config.batteryAlerts?.lowThreshold ?? 20);
  const [batHigh, setBatHigh] = useState(state.config.batteryAlerts?.highThreshold ?? 100);
  const [installSheetOpen, setInstallSheetOpen] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeyRole, setNewKeyRole] = useState<ClientRole>('media_only');
  const [createdKey, setCreatedKey] = useState('');

  const [profiles, setProfiles] = useState<HostProfile[]>(() => loadHostProfiles());
  const [activeProfId, setActiveProfId] = useState(() => getActiveProfileId());
  const [profMac, setProfMac] = useState('');

  const [wolName, setWolName] = useState('');
  const [wolMac, setWolMac] = useState('');

  const [updateCheck, setUpdateCheck] = useState<UpdateCheckResult | null>(null);
  const [updatePullResult, setUpdatePullResult] = useState<UpdatePullResult | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [pullingUpdates, setPullingUpdates] = useState(false);

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    setUpdatePullResult(null);
    try {
      const res = await api.checkUpdates();
      setUpdateCheck(res);
      if (!res.ok) {
        showToast(res.error || 'Update check failed', 'error');
      } else if (res.updatesAvailable) {
        showToast(res.message || 'Updates available on GitHub', 'info');
      } else {
        showToast(res.message || 'Up to date', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not check for updates', 'error');
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handlePullUpdates = async () => {
    setPullingUpdates(true);
    try {
      const res = await api.pullUpdates();
      setUpdatePullResult(res);
      if (!res.ok) {
        showToast(res.error || 'Update failed', 'error');
      } else {
        showToast(res.message || 'Updated successfully', 'success');
        setUpdateCheck((prev) =>
          prev
            ? {
                ...prev,
                localCommit: res.currentCommit || prev.localCommit,
                behindCount: 0,
                updatesAvailable: false,
                commits: [],
                message: `Up to date (${res.branch || prev.branch || 'main'} @ ${res.currentCommit || prev.localCommit}).`,
              }
            : null
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not pull updates', 'error');
    } finally {
      setPullingUpdates(false);
    }
  };

  useEffect(() => {
    if (!isHost) return;
    api
      .listApiKeys()
      .then((res) => setApiKeys(res.apiKeys || []))
      .catch(() => {});
  }, [isHost]);

  useEffect(() => {
    if (!justSaved) return;
    const timer = window.setTimeout(() => setJustSaved(false), 2400);
    return () => window.clearTimeout(timer);
  }, [justSaved]);

  const saveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setLocalDeviceName(thisDeviceName);
      onRenameThisDevice(thisDeviceName);
      await api.updateSettings({
        homeName,
        laptopName,
        shutdownDelaySec: delaySec,
        instantLock,
        preferredBrowser,
        batteryAlerts: {
          enabled: batEnabled,
          lowThreshold: batLow,
          highThreshold: batHigh,
        },
        relayUrl: relayUrl.trim(),
      });
      onRefresh();
      setJustSaved(true);
      showToast('Settings saved', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save', 'error');
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyLabel.trim()) return;
    try {
      const res = await api.createApiKey(newKeyLabel.trim(), newKeyRole);
      setCreatedKey(res.key);
      setApiKeys((prev) => [...prev, res.apiKey]);
      setNewKeyLabel('');
      showToast('API key created — copy it now', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create API key', 'error');
    }
  };

  const saveCurrentAsProfile = () => {
    const id = `prof-${Date.now()}`;
    const url = connection.activeEndpoint.url || window.location.origin;
    const next = upsertHostProfile({
      id,
      name: state.config.laptopDevice.name,
      url,
      token: getStoredToken(),
      mac: profMac.trim() || undefined,
      endpoints: connection.endpoints,
    });
    setProfiles(next);
    setActiveProfileId(id);
    setActiveProfId(id);
    setProfMac('');
    showToast(`Saved profile for ${state.config.laptopDevice.name}`, 'success');
  };

  const addWakeDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wolName.trim() || !wolMac.trim()) return;
    const next: WakeDeviceItem[] = [
      ...(state.config.wakeDevices || []),
      { id: `wol-${Date.now()}`, name: wolName.trim(), mac: wolMac.trim(), broadcast: '255.255.255.255' },
    ];
    try {
      await api.updateSettings({ wakeDevices: next });
      setWolName('');
      setWolMac('');
      onRefresh();
      showToast('Added Wake-on-LAN device', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save device', 'error');
    }
  };

  return (
    <div className="settings-view stack-md">
      <section className="settings-group" aria-labelledby="settings-appearance-heading">
        <h2 id="settings-appearance-heading" className="settings-group-title">
          Appearance
        </h2>
        <div className="settings-grid">
          {/* Appearance Toggle */}
          <div className="glass-panel stack-sm">
            <div className="row-between">
              <div>
                <h3 className="panel-title">Appearance</h3>
                <div className="muted" style={{ marginTop: 2 }}>
                  Translucent materials — saved on this device
                </div>
              </div>
              <span className="tile-badge-pill">{appearance === 'dark' ? 'Dark' : 'Light'}</span>
            </div>
            <div className="appearance-toggle" role="group" aria-label="Appearance Mode">
              <button
                type="button"
                className={appearance === 'dark' ? 'active' : ''}
                aria-pressed={appearance === 'dark'}
                onClick={() => onAppearanceChange('dark')}
              >
                <Moon size={16} strokeWidth={1.85} aria-hidden="true" />
                Dark
              </button>
              <button
                type="button"
                className={appearance === 'light' ? 'active' : ''}
                aria-pressed={appearance === 'light'}
                onClick={() => onAppearanceChange('light')}
              >
                <Sun size={16} strokeWidth={1.85} aria-hidden="true" />
                Light
              </button>
            </div>
          </div>

          {/* Wallpaper Themes */}
          <div className="glass-panel stack-sm">
            <div>
              <h3 className="panel-title">Room Ambient Wash</h3>
              <div className="muted" style={{ marginTop: 2 }}>
                Subtle tonal background behind Home and Devices
              </div>
            </div>
            <div className="theme-grid">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`theme-swatch ${state.config.theme === t.id ? 'active' : ''}`}
                  style={{ background: t.bg, color: t.id === 'morning' ? '#1c1c1e' : '#f5f5f7' }}
                  aria-pressed={state.config.theme === t.id}
                  onClick={() => onThemeChange(t.id)}
                >
                  <span>{t.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="settings-group" aria-labelledby="settings-workspace-heading">
        <h2 id="settings-workspace-heading" className="settings-group-title">
          Workspace &amp; Connection
        </h2>
        <div className="settings-grid">
      {/* Workspace, Browser, Battery Alerts & Safety */}
      <form className="glass-panel stack-sm" onSubmit={saveGeneral}>
        <h3 className="panel-title">Workspace &amp; Safety</h3>

        <label className="stack-sm" style={{ gap: 5 }}>
          <span className="muted">Home / Room Name</span>
          <input className="input-field" value={homeName} onChange={(e) => setHomeName(e.target.value)} />
        </label>

        <label className="stack-sm" style={{ gap: 5 }}>
          <span className="muted">Primary Laptop Name</span>
          <input className="input-field" value={laptopName} onChange={(e) => setLaptopName(e.target.value)} />
        </label>

        <label className="stack-sm" style={{ gap: 5 }}>
          <span className="muted">This Browser&apos;s Device Name</span>
          <input className="input-field" value={thisDeviceName} onChange={(e) => setThisDeviceName(e.target.value)} />
        </label>

        <label className="stack-sm" style={{ gap: 5 }}>
          <span className="muted">Preferred Browser for Links</span>
          <select
            className="input-field"
            value={preferredBrowser}
            onChange={(e) => setPreferredBrowser(e.target.value as BrowserId)}
          >
            <option value="brave">Brave Browser</option>
            <option value="default">Windows Default Browser</option>
            <option value="chrome">Google Chrome</option>
            <option value="edge">Microsoft Edge</option>
            <option value="firefox">Firefox</option>
          </select>
        </label>

        <label className="stack-sm" style={{ gap: 5 }}>
          <span className="muted">Shutdown / Restart Grace Timer (seconds)</span>
          <input
            className="input-field"
            type="number"
            min={5}
            max={120}
            value={delaySec}
            onChange={(e) => setDelaySec(Number(e.target.value))}
          />
        </label>

        <label className="row checkbox-row" style={{ cursor: 'pointer', paddingTop: 4 }}>
          <input type="checkbox" checked={instantLock} onChange={(e) => setInstantLock(e.target.checked)} />
          <span style={{ fontSize: 14 }}>Lock laptop immediately without confirmation prompt</span>
        </label>

        {/* Battery Threshold Alerts */}
        <div className="stack-sm" style={{ paddingTop: 6, borderTop: '1px solid var(--hairline)' }}>
          <label className="row checkbox-row" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={batEnabled} onChange={(e) => setBatEnabled(e.target.checked)} />
            <BatteryCharging size={15} />
            <span style={{ fontSize: 14 }}>Battery threshold alerts</span>
          </label>
          {batEnabled && (
            <div className="row" style={{ gap: 10 }}>
              <label className="stack-sm" style={{ flex: 1, gap: 4 }}>
                <span className="muted" style={{ fontSize: 12 }}>Low Alert: {batLow}%</span>
                <input type="range" min={5} max={50} value={batLow} onChange={(e) => setBatLow(Number(e.target.value))} />
              </label>
              <label className="stack-sm" style={{ flex: 1, gap: 4 }}>
                <span className="muted" style={{ fontSize: 12 }}>High Alert: {batHigh}%</span>
                <input type="range" min={60} max={100} value={batHigh} onChange={(e) => setBatHigh(Number(e.target.value))} />
              </label>
            </div>
          )}
        </div>

        <label className="stack-sm" style={{ gap: 5 }}>
          <span className="muted">Optional Remote / Cloud Relay URL</span>
          <input
            className="input-field"
            placeholder="https://my-laptop.ts.net (optional)"
            value={relayUrl}
            onChange={(e) => setRelayUrl(e.target.value)}
          />
        </label>

        <div className="row" style={{ marginTop: 6, alignSelf: 'flex-start' }}>
          <button className="pill-btn primary" type="submit">
            {justSaved ? <Check size={16} strokeWidth={2.2} aria-hidden="true" /> : null}
            {justSaved ? 'Preferences Saved' : 'Save Preferences'}
          </button>
        </div>
      </form>

      {/* Local-First Connection & Fallback */}
      <div className="glass-panel stack-sm">
        <div className="row-between">
          <div style={{ minWidth: 0 }}>
            <h3 className="panel-title">Connection &amp; Fallback</h3>
            <div className="muted" style={{ marginTop: 2 }}>
              Prefers direct Wi-Fi or Bluetooth/Hotspot tether over cloud relays
            </div>
          </div>
          <span className={`tile-badge-pill ${connection.mode === 'offline' ? '' : 'online'}`}>
            {connection.mode === 'offline'
              ? 'Offline'
              : connection.mode === 'reconnecting'
                ? 'Reconnecting'
                : connection.activeEndpoint.label}
          </span>
        </div>

        <div className="list-stack" style={{ marginTop: 2 }}>
          {connection.endpoints.map((ep) => {
            const isActive = connection.activeEndpoint.url === ep.url;
            return (
              <button
                key={ep.url}
                type="button"
                className="list-row"
                aria-pressed={isActive}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  borderColor: isActive ? 'var(--hairline-strong)' : undefined,
                  cursor: 'pointer',
                }}
                onClick={() => connection.selectEndpoint(isActive ? '' : ep.url)}
              >
                <div className="sheet-row-icon" style={{ width: 34, height: 34 }}>
                  <TransportIcon transport={ep.transport} />
                </div>
                <div className="list-row-info">
                  <div className="list-row-title">{ep.label}</div>
                  <div className="list-row-sub" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                      {ep.host}
                    </span>
                    {typeof ep.latencyMs === 'number' && (
                      <span style={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                        · {ep.latencyMs} ms
                      </span>
                    )}
                  </div>
                </div>
                <span className={`tile-badge-pill ${isActive ? 'online' : ''}`}>
                  {isActive ? 'Active' : ep.reachable === false ? 'Offline' : 'Use'}
                </span>
              </button>
            );
          })}
        </div>

        {connection.blockedLocalEndpoints.length > 0 && (
          <div className="muted" style={{ fontSize: 12, lineHeight: 1.45 }}>
            Browsers block silent HTTP Wi-Fi probes from an HTTPS relay page. Open direct local control directly:{' '}
            <a href={connection.blockedLocalEndpoints[0].url} style={{ color: 'var(--ink)', textDecoration: 'underline' }}>
              {connection.blockedLocalEndpoints[0].url}
            </a>
          </div>
        )}

        <div className="row" style={{ gap: 8, marginTop: 2 }}>
          <button
            type="button"
            className="pill-btn pill-sm"
            disabled={connection.probing}
            onClick={() => {
              connection.probeAndSwitch(true, true).then((best) => {
                if (best) showToast(`Best path: ${best.label} (${best.latencyMs ?? '?'} ms)`, 'success');
                else showToast('No reachable endpoint found', 'error');
              });
            }}
          >
            <RefreshCw size={14} strokeWidth={1.85} />
            {connection.probing ? 'Scanning…' : 'Scan & Fallback'}
          </button>
          {connection.manualEndpoint && (
            <button type="button" className="pill-btn pill-sm" onClick={() => connection.selectEndpoint('')}>
              Reset to Auto
            </button>
          )}
        </div>
      </div>

      {/* Multi-PC Profiles & Wake-on-LAN */}
      <div className="glass-panel stack-sm">
        <div className="row-between">
          <div className="row" style={{ gap: 7 }}>
            <Laptop size={17} aria-hidden="true" />
            <h3 className="panel-title">Multi-PC Profiles &amp; Wake-on-LAN</h3>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <input
            className="input-field"
            aria-label="MAC address for saved host profile (optional)"
            placeholder="MAC address (optional AA:BB:CC:DD:EE:FF)"
            value={profMac}
            onChange={(e) => setProfMac(e.target.value)}
          />
          <button type="button" className="pill-btn pill-sm" style={{ flexShrink: 0 }} onClick={saveCurrentAsProfile}>
            <Plus size={14} aria-hidden="true" />
            Save Host
          </button>
        </div>
        {profiles.length > 0 && (
          <div className="list-stack">
            {profiles.map((p) => (
              <div className="list-row" key={p.id}>
                <div className="list-row-info">
                  <div className="list-row-title">{p.name}</div>
                  <div className="list-row-sub">{p.url}{p.mac ? ` · ${p.mac}` : ''}</div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {connection.switchHostProfile && (
                    <button
                      type="button"
                      className={`pill-btn pill-sm ${activeProfId === p.id ? 'primary' : ''}`}
                      onClick={() => {
                        setActiveProfileId(p.id);
                        setActiveProfId(p.id);
                        connection.switchHostProfile?.(p.url, p.token);
                      }}
                    >
                      {activeProfId === p.id ? 'Current' : 'Switch'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-circle-btn tone-danger"
                    aria-label={`Delete saved host profile ${p.name}`}
                    title={`Delete ${p.name}`}
                    onClick={() => setProfiles(deleteHostProfile(p.id))}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <form className="row-wrap" style={{ gap: 8, marginTop: 4 }} onSubmit={addWakeDevice}>
          <input
            className="input-field"
            aria-label="Wake-on-LAN device name"
            style={{ flex: 1, minWidth: 140 }}
            placeholder="Other PC name"
            value={wolName}
            onChange={(e) => setWolName(e.target.value)}
          />
          <input
            className="input-field"
            aria-label="Wake-on-LAN MAC address"
            style={{ flex: 1, minWidth: 140 }}
            placeholder="MAC address"
            value={wolMac}
            onChange={(e) => setWolMac(e.target.value)}
          />
          <button type="submit" className="pill-btn pill-sm" style={{ flexShrink: 0 }}>Add WoL</button>
        </form>
      </div>
        </div>
      </section>

      {/* Scoped API Keys for Shortcuts / Tasker */}
      {isHost && (
        <section className="settings-group" aria-labelledby="settings-host-heading">
          <h2 id="settings-host-heading" className="settings-group-title">
            Host &amp; Automation
          </h2>
          <div className="settings-grid">
        <div className="glass-panel stack-sm">
          <div className="row" style={{ gap: 7 }}>
            <KeyRound size={17} aria-hidden="true" />
            <h3 className="panel-title">Shortcuts &amp; Tasker API Keys</h3>
          </div>
          <form className="row-wrap" style={{ gap: 8 }} onSubmit={handleCreateKey}>
            <input
              className="input-field"
              aria-label="New API key label"
              style={{ flex: 1, minWidth: 150 }}
              placeholder="Key label (e.g., iOS Bedtime Shortcut)"
              value={newKeyLabel}
              onChange={(e) => setNewKeyLabel(e.target.value)}
            />
            <select
              className="input-field"
              aria-label="New API key permission role"
              style={{ width: 'auto' }}
              value={newKeyRole}
              onChange={(e) => setNewKeyRole(e.target.value as ClientRole)}
            >
              <option value="media_only">Media Only</option>
              <option value="full">Full Control</option>
              <option value="admin">Admin</option>
            </select>
            <button type="submit" className="pill-btn primary pill-sm">Create</button>
          </form>
          {createdKey && (
            <div className="row-between" style={{ padding: '10px 12px', borderRadius: 12, background: 'rgba(48,209,88,0.12)', border: '1px solid rgba(48,209,88,0.28)' }}>
              <code style={{ fontSize: 12, wordBreak: 'break-all' }}>{createdKey}</code>
              <button
                type="button"
                className="icon-circle-btn"
                style={{ flexShrink: 0 }}
                aria-label="Copy new API key"
                title="Copy API key"
                onClick={() => {
                  navigator.clipboard?.writeText(createdKey).catch(() => {});
                  showToast('API key copied', 'success');
                }}
              >
                <Copy size={14} />
              </button>
            </div>
          )}
          {apiKeys.length > 0 && (
            <div className="list-stack">
              {apiKeys.map((k) => (
                <div className="list-row" key={k.id}>
                  <div className="list-row-info">
                    <div className="list-row-title">{k.label}</div>
                    <div className="list-row-sub">{k.prefix}… · {k.role}</div>
                  </div>
                  <button
                    type="button"
                    className="icon-circle-btn tone-danger"
                    aria-label={`Revoke API key ${k.label}`}
                    title={`Revoke ${k.label}`}
                    onClick={() =>
                      api.revokeApiKey(k.id).then(() => {
                        setApiKeys((prev) => prev.filter((x) => x.id !== k.id));
                        showToast('API key revoked', 'info');
                      })
                    }
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Software Updates (Host Laptop Only — GitHub Repo Check & Pull) */}
        <div className="glass-panel stack-sm">
          <div className="row-between">
            <div style={{ minWidth: 0 }}>
              <h3 className="panel-title">Software Updates</h3>
              <div className="muted" style={{ marginTop: 2 }}>
                {updateCheck
                  ? updateCheck.ok
                    ? `${updateCheck.branch || 'main'}${updateCheck.localCommit ? ` · ${updateCheck.localCommit}` : ''} — ${updateCheck.message}`
                    : updateCheck.error || 'Update check failed'
                  : 'Check GitHub for new commits and pull updates into this laptop'}
              </div>
            </div>
            <button
              type="button"
              className="pill-btn pill-sm"
              style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
              disabled={checkingUpdates || pullingUpdates}
              onClick={handleCheckUpdates}
            >
              <RefreshCw size={14} strokeWidth={1.85} className={checkingUpdates ? 'spin' : ''} />
              {checkingUpdates ? 'Checking…' : 'Check for Updates'}
            </button>
          </div>

          {updateCheck?.ok && updateCheck.updatesAvailable && (
            <div className="stack-sm" style={{ gap: 8 }}>
              {Array.isArray(updateCheck.commits) && updateCheck.commits.length > 0 && (
                <div className="list-stack">
                  {updateCheck.commits.slice(0, 6).map((c) => (
                    <div className="list-row" key={c.sha} style={{ padding: '8px 12px' }}>
                      <code style={{ fontSize: 11.5, opacity: 0.72, flexShrink: 0 }}>{c.sha}</code>
                      <span className="list-row-title" style={{ fontSize: 13 }}>{c.subject}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="row-wrap" style={{ gap: 8 }}>
                {updateCheck.canPull ? (
                  <button
                    type="button"
                    className="pill-btn primary pill-sm"
                    disabled={pullingUpdates || checkingUpdates}
                    onClick={handlePullUpdates}
                  >
                    <Download size={14} strokeWidth={1.85} />
                    {pullingUpdates ? 'Pulling & Building…' : 'Pull & Install Updates'}
                  </button>
                ) : updateCheck.repoUrl ? (
                  <a
                    className="pill-btn primary pill-sm"
                    style={{ textDecoration: 'none' }}
                    href={updateCheck.repoUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open GitHub Repo
                  </a>
                ) : null}
              </div>
            </div>
          )}

          {updatePullResult?.ok && (
            <div
              className="stack-sm"
              style={{
                gap: 6,
                padding: '10px 12px',
                borderRadius: 12,
                background: 'rgba(48,209,88,0.10)',
                border: '1px solid rgba(48,209,88,0.26)',
              }}
            >
              <span style={{ fontSize: 13, lineHeight: 1.45 }}>{updatePullResult.message}</span>
              {updatePullResult.webRebuilt && (
                <div>
                  <button
                    type="button"
                    className="pill-btn pill-sm"
                    onClick={() => window.location.reload()}
                  >
                    Reload Page
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
          </div>
        </section>
      )}

      <section className="settings-group" aria-labelledby="settings-app-heading">
        <h2 id="settings-app-heading" className="settings-group-title">
          App &amp; Mobile
        </h2>
        <div className="settings-grid">
      {/* App Installation */}
      <div className="glass-panel stack-sm">
        <div className="row-between">
          <div style={{ minWidth: 0 }}>
            <h3 className="panel-title">App Installation</h3>
            <div className="muted" style={{ marginTop: 2 }}>
              {pwa.isStandalone
                ? 'Running as an installed Home Screen app'
                : pwa.canPromptInstall
                  ? 'Install for full-screen launch and fast app shell'
                  : pwa.isIos
                    ? 'Add to your iPhone Home Screen from Safari'
                    : pwa.isSecure
                      ? 'Use your browser menu to install if supported'
                      : 'Standalone install works on iOS Safari; offline caching needs HTTPS'}
            </div>
          </div>
          {pwa.isStandalone ? (
            <span className="tile-badge-pill online" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Check size={13} strokeWidth={2.2} />
              Installed
            </span>
          ) : pwa.canPromptInstall ? (
            <button
              type="button"
              className="pill-btn primary pill-sm"
              onClick={async () => {
                const outcome = await pwa.triggerInstall();
                if (outcome === 'accepted') showToast('App installed', 'success');
              }}
            >
              <Download size={14} strokeWidth={1.85} />
              Install App
            </button>
          ) : pwa.isIos ? (
            <button type="button" className="pill-btn primary pill-sm" onClick={() => setInstallSheetOpen(true)}>
              Add to Home Screen
            </button>
          ) : (
            <button type="button" className="pill-btn pill-sm" onClick={() => setInstallSheetOpen(true)}>
              How to Install
            </button>
          )}
        </div>
        {!pwa.swSupported && (
          <div className="muted" style={{ fontSize: 12, lineHeight: 1.45 }}>
            Connected over plain HTTP on local Wi-Fi. Service worker offline caching is disabled automatically until served over HTTPS or localhost.
          </div>
        )}
      </div>

      {/* Phone & PWA Setup */}
      <div className="glass-panel stack-sm">
        <div className="row-between">
          <div className="row">
            <Smartphone size={18} aria-hidden="true" />
            <h3 className="panel-title">Use on iPhone, iPad &amp; Android</h3>
          </div>
          {isHost && (
            <button type="button" className="pill-btn primary" onClick={onOpenPair}>
              <QrCode size={15} aria-hidden="true" />
              Show QR
            </button>
          )}
        </div>
        <div className="muted" style={{ lineHeight: 1.55 }}>
          1. Keep your phone and laptop on the same Wi-Fi network.<br />
          2. Open <code>{state.config.lanUrl}</code> (or scan the pairing QR code from your laptop).<br />
          3. On iPhone Safari tap <strong>Share → Add to Home Screen</strong>. On Android Chrome tap <strong>Menu → Install app</strong>.<br />
          4. If your phone cannot reach the laptop, run <code>allow-firewall.ps1</code> or click <strong>Firewall</strong> in the desktop app top bar.
        </div>
        <div className="row" style={{ fontSize: 12.5, opacity: 0.78, marginTop: 4 }}>
          <Shield size={14} aria-hidden="true" />
          <span>LAN access is protected by timing-safe 6-digit PINs, HMAC-hashed tokens, and role permissions.</span>
        </div>
      </div>
        </div>
      </section>

      <InstallSheet open={installSheetOpen} isSecure={pwa.isSecure} onClose={() => setInstallSheetOpen(false)} />
    </div>
  );
}
