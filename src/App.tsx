import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Copy,
  Download,
  ExternalLink,
  Home,
  Lock,
  QrCode,
  Settings,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { api, resolveAssetUrl } from './api';
import { useUnifiedStore } from './hooks/useUnifiedStore';
import { usePwa } from './hooks/usePwa';
import type { CompanionDevice, NavTab, PowerAction, SceneItem, ThemeId } from './types';
import { Wallpaper } from './components/Wallpaper';
import { SetupScreen } from './components/SetupScreen';
import { HomeView } from './components/HomeView';
import { GoodNightSplash, LoadingShell, OfflineGate, ToastStack, UpdateBanner } from './components/StatusViews';
import { DisplaySheet, PowerSheet, ScreenSleepSheet, SpacesSheet } from './components/HomeSheets';
import { CompanionModal, LaptopModal } from './components/DeviceModal';
import { TrackpadOverlay } from './components/TrackpadModal';
import { DevicesView } from './components/DevicesView';
import { SettingsView } from './components/SettingsView';
import type { AppearanceMode } from './components/SettingsView';
import { SceneBuilderModal } from './components/SceneBuilderModal';
import { CloseAllConfirmModal, HostPairModal, PendingPowerBanner, PowerConfirmModal } from './components/PowerConfirmPairBridge';
import { triggerHapticTick } from './utils/color';

export function App() {
  const {
    session,
    state,
    wsConnected,
    isOffline,
    loading,
    toasts,
    handoff,
    fileOffer,
    receivingReady,
    pingFlash,
    connection,
    showToast,
    checkSession,
    refreshState,
    dismissHandoff,
    dismissFileOffer,
    setReceivingReady,
    reportPresenceName,
    sendMouse,
    sendKeyboard,
  } = useUnifiedStore();

  const pwa = usePwa();

  const [tab, setTab] = useState<NavTab>('home');
  const [laptopModalTab, setLaptopModalTab] = useState<'controls' | 'music' | 'apps' | 'system' | null>(null);
  const [trackpadOnlyOpen, setTrackpadOnlyOpen] = useState(false);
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

  const theme: ThemeId = state?.config.theme || session?.theme || 'oled';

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
      meta.setAttribute('content', appearance === 'light' ? '#e8eef7' : theme === 'oled' ? '#000000' : '#0b1120');
    }
  }, [appearance, theme]);

  useEffect(() => {
    const title = state?.config.homeName || session?.homeName || 'Unified Control System';
    document.title = title;
  }, [state?.config.homeName, session?.homeName]);

  const shortcutHandledRef = useState<{ done: boolean }>({ done: false })[0];

  // Safely apply manifest app shortcut deep links (?shortcut=trackpad|apps) once authenticated
  useEffect(() => {
    if (!session?.authenticated || !state || shortcutHandledRef.done) return;
    const url = new URL(window.location.href);
    const shortcut = url.searchParams.get('shortcut');
    if (shortcut === 'trackpad') {
      shortcutHandledRef.done = true;
      setLaptopModalTab(null);
      setTrackpadOnlyOpen(true);
      url.searchParams.delete('shortcut');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } else if (shortcut === 'apps') {
      shortcutHandledRef.done = true;
      setTrackpadOnlyOpen(false);
      setLaptopModalTab('apps');
      url.searchParams.delete('shortcut');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  }, [session?.authenticated, state, shortcutHandledRef]);

  const openLaptopView = (targetTab: 'controls' | 'music' | 'apps' | 'system', openTrackpad = false) => {
    if (openTrackpad) {
      setLaptopModalTab(null);
      setTrackpadOnlyOpen(true);
      return;
    }
    setTrackpadOnlyOpen(false);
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
    return <LoadingShell theme={theme} />;
  }

  if (!session) {
    if (isOffline) {
      return (
        <OfflineGate
          theme={theme}
          title="Can't reach your room"
          message="Checking direct Wi-Fi, Bluetooth/Hotspot tether, and saved addresses automatically."
          onRetry={checkSession}
        />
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
        <OfflineGate
          theme={theme}
          title={`Can't reach ${session.homeName || 'your room'}`}
          message="Checking direct Wi-Fi, Bluetooth/Hotspot tether, and saved addresses automatically."
          onRetry={checkSession}
        />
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
      <OfflineGate
        theme={theme}
        title="Laptop unreachable"
        message="Make sure your laptop is awake on the same Wi-Fi and the server is running. Retrying automatically."
        onRetry={checkSession}
      />
    );
  }

  // First-time onboarding splash shown once on fresh host installs
  if (session.isHost && state.config.setupComplete === false) {
    return (
      <>
        <Wallpaper theme={theme} />
        <ToastStack toasts={toasts} />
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

  const isBusyForUpdate = Boolean(
    trackpadOnlyOpen ||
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
  } else if (
    connection.activeEndpoint.transport === 'bluetooth' ||
    connection.activeEndpoint.transport === 'hotspot' ||
    connection.activeEndpoint.transport === 'usb' ||
    connection.activeEndpoint.transport === 'relay' ||
    connection.mode === 'fallback'
  ) {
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

  const pendingShutdownScene =
    telemetry.pendingPower?.action === 'shutdown'
      ? config.scenes.find((s) => s.actions.some((a) => a.type === 'power' && a.command === 'shutdown'))?.id
      : undefined;

  return (
    <>
      <Wallpaper theme={theme} />
      {pingFlash && <div className="ping-flash" aria-hidden="true" />}

      <ToastStack toasts={toasts} />

      {fileOffer && (
        <div
          className="handoff-banner"
          role="dialog"
          aria-label="Incoming file from laptop"
          style={{
            position: 'fixed',
            top: 'calc(14px + env(safe-area-inset-top))',
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'min(520px, calc(100vw - 24px))',
            zIndex: 9990,
            boxShadow: '0 16px 40px rgba(0,0,0,0.45)',
          }}
        >
          <div className="row" style={{ minWidth: 0, flex: 1 }}>
            <Download size={18} strokeWidth={1.85} />
            <div style={{ minWidth: 0 }}>
              <div className="handoff-title">File from {fileOffer.fromName}</div>
              <div className="handoff-sub">
                {fileOffer.filename} · {(fileOffer.size / (1024 * 1024) >= 1
                  ? `${(fileOffer.size / (1024 * 1024)).toFixed(1)} MB`
                  : `${Math.max(1, Math.round(fileOffer.size / 1024))} KB`)}
              </div>
            </div>
          </div>
          <div className="row" style={{ gap: 6, flexShrink: 0 }}>
            <a
              className="pill-btn primary pill-sm"
              style={{ textDecoration: 'none' }}
              href={resolveAssetUrl(fileOffer.downloadUrl)}
              download={fileOffer.filename}
              onClick={() => window.setTimeout(() => dismissFileOffer(false), 1200)}
            >
              <Download size={13} strokeWidth={1.9} /> Save File
            </a>
            <button
              type="button"
              className="icon-circle-btn icon-circle-sm"
              onClick={() => dismissFileOffer(true)}
              aria-label="Decline file"
            >
              <X size={15} strokeWidth={1.8} />
            </button>
          </div>
        </div>
      )}

      {pwa.updateAvailable && !isBusyForUpdate && (
        <UpdateBanner onDismiss={pwa.dismissUpdate} onApply={pwa.applyUpdate} />
      )}

      {!laptopModalTab && !trackpadOnlyOpen && (
        <>
          <a className="skip-link" href="#main-content">
            Skip to main content
          </a>

          <nav className="side-nav" aria-label="Primary navigation">
            <div className="side-nav-brand">
              <div className="side-nav-mark" aria-hidden="true">
                <Home size={20} strokeWidth={1.9} />
              </div>
              <div className="side-nav-brand-copy">
                <div className="side-nav-title">{config.homeName}</div>
                <div className="side-nav-sub">Unified Control</div>
              </div>
            </div>

            <div className="side-nav-items">
              <button
                type="button"
                className={tab === 'home' ? 'active' : ''}
                aria-current={tab === 'home' ? 'page' : undefined}
                onClick={() => setTab('home')}
              >
                <Home size={20} strokeWidth={tab === 'home' ? 2 : 1.7} />
                <span>Home</span>
              </button>
              <button
                type="button"
                className={tab === 'devices' ? 'active' : ''}
                aria-current={tab === 'devices' ? 'page' : undefined}
                onClick={() => setTab('devices')}
              >
                <Smartphone size={20} strokeWidth={tab === 'devices' ? 2 : 1.7} />
                <span>Devices</span>
              </button>
              <button
                type="button"
                className={tab === 'settings' ? 'active' : ''}
                aria-current={tab === 'settings' ? 'page' : undefined}
                onClick={() => setTab('settings')}
              >
                <Settings size={20} strokeWidth={tab === 'settings' ? 2 : 1.7} />
                <span>Settings</span>
              </button>
            </div>

            <div className="side-nav-status">
              <span
                className={`state-dot ${wsConnected ? 'state-online' : 'state-warn'}`}
                aria-hidden="true"
              />
              <span>{!wsConnected ? 'Reconnecting to laptop' : 'Laptop online'}</span>
            </div>
          </nav>

          <main id="main-content" tabIndex={-1} className="app-shell">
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

            <PendingPowerBanner
              pending={telemetry.pendingPower}
              onAbort={() => executePower('abort')}
            />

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

            {tab === 'home' && (
              <HomeView
                state={state}
                isHost={session.isHost}
                wsConnected={wsConnected}
                isOffline={isOffline}
                runningSceneId={runningSceneId}
                activeSceneId={activeSceneId}
                editingScenesMode={editingScenesMode}
                pendingShutdownScene={pendingShutdownScene}
                onToggleEditScenes={() => setEditingScenesMode((v) => !v)}
                onAddScene={() => {
                  setEditingScene(null);
                  setSceneBuilderOpen(true);
                }}
                onEditScene={(scene) => {
                  setEditingScene(scene);
                  setSceneBuilderOpen(true);
                }}
                onRunScene={handleScene}
                onGoDevices={() => setTab('devices')}
                onOpenLaptop={openLaptopView}
                onOpenCompanion={setSelectedCompanion}
                onOpenPair={() => setPairOpen(true)}
                onRequestPower={requestPower}
                onOpenPowerSheet={() => setPowerSheetOpen(true)}
                onOpenDisplaySheet={() => setDisplaySheetOpen(true)}
                onOpenSpacesSheet={() => setSpacesSheetOpen(true)}
                onOpenScreenSleepSheet={() => setScreenSleepSheetOpen(true)}
                onRefresh={refreshState}
                showToast={showToast}
              />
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
          <nav className="bottom-tab-bar" aria-label="Mobile navigation">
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

      {/* Full-Screen Standalone Trackpad (from Home screen quick action) */}
      {trackpadOnlyOpen && (
        <TrackpadOverlay
          open={trackpadOnlyOpen}
          laptopName={config.laptopDevice.name}
          onClose={() => setTrackpadOnlyOpen(false)}
          onMouse={sendMouse}
          onKeyboard={sendKeyboard}
        />
      )}

      {/* Full-Page Laptop View (Controls / Music / Apps / System) */}
      {laptopModalTab && (
        <LaptopModal
          state={state}
          initialTab={laptopModalTab}
          receivingReady={receivingReady}
          onToggleReceivingReady={setReceivingReady}
          onClose={() => {
            setLaptopModalTab(null);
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
          presence={presence}
          receivingReady={receivingReady}
          onToggleReceivingReady={setReceivingReady}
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
        desktopCount={Math.max(1, telemetry.desktops?.count || 1)}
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
        <GoodNightSplash
          phase={goodNightSplash}
          onCancel={() => {
            clearGoodNightTimers();
            setGoodNightSplash('hidden');
            executePower('abort');
          }}
        />
      )}
    </>
  );
}
