import { useEffect, useState } from 'react';
import { Check, RefreshCw, Speaker, Volume2, VolumeX } from 'lucide-react';
import { api } from '../../api';
import type { AudioOutputDevice, AudioSessionItem } from '../../types';
import { Sheet } from '../HomeSheets';

export function AudioMixerSheet({
  open,
  onClose,
  onChanged,
  showToast,
}: {
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [sessions, setSessions] = useState<AudioSessionItem[]>([]);
  const [outputs, setOutputs] = useState<AudioOutputDevice[]>([]);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [sRes, oRes] = await Promise.all([
        api.getAudioSessions().catch(() => ({ ok: false, sessions: [] })),
        api.getAudioOutputs().catch(() => ({ ok: false, outputs: [] })),
      ]);
      setSessions(Array.isArray(sRes.sessions) ? sRes.sessions : []);
      setOutputs(Array.isArray(oRes.outputs) ? oRes.outputs : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) load();
  }, [open]);

  const changeSessionVol = (pid: number, level: number) => {
    setSessions((prev) => prev.map((s) => (s.pid === pid ? { ...s, volume: level, muted: level > 0 ? false : s.muted } : s)));
  };

  const commitSessionVol = (pid: number, level: number) => {
    api
      .setSessionVolume(pid, level)
      .catch(() => showToast('Could not adjust app volume', 'error'));
  };

  const toggleSessionMute = async (session: AudioSessionItem) => {
    try {
      await api.setSessionMute(session.pid, 'toggle');
      setSessions((prev) => prev.map((s) => (s.pid === session.pid ? { ...s, muted: !s.muted } : s)));
    } catch {
      showToast('Could not mute app', 'error');
    }
  };

  const selectOutput = async (dev: AudioOutputDevice) => {
    try {
      await api.setAudioOutput(dev.id);
      setOutputs((prev) => prev.map((o) => ({ ...o, isDefault: o.id === dev.id })));
      showToast(`Output: ${dev.name}`, 'success');
      onChanged();
    } catch {
      showToast('Could not switch audio output', 'error');
    }
  };

  return (
    <Sheet
      open={open}
      title="Audio Mixer & Output"
      subtitle="Per-app volume and default playback device"
      onClose={onClose}
      maxWidth={460}
    >
      <div className="stack-md">
        <div className="row-between">
          <h3 className="panel-heading">Playback Output</h3>
          <button
            type="button"
            className="icon-circle-btn icon-circle-sm"
            onClick={load}
            title="Refresh audio"
            aria-label="Refresh audio devices and sessions"
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} aria-hidden="true" />
          </button>
        </div>

        <div className="list-stack" role="group" aria-label="Playback output devices">
          {outputs.length === 0 ? (
            <div className="empty-box" style={{ padding: 14 }}>
              {loading ? 'Loading audio devices…' : 'No active playback devices found.'}
            </div>
          ) : (
            outputs.map((out) => (
              <button
                key={out.id}
                type="button"
                className="list-row"
                aria-pressed={out.isDefault}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  cursor: 'pointer',
                  borderColor: out.isDefault ? 'var(--active-tile-border)' : undefined,
                  background: out.isDefault ? 'var(--active-tile-bg)' : undefined,
                }}
                onClick={() => selectOutput(out)}
              >
                <div className="sheet-row-icon" style={{ width: 32, height: 32 }} aria-hidden="true">
                  <Speaker size={15} />
                </div>
                <div className="list-row-info">
                  <div className="list-row-title" style={{ fontSize: 13.5 }}>{out.name}</div>
                </div>
                {out.isDefault && <Check size={16} aria-label="Default output" />}
              </button>
            ))
          )}
        </div>

        <div className="stack-sm">
          <h3 className="panel-heading">App Volume Mixer</h3>
          {sessions.length === 0 ? (
            <div className="empty-box" style={{ padding: 14 }}>
              {loading ? 'Loading app sessions…' : 'No active app audio sessions right now.'}
            </div>
          ) : (
            <div className="list-stack">
              {sessions.map((s) => (
                <div key={s.pid} className="list-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                  <div className="row-between">
                    <span className="list-row-title" style={{ fontSize: 13.5 }}>{s.displayName || s.processName}</span>
                    <span className="muted" style={{ fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
                      {s.muted ? 'Muted' : `${s.volume}%`}
                    </span>
                  </div>
                  <div className="row" style={{ gap: 10 }}>
                    <button
                      type="button"
                      className={`remote-mute-inline-btn ${s.muted ? 'muted' : ''}`}
                      onClick={() => toggleSessionMute(s)}
                      aria-label={s.muted ? `Unmute ${s.processName}` : `Mute ${s.processName}`}
                      aria-pressed={s.muted}
                    >
                      {s.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                    </button>
                    <input
                      type="range"
                      className="mixer-volume-slider"
                      min={0}
                      max={100}
                      value={s.muted ? 0 : s.volume}
                      onChange={(e) => changeSessionVol(s.pid, Number(e.target.value))}
                      onPointerUp={(e) => commitSessionVol(s.pid, Number((e.currentTarget as HTMLInputElement).value))}
                      onKeyUp={(e) => commitSessionVol(s.pid, Number((e.currentTarget as HTMLInputElement).value))}
                      style={{ flex: 1, accentColor: '#8e8e98' }}
                      aria-label={`${s.displayName || s.processName} volume`}
                      aria-valuetext={s.muted ? 'Muted' : `${s.volume}%`}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}
