import {
  Grid2x2,
  Minus,
  Monitor,
  Music,
  Pause,
  Play,
  Plus,
  Presentation,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Sliders,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api, resolveAssetUrl } from '../../api';
import type { MediaState, TelemetryState } from '../../types';
import { formatTime } from '../../utils/color';
import { InlineTrackpad } from '../InlineTrackpad';
import type { KeyboardPayload, MousePayload } from '../TrackpadModal';

export function ControlsTab({
  media,
  telemetry,
  volDraft,
  seekDraft,
  desktopDraft,
  desktopBusy,
  desktopCount,
  setSeekDraft,
  runMedia,
  skipBy,
  nudgeVolume,
  handleSwitchDesktop,
  onOpenApps,
  onOpenMixer,
  onOpenPresentation,
  onMouse,
  onKeyboard,
  onRefresh,
  showToast,
}: {
  media: MediaState;
  telemetry: TelemetryState;
  volDraft: number;
  seekDraft: number | null;
  desktopDraft: number;
  desktopBusy: boolean;
  desktopCount: number;
  setSeekDraft: (val: number | null) => void;
  runMedia: (cmd: 'play' | 'pause' | 'toggle' | 'next' | 'previous') => void;
  skipBy: (deltaSec: number) => void;
  nudgeVolume: (delta: number) => void;
  handleSwitchDesktop: (idx: number) => void;
  onOpenApps: () => void;
  onOpenMixer: () => void;
  onOpenPresentation: () => void;
  onMouse: (payload: MousePayload) => void;
  onKeyboard: (payload: KeyboardPayload) => void;
  onRefresh: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const artSrc = resolveAssetUrl(media.artworkUrl || media.artwork);

  return (
    <div className="remote-body" role="group" aria-label="Laptop Remote Control">
      <div className="remote-col remote-col-primary">
        <InlineTrackpad onMouse={onMouse} onKeyboard={onKeyboard} autoFocusKeyboard={false} />
      </div>

      <div className="remote-col remote-col-secondary">
        <div className="remote-music-flat" role="group" aria-label="Media Controls">
          <div className="remote-music-top">
            <div className="remote-music-art">
              {artSrc ? <img src={artSrc} alt="" /> : <Music size={17} strokeWidth={1.8} />}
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
                onChange={(e) => setSeekDraft(Number(e.target.value))}
                onPointerUp={(e) => {
                  const pos = Number((e.currentTarget as HTMLInputElement).value);
                  api.media('seek', pos).then(onRefresh).catch(() => {});
                }}
                aria-label="Playback position"
              />
            </div>
          )}

          <div className="remote-music-controls">
            <button type="button" className="remote-media-btn skip-10" onClick={() => skipBy(-10)} aria-label="Skip back 10 seconds">
              <RotateCcw size={16} strokeWidth={1.9} />
              <span>10</span>
            </button>
            <button type="button" className="remote-media-btn" onClick={() => runMedia('previous')} aria-label="Previous track">
              <SkipBack size={18} strokeWidth={1.9} />
            </button>
            <button
              type="button"
              className={`remote-media-btn play-btn ${media.status === 'playing' ? 'playing' : ''}`}
              onClick={() => runMedia('toggle')}
              aria-label={media.status === 'playing' ? 'Pause' : 'Play'}
            >
              {media.status === 'playing' ? (
                <Pause size={19} strokeWidth={2} />
              ) : (
                <Play size={19} strokeWidth={2} style={{ marginLeft: 2 }} />
              )}
            </button>
            <button type="button" className="remote-media-btn" onClick={() => runMedia('next')} aria-label="Next track">
              <SkipForward size={18} strokeWidth={1.9} />
            </button>
            <button type="button" className="remote-media-btn skip-10" onClick={() => skipBy(10)} aria-label="Skip forward 10 seconds">
              <RotateCw size={16} strokeWidth={1.9} />
              <span>10</span>
            </button>
          </div>
        </div>

        {/* Single-Line Mute + Volume Down / Readout / Volume Up + Mixer */}
        <div className="remote-volume-line" role="group" aria-label="Volume Control">
          <button
            type="button"
            className={`remote-mute-inline-btn ${telemetry.audio.muted ? 'muted' : ''}`}
            onClick={() => api.setMute('toggle').then(onRefresh).catch(() => {})}
            aria-label={telemetry.audio.muted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={telemetry.audio.muted}
          >
            {telemetry.audio.muted ? <VolumeX size={17} strokeWidth={1.9} /> : <Volume2 size={17} strokeWidth={1.9} />}
          </button>
          <button type="button" className="remote-vol-step-btn" onClick={() => nudgeVolume(-5)} aria-label="Decrease volume">
            <Minus size={17} strokeWidth={2.1} />
          </button>
          <span className={`remote-volume-readout ${telemetry.audio.muted ? 'muted' : ''}`}>
            {telemetry.audio.muted ? 'Mute' : `${volDraft}%`}
          </span>
          <button type="button" className="remote-vol-step-btn" onClick={() => nudgeVolume(5)} aria-label="Increase volume">
            <Plus size={17} strokeWidth={2.1} />
          </button>
          <button
            type="button"
            className="remote-mute-inline-btn"
            onClick={onOpenMixer}
            aria-label="Open app volume mixer and audio outputs"
            title="Audio Mixer"
          >
            <Sliders size={15} strokeWidth={1.9} />
          </button>
        </div>

        <div className="remote-action-pair" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          <button
            type="button"
            className="remote-flat-action"
            onClick={() => api.showDesktop().catch(() => showToast('Could not show desktop', 'error'))}
          >
            <Monitor size={16} strokeWidth={1.85} />
            <span>Desktop</span>
          </button>
          <button type="button" className="remote-flat-action" onClick={onOpenPresentation}>
            <Presentation size={16} strokeWidth={1.85} />
            <span>Present</span>
          </button>
          <button type="button" className="remote-flat-action" onClick={onOpenApps}>
            <Grid2x2 size={16} strokeWidth={1.85} />
            <span>Apps</span>
          </button>
        </div>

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
  );
}
