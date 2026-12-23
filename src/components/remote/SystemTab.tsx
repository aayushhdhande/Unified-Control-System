import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  ChevronRight,
  Clipboard,
  Copy,
  Disc3,
  ExternalLink,
  MonitorOff,
  Moon,
  Power,
  Presentation,
  RefreshCw,
  RotateCcw,
  Sun,
  Timer,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../../api';
import type {
  DroppedFileItem,
  PowerAction,
  ProcessItem,
  PublicConfig,
  SleepTimerState,
  SysInfoState,
  TelemetryState,
} from '../../types';
import { isLowBattery } from '../../utils/color';
import { AppleSlider } from '../AppleSlider';

function formatUptime(sec: number) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatCountdown(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function SystemTab({
  telemetry,
  config,
  volDraft,
  brightDraft,
  openUrl,
  setVolDraft,
  setBrightDraft,
  setOpenUrl,
  commitBrightness,
  handleOpenUrl,
  onRequestPower,
  onOpenPresentation,
  onRefresh,
  showToast,
}: {
  telemetry: TelemetryState;
  config: PublicConfig;
  volDraft: number;
  brightDraft: number;
  openUrl: string;
  setVolDraft: (val: number) => void;
  setBrightDraft: (val: number) => void;
  setOpenUrl: (val: string) => void;
  commitBrightness: (val: number) => void;
  handleOpenUrl: (e: React.FormEvent) => void;
  onRequestPower: (action: Exclude<PowerAction, 'abort'>) => void;
  onOpenPresentation: () => void;
  onRefresh: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [clipText, setClipText] = useState('');
  const [clipBusy, setClipBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState<DroppedFileItem[]>([]);
  const [sysInfo, setSysInfo] = useState<SysInfoState | null>(null);
  const [processes, setProcesses] = useState<ProcessItem[]>([]);
  const [showProcesses, setShowProcesses] = useState(false);
  const [timerAction, setTimerAction] = useState<SleepTimerState['action']>('sleep');
  const [timerRemaining, setTimerRemaining] = useState<number>(0);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Opt-in live telemetry: polled ONLY while System tab is mounted
  useEffect(() => {
    let active = true;
    const pollSys = () => {
      api
        .getSysInfo()
        .then((res) => {
          if (active && res?.ok) setSysInfo(res);
        })
        .catch(() => {});
    };
    pollSys();
    const id = window.setInterval(pollSys, 4000);
    api
      .listDroppedFiles()
      .then((res) => {
        if (active && Array.isArray(res.files)) setDroppedFiles(res.files);
      })
      .catch(() => {});
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    if (!showProcesses) return;
    api
      .getProcesses()
      .then((res) => {
        if (Array.isArray(res.processes)) setProcesses(res.processes);
      })
      .catch(() => {});
  }, [showProcesses]);

  useEffect(() => {
    const t = telemetry.sleepTimer;
    if (!t) {
      setTimerRemaining(0);
      return;
    }
    const update = () => {
      setTimerRemaining(Math.max(0, Math.ceil((t.executesAt - Date.now()) / 1000)));
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [telemetry.sleepTimer]);

  const pullClipboard = async () => {
    setClipBusy(true);
    try {
      const res = await api.getClipboard();
      setClipText(res.text || '');
      if (res.text && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(res.text).catch(() => {});
      }
      showToast(res.text ? 'Pulled laptop clipboard' : 'Laptop clipboard is empty', 'success');
    } catch {
      showToast('Could not read laptop clipboard', 'error');
    } finally {
      setClipBusy(false);
    }
  };

  const pushClipboard = async () => {
    setClipBusy(true);
    try {
      let textToSend = clipText;
      if (!textToSend && navigator.clipboard?.readText) {
        textToSend = await navigator.clipboard.readText().catch(() => '');
        if (textToSend) setClipText(textToSend);
      }
      await api.setClipboard(textToSend);
      showToast('Sent to laptop clipboard', 'success');
    } catch {
      showToast('Could not update laptop clipboard', 'error');
    } finally {
      setClipBusy(false);
    }
  };

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const res = await api.uploadFile(file);
      showToast(`Saved ${res.filename} to Downloads`, 'success');
      const list = await api.listDroppedFiles().catch(() => null);
      if (list && Array.isArray(list.files)) setDroppedFiles(list.files);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const preferredLabel =
    config.preferredBrowser && config.preferredBrowser !== 'default'
      ? config.preferredBrowser.charAt(0).toUpperCase() + config.preferredBrowser.slice(1)
      : 'Default Browser';

  return (
    <div className="stack-md">
      {/* Battery + Opt-In Live Telemetry */}
      <div className={`stat-card ${isLowBattery(telemetry.battery.percent, telemetry.battery.charging) ? 'is-warning' : ''}`} style={{ padding: 16 }}>
        <div className="row-between">
          <div>
            <div className="stat-label">Battery</div>
            <div className="stat-value" style={{ fontSize: 26, display: 'flex', alignItems: 'center', gap: 8 }}>
              {telemetry.battery.hasBattery ? `${telemetry.battery.percent}%` : 'AC Power'}
              {telemetry.battery.charging && <BatteryCharging size={20} color="#34d399" />}
            </div>
            <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
              {telemetry.battery.hasBattery
                ? telemetry.battery.charging
                  ? 'Charging'
                  : isLowBattery(telemetry.battery.percent, telemetry.battery.charging)
                    ? 'Low battery — plug in soon'
                    : 'Running on battery'
                : 'Connected to wall power'}
            </div>
          </div>
          {sysInfo && (
            <div style={{ textAlign: 'right', fontSize: 12, color: 'var(--ink-secondary)', lineHeight: 1.55, fontVariantNumeric: 'tabular-nums' }}>
              <div><Activity size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />CPU {sysInfo.cpuPercent}%</div>
              <div>RAM {sysInfo.ramPercent}% ({Math.round(sysInfo.ramUsedMb / 1024)}/{Math.round(sysInfo.ramTotalMb / 1024)} GB)</div>
              <div>Disk {sysInfo.diskPercent}% · Up {formatUptime(sysInfo.uptimeSec)}</div>
            </div>
          )}
        </div>
      </div>

      {/* Master Volume */}
      <div className="glass-panel stack-sm" style={{ padding: 16 }}>
        <div className="row-between">
          <strong style={{ fontSize: 14 }}>Volume</strong>
          <button
            type="button"
            className={`pill-btn pill-sm ${telemetry.audio.muted ? 'danger' : ''}`}
            onClick={() => api.setMute('toggle').then(onRefresh).catch(() => {})}
          >
            {telemetry.audio.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            {telemetry.audio.muted ? 'Unmute' : 'Mute'}
          </button>
        </div>
        <AppleSlider
          variant="large"
          label={telemetry.audio.muted ? 'Audio Muted' : 'Master Volume'}
          value={telemetry.audio.muted ? 0 : volDraft}
          icon={telemetry.audio.muted ? <VolumeX size={16} strokeWidth={1.85} /> : <Volume2 size={16} strokeWidth={1.85} />}
          onChange={setVolDraft}
          onCommit={(val) => api.setVolume(val).then(onRefresh).catch(() => showToast('Volume failed', 'error'))}
        />
        <div className="preset-row" role="group" aria-label="Volume presets">
          {[20, 40, 65, 100].map((lvl) => (
            <button
              key={lvl}
              type="button"
              className={`preset-btn ${!telemetry.audio.muted && Math.abs(volDraft - lvl) <= 3 ? 'active' : ''}`}
              onClick={() => {
                setVolDraft(lvl);
                api.setVolume(lvl).then(onRefresh).catch(() => {});
              }}
            >
              {lvl}%
            </button>
          ))}
        </div>
      </div>

      {/* Display Brightness (WMI + DDC/CI External Monitors) */}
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

      {/* Sleep Timer */}
      <div className="glass-panel stack-sm" style={{ padding: 16 }}>
        <div className="row-between">
          <div className="row" style={{ gap: 7 }}>
            <Timer size={16} />
            <strong style={{ fontSize: 14 }}>Sleep Timer</strong>
          </div>
          {telemetry.sleepTimer && timerRemaining > 0 && (
            <button
              type="button"
              className="pill-btn pill-sm danger"
              onClick={() => api.cancelSleepTimer().then(() => { onRefresh(); showToast('Timer canceled', 'info'); }).catch(() => {})}
            >
              Cancel ({formatCountdown(timerRemaining)})
            </button>
          )}
        </div>
        <div className="row-wrap" style={{ gap: 8 }}>
          <select
            className="input-field"
            style={{ width: 'auto', minHeight: 34, padding: '5px 10px', fontSize: 12.5 }}
            value={timerAction}
            onChange={(e) => setTimerAction(e.target.value as SleepTimerState['action'])}
          >
            <option value="sleep">Sleep Laptop</option>
            <option value="displayoff">Turn Screen Off</option>
            <option value="pause">Pause Media</option>
            <option value="mute">Mute Audio</option>
            <option value="shutdown">Shutdown</option>
          </select>
          {[5, 15, 30, 60].map((mins) => (
            <button
              key={mins}
              type="button"
              className="pill-btn pill-sm"
              onClick={() =>
                api
                  .startSleepTimer(mins, timerAction)
                  .then((r) => { onRefresh(); showToast(r.message || `Timer set for ${mins}m`, 'success'); })
                  .catch(() => showToast('Could not start timer', 'error'))
              }
            >
              {mins}m
            </button>
          ))}
        </div>
      </div>

      {/* Two-Way Native Clipboard Sync */}
      <div className="glass-panel stack-sm" style={{ padding: 16 }}>
        <div className="row-between">
          <div className="row" style={{ gap: 7 }}>
            <Clipboard size={16} />
            <strong style={{ fontSize: 14 }}>Clipboard Sync</strong>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="pill-btn pill-sm" disabled={clipBusy} onClick={pullClipboard}>
              <Copy size={12} />
              Pull
            </button>
            <button type="button" className="pill-btn primary pill-sm" disabled={clipBusy} onClick={pushClipboard}>
              Push
            </button>
          </div>
        </div>
        <textarea
          className="input-field"
          rows={2}
          style={{ resize: 'vertical', fontSize: 13 }}
          placeholder="Paste text to push to laptop, or tap Pull to fetch laptop clipboard…"
          value={clipText}
          onChange={(e) => setClipText(e.target.value)}
        />
      </div>

      {/* Quick File Drop */}
      <div className="glass-panel stack-sm" style={{ padding: 16 }}>
        <div className="row-between">
          <div className="row" style={{ gap: 7 }}>
            <Upload size={16} />
            <strong style={{ fontSize: 14 }}>Quick File Drop</strong>
          </div>
          <button type="button" className="pill-btn pill-sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? 'Uploading…' : 'Send File'}
          </button>
          <input ref={fileRef} type="file" style={{ display: 'none' }} onChange={(e) => handleUpload(e.target.files?.[0])} />
        </div>
        <div className="muted" style={{ fontSize: 12 }}>
          Drops directly into Downloads\UnifiedControlSystem (max 250 MB).
        </div>
        {droppedFiles.length > 0 && (
          <div className="list-stack">
            {droppedFiles.slice(0, 4).map((f) => (
              <div className="row-between" key={f.name} style={{ fontSize: 12.5 }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                <span className="muted" style={{ flexShrink: 0, marginLeft: 8 }}>{formatBytes(f.size)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Process Manager Lite (Opt-In) */}
      <div className="glass-panel stack-sm" style={{ padding: 16 }}>
        <div className="row-between">
          <strong style={{ fontSize: 14 }}>Process Manager</strong>
          <div className="row" style={{ gap: 6 }}>
            {showProcesses && (
              <button
                type="button"
                className="icon-circle-btn"
                style={{ width: 30, height: 30 }}
                onClick={() => api.getProcesses().then((r) => setProcesses(r.processes || [])).catch(() => {})}
              >
                <RefreshCw size={13} />
              </button>
            )}
            <button type="button" className="pill-btn pill-sm" onClick={() => setShowProcesses((v) => !v)}>
              {showProcesses ? 'Hide' : 'Show Top 25'}
            </button>
          </div>
        </div>
        {showProcesses && (
          <div className="list-stack">
            {processes.map((p) => (
              <div className="list-row" key={p.pid} style={{ padding: '8px 10px' }}>
                <div className="list-row-info">
                  <div className="list-row-title" style={{ fontSize: 13 }}>{p.name}</div>
                  <div className="list-row-sub" style={{ fontSize: 11.5 }}>
                    PID {p.pid} · {p.memoryMb} MB{p.isProtected ? ' · Protected' : ''}
                  </div>
                </div>
                {!p.isProtected && (
                  <button
                    type="button"
                    className="window-close-btn"
                    title={`Terminate ${p.name}`}
                    onClick={() =>
                      api
                        .killProcess(p.pid)
                        .then(() => {
                          setProcesses((prev) => prev.filter((x) => x.pid !== p.pid));
                          showToast(`Ended ${p.name}`, 'info');
                        })
                        .catch(() => showToast('Could not terminate process', 'error'))
                    }
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Presentation & Macros */}
      <div className="sheet-group">
        <button type="button" className="sheet-row" onClick={onOpenPresentation}>
          <span className="sheet-row-icon"><Presentation size={18} strokeWidth={1.8} /></span>
          <span className="sheet-row-text">
            <span className="sheet-row-title">Presentation &amp; Macros</span>
            <span className="sheet-row-sub">Slide controls, blank screen, timer &amp; shortcuts</span>
          </span>
          <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
        </button>
      </div>

      {/* Power Controls */}
      <div className="stack-sm">
        <div className="sheet-group">
          <button type="button" className="sheet-row" onClick={() => onRequestPower('displayoff')}>
            <span className="sheet-row-icon"><MonitorOff size={18} strokeWidth={1.8} /></span>
            <span className="sheet-row-text">
              <span className="sheet-row-title">Screen Off</span>
              <span className="sheet-row-sub">Keep laptop awake with display dark</span>
            </span>
            <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
          </button>
          <button type="button" className="sheet-row" onClick={() => onRequestPower('sleep')}>
            <span className="sheet-row-icon tone-warn"><Moon size={18} strokeWidth={1.8} /></span>
            <span className="sheet-row-text">
              <span className="sheet-row-title">Sleep</span>
              <span className="sheet-row-sub">Suspend laptop to low-power state</span>
            </span>
            <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
          </button>
          <button type="button" className="sheet-row" onClick={() => onRequestPower('hibernate')}>
            <span className="sheet-row-icon tone-warn"><Disc3 size={18} strokeWidth={1.8} /></span>
            <span className="sheet-row-text">
              <span className="sheet-row-title">Hibernate</span>
              <span className="sheet-row-sub">Save open apps to disk and power down</span>
            </span>
            <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
          </button>
        </div>
        <div className="sheet-group">
          <button type="button" className="sheet-row" onClick={() => onRequestPower('restart')}>
            <span className="sheet-row-icon tone-danger"><RotateCcw size={18} strokeWidth={1.8} /></span>
            <span className="sheet-row-text">
              <span className="sheet-row-title tone-danger-text">Restart</span>
              <span className="sheet-row-sub">Confirmation &amp; safety countdown</span>
            </span>
            <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
          </button>
          <button type="button" className="sheet-row" onClick={() => onRequestPower('shutdown')}>
            <span className="sheet-row-icon tone-danger"><Power size={18} strokeWidth={1.8} /></span>
            <span className="sheet-row-text">
              <span className="sheet-row-title tone-danger-text">Shutdown</span>
              <span className="sheet-row-sub">Confirmation &amp; safety countdown</span>
            </span>
            <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
          </button>
        </div>
      </div>

      {/* Open Link in Preferred Browser */}
      <form className="glass-panel stack-sm" onSubmit={handleOpenUrl} style={{ padding: 16 }}>
        <div className="row">
          <ExternalLink size={16} />
          <strong style={{ fontSize: 14 }}>Open Link in {preferredLabel}</strong>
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

      {/* Network Addresses */}
      <div className="glass-panel stack-sm" style={{ padding: 16 }}>
        <strong style={{ fontSize: 14 }}>Network Addresses</strong>
        {telemetry.lanAddresses.length === 0 ? (
          <div className="muted">No active LAN adapter detected.</div>
        ) : (
          telemetry.lanAddresses.map((net) => (
            <div className="row-between" key={`${net.interface}-${net.address}`}>
              <span className="muted">{net.interface}</span>
              <code style={{ fontSize: 13 }}>
                {config.tlsEnabled ? 'https' : 'http'}://{net.address}:{config.port}
              </code>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
