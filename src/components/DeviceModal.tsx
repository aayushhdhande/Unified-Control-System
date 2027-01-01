import { useEffect, useState } from 'react';
import { ChevronLeft, Grid2x2, Laptop, Lock, Music, SlidersHorizontal } from 'lucide-react';
import { api } from '../api';
import type { AppItem, PowerAction, RunningAppItem, UnifiedState } from '../types';
import type { KeyboardPayload, MousePayload } from './TrackpadModal';
import { AudioMixerSheet } from './remote/AudioMixerSheet';
import { PresentationSheet } from './remote/PresentationSheet';
import { ControlsTab } from './remote/ControlsTab';
import { MusicTab } from './remote/MusicTab';
import { AppsTab } from './remote/AppsTab';
import { SystemTab } from './remote/SystemTab';
export { CompanionModal } from './remote/CompanionModal';

export function LaptopModal({
  state,
  initialTab = 'controls',
  initialTrackpad: _initialTrackpad = false,
  receivingReady = false,
  onToggleReceivingReady,
  onClose,
  onRequestPower,
  onRequestCloseAll,
  onMouse,
  onKeyboard,
  showToast,
  onRefresh,
}: {
  state: UnifiedState;
  initialTab?: 'controls' | 'music' | 'apps' | 'system';
  initialTrackpad?: boolean;
  receivingReady?: boolean;
  onToggleReceivingReady?: (ready: boolean) => void;
  onClose: () => void;
  onRequestPower: (action: Exclude<PowerAction, 'abort'>) => void;
  onRequestCloseAll: () => void;
  onMouse: (payload: MousePayload) => void;
  onKeyboard: (payload: KeyboardPayload) => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
  onRefresh: () => void;
}) {
  const [tab, setTab] = useState<'controls' | 'music' | 'apps' | 'system'>(initialTab);
  const [mixerOpen, setMixerOpen] = useState(false);
  const [presentOpen, setPresentOpen] = useState(false);
  const [volDraft, setVolDraft] = useState(state.telemetry.audio.volume);
  const [brightDraft, setBrightDraft] = useState(state.telemetry.brightness.level);
  const [seekDraft, setSeekDraft] = useState<number | null>(null);
  const [desktopDraft, setDesktopDraft] = useState(state.telemetry.desktops?.current || 1);
  const [desktopBusy, setDesktopBusy] = useState(false);
  const [apps, setApps] = useState<AppItem[]>([]);
  const [searchResults, setSearchResults] = useState<AppItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [running, setRunning] = useState<RunningAppItem[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [openUrl, setOpenUrl] = useState('');
  const [addingApp, setAddingApp] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTarget, setNewTarget] = useState('');

  useEffect(() => {
    setVolDraft(state.telemetry.audio.volume);
  }, [state.telemetry.audio.volume]);

  useEffect(() => {
    setBrightDraft(state.telemetry.brightness.level);
  }, [state.telemetry.brightness.level]);

  useEffect(() => {
    if (!desktopBusy && state.telemetry.desktops?.current) {
      setDesktopDraft(state.telemetry.desktops.current);
    }
  }, [state.telemetry.desktops?.current, desktopBusy]);

  useEffect(() => {
    setSeekDraft(null);
  }, [state.media.positionSec, state.media.title]);

  const loadApps = async (force = false) => {
    setAppsLoading(true);
    try {
      const res = await api.getApps(force);
      setApps(res.apps);
      setRunning(res.running);
      if (force && query.trim()) {
        const s = await api.searchApps(query.trim(), true);
        setSearchResults(s.apps);
      }
    } catch {
      showToast('Failed to load apps', 'error');
    } finally {
      setAppsLoading(false);
    }
  };

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setSearchResults(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.searchApps(q, false);
        if (!cancelled) setSearchResults(res.apps);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const refreshRunning = async () => {
    try {
      const res = await api.getRunningWindows();
      setRunning(res.running);
    } catch {
      // Ignore transient poll errors
    }
  };

  useEffect(() => {
    if (tab !== 'apps') return;
    if (apps.length === 0) loadApps(false);
    else refreshRunning();
    const timer = window.setInterval(refreshRunning, 3000);
    return () => window.clearInterval(timer);
  }, [tab]);

  const { media, telemetry, config } = state;
  const desktopCount = Math.max(1, telemetry.desktops?.count || 1);

  const runMedia = async (cmd: 'play' | 'pause' | 'toggle' | 'next' | 'previous') => {
    try {
      await api.media(cmd);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Media command failed', 'error');
    }
  };

  const skipBy = async (deltaSec: number) => {
    const duration = media.durationSec || 0;
    const base = seekDraft !== null ? seekDraft : media.positionSec || 0;
    if (duration <= 0) {
      showToast('No seekable media playing', 'info');
      return;
    }
    const target = Math.max(0, Math.min(duration, Math.round(base + deltaSec)));
    setSeekDraft(target);
    try {
      await api.media('seek', target);
      onRefresh();
    } catch {
      setSeekDraft(null);
      showToast('Could not seek media', 'error');
    }
  };

  const commitBrightness = (val: number) => {
    setBrightDraft(val);
    api
      .setBrightness(val)
      .then((res) => {
        if (!res.ok) showToast('Brightness control not supported on this monitor', 'error');
        onRefresh();
      })
      .catch(() => showToast('Brightness unavailable', 'error'));
  };

  const nudgeVolume = (delta: number) => {
    const base = telemetry.audio.muted ? 0 : volDraft;
    const next = Math.max(0, Math.min(100, base + delta));
    setVolDraft(next);
    api.setVolume(next).then(onRefresh).catch(() => showToast('Volume failed', 'error'));
  };

  const handleSwitchDesktop = async (idx: number) => {
    if (desktopBusy) return;
    setDesktopBusy(true);
    setDesktopDraft(idx);
    try {
      const res = await api.switchDesktop(idx);
      setDesktopDraft(res.current);
      showToast(`Switched to Desktop ${res.current}`, 'success');
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not switch desktop', 'error');
      setDesktopDraft(telemetry.desktops?.current || 1);
    } finally {
      setDesktopBusy(false);
    }
  };

  const handleLaunch = async (app: AppItem) => {
    try {
      const res = await api.launchApp(app.id);
      showToast(`Launching ${res.name}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Launch failed', 'error');
    }
  };

  const handleFav = async (app: AppItem) => {
    try {
      const res = await api.toggleFavorite(app.id);
      if (Array.isArray(res.apps)) setApps(res.apps);
      setSearchResults((prev) =>
        prev ? prev.map((a) => (a.id === app.id ? { ...a, isFavorite: res.isFavorite } : a)) : prev
      );
      showToast(
        res.isFavorite ? `Added ${app.name} to Favorites` : `Removed ${app.name} from Favorites`,
        res.isFavorite ? 'success' : 'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update favorite', 'error');
    }
  };

  const handleAddCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.addCustomApp({ name: newName, target: newTarget });
      setApps((prev) => [res.app, ...prev]);
      setNewName('');
      setNewTarget('');
      setAddingApp(false);
      showToast(`Added ${res.app.name}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add app', 'error');
    }
  };

  const handleOpenUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openUrl.trim()) return;
    try {
      const res = await api.openUrlOnLaptop(openUrl.trim());
      setOpenUrl('');
      showToast(`Opened link in ${res.browser || 'browser'}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid URL', 'error');
    }
  };

  return (
    <div className="device-page" role="region" aria-label={config.laptopDevice.name}>
      <header className="device-page-header">
        <button type="button" className="icon-circle-btn" onClick={onClose} aria-label="Back to Home" title="Back">
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <div className="device-page-title-block">
          <h1 className="device-page-title">{config.laptopDevice.name}</h1>
          <p className="device-page-subtitle">
            {config.laptopDevice.platform} · Online
            {telemetry.battery.hasBattery && telemetry.battery.percent !== null
              ? ` · ${telemetry.battery.percent}%${telemetry.battery.charging ? ' Charging' : ''}`
              : ''}
          </p>
        </div>
        <button
          type="button"
          className="icon-circle-btn"
          onClick={() => onRequestPower('lock')}
          aria-label="Lock Laptop"
          title="Lock Laptop"
        >
          <Lock size={17} aria-hidden="true" />
        </button>
      </header>

      <div className={`device-page-content ${tab === 'controls' ? 'is-controls' : tab === 'music' ? 'is-music' : ''}`}>
        {tab === 'controls' && (
          <ControlsTab
            media={media}
            telemetry={telemetry}
            volDraft={volDraft}
            seekDraft={seekDraft}
            desktopDraft={desktopDraft}
            desktopBusy={desktopBusy}
            desktopCount={desktopCount}
            setSeekDraft={setSeekDraft}
            runMedia={runMedia}
            skipBy={skipBy}
            nudgeVolume={nudgeVolume}
            handleSwitchDesktop={handleSwitchDesktop}
            onOpenApps={() => setTab('apps')}
            onOpenMixer={() => setMixerOpen(true)}
            onMouse={onMouse}
            onKeyboard={onKeyboard}
            onRefresh={onRefresh}
            showToast={showToast}
          />
        )}

        {tab === 'music' && (
          <MusicTab
            media={media}
            telemetry={telemetry}
            config={config}
            volDraft={volDraft}
            seekDraft={seekDraft}
            setVolDraft={setVolDraft}
            setSeekDraft={setSeekDraft}
            runMedia={runMedia}
            skipBy={skipBy}
            nudgeVolume={nudgeVolume}
            onOpenMixer={() => setMixerOpen(true)}
            onRefresh={onRefresh}
            showToast={showToast}
          />
        )}

        {tab === 'apps' && (
          <AppsTab
            apps={apps}
            searchResults={searchResults}
            searching={searching}
            running={running}
            appsLoading={appsLoading}
            query={query}
            addingApp={addingApp}
            newName={newName}
            newTarget={newTarget}
            setQuery={setQuery}
            setAddingApp={setAddingApp}
            setNewName={setNewName}
            setNewTarget={setNewTarget}
            setApps={setApps}
            setSearchResults={setSearchResults}
            setRunning={setRunning}
            loadApps={loadApps}
            refreshRunning={refreshRunning}
            handleLaunch={handleLaunch}
            handleFav={handleFav}
            handleAddCustom={handleAddCustom}
            onRequestCloseAll={onRequestCloseAll}
            showToast={showToast}
          />
        )}

        {tab === 'system' && (
          <SystemTab
            telemetry={telemetry}
            config={config}
            presence={state.presence}
            receivingReady={receivingReady}
            onToggleReceivingReady={onToggleReceivingReady || (() => {})}
            volDraft={volDraft}
            brightDraft={brightDraft}
            openUrl={openUrl}
            setVolDraft={setVolDraft}
            setBrightDraft={setBrightDraft}
            setOpenUrl={setOpenUrl}
            commitBrightness={commitBrightness}
            handleOpenUrl={handleOpenUrl}
            onRequestPower={onRequestPower}
            onOpenPresentation={() => setPresentOpen(true)}
            onRefresh={onRefresh}
            showToast={showToast}
          />
        )}
      </div>

      <nav className="device-bottom-bar" aria-label="Laptop sections">
        <button type="button" className={tab === 'controls' ? 'active' : ''} onClick={() => setTab('controls')}>
          <SlidersHorizontal size={20} />
          <span>Controls</span>
        </button>
        <button type="button" className={tab === 'music' ? 'active' : ''} onClick={() => setTab('music')}>
          <Music size={20} />
          <span>Music</span>
        </button>
        <button type="button" className={tab === 'apps' ? 'active' : ''} onClick={() => setTab('apps')}>
          <Grid2x2 size={20} />
          <span>Apps</span>
        </button>
        <button type="button" className={tab === 'system' ? 'active' : ''} onClick={() => setTab('system')}>
          <Laptop size={20} />
          <span>System</span>
        </button>
      </nav>

      <AudioMixerSheet
        open={mixerOpen}
        onClose={() => setMixerOpen(false)}
        onChanged={onRefresh}
        showToast={showToast}
      />

      <PresentationSheet
        open={presentOpen}
        onClose={() => setPresentOpen(false)}
        onKeyboard={onKeyboard}
        showToast={showToast}
      />
    </div>
  );
}
