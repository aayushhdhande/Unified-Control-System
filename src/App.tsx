import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Film,
  Gamepad2,
  Globe,
  Grid2x2,
  Home,
  Laptop,
  LayoutGrid,
  Lock,
  MonitorOff,
  Moon,
  MousePointer2,
  Music,
  Pencil,
  Plus,
  Power,
  QrCode,
  Settings,
  Smartphone,
  Sparkles,
  Sun,
  Tablet,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { api } from './api';
import { useUnifiedStore } from './hooks/useUnifiedStore';
import { usePwa } from './hooks/usePwa';
import type { CompanionDevice, NavTab, PowerAction, SceneItem, ThemeId } from './types';
import { Wallpaper } from './components/Wallpaper';
import { SetupScreen } from './components/SetupScreen';
import { DeviceTile } from './components/DeviceTile';
import { NowPlayingCard } from './components/NowPlayingCard';
import { DisplaySheet, PowerSheet, ScreenSleepSheet, SpacesSheet } from './components/HomeSheets';
import { CompanionModal, LaptopModal } from './components/DeviceModal';
import { DevicesView } from './components/DevicesView';
import { SettingsView } from './components/SettingsView';
import type { AppearanceMode } from './components/SettingsView';
import { SceneBuilderModal } from './components/SceneBuilderModal';
import { CloseAllConfirmModal, HostPairModal, PendingPowerBanner, PowerConfirmModal } from './components/PowerConfirmPairBridge';
import { getMutedSceneColor, isLowBattery, triggerHapticTick } from './utils/color';

function SceneIcon({ name }: { name: string }) {
  const props = { size: 17, strokeWidth: 1.85 };
  if (name === 'film') return <Film {...props} />;
  if (name === 'volume-x') return <VolumeX {...props} />;
  if (name === 'lock') return <Lock {...props} />;
  if (name === 'moon') return <Moon {...props} />;
  if (name === 'clock') return <Clock {...props} />;
  if (name === 'gamepad') return <Gamepad2 {...props} />;
  if (name === 'power') return <Power {...props} />;
  if (name === 'globe') return <Globe {...props} />;
  if (name === 'music') return <Music {...props} />;
  if (name === 'monitor-off') return <MonitorOff {...props} />;
  return <Sparkles {...props} />;
}

export function App() {
  const {
    session,
    state,
    wsConnected,
    isOffline,
    loading,
    toasts,
    handoff,
    pingFlash,
    connection,
    showToast,
    checkSession,
    refreshState,
    dismissHandoff,
    reportPresenceName,
    sendMouse,
    sendKeyboard,
  } = useUnifiedStore();

  const pwa = usePwa();

  const [tab, setTab] = useState<NavTab>('home');
  const [laptopModalTab, setLaptopModalTab] = useState<'controls' | 'music' | 'apps' | 'system' | null>(null);
  const [openTrackpadOnMount, setOpenTrackpadOnMount] = useState(false);
  const [selectedCompanion, setSelectedCompanion] = useState<CompanionDevice | null>(null);
  const [pendingConfirmPower, setPendingConfirmPower] = useState<Exclude<PowerAction, 'abort'> | null>(null);
  const [pairOpen, setPairOpen] = useState(false);
  const [powerSheetOpen, setPowerSheetOpen] = useState(false);
  const [displaySheetOpen, setDisplaySheetOpen] = useState(false);
  const [spacesSheetOpen, setSpacesSheetOpen] = useState(false);
  const [screenSleepSheetOpen, setScreenSleepSheetOpen] = useState(false);
  const [runningSceneId, setRunningSceneId] = useState<string | null>(null);
  const [activeSceneId, setActiveSceneId] = useState<string | null>(null);
  const [goodNightSplash, setGoodNightSplash] = useState<'hidden' | 'showing' | 'leaving'>('hidden');
  const goodNightTimersRef = useRef<number[]>([]);
  const [sceneBuilderOpen, setSceneBuilderOpen] = useState(false);
  const [editingScene, setEditingScene] = useState<SceneItem | null>(null);
  const [editingScenesMode, setEditingScenesMode] = useState(false);
  const [closeAllOpen, setCloseAllOpen] = useState(false);
  const [closeAllBusy, setCloseAllBusy] = useState(false);
  const [appearance, setAppearance] = useState<AppearanceMode>(() => {
    try {
      return localStorage.getItem('ucs_appearance') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const theme: ThemeId = state?.config.theme || session?.theme || 'midnight';

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-appearance', appearance);
    try {
      localStorage.setItem('ucs_appearance', appearance);
    } catch {
      // Ignore storage errors
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', appearance === 'light' ? '#f2f2f7' : '#08080a');
    }
  }, [appearance]);

  useEffect(() => {
    const title = state?.config.homeName || session?.homeName || 'Unified Control System';
    document.title = title;
  }, [state?.config.homeName, session?.homeName]);

  // Remove old inline SW registration — handled safely by usePwa() after load
  const shortcutHandledRef = useState<{ done: boolean }>({ done: false })[0];

  // Safely apply manifest app shortcut deep links (?shortcut=trackpad|apps) once authenticated
  useEffect(() => {
    if (!session?.authenticated || !state || shortcutHandledRef.done) return;
    const url = new URL(window.location.href);
    const shortcut = url.searchParams.get('shortcut');
    if (shortcut === 'trackpad') {
      shortcutHandledRef.done = true;
      setOpenTrackpadOnMount(true);
      setLaptopModalTab('controls');
      url.searchParams.delete('shortcut');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } else if (shortcut === 'apps') {
      shortcutHandledRef.done = true;
      setOpenTrackpadOnMount(false);
      setLaptopModalTab('apps');
      url.searchParams.delete('shortcut');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  }, [session?.authenticated, state, shortcutHandledRef]);

  const openLaptopView = (targetTab: 'controls' | 'music' | 'apps' | 'system', openTrackpad = false) => {
    setOpenTrackpadOnMount(openTrackpad);
    setLaptopModalTab(targetTab);
  };

  const executePower = async (action: PowerAction) => {
    try {
      const res = await api.power(action);
      showToast(res.message || `Executed ${action}`, action === 'abort' ? 'info' : 'success');
      refreshState();
    } catch (err) {
      showToast(err instanceof Error ? err.message : `Failed to run ${action}`, 'error');
    }
  };

  const requestPower = (action: Exclude<PowerAction, 'abort'>) => {
    if (action === 'lock' && state?.config.instantLock) {
      executePower('lock');
      return;
    }
    if (action === 'displayoff') {
      executePower('displayoff');
      return;
    }
    setPendingConfirmPower(action);
  };

  const handleCloseAllApps = async (includeTray: boolean) => {
    setCloseAllBusy(true);
    try {
      const res = await api.closeAllApps(includeTray);
      showToast(res.message, 'success');
      setCloseAllOpen(false);
      refreshState();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to close apps', 'error');
    } finally {
      setCloseAllBusy(false);
    }
  };

  const clearGoodNightTimers = () => {
    goodNightTimersRef.current.forEach((id) => window.clearTimeout(id));
    goodNightTimersRef.current = [];
  };

  useEffect(() => clearGoodNightTimers, []);

  const showGoodNightSplash = () => {
    clearGoodNightTimers();
    setGoodNightSplash('showing');
    const t1 = window.setTimeout(() => {
      setGoodNightSplash((prev) => (prev === 'showing' ? 'leaving' : prev));
    }, 3500);
    const t2 = window.setTimeout(() => {
      setGoodNightSplash('hidden');
    }, 3920);
    goodNightTimersRef.current = [t1, t2];
  };

  const handleScene = async (scene: SceneItem) => {
    triggerHapticTick();
    setRunningSceneId(scene.id);
    const sceneKey = scene.name.trim().toLowerCase();
    const isGoodNight = sceneKey === 'good night';
    if (isGoodNight) {
      showGoodNightSplash();
    }
    try {
      await api.runScene(scene.id);
      const isPowerOnly = scene.actions.length > 0 && scene.actions.every((a) => a.type === 'power');
      setActiveSceneId(isPowerOnly ? null : scene.id);
      if (!isGoodNight) {
        if (sceneKey === 'lock desk') {
          showToast('Locking desk now', 'info');
        } else if (sceneKey === 'standby mode') {
          showToast('Launching standby mode', 'info');
        } else {
          showToast(`Activated ${scene.name}`, 'success');
        }
      }
      refreshState();
    } catch (err) {
      if (isGoodNight) {
        clearGoodNightTimers();
        setGoodNightSplash('hidden');
      }
      showToast(err instanceof Error ? err.message : 'Scene failed', 'error');
    } finally {
      window.setTimeout(() => setRunningSceneId((prev) => (prev === scene.id ? null : prev)), 650);
    }
  };

  const handleThemeChange = async (next: ThemeId) => {
    try {
      await api.updateSettings({ theme: next });
      refreshState();
    } catch {
      showToast('Could not update wallpaper', 'error');
    }
  };

  if (loading) {
    return (
      <>
        <Wallpaper theme={theme} />
        <div className="app-shell loading-shell" aria-busy="true" aria-label="Loading room controller">
          <div className="skeleton-line skeleton-title" />
          <div className="skeleton-line skeleton-sub" />
          <div className="skeleton-grid-2" style={{ marginTop: 28 }}>
            <div className="skeleton-capsule" />
            <div className="skeleton-capsule" />
            <div className="skeleton-capsule" />
            <div className="skeleton-capsule" />
          </div>
          <div className="skeleton-grid-2" style={{ marginTop: 28 }}>
            <div className="skeleton-tile" />
            <div className="skeleton-tile" />
          </div>
          <div className="skeleton-media" style={{ marginTop: 28 }} />
        </div>
      </>
    );
  }

  if (!session) {
    if (isOffline) {
      return (
        <>
          <Wallpaper theme={theme} />
          <div className="pair-gate">
            <div className="pair-card stack-md offline-card">
              <div className="offline-icon-disc" aria-hidden="true">
                <WifiOff size={26} strokeWidth={1.75} />
              </div>
              <div className="stack-sm" style={{ gap: 6 }}>
                <h1 className="modal-title" style={{ fontSize: 22 }}>
                  Can&apos;t reach your room
                </h1>
                <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>
                  Checking direct Wi-Fi, Bluetooth/Hotspot tether, and saved addresses automatically.
                </p>
              </div>
              <button type="button" className="pill-btn primary" onClick={checkSession}>
                Retry
              </button>
            </div>
          </div>
        </>
      );
    }
    return (
      <>
        <Wallpaper theme={theme} />
        <div className="app-shell loading-shell" aria-busy="true" aria-label="Connecting to room controller" />
      </>
    );
  }

  if (!session.authenticated) {
    if (isOffline) {
      return (
        <>
          <Wallpaper theme={theme} />
          <div className="pair-gate">
            <div className="pair-card stack-md offline-card">
              <div className="offline-icon-disc" aria-hidden="true">
                <WifiOff size={26} strokeWidth={1.75} />
              </div>
              <div className="stack-sm" style={{ gap: 6 }}>
                <h1 className="modal-title" style={{ fontSize: 22 }}>
                  Can&apos;t reach {session.homeName || 'your room'}
                </h1>
                <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>
                  Checking direct Wi-Fi, Bluetooth/Hotspot tether, and saved addresses automatically.
                </p>
              </div>
              <button type="button" className="pill-btn primary" onClick={checkSession}>
                Retry
              </button>
            </div>
          </div>
        </>
      );
    }
    return (
      <>
        <Wallpaper theme={theme} />
        <HostPairModal.Gate
          homeName={session.homeName || 'Unified Control System'}
          laptopName={session.laptopName || 'Windows Laptop'}
          onPaired={() => {
            showToast('Connected to laptop!', 'success');
            checkSession();
          }}
        />
      </>
    );
  }

  if (!state) {
    return (
      <>
        <Wallpaper theme={theme} />
        <div className="pair-gate">
          <div className="pair-card stack-md offline-card">
            <div className="offline-icon-disc" aria-hidden="true">
              <WifiOff size={26} strokeWidth={1.75} />
            </div>
            <div className="stack-sm" style={{ gap: 6 }}>
              <h2 className="modal-title" style={{ fontSize: 22 }}>Laptop unreachable</h2>
              <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>
                Make sure your laptop is awake on the same Wi-Fi and the server is running. Retrying automatically.
              </p>
            </div>
            <button type="button" className="pill-btn primary" onClick={checkSession}>
              Retry
            </button>
          </div>
        </div>
      </>
    );
  }

  // First-time onboarding splash shown once on fresh host installs
  if (session.isHost && state.config.setupComplete === false) {
    return (
      <>
        <Wallpaper theme={theme} />
        <div className="toast-stack" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.kind}`}>
              {t.text}
            </div>
          ))}
        </div>
        <SetupScreen
          detectedHostname={state.config.detectedHostname || state.telemetry.hostname || state.config.laptopDevice.name}
          onComplete={refreshState}
          showToast={showToast}
        />
      </>
    );
  }

  const { config, telemetry, media, presence } = state;
  const battery = telemetry.battery;
  const batteryLow = isLowBattery(battery.percent, battery.charging);
  const desktopCount = Math.max(1, telemetry.desktops?.count || 1);
  const desktopCurrent = telemetry.desktops?.current || 1;
  const favCount = Array.isArray(config.favoriteAppIds) ? config.favoriteAppIds.length : 0;

  const isBusyForUpdate = Boolean(
    openTrackpadOnMount ||
      laptopModalTab ||
      sceneBuilderOpen ||
      pendingConfirmPower ||
      closeAllOpen ||
      powerSheetOpen ||
      displaySheetOpen ||
      spacesSheetOpen ||
      screenSleepSheetOpen
  );

  const summaryParts: string[] = [];
  if (isOffline) {
    summaryParts.push('Offline · Laptop unreachable');
  } else if (!wsConnected) {
    summaryParts.push('Reconnecting to laptop');
  } else if (connection.activeEndpoint.transport === 'bluetooth' || connection.activeEndpoint.transport === 'hotspot' || connection.activeEndpoint.transport === 'usb' || connection.activeEndpoint.transport === 'relay' || connection.mode === 'fallback') {
    summaryParts.push(`${connection.activeEndpoint.label} · Laptop online`);
  } else {
    summaryParts.push('Laptop online');
  }
  if (!isOffline && battery.hasBattery && battery.percent !== null) {
    summaryParts.push(`Battery ${battery.percent}%${battery.charging ? ' charging' : ''}`);
  }
  if (!isOffline) {
    if (media.status === 'playing' && media.title) {
      summaryParts.push('Playing');
    } else if (telemetry.audio.muted) {
      summaryParts.push('Audio muted');
    } else {
      summaryParts.push(`Audio ${telemetry.audio.volume}%`);
    }
  }
  const summaryLine = summaryParts.join(' · ');

  const companion: CompanionDevice | null = config.companionDevices[0] || null;
  const companionLive = companion ? presence.find((p) => p.type === companion.type) : undefined;
  const CompanionIcon = companion?.type === 'ipad' ? Tablet : Smartphone;

  const pendingShutdownScene =
    telemetry.pendingPower?.action === 'shutdown'
      ? config.scenes.find((s) => s.actions.some((a) => a.type === 'power' && a.command === 'shutdown'))?.id
      : undefined;

  return (
    <>
      <Wallpaper theme={theme} />
      {pingFlash && <div className="ping-flash" aria-hidden="true" />}

      {/* Toasts */}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.text}
          </div>
        ))}
      </div>

      {/* Non-blocking SW Update Banner (never interrupts trackpad, sliders, scenes, or confirmations) */}
      {pwa.updateAvailable && !isBusyForUpdate && (
        <div className="update-banner" role="status" aria-live="polite">
          <span className="update-banner-text">Update available</span>
          <div className="update-banner-actions">
            <button type="button" className="update-btn-quiet" onClick={pwa.dismissUpdate}>
              Later
            </button>
            <button type="button" className="update-btn-primary" onClick={pwa.applyUpdate}>
              Reload
            </button>
          </div>
        </div>
      )}

      {!laptopModalTab && (
        <>
          <main className="app-shell">
            {/* 1. Header & Dynamic Summary Line */}
            <header className="home-header">
              <div className="home-header-copy">
                <h1 className="home-title">
                  {tab === 'home' ? config.homeName : tab === 'devices' ? 'Devices' : 'Settings'}
                </h1>
                {tab === 'home' && (
                  <p className={`home-summary ${!wsConnected ? 'is-offline' : ''}`}>
                    <span
                      className={`state-dot ${wsConnected ? 'state-online' : 'state-warn'}`}
                      aria-hidden="true"
                    />
                    <span>{summaryLine}</span>
                  </p>
                )}
                {tab === 'devices' && (
                  <p className="home-summary">
                    <span>
                      {1 + presence.filter((p) => !p.isHost && p.type !== 'laptop').length} active ·{' '}
                      {state.pairedClients.length} paired
                    </span>
                  </p>
                )}
                {tab === 'settings' && (
                  <p className="home-summary">
                    <span>{appearance === 'dark' ? 'Dark' : 'Light'} appearance · {config.homeName}</span>
                  </p>
                )}
              </div>

              <div className="header-actions">
                {session.isHost && (
                  <button
                    type="button"
                    className="header-circle-btn"
                    onClick={() => setPairOpen(true)}
                    aria-label="Pair device with QR code or PIN"
                    title="Connect / Pair Device"
                  >
                    <QrCode size={19} strokeWidth={1.75} />
                  </button>
                )}
                <button
                  type="button"
                  className="header-circle-btn"
                  onClick={() => requestPower('lock')}
                  aria-label="Lock laptop"
                  title="Lock Laptop"
                >
                  <Lock size={19} strokeWidth={1.75} />
                </button>
              </div>
            </header>

            {/* Offline Unreachable Strip (disables controls instead of pretending stale state is live) */}
            {isOffline && (
              <div className="offline-banner" role="alert">
                <div className="row" style={{ gap: 10, minWidth: 0 }}>
                  <WifiOff size={17} strokeWidth={1.85} />
                  <span style={{ fontSize: 13.5, fontWeight: 600 }}>Laptop unreachable — controls paused</span>
                </div>
                <button type="button" className="pill-btn pill-sm" onClick={checkSession}>
                  Retry
                </button>
              </div>
            )}

            {/* Active Shutdown / Restart Countdown */}
            <PendingPowerBanner
              pending={telemetry.pendingPower}
              onAbort={() => executePower('abort')}
            />

            {/* Incoming Cross-Device Handoff */}
            {handoff && (
              <div className="handoff-banner">
                <div className="row" style={{ minWidth: 0, flex: 1 }}>
                  <Bell size={18} strokeWidth={1.8} />
                  <div style={{ minWidth: 0 }}>
                    <div className="handoff-title">From {handoff.fromName}</div>
                    <div className="handoff-sub">
                      {handoff.kind === 'url' ? handoff.url : handoff.text}
                    </div>
                  </div>
                </div>
                <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                  {handoff.kind === 'url' && handoff.url && (
                    <a
                      className="pill-btn primary pill-sm"
                      style={{ textDecoration: 'none' }}
                      href={handoff.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink size={13} strokeWidth={1.8} /> Open
                    </a>
                  )}
                  {handoff.kind === 'note' && handoff.text && (
                    <button
                      type="button"
                      className="pill-btn primary pill-sm"
                      onClick={() => {
                        navigator.clipboard?.writeText(handoff.text).catch(() => {});
                        showToast('Copied to clipboard', 'success');
                      }}
                    >
                      <Copy size={13} strokeWidth={1.8} /> Copy
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-circle-btn icon-circle-sm"
                    onClick={dismissHandoff}
                    aria-label="Dismiss notification"
                  >
                    <X size={15} strokeWidth={1.8} />
                  </button>
                </div>
              </div>
            )}

            {/* HOME VIEW */}
            {tab === 'home' && (
              <div className={`view-fade ${isOffline ? 'controls-offline' : ''}`} aria-disabled={isOffline || undefined}>
                {/* 2. Scenes */}
                <section className="home-section" aria-labelledby="section-scenes">
                  <div className="section-header">
                    <h2 id="section-scenes" className="section-title">Scenes</h2>
                    <div className="section-actions">
                      <button
                        type="button"
                        className={`section-text-btn ${editingScenesMode ? 'is-active' : ''}`}
                        onClick={() => setEditingScenesMode((v) => !v)}
                        aria-pressed={editingScenesMode}
                      >
                        {editingScenesMode ? 'Done' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        className="section-plus-btn"
                        onClick={() => {
                          setEditingScene(null);
                          setSceneBuilderOpen(true);
                        }}
                        aria-label="Add new scene"
                        title="Add Scene"
                      >
                        <Plus size={18} strokeWidth={2} />
                      </button>
                    </div>
                  </div>

                  <div className="scene-grid">
                    {config.scenes.map((scene) => {
                      const isRunning = runningSceneId === scene.id;
                      const isActive =
                        !editingScenesMode && (activeSceneId === scene.id || pendingShutdownScene === scene.id);
                      const accent = getMutedSceneColor(scene);
                      return (
                        <button
                          key={scene.id}
                          type="button"
                          className={`scene-capsule ${isActive ? 'is-active' : ''} ${isRunning ? 'is-running' : ''} ${editingScenesMode ? 'is-editing' : ''}`}
                          aria-pressed={editingScenesMode ? undefined : isActive}
                          onClick={() => {
                            if (editingScenesMode) {
                              setEditingScene(scene);
                              setSceneBuilderOpen(true);
                            } else {
                              handleScene(scene);
                            }
                          }}
                        >
                          <span className="scene-disc" style={{ background: accent }}>
                            <SceneIcon name={scene.icon} />
                          </span>
                          <span className="scene-capsule-name">{scene.name}</span>
                          {editingScenesMode ? (
                            <Pencil size={14} strokeWidth={1.85} className="scene-trailing-icon" aria-hidden="true" />
                          ) : isActive ? (
                            <Check size={15} strokeWidth={2.2} className="scene-trailing-icon" aria-hidden="true" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* 3. Devices */}
                <section className="home-section" aria-labelledby="section-devices">
                  <div className="section-header">
                    <h2 id="section-devices" className="section-title">Devices</h2>
                    <button type="button" className="section-text-btn" onClick={() => setTab('devices')}>
                      Manage
                    </button>
                  </div>

                  <div className="home-tile-grid">
                    <DeviceTile
                      active={wsConnected}
                      offline={!wsConnected}
                      warning={wsConnected && batteryLow}
                      title={config.laptopDevice.name}
                      subtitle={
                        !wsConnected
                          ? 'Reconnecting…'
                          : battery.hasBattery && battery.percent !== null
                            ? battery.charging
                              ? `${battery.percent}% · Charging`
                              : batteryLow
                                ? `Low · ${battery.percent}%`
                                : `Online · ${battery.percent}%`
                            : 'Online · AC Power'
                      }
                      icon={<Laptop size={20} strokeWidth={1.8} />}
                      iconColor="#4a78b5"
                      statusDot={!wsConnected ? 'offline' : batteryLow ? 'warn' : 'online'}
                      onClick={() => openLaptopView('controls')}
                    />

                    {companion ? (
                      <DeviceTile
                        active={Boolean(companionLive)}
                        title={companion.name}
                        subtitle={
                          companionLive
                            ? companionLive.battery?.percent !== null && companionLive.battery?.percent !== undefined
                              ? `Battery ${companionLive.battery.percent}%`
                              : 'Connected'
                            : companion.statusLabel
                        }
                        icon={<CompanionIcon size={20} strokeWidth={1.8} />}
                        iconColor="#3a88a8"
                        statusDot={companionLive ? 'online' : 'none'}
                        statusText={companionLive ? 'Live' : 'Ready'}
                        onClick={() => setSelectedCompanion(companion)}
                      />
                    ) : (
                      <DeviceTile
                        title="Pair Device"
                        subtitle="Connect phone or tablet"
                        icon={<Smartphone size={20} strokeWidth={1.8} />}
                        onClick={session.isHost ? () => setPairOpen(true) : () => setTab('devices')}
                      />
                    )}
                  </div>

                  {/* Quick Action Row: Trackpad, Apps, Sleep, Power */}
                  <div className="quick-action-row" role="group" aria-label="Quick laptop actions">
                    <button
                      type="button"
                      className="quick-action-item"
                      onClick={() => {
                        triggerHapticTick();
                        openLaptopView('controls', true);
                      }}
                    >
                      <span className="quick-action-circle">
                        <MousePointer2 size={20} strokeWidth={1.75} />
                      </span>
                      <span className="quick-action-label">Trackpad</span>
                    </button>

                    <button
                      type="button"
                      className="quick-action-item"
                      onClick={() => {
                        triggerHapticTick();
                        openLaptopView('apps', false);
                      }}
                    >
                      <span className="quick-action-circle">
                        <Grid2x2 size={20} strokeWidth={1.75} />
                      </span>
                      <span className="quick-action-label">Apps</span>
                    </button>

                    <button
                      type="button"
                      className="quick-action-item"
                      onClick={() => {
                        triggerHapticTick();
                        requestPower('sleep');
                      }}
                    >
                      <span className="quick-action-circle">
                        <Moon size={20} strokeWidth={1.75} />
                      </span>
                      <span className="quick-action-label">Sleep</span>
                    </button>

                    <button
                      type="button"
                      className="quick-action-item"
                      onClick={() => {
                        triggerHapticTick();
                        setPowerSheetOpen(true);
                      }}
                    >
                      <span className="quick-action-circle">
                        <Power size={20} strokeWidth={1.75} />
                      </span>
                      <span className="quick-action-label">Power</span>
                    </button>
                  </div>
                </section>

                {/* 4. Now Playing */}
                <section className="home-section" aria-labelledby="section-media">
                  <div className="section-header">
                    <h2 id="section-media" className="section-title">Now Playing</h2>
                  </div>

                  <NowPlayingCard
                    media={media}
                    telemetry={telemetry}
                    onOpenControls={() => openLaptopView('controls')}
                    onRefresh={refreshState}
                    showToast={showToast}
                  />
                </section>

                {/* 5. Controls (2x2 accessory tiles) */}
                <section className="home-section" aria-labelledby="section-controls">
                  <div className="section-header">
                    <h2 id="section-controls" className="section-title">Controls</h2>
                  </div>

                  <div className="home-tile-grid">
                    <DeviceTile
                      compact
                      active={telemetry.brightness.supported && telemetry.brightness.level > 0}
                      title="Display"
                      subtitle={
                        telemetry.brightness.supported
                          ? `Brightness ${telemetry.brightness.level}%`
                          : 'Brightness unavailable'
                      }
                      icon={<Sun size={19} strokeWidth={1.8} />}
                      iconColor="#c99438"
                      levelPct={telemetry.brightness.supported ? telemetry.brightness.level : undefined}
                      onClick={() => setDisplaySheetOpen(true)}
                    />

                    <DeviceTile
                      compact
                      title="App Deck"
                      subtitle={favCount > 0 ? `${favCount} favorite${favCount === 1 ? '' : 's'}` : 'Launch apps'}
                      icon={<Grid2x2 size={19} strokeWidth={1.8} />}
                      iconColor="#4a78b5"
                      onClick={() => openLaptopView('apps')}
                    />

                    <DeviceTile
                      compact
                      title="Spaces"
                      subtitle={`Space ${desktopCurrent} of ${desktopCount}`}
                      icon={<LayoutGrid size={19} strokeWidth={1.8} />}
                      iconColor="#3a88a8"
                      onClick={() => setSpacesSheetOpen(true)}
                    />

                    <DeviceTile
                      compact
                      title="Screen & Sleep"
                      subtitle={
                        telemetry.brightness.supported
                          ? `Screen ${telemetry.brightness.level}%`
                          : 'Screen off & sleep'
                      }
                      icon={<MonitorOff size={19} strokeWidth={1.8} />}
                      iconColor="#5e64b8"
                      onClick={() => setScreenSleepSheetOpen(true)}
                    />
                  </div>
                </section>
              </div>
            )}

            {tab === 'devices' && (
              <div className="view-fade">
                <DevicesView
                  state={state}
                  isHost={session.isHost}
                  currentClientId={session.client?.id || null}
                  onOpenLaptop={() => openLaptopView('controls')}
                  onOpenCompanion={(dev) => setSelectedCompanion(dev)}
                  onOpenPair={() => setPairOpen(true)}
                  onRefresh={refreshState}
                  showToast={showToast}
                />
              </div>
            )}

            {tab === 'settings' && (
              <div className="view-fade">
                <SettingsView
                  state={state}
                  isHost={session.isHost}
                  appearance={appearance}
                  pwa={pwa}
                  connection={connection}
                  onAppearanceChange={setAppearance}
                  onOpenPair={() => setPairOpen(true)}
                  onThemeChange={handleThemeChange}
                  onRenameThisDevice={reportPresenceName}
                  onRefresh={refreshState}
                  showToast={showToast}
                />
              </div>
            )}
          </main>

          {/* 6. Translucent Bottom Tab Bar */}
          <nav className="bottom-tab-bar" aria-label="Primary navigation">
            <div className="bottom-tab-bar-inner">
              <button
                type="button"
                className={tab === 'home' ? 'active' : ''}
                aria-current={tab === 'home' ? 'page' : undefined}
                onClick={() => setTab('home')}
              >
                <Home size={24} strokeWidth={tab === 'home' ? 2 : 1.6} />
                <span>Home</span>
              </button>
              <button
                type="button"
                className={tab === 'devices' ? 'active' : ''}
                aria-current={tab === 'devices' ? 'page' : undefined}
                onClick={() => setTab('devices')}
              >
                <Smartphone size={24} strokeWidth={tab === 'devices' ? 2 : 1.6} />
                <span>Devices</span>
              </button>
              <button
                type="button"
                className={tab === 'settings' ? 'active' : ''}
                aria-current={tab === 'settings' ? 'page' : undefined}
                onClick={() => setTab('settings')}
              >
                <Settings size={24} strokeWidth={tab === 'settings' ? 2 : 1.6} />
                <span>Settings</span>
              </button>
            </div>
          </nav>
        </>
      )}

      {/* Detail Sheets */}
      <PowerSheet
        open={powerSheetOpen}
        onClose={() => setPowerSheetOpen(false)}
        onAction={requestPower}
      />

      <DisplaySheet
        open={displaySheetOpen}
        telemetry={telemetry}
        onClose={() => setDisplaySheetOpen(false)}
        onRefresh={refreshState}
        showToast={showToast}
      />

      <SpacesSheet
        open={spacesSheetOpen}
        telemetry={telemetry}
        onClose={() => setSpacesSheetOpen(false)}
        onRefresh={refreshState}
        showToast={showToast}
      />

      <ScreenSleepSheet
        open={screenSleepSheetOpen}
        telemetry={telemetry}
        onClose={() => setScreenSleepSheetOpen(false)}
        onAction={requestPower}
      />

      {/* Full-Page Laptop View (Controls / Apps / System) */}
      {laptopModalTab && (
        <LaptopModal
          state={state}
          initialTab={laptopModalTab}
          initialTrackpad={openTrackpadOnMount}
          onClose={() => {
            setLaptopModalTab(null);
            setOpenTrackpadOnMount(false);
          }}
          onRequestPower={requestPower}
          onRequestCloseAll={() => setCloseAllOpen(true)}
          onMouse={sendMouse}
          onKeyboard={sendKeyboard}
          showToast={showToast}
          onRefresh={refreshState}
        />
      )}

      {selectedCompanion && (
        <CompanionModal
          device={
            state.config.companionDevices.find((d) => d.id === selectedCompanion.id) ||
            selectedCompanion
          }
          online={presence.some((p) => p.type === selectedCompanion.type)}
          battery={presence.find((p) => p.type === selectedCompanion.type)?.battery || null}
          onClose={() => setSelectedCompanion(null)}
          showToast={showToast}
          onRefresh={refreshState}
        />
      )}

      <PowerConfirmModal
        action={pendingConfirmPower}
        delaySec={config.shutdownDelaySec}
        onCancel={() => setPendingConfirmPower(null)}
        onConfirm={(action) => {
          setPendingConfirmPower(null);
          executePower(action);
        }}
      />

      <HostPairModal.Modal
        open={pairOpen}
        onClose={() => setPairOpen(false)}
        showToast={showToast}
      />

      <SceneBuilderModal
        open={sceneBuilderOpen}
        editingScene={editingScene}
        onClose={() => {
          setSceneBuilderOpen(false);
          setEditingScene(null);
        }}
        onSaved={refreshState}
        showToast={showToast}
      />

      <CloseAllConfirmModal
        open={closeAllOpen}
        busy={closeAllBusy}
        onCancel={() => setCloseAllOpen(false)}
        onConfirm={handleCloseAllApps}
      />

      {goodNightSplash !== 'hidden' && (
        <div
          className={`goodnight-splash ${goodNightSplash === 'leaving' ? 'is-leaving' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label="Good Night, shutting down laptop"
        >
          <div className="goodnight-content">
            <div className="goodnight-icon-ring" aria-hidden="true">
              <div className="goodnight-icon-disc">
                <Moon size={34} strokeWidth={1.65} />
              </div>
            </div>
            <h1 className="goodnight-title">Good Night</h1>
            <p className="goodnight-subtitle">Shutting down laptop…</p>
            <div className="goodnight-progress-track" aria-hidden="true">
              <div className="goodnight-progress-fill" />
            </div>
          </div>

          <button
            type="button"
            className="goodnight-cancel-btn"
            onClick={() => {
              clearGoodNightTimers();
              setGoodNightSplash('hidden');
              executePower('abort');
            }}
          >
            Cancel Shutdown
          </button>
        </div>
      )}
    </>
  );
}
