import { useEffect, useState } from 'react';
import {
  Music,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api, resolveAssetUrl } from '../api';
import type { MediaState, TelemetryState } from '../types';
import { AppleSlider } from './AppleSlider';
import { formatTime, triggerHapticTick } from '../utils/color';

export function NowPlayingCard({
  media,
  telemetry,
  onOpenControls,
  onRefresh,
  showToast,
}: {
  media: MediaState;
  telemetry: TelemetryState;
  onOpenControls: () => void;
  onRefresh: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [volDraft, setVolDraft] = useState(telemetry.audio.volume);
  const [seekDraft, setSeekDraft] = useState<number | null>(null);

  useEffect(() => {
    setVolDraft(telemetry.audio.volume);
  }, [telemetry.audio.volume]);

  const hasTrack = Boolean(media.hasSession && media.title);
  const isPlaying = media.status === 'playing';
  const muted = telemetry.audio.muted;
  const shownPos = seekDraft !== null ? seekDraft : Math.min(media.positionSec, media.durationSec || 0);
  const progressPct = media.durationSec > 0 ? Math.max(0, Math.min(100, (shownPos / media.durationSec) * 100)) : 0;

  const runMedia = (cmd: 'toggle' | 'previous' | 'next') => {
    triggerHapticTick();
    api
      .media(cmd)
      .then(onRefresh)
      .catch((err) => showToast(err instanceof Error ? err.message : 'Media command failed', 'error'));
  };

  const toggleMute = () => {
    triggerHapticTick();
    api
      .setMute('toggle')
      .then(onRefresh)
      .catch(() => showToast('Could not toggle mute', 'error'));
  };

  const subLine = hasTrack
    ? [media.artist, media.appLabel].filter(Boolean).join(' · ') || 'Laptop media'
    : 'Tap to open media & remote';

  return (
    <div className={`media-card ${isPlaying ? 'is-playing' : ''}`}>
      <div className="media-card-head">
        <button
          type="button"
          className="media-card-meta-btn"
          onClick={onOpenControls}
          aria-label={hasTrack ? `Open controls for ${media.title}` : 'Open media and remote controls'}
        >
          <div className="media-art">
            {hasTrack && (media.artworkUrl || media.artwork) ? (
              <img src={resolveAssetUrl(media.artworkUrl || media.artwork)} alt="" />
            ) : (
              <Music size={22} strokeWidth={1.75} />
            )}
          </div>
          <div className="media-copy">
            <div className="media-title">{hasTrack ? media.title : 'Nothing playing'}</div>
            <div className="media-subtitle">{subLine}</div>
          </div>
        </button>

        <div className="media-transport-inline" role="group" aria-label="Playback controls">
          <button
            type="button"
            className="media-btn"
            onClick={() => runMedia('previous')}
            aria-label="Previous track"
          >
            <SkipBack size={18} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className={`media-btn media-btn-primary ${isPlaying ? 'is-playing' : ''}`}
            onClick={() => runMedia('toggle')}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <Pause size={20} strokeWidth={1.9} />
            ) : (
              <Play size={20} strokeWidth={1.9} style={{ marginLeft: 2 }} />
            )}
          </button>
          <button
            type="button"
            className="media-btn"
            onClick={() => runMedia('next')}
            aria-label="Next track"
          >
            <SkipForward size={18} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      {hasTrack && media.durationSec > 0 && (
        <div className="media-progress">
          <div className="media-progress-track-wrap">
            <div className="media-progress-rail" aria-hidden="true">
              <div className="media-progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <input
              type="range"
              className="media-progress-input"
              min={0}
              max={media.durationSec}
              step={1}
              value={Math.round(shownPos)}
              onChange={(e) => setSeekDraft(Number(e.target.value))}
              onPointerUp={(e) => {
                const pos = Number((e.currentTarget as HTMLInputElement).value);
                setSeekDraft(null);
                api.media('seek', pos).then(onRefresh).catch(() => {});
              }}
              onKeyUp={(e) => {
                const pos = Number((e.currentTarget as HTMLInputElement).value);
                setSeekDraft(null);
                api.media('seek', pos).then(onRefresh).catch(() => {});
              }}
              aria-label="Playback progress"
            />
          </div>
          <div className="media-progress-times">
            <span>{formatTime(shownPos)}</span>
            <span>-{formatTime(Math.max(0, media.durationSec - shownPos))}</span>
          </div>
        </div>
      )}

      <div className="media-volume-row">
        <button
          type="button"
          className={`media-mute-btn ${muted ? 'is-muted' : ''}`}
          onClick={toggleMute}
          aria-label={muted ? 'Unmute laptop audio' : 'Mute laptop audio'}
          aria-pressed={muted}
        >
          {muted ? <VolumeX size={18} strokeWidth={1.8} /> : <Volume2 size={18} strokeWidth={1.8} />}
        </button>
        <div className="media-volume-slider">
          <AppleSlider
            variant="compact"
            hideMeta
            label={muted ? 'Audio muted' : 'Laptop volume'}
            value={muted ? 0 : volDraft}
            icon={muted ? <VolumeX size={14} strokeWidth={1.8} /> : <Volume2 size={14} strokeWidth={1.8} />}
            onChange={setVolDraft}
            onCommit={(val) => {
              api
                .setVolume(val)
                .then(onRefresh)
                .catch(() => showToast('Volume adjustment failed', 'error'));
            }}
          />
        </div>
        <span className={`media-volume-pct ${muted ? 'is-muted' : ''}`}>
          {muted ? 'Muted' : `${volDraft}%`}
        </span>
      </div>
    </div>
  );
}
