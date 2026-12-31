import {
  Laptop,
  Music,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Sliders,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api, resolveAssetUrl } from '../../api';
import type { MediaState, PublicConfig, TelemetryState } from '../../types';
import { formatTime } from '../../utils/color';

export function MusicTab({
  media,
  telemetry,
  config,
  volDraft,
  seekDraft,
  setVolDraft,
  setSeekDraft,
  runMedia,
  skipBy,
  nudgeVolume,
  onOpenMixer,
  onRefresh,
  showToast,
}: {
  media: MediaState;
  telemetry: TelemetryState;
  config: PublicConfig;
  volDraft: number;
  seekDraft: number | null;
  setVolDraft: (val: number) => void;
  setSeekDraft: (val: number | null) => void;
  runMedia: (cmd: 'play' | 'pause' | 'toggle' | 'next' | 'previous') => void;
  skipBy: (deltaSec: number) => void;
  nudgeVolume: (delta: number) => void;
  onOpenMixer: () => void;
  onRefresh: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const hasDuration = media.durationSec > 0;
  const activePos = Math.min(seekDraft !== null ? seekDraft : media.positionSec || 0, hasDuration ? media.durationSec : 0);
  const pct = hasDuration ? Math.max(0, Math.min(100, (activePos / media.durationSec) * 100)) : 0;
  const volPct = telemetry.audio.muted ? 0 : Math.max(0, Math.min(100, volDraft));
  const isPlaying = media.status === 'playing';
  const artSrc = resolveAssetUrl(media.artworkUrl || media.artwork);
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
            {artSrc ? (
              <img src={artSrc} alt={media.title || 'Album artwork'} />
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
              {media.hasSession && (media.artist || media.appLabel) && (
                <p className="music-player-sub">
                  {media.artist || media.appLabel}
                  {media.artist && media.appLabel ? ` · ${media.appLabel}` : ''}
                </p>
              )}
            </div>
            <span
              className={`music-player-status-dots ${isPlaying ? 'playing' : ''}`}
              role="img"
              aria-label={isPlaying ? 'Playing' : media.status === 'paused' ? 'Paused' : 'Standby'}
            >
              <span /><span /><span /><span />
            </span>
          </div>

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

          <div className="music-player-transport" role="group" aria-label="Playback controls">
            <button type="button" className="mp-btn mp-skip10" onClick={() => skipBy(-10)} aria-label="Skip back 10 seconds">
              <RotateCcw size={21} strokeWidth={1.9} />
              <span>10</span>
            </button>
            <button type="button" className="mp-btn mp-step" onClick={() => runMedia('previous')} aria-label="Previous track">
              <SkipBack size={30} fill="currentColor" strokeWidth={1.4} />
            </button>
            <button type="button" className={`mp-btn mp-play ${isPlaying ? 'playing' : ''}`} onClick={() => runMedia('toggle')} aria-label={isPlaying ? 'Pause' : 'Play'}>
              {isPlaying ? (
                <Pause size={38} fill="currentColor" strokeWidth={1.2} />
              ) : (
                <Play size={38} fill="currentColor" strokeWidth={1.2} style={{ marginLeft: 4 }} />
              )}
            </button>
            <button type="button" className="mp-btn mp-step" onClick={() => runMedia('next')} aria-label="Next track">
              <SkipForward size={30} fill="currentColor" strokeWidth={1.4} />
            </button>
            <button type="button" className="mp-btn mp-skip10" onClick={() => skipBy(10)} aria-label="Skip forward 10 seconds">
              <RotateCw size={21} strokeWidth={1.9} />
              <span>10</span>
            </button>
          </div>

          <div className="music-player-volume" role="group" aria-label="Volume">
            <button
              type="button"
              className={`mp-vol-icon ${telemetry.audio.muted ? 'muted' : ''}`}
              onClick={() => api.setMute('toggle').then(onRefresh).catch(() => {})}
              aria-label={telemetry.audio.muted ? 'Unmute audio' : 'Mute audio'}
            >
              {telemetry.audio.muted ? <VolumeX size={18} strokeWidth={1.9} /> : <Volume1 size={18} strokeWidth={1.9} />}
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
            <button type="button" className="mp-vol-icon" onClick={() => nudgeVolume(10)} aria-label="Increase volume">
              <Volume2 size={18} strokeWidth={1.9} />
            </button>
          </div>

          <div className="music-player-output-wrap" style={{ gap: 8 }}>
            <button
              type="button"
              className={`music-player-output-pill ${telemetry.audio.muted ? 'muted' : ''}`}
              onClick={onOpenMixer}
              title="Open Audio Mixer & Output Switcher"
              aria-haspopup="dialog"
              aria-label={`Audio output: ${sourceLabel}. Open audio mixer and output switcher`}
            >
              {telemetry.audio.muted ? <VolumeX size={14} strokeWidth={2} /> : <Laptop size={14} strokeWidth={2} />}
              <span>{sourceLabel}</span>
              <Sliders size={12} strokeWidth={2} style={{ opacity: 0.7 }} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
