import { useEffect, useState } from 'react';
import {
  BatteryCharging,
  Bell,
  ChevronLeft,
  ChevronRight,
  Disc3,
  ExternalLink,
  Grid2x2,
  Laptop,
  Lock,
  Minus,
  Monitor,
  MonitorOff,
  Moon,
  Music,
  Pause,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Send,
  SlidersHorizontal,
  SkipBack,
  SkipForward,
  Smartphone,
  Star,
  Sun,
  Tablet,
  Trash2,
  Volume1,
  Volume2,
  VolumeX,
  Webhook,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../api';
import type { AppItem, CompanionDevice, PowerAction, RunningAppItem, UnifiedState } from '../types';
import { AppleSlider } from './AppleSlider';
import { InlineTrackpad } from './InlineTrackpad';
import type { KeyboardPayload, MousePayload } from './TrackpadModal';
import { formatTime, isLowBattery } from '../utils/color';

function appInitials(name: string) {
  const cleaned = name.replace(/^launch\s+/i, '').trim();
  const parts = cleaned.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && cleaned.length > 10) return (parts[0][0] + parts[1][0]).toUpperCase();
  return cleaned.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'AP';
}

export function LaptopModal({
  state,
  initialTab = 'controls',
  initialTrackpad: _initialTrackpad = false,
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
  onClose: () => void;
  onRequestPower: (action: Exclude<PowerAction, 'abort'>) => void;
  onRequestCloseAll: () => void;
  onMouse: (payload: MousePayload) => void;
  onKeyboard: (payload: KeyboardPayload) => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
  onRefresh: () => void;
}) {
  const [tab, setTab] = useState<'controls' | 'music' | 'apps' | 'system'>(initialTab);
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
    if (apps.length === 0) {
      loadApps(false);
    } else {
      refreshRunning();
    }
    const timer = window.setInterval(refreshRunning, 3000);
    return () => window.clearInterval(timer);
  }, [tab]);

  const { media, telemetry, config } = state;
  const isSearching = query.trim().length > 0;
  const visibleApps = isSearching ? (searchResults || []) : apps;
  const sortedApps = [...visibleApps].sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite));

  useEffect(() => {
    setSeekDraft(null);
  }, [state.media.positionSec, state.media.title]);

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
    api
      .setVolume(next)
      .then(onRefresh)
      .catch(() => showToast('Volume failed', 'error'));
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

  const desktopCount = Math.max(1, telemetry.desktops?.count || 1);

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
      if (Array.isArray(res.apps)) {
        setApps(res.apps);
      }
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
      await api.openUrlOnLaptop(openUrl.trim());
      setOpenUrl('');
      showToast('Opened link in Brave Browser', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid URL', 'error');
    }
  };

  return (
    <div className="device-page" role="region" aria-label={config.laptopDevice.name}>
      <header className="device-page-header">
        <button className="icon-circle-btn" onClick={onClose} aria-label="Back to Home" title="Back">
          <ChevronLeft size={22} />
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
          className="icon-circle-btn"
          onClick={() => onRequestPower('lock')}
          aria-label="Lock Laptop"
          title="Lock Laptop"
        >
          <Lock size={17} />
        </button>
      </header>

      <div className={`device-page-content ${tab === 'controls' ? 'is-controls' : tab === 'music' ? 'is-music' : ''}`}>
        {tab === 'controls' && (
          <div className="remote-body" role="group" aria-label="Laptop Remote Control">
            {/* Primary Column: Default-Open High-Sensitivity Trackpad */}
            <div className="remote-col remote-col-primary">
              <InlineTrackpad
                onMouse={onMouse}
                onKeyboard={onKeyboard}
                autoFocusKeyboard={false}
              />
            </div>

            {/* Secondary Column: Flat Music Widget, 1-Line Volume/Mute, Desktop/Apps, Compact Spaces */}
            <div className="remote-col remote-col-secondary">
              {/* Flat Music Widget */}
              <div className="remote-music-flat" role="group" aria-label="Media Controls">
                <div className="remote-music-top">
                  <div className="remote-music-art">
                    {media.artwork ? <img src={media.artwork} alt="" /> : <Music size={17} strokeWidth={1.8} />}
                  </div>
                  <div className="track-meta">
                    <p className="track-title">
                      {media.hasSession && media.title ? media.title : 'Nothing playing'}
                    </p>
                    <p className="track-artist">
                      <span className={`remote-status-dot ${media.status === 'playing' ? 'playing' : ''}`} />
                      {media.hasSession
                        ? `${media.artist || media.appLabel || 'Media'}${media.artist && media.appLabel ? ` · ${media.appLabel}` : ''}`
                        : 'Ready for playback'}
                    </p>
                  </div>
                  {media.durationSec > 0 && (
                    <span className="remote-music-time">
                      {formatTime(seekDraft !== null ? seekDraft : media.positionSec)}
                    </span>
                  )}
                </div>

                {media.durationSec > 0 && (
                  <div className="progress-wrap">
                    <input
                      className="progress-bar"
                      type="range"
                      min={0}
                      max={media.durationSec}
                      value={Math.min(seekDraft !== null ? seekDraft : media.positionSec, media.durationSec)}
                      onChange={(e) => {
                        const pos = Number(e.target.value);
                        setSeekDraft(pos);
                      }}
                      onPointerUp={(e) => {
                        const pos = Number((e.currentTarget as HTMLInputElement).value);
                        api.media('seek', pos).then(onRefresh).catch(() => {});
                      }}
                      aria-label="Playback position"
                    />
                  </div>
                )}

                <div className="remote-music-controls">
                  <button
                    type="button"
                    className="remote-media-btn skip-10"
                    onClick={() => skipBy(-10)}
                    aria-label="Skip back 10 seconds"
                    title="Back 10s"
                  >
                    <RotateCcw size={16} strokeWidth={1.9} />
                    <span>10</span>
                  </button>
                  <button
                    type="button"
                    className="remote-media-btn"
                    onClick={() => runMedia('previous')}
                    aria-label="Previous track"
                    title="Previous"
                  >
                    <SkipBack size={18} strokeWidth={1.9} />
                  </button>
                  <button
                    type="button"
                    className={`remote-media-btn play-btn ${media.status === 'playing' ? 'playing' : ''}`}
                    onClick={() => runMedia('toggle')}
                    aria-label={media.status === 'playing' ? 'Pause' : 'Play'}
                    title={media.status === 'playing' ? 'Pause' : 'Play'}
                  >
                    {media.status === 'playing' ? (
                      <Pause size={19} strokeWidth={2} />
                    ) : (
                      <Play size={19} strokeWidth={2} style={{ marginLeft: 2 }} />
                    )}
                  </button>
                  <button
                    type="button"
                    className="remote-media-btn"
                    onClick={() => runMedia('next')}
                    aria-label="Next track"
                    title="Next"
                  >
                    <SkipForward size={18} strokeWidth={1.9} />
                  </button>
                  <button
                    type="button"
                    className="remote-media-btn skip-10"
                    onClick={() => skipBy(10)}
                    aria-label="Skip forward 10 seconds"
                    title="Forward 10s"
                  >
                    <RotateCw size={16} strokeWidth={1.9} />
                    <span>10</span>
                  </button>
                </div>
              </div>

              {/* Single-Line Mute + Volume Down / Readout / Volume Up */}
              <div className="remote-volume-line" role="group" aria-label="Volume Control">
                <button
                  type="button"
                  className={`remote-mute-inline-btn ${telemetry.audio.muted ? 'muted' : ''}`}
                  onClick={() => api.setMute('toggle').then(onRefresh).catch(() => {})}
                  aria-label={telemetry.audio.muted ? 'Unmute audio' : 'Mute audio'}
                  aria-pressed={telemetry.audio.muted}
                >
                  {telemetry.audio.muted ? (
                    <VolumeX size={17} strokeWidth={1.9} />
                  ) : (
                    <Volume2 size={17} strokeWidth={1.9} />
                  )}
                </button>
                <button
                  type="button"
                  className="remote-vol-step-btn"
                  onClick={() => nudgeVolume(-5)}
                  aria-label="Decrease volume"
                  title="Volume -5%"
                >
                  <Minus size={17} strokeWidth={2.1} />
                </button>
                <span className={`remote-volume-readout ${telemetry.audio.muted ? 'muted' : ''}`}>
                  {telemetry.audio.muted ? 'Mute' : `${volDraft}%`}
                </span>
                <button
                  type="button"
                  className="remote-vol-step-btn"
                  onClick={() => nudgeVolume(5)}
                  aria-label="Increase volume"
                  title="Volume +5%"
                >
                  <Plus size={17} strokeWidth={2.1} />
                </button>
              </div>

              {/* Desktop & Apps Buttons (Trackpad button removed since Trackpad is default open) */}
              <div className="remote-action-pair">
                <button
                  type="button"
                  className="remote-flat-action"
                  onClick={() => {
                    api.showDesktop().catch(() => showToast('Could not show desktop', 'error'));
                  }}
                >
                  <Monitor size={17} strokeWidth={1.85} />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  className="remote-flat-action"
                  onClick={() => setTab('apps')}
                >
                  <Grid2x2 size={17} strokeWidth={1.85} />
                  <span>Apps</span>
                </button>
              </div>

              {/* Compact Shrunk Spaces Switcher */}
              <div className="desktop-switcher compact" aria-label="Virtual Desktops">
                <span className="desktop-switcher-label">Spaces</span>
                <div className="desktop-switcher-pills">
                  {Array.from({ length: desktopCount }, (_, i) => i + 1).map((num) => (
                    <button
                      key={num}
                      type="button"
                      className={`desktop-pill ${desktopDraft === num ? 'active' : ''}`}
                      disabled={desktopBusy}
                      onClick={() => handleSwitchDesktop(num)}
                      aria-label={`Switch to Desktop ${num}`}
                      aria-pressed={desktopDraft === num}
                    >
                      {num}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'music' && (() => {
          const hasDuration = media.durationSec > 0;
          const activePos = Math.min(seekDraft !== null ? seekDraft : media.positionSec || 0, hasDuration ? media.durationSec : 0);
          const pct = hasDuration ? Math.max(0, Math.min(100, (activePos / media.durationSec) * 100)) : 0;
          const volPct = telemetry.audio.muted ? 0 : Math.max(0, Math.min(100, volDraft));
          const isPlaying = media.status === 'playing';
          const sourceLabel = media.hasSession && media.appLabel
            ? `${config.laptopDevice.name} · ${media.appLabel}`
            : telemetry.audio.muted
              ? `${config.laptopDevice.name} · Muted`
              : config.laptopDevice.name;

          return (
            <div className="music-tab-wrap" role="group" aria-label="Music Player">
              <div className="music-player-card">
                <div className="music-player-art-col">
                  <div className={`music-player-art ${isPlaying ? 'playing' : ''}`}>
                    {media.artwork ? (
                      <img src={media.artwork} alt={media.title || 'Album artwork'} />
                    ) : (
                      <Music size={56} strokeWidth={1.35} className="music-player-art-placeholder" />
                    )}
                  </div>
                </div>

                <div className="music-player-body">
                  <div className="music-player-meta-row">
                    <div className="music-player-meta">
                      <p className="music-player-title">
                        {media.hasSession && media.title ? media.title : 'Not Playing'}
                      </p>
                      {(media.hasSession && (media.artist || media.appLabel)) && (
                        <p className="music-player-sub">
                          {media.artist || media.appLabel}
                          {media.artist && media.appLabel ? ` · ${media.appLabel}` : ''}
                        </p>
                      )}
                    </div>
                    <span
                      className={`music-player-status-dots ${isPlaying ? 'playing' : ''}`}
                      aria-label={isPlaying ? 'Playing' : media.status === 'paused' ? 'Paused' : 'Standby'}
                      title={isPlaying ? 'Playing' : media.status === 'paused' ? 'Paused' : 'Not Playing'}
                    >
                      <span /><span /><span /><span />
                    </span>
                  </div>

                  {/* Seek / Progress Slider */}
                  <div className="music-player-seek">
                    <div className="music-capsule-range">
                      <div className="music-capsule-fill" style={{ width: `${pct}%` }} />
                      <input
                        type="range"
                        min={0}
                        max={hasDuration ? media.durationSec : 1}
                        step={1}
                        value={hasDuration ? activePos : 0}
                        disabled={!hasDuration}
                        onChange={(e) => setSeekDraft(Number(e.target.value))}
                        onPointerUp={(e) => {
                          if (!hasDuration) return;
                          const pos = Number((e.currentTarget as HTMLInputElement).value);
                          api.media('seek', pos).then(onRefresh).catch(() => {});
                        }}
                        onKeyUp={(e) => {
                          if (!hasDuration) return;
                          const pos = Number((e.currentTarget as HTMLInputElement).value);
                          api.media('seek', pos).then(onRefresh).catch(() => {});
                        }}
                        aria-label="Playback position"
                      />
                    </div>
                    <div className="music-player-times">
                      <span>{hasDuration ? formatTime(activePos) : '-:--'}</span>
                      <span>{hasDuration ? formatTime(media.durationSec) : '--:--'}</span>
                    </div>
                  </div>

                  {/* Transport Controls: -10s, Previous, Play/Pause, Next, +10s */}
                  <div className="music-player-transport" role="group" aria-label="Playback controls">
                    <button
                      type="button"
                      className="mp-btn mp-skip10"
                      onClick={() => skipBy(-10)}
                      aria-label="Skip back 10 seconds"
                      title="Back 10s"
                    >
                      <RotateCcw size={21} strokeWidth={1.9} />
                      <span>10</span>
                    </button>
                    <button
                      type="button"
                      className="mp-btn mp-step"
                      onClick={() => runMedia('previous')}
                      aria-label="Previous track"
                      title="Previous track"
                    >
                      <SkipBack size={30} fill="currentColor" strokeWidth={1.4} />
                    </button>
                    <button
                      type="button"
                      className={`mp-btn mp-play ${isPlaying ? 'playing' : ''}`}
                      onClick={() => runMedia('toggle')}
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                      title={isPlaying ? 'Pause' : 'Play'}
                    >
                      {isPlaying ? (
                        <Pause size={38} fill="currentColor" strokeWidth={1.2} />
                      ) : (
                        <Play size={38} fill="currentColor" strokeWidth={1.2} style={{ marginLeft: 4 }} />
                      )}
                    </button>
                    <button
                      type="button"
                      className="mp-btn mp-step"
                      onClick={() => runMedia('next')}
                      aria-label="Next track"
                      title="Next track"
                    >
                      <SkipForward size={30} fill="currentColor" strokeWidth={1.4} />
                    </button>
                    <button
                      type="button"
                      className="mp-btn mp-skip10"
                      onClick={() => skipBy(10)}
                      aria-label="Skip forward 10 seconds"
                      title="Forward 10s"
                    >
                      <RotateCw size={21} strokeWidth={1.9} />
                      <span>10</span>
                    </button>
                  </div>

                  {/* Volume Slider */}
                  <div className="music-player-volume" role="group" aria-label="Volume">
                    <button
                      type="button"
                      className={`mp-vol-icon ${telemetry.audio.muted ? 'muted' : ''}`}
                      onClick={() => api.setMute('toggle').then(onRefresh).catch(() => {})}
                      aria-label={telemetry.audio.muted ? 'Unmute audio' : 'Mute audio'}
                      title={telemetry.audio.muted ? 'Unmute' : 'Mute'}
                    >
                      {telemetry.audio.muted ? (
                        <VolumeX size={18} strokeWidth={1.9} />
                      ) : (
                        <Volume1 size={18} strokeWidth={1.9} />
                      )}
                    </button>
                    <div className="music-capsule-range vol">
                      <div className="music-capsule-fill bright" style={{ width: `${volPct}%` }} />
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={volPct}
                        onChange={(e) => setVolDraft(Number(e.target.value))}
                        onPointerUp={(e) => {
                          const val = Number((e.currentTarget as HTMLInputElement).value);
                          api.setVolume(val).then(onRefresh).catch(() => showToast('Volume failed', 'error'));
                        }}
                        onKeyUp={(e) => {
                          const val = Number((e.currentTarget as HTMLInputElement).value);
                          api.setVolume(val).then(onRefresh).catch(() => showToast('Volume failed', 'error'));
                        }}
                        aria-label="Laptop volume"
                      />
                    </div>
                    <button
                      type="button"
                      className="mp-vol-icon"
                      onClick={() => nudgeVolume(10)}
                      aria-label="Increase volume"
                      title="Volume +10%"
                    >
                      <Volume2 size={18} strokeWidth={1.9} />
                    </button>
                  </div>

                  {/* Output / Source Pill */}
                  <div className="music-player-output-wrap">
                    <button
                      type="button"
                      className={`music-player-output-pill ${telemetry.audio.muted ? 'muted' : ''}`}
                      onClick={() => api.setMute('toggle').then(onRefresh).catch(() => {})}
                      title="Toggle mute"
                    >
                      {telemetry.audio.muted ? (
                        <VolumeX size={14} strokeWidth={2} />
                      ) : (
                        <Laptop size={14} strokeWidth={2} />
                      )}
                      <span>{sourceLabel}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {tab === 'apps' && (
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
                  <button
                    type="button"
                    className="input-clear-btn"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                  >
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
                  <div
                    key={app.id}
                    className="app-tile"
                    onClick={() => handleLaunch(app)}
                    role="button"
                    tabIndex={0}
                  >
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
                              .focusProcess(win.hwnd)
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
                              .closeProcess(win.hwnd)
                              .then((res) => {
                                setRunning((prev) => prev.filter((x) => x.hwnd !== win.hwnd));
                                showToast(
                                  res.mode === 'ended'
                                    ? `Ended ${win.processName}`
                                    : `Closed ${win.processName}`,
                                  'info'
                                );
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
              <button
                type="button"
                className="sheet-row"
                onClick={onRequestCloseAll}
              >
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
        )}
        {tab === 'system' && (
          <div className="stack-md">
            <div className={`stat-card ${isLowBattery(telemetry.battery.percent, telemetry.battery.charging) ? 'is-warning' : ''}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 18 }}>
              <div>
                <div className="stat-label">Battery</div>
                <div className="stat-value" style={{ fontSize: 28, display: 'flex', alignItems: 'center', gap: 8 }}>
                  {telemetry.battery.hasBattery && telemetry.battery.percent !== null
                    ? `${telemetry.battery.percent}%`
                    : 'AC Power'}
                  {telemetry.battery.charging && <BatteryCharging size={22} className="tone-success-text" strokeWidth={1.8} />}
                </div>
                <div className="stat-hint">
                  {telemetry.battery.charging
                    ? 'Plugged in & charging'
                    : isLowBattery(telemetry.battery.percent, telemetry.battery.charging)
                      ? 'Low battery — plug in soon'
                      : 'On battery'}
                </div>
              </div>
              <span className="tile-badge-pill online">Windows {telemetry.release}</span>
            </div>

            {/* Volume Slider (moved from Controls) */}
            <div className="glass-panel stack-sm" style={{ padding: 16 }}>
              <AppleSlider
                variant="large"
                label={telemetry.audio.muted ? 'Volume (Muted)' : 'Volume'}
                value={telemetry.audio.muted ? 0 : volDraft}
                icon={telemetry.audio.muted ? <VolumeX size={16} strokeWidth={1.85} /> : <Volume2 size={16} strokeWidth={1.85} />}
                onChange={setVolDraft}
                onCommit={(val) => {
                  api.setVolume(val).then(onRefresh).catch(() => showToast('Volume failed', 'error'));
                }}
              />
              <div className="row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className={`preset-btn ${telemetry.audio.muted ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => api.setMute('toggle').then(onRefresh).catch(() => {})}
                >
                  {telemetry.audio.muted ? 'Unmute' : 'Mute'}
                </button>
                {[25, 50, 75, 100].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    className={`preset-btn ${!telemetry.audio.muted && Math.abs(volDraft - lvl) <= 3 ? 'active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      setVolDraft(lvl);
                      api.setVolume(lvl).then(onRefresh).catch(() => showToast('Volume failed', 'error'));
                    }}
                  >
                    {lvl}%
                  </button>
                ))}
              </div>
            </div>

            {/* Display Brightness (moved from Controls) */}
            <div className="glass-panel stack-sm" style={{ padding: 16 }}>
              <AppleSlider
                variant="large"
                label={telemetry.brightness.supported ? 'Display Brightness' : 'Brightness N/A'}
                value={telemetry.brightness.supported ? brightDraft : 0}
                disabled={!telemetry.brightness.supported}
                icon={<Sun size={16} strokeWidth={1.85} />}
                onChange={setBrightDraft}
                onCommit={commitBrightness}
              />
              {telemetry.brightness.supported && (
                <div className="preset-row" role="group" aria-label="Brightness presets">
                  {[25, 50, 75, 100].map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      className={`preset-btn ${Math.abs(brightDraft - lvl) <= 3 ? 'active' : ''}`}
                      onClick={() => commitBrightness(lvl)}
                    >
                      {lvl}%
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Power Controls (moved from Controls) */}
            <div className="stack-sm">
              <div className="sheet-group">
                <button type="button" className="sheet-row" onClick={() => onRequestPower('displayoff')}>
                  <span className="sheet-row-icon">
                    <MonitorOff size={18} strokeWidth={1.8} />
                  </span>
                  <span className="sheet-row-text">
                    <span className="sheet-row-title">Screen Off</span>
                    <span className="sheet-row-sub">Keep laptop awake with display dark</span>
                  </span>
                  <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
                </button>
                <button type="button" className="sheet-row" onClick={() => onRequestPower('sleep')}>
                  <span className="sheet-row-icon tone-warn">
                    <Moon size={18} strokeWidth={1.8} />
                  </span>
                  <span className="sheet-row-text">
                    <span className="sheet-row-title">Sleep</span>
                    <span className="sheet-row-sub">Suspend laptop to low-power state</span>
                  </span>
                  <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
                </button>
                <button type="button" className="sheet-row" onClick={() => onRequestPower('hibernate')}>
                  <span className="sheet-row-icon tone-warn">
                    <Disc3 size={18} strokeWidth={1.8} />
                  </span>
                  <span className="sheet-row-text">
                    <span className="sheet-row-title">Hibernate</span>
                    <span className="sheet-row-sub">Save open apps to disk and power down</span>
                  </span>
                  <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
                </button>
              </div>

              <div className="sheet-group">
                <button type="button" className="sheet-row" onClick={() => onRequestPower('restart')}>
                  <span className="sheet-row-icon tone-danger">
                    <RotateCcw size={18} strokeWidth={1.8} />
                  </span>
                  <span className="sheet-row-text">
                    <span className="sheet-row-title tone-danger-text">Restart</span>
                    <span className="sheet-row-sub">Confirmation &amp; safety countdown</span>
                  </span>
                  <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
                </button>
                <button type="button" className="sheet-row" onClick={() => onRequestPower('shutdown')}>
                  <span className="sheet-row-icon tone-danger">
                    <Power size={18} strokeWidth={1.8} />
                  </span>
                  <span className="sheet-row-text">
                    <span className="sheet-row-title tone-danger-text">Shutdown</span>
                    <span className="sheet-row-sub">Confirmation &amp; safety countdown</span>
                  </span>
                  <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
                </button>
              </div>
            </div>

            <form className="glass-panel stack-sm" onSubmit={handleOpenUrl} style={{ padding: 16 }}>
              <div className="row">
                <ExternalLink size={16} />
                <strong style={{ fontSize: 14 }}>Open Link in Brave</strong>
              </div>
              <div className="row">
                <input
                  className="input-field"
                  placeholder="https://youtube.com/..."
                  value={openUrl}
                  onChange={(e) => setOpenUrl(e.target.value)}
                />
                <button className="pill-btn primary" type="submit">
                  Open
                </button>
              </div>
            </form>

            <div className="glass-panel stack-sm" style={{ padding: 16 }}>
              <strong style={{ fontSize: 14 }}>Network Addresses</strong>
              {telemetry.lanAddresses.length === 0 ? (
                <div className="muted">No active LAN adapter detected.</div>
              ) : (
                telemetry.lanAddresses.map((net) => (
                  <div className="row-between" key={`${net.interface}-${net.address}`}>
                    <span className="muted">{net.interface}</span>
                    <code style={{ fontSize: 13 }}>
                      http://{net.address}:{config.port}
                    </code>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Tab Bar for Controls / Music / Apps / System */}
      <nav className="device-bottom-bar" aria-label="Laptop sections">
        <button
          type="button"
          className={tab === 'controls' ? 'active' : ''}
          onClick={() => setTab('controls')}
        >
          <SlidersHorizontal size={20} />
          <span>Controls</span>
        </button>
        <button
          type="button"
          className={tab === 'music' ? 'active' : ''}
          onClick={() => setTab('music')}
        >
          <Music size={20} />
          <span>Music</span>
        </button>
        <button
          type="button"
          className={tab === 'apps' ? 'active' : ''}
          onClick={() => setTab('apps')}
        >
          <Grid2x2 size={20} />
          <span>Apps</span>
        </button>
        <button
          type="button"
          className={tab === 'system' ? 'active' : ''}
          onClick={() => setTab('system')}
        >
          <Laptop size={20} />
          <span>System</span>
        </button>
      </nav>
    </div>
  );
}

export function CompanionModal({
  device,
  online,
  battery,
  onClose,
  showToast,
  onRefresh,
}: {
  device: CompanionDevice;
  online: boolean;
  battery: { percent: number | null; charging: boolean } | null;
  onClose: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
  onRefresh: () => void;
}) {
  const [urlInput, setUrlInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [webhookUrl, setWebhookUrl] = useState(device.webhookUrl || '');
  const [saving, setSaving] = useState(false);

  const Icon = device.type === 'ipad' ? Tablet : Smartphone;
  const accent = device.type === 'android' ? '#10b981' : device.type === 'ipad' ? '#8b5cf6' : '#38bdf8';

  const sendHandoff = async (kind: 'ping' | 'url' | 'note') => {
    try {
      await api.sendHandoff({
        targetType: device.type,
        kind,
        url: kind === 'url' ? urlInput.trim() : undefined,
        text: kind === 'note' ? noteInput.trim() : `Ping from Unified Control System`,
      });
      if (kind === 'url') setUrlInput('');
      if (kind === 'note') setNoteInput('');
      showToast(kind === 'ping' ? `Sent chime to ${device.name}` : `Sent to ${device.name}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Handoff failed', 'error');
    }
  };

  const saveWebhook = async () => {
    setSaving(true);
    try {
      await api.updateCompanion(device.id, { webhookUrl: webhookUrl.trim() });
      showToast('Webhook saved', 'success');
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid webhook URL', 'error');
    } finally {
      setSaving(false);
    }
  };

  const fireWebhook = async (action: string) => {
    try {
      await api.triggerWebhook(device.id, action);
      showToast(`Triggered "${action}" webhook`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Webhook failed', 'error');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="modal-header">
          <div className="modal-title-wrap">
            <div className="tile-icon-badge" style={{ background: accent }}>
              <Icon size={22} color="#fff" />
            </div>
            <div>
              <h2 className="modal-title">{device.name}</h2>
              <p className="modal-subtitle">
                {device.platform} · {online ? 'Connected now' : device.statusLabel}
                {battery?.percent !== null && battery?.percent !== undefined ? ` · ${battery.percent}%` : ''}
              </p>
            </div>
          </div>
          <button className="icon-circle-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="stack-md">
          <div className="glass-panel stack-sm" style={{ padding: 16 }}>
            <div className="row-between">
              <strong style={{ fontSize: 14 }}>Quick Web Actions</strong>
              <span className={`tile-badge-pill ${online ? 'online' : ''}`}>
                {online ? 'Live' : 'Offline'}
              </span>
            </div>
            <p className="muted" style={{ margin: 0, lineHeight: 1.45 }}>
              {device.notes}
            </p>
            <div className="row-wrap" style={{ marginTop: 4 }}>
              <button className="pill-btn primary" onClick={() => sendHandoff('ping')}>
                <Bell size={15} />
                Ping / Chime
              </button>
            </div>

            <div className="row" style={{ marginTop: 6 }}>
              <input
                className="input-field"
                placeholder={`Send link to ${device.name}...`}
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
              />
              <button
                className="pill-btn"
                disabled={!urlInput.trim()}
                onClick={() => sendHandoff('url')}
              >
                <Send size={15} />
              </button>
            </div>

            <div className="row">
              <input
                className="input-field"
                placeholder="Send clipboard note or message..."
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
              />
              <button
                className="pill-btn"
                disabled={!noteInput.trim()}
                onClick={() => sendHandoff('note')}
              >
                <Send size={15} />
              </button>
            </div>
          </div>

          <div className="glass-panel stack-sm" style={{ padding: 16 }}>
            <div className="row">
              <Webhook size={16} />
              <strong style={{ fontSize: 14 }}>{device.webhookLabel} (Optional v2 Bridge)</strong>
            </div>
            <p className="muted" style={{ margin: 0, lineHeight: 1.45 }}>
              Browsers cannot lock or launch native apps on iOS/Android directly. Paste an optional automation webhook (Shortcuts, Tasker, or MacroDroid) to connect OS-level controls later.
            </p>
            <div className="row">
              <input
                className="input-field"
                placeholder="https://..."
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
              />
              <button className="pill-btn primary" onClick={saveWebhook} disabled={saving}>
                Save
              </button>
            </div>
            {device.webhookUrl && (
              <div className="row-wrap" style={{ marginTop: 4 }}>
                <button className="pill-btn" onClick={() => fireWebhook('ping')}>
                  Test Webhook
                </button>
                <button className="pill-btn" onClick={() => fireWebhook('lock')}>
                  Trigger Lock Hook
                </button>
                <button className="pill-btn" onClick={() => fireWebhook('media_toggle')}>
                  Trigger Play/Pause Hook
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
