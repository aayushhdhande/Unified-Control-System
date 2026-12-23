import { useEffect, useState } from 'react';
import { Monitor, Music2, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { api, resolveAssetUrl } from '../api';
import type { UnifiedState } from '../types';
import { AppleSlider } from './AppleSlider';

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function MediaView({
  state,
  onRefresh,
  showToast,
}: {
  state: UnifiedState;
  onRefresh: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const { media, telemetry, config } = state;
  const [volDraft, setVolDraft] = useState(telemetry.audio.volume);

  useEffect(() => {
    setVolDraft(telemetry.audio.volume);
  }, [telemetry.audio.volume]);

  const sendMedia = async (cmd: 'play' | 'pause' | 'toggle' | 'next' | 'previous') => {
    try {
      await api.media(cmd);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Media command failed', 'error');
    }
  };

  return (
    <div className="stack-md" style={{ maxWidth: 620, margin: '0 auto' }}>
      <div className="glass-panel stack-md" style={{ padding: 28, textAlign: 'center' }}>
        <div className="row-between">
          <span className="tile-badge-pill">
            <Monitor size={12} style={{ verticalAlign: '-2px', marginRight: 5 }} />
            {config.laptopDevice.name}
          </span>
          <span className={`tile-badge-pill ${media.status === 'playing' ? 'online' : ''}`}>
            {media.status === 'playing' ? 'Playing' : media.status === 'paused' ? 'Paused' : 'Standby'}
          </span>
        </div>

        <div className="album-art large">
          {media.artworkUrl || media.artwork ? <img src={resolveAssetUrl(media.artworkUrl || media.artwork)} alt="" /> : <Music2 size={72} />}
        </div>

        <div>
          <h2 className="modal-title" style={{ fontSize: 24 }}>
            {media.hasSession && media.title ? media.title : 'Ready for Playback'}
          </h2>
          <p className="muted" style={{ fontSize: 15, marginTop: 6 }}>
            {media.hasSession && media.artist
              ? `${media.artist}${media.album ? ` · ${media.album}` : ''}`
              : 'Start music or video on your laptop — or tap Play to trigger system media keys.'}
          </p>
          {media.appLabel && (
            <span className="track-app" style={{ marginTop: 10 }}>
              {media.appLabel}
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
              value={Math.min(media.positionSec, media.durationSec)}
              onChange={(e) => {
                api.media('seek', Number(e.target.value)).then(onRefresh).catch(() => {});
              }}
            />
            <div className="progress-times">
              <span>{formatTime(media.positionSec)}</span>
              <span>{formatTime(media.durationSec)}</span>
            </div>
          </div>
        )}

        <div className="media-transport" style={{ gap: 24 }}>
          <button className="transport-btn" onClick={() => sendMedia('previous')} aria-label="Previous">
            <SkipBack size={22} />
          </button>
          <button
            className="transport-btn primary"
            style={{ width: 72, height: 72 }}
            onClick={() => sendMedia('toggle')}
            aria-label={media.status === 'playing' ? 'Pause' : 'Play'}
          >
            {media.status === 'playing' ? <Pause size={28} /> : <Play size={28} style={{ marginLeft: 3 }} />}
          </button>
          <button className="transport-btn" onClick={() => sendMedia('next')} aria-label="Next">
            <SkipForward size={22} />
          </button>
        </div>

        <div className="row" style={{ marginTop: 4 }}>
          <div style={{ flex: 1 }}>
            <AppleSlider
              label={telemetry.audio.muted ? 'Muted' : 'Laptop Volume'}
              value={telemetry.audio.muted ? 0 : volDraft}
              icon={telemetry.audio.muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              onChange={setVolDraft}
              onCommit={(val) => {
                api.setVolume(val).then(onRefresh).catch(() => {});
              }}
            />
          </div>
          <button
            className="icon-circle-btn"
            style={{ width: 54, height: 54, borderRadius: 18 }}
            onClick={() => api.setMute('toggle').then(onRefresh).catch(() => {})}
            aria-label="Toggle Mute"
          >
            {telemetry.audio.muted ? <VolumeX size={20} color="#fca5a5" /> : <Volume2 size={20} />}
          </button>
        </div>
      </div>

      <div className="glass-panel stack-sm">
        <strong style={{ fontSize: 15 }}>Quick Media Launchers</strong>
        <div className="row-wrap">
          <button
            className="pill-btn"
            onClick={() =>
              api.launchApp('app-brave').then(() => showToast('Launching Brave on laptop', 'success')).catch(() => {})
            }
          >
            Launch Brave
          </button>
          <button
            className="pill-btn"
            onClick={() =>
              api.openUrlOnLaptop('https://www.youtube.com').then(() => showToast('Opening YouTube in Brave', 'success')).catch(() => {})
            }
          >
            Open YouTube
          </button>
          <button
            className="pill-btn"
            onClick={() =>
              api.openUrlOnLaptop('https://open.spotify.com').then(() => showToast('Opening Spotify Web in Brave', 'success')).catch(() => {})
            }
          >
            Open Spotify Web
          </button>
        </div>
      </div>
    </div>
  );
}
