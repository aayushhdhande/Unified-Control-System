import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import {
  ChevronRight,
  Disc3,
  LayoutGrid,
  Monitor,
  MonitorOff,
  Moon,
  PlusSquare,
  Power,
  RotateCcw,
  Share,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { PowerAction, TelemetryState } from '../types';
import { AppleSlider } from './AppleSlider';
import { triggerHapticTick } from '../utils/color';

export function Sheet({
  open,
  title,
  subtitle,
  icon,
  iconColor,
  maxWidth = 460,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  iconColor?: string;
  maxWidth?: number;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const sheetNode = (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="modal-sheet"
        style={{ maxWidth }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <div className="modal-title-wrap">
            {icon && (
              <div
                className="sheet-icon-disc"
                style={iconColor ? { background: iconColor, color: '#fff' } : undefined}
              >
                {icon}
              </div>
            )}
            <div style={{ minWidth: 0 }}>
              <h2 className="modal-title">{title}</h2>
              {subtitle && <p className="modal-subtitle">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            className="icon-circle-btn"
            onClick={onClose}
            aria-label={`Close ${title}`}
          >
            <X size={18} strokeWidth={1.85} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(sheetNode, document.body) : sheetNode;
}

export function PowerSheet({
  open,
  onClose,
  onAction,
}: {
  open: boolean;
  onClose: () => void;
  onAction: (action: Exclude<PowerAction, 'abort'>) => void;
}) {
  const trigger = (action: Exclude<PowerAction, 'abort'>) => {
    triggerHapticTick();
    onClose();
    onAction(action);
  };

  return (
    <Sheet
      open={open}
      title="Power"
      subtitle="Display & system power controls"
      icon={<Power size={19} strokeWidth={1.8} />}
      iconColor="#5a5a66"
      onClose={onClose}
    >
      <div className="sheet-group">
        <button type="button" className="sheet-row" onClick={() => trigger('displayoff')}>
          <span className="sheet-row-icon">
            <MonitorOff size={18} strokeWidth={1.8} />
          </span>
          <span className="sheet-row-text">
            <span className="sheet-row-title">Screen Off</span>
            <span className="sheet-row-sub">Keep laptop awake with display dark</span>
          </span>
          <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
        </button>

        <button type="button" className="sheet-row" onClick={() => trigger('hibernate')}>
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

      <div className="sheet-group" style={{ marginTop: 12 }}>
        <button type="button" className="sheet-row" onClick={() => trigger('restart')}>
          <span className="sheet-row-icon tone-danger">
            <RotateCcw size={18} strokeWidth={1.8} />
          </span>
          <span className="sheet-row-text">
            <span className="sheet-row-title tone-danger-text">Restart</span>
            <span className="sheet-row-sub">Confirmation &amp; safety countdown</span>
          </span>
          <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
        </button>

        <button type="button" className="sheet-row" onClick={() => trigger('shutdown')}>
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
    </Sheet>
  );
}

export function ScreenSleepSheet({
  open,
  telemetry,
  onClose,
  onAction,
}: {
  open: boolean;
  telemetry: TelemetryState;
  onClose: () => void;
  onAction: (action: Exclude<PowerAction, 'abort'>) => void;
}) {
  const trigger = (action: Exclude<PowerAction, 'abort'>) => {
    triggerHapticTick();
    onClose();
    onAction(action);
  };

  return (
    <Sheet
      open={open}
      title="Screen & Sleep"
      subtitle={telemetry.brightness.supported ? `Display brightness ${telemetry.brightness.level}%` : 'Laptop display states'}
      icon={<Moon size={19} strokeWidth={1.8} />}
      iconColor="#5e64b8"
      onClose={onClose}
    >
      <div className="sheet-group">
        <button type="button" className="sheet-row" onClick={() => trigger('displayoff')}>
          <span className="sheet-row-icon">
            <MonitorOff size={18} strokeWidth={1.8} />
          </span>
          <span className="sheet-row-text">
            <span className="sheet-row-title">Screen Off</span>
            <span className="sheet-row-sub">Turn off screen only, apps keep running</span>
          </span>
          <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
        </button>

        <button type="button" className="sheet-row" onClick={() => trigger('sleep')}>
          <span className="sheet-row-icon tone-warn">
            <Moon size={18} strokeWidth={1.8} />
          </span>
          <span className="sheet-row-text">
            <span className="sheet-row-title">Sleep</span>
            <span className="sheet-row-sub">Suspend laptop to low-power state</span>
          </span>
          <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
        </button>

        <button type="button" className="sheet-row" onClick={() => trigger('hibernate')}>
          <span className="sheet-row-icon tone-warn">
            <Disc3 size={18} strokeWidth={1.8} />
          </span>
          <span className="sheet-row-text">
            <span className="sheet-row-title">Hibernate</span>
            <span className="sheet-row-sub">Save session to disk and power off</span>
          </span>
          <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
        </button>
      </div>
    </Sheet>
  );
}

export function DisplaySheet({
  open,
  telemetry,
  onClose,
  onRefresh,
  showToast,
}: {
  open: boolean;
  telemetry: TelemetryState;
  onClose: () => void;
  onRefresh: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [draft, setDraft] = useState(telemetry.brightness.level);

  useEffect(() => {
    setDraft(telemetry.brightness.level);
  }, [telemetry.brightness.level]);

  const commit = (val: number) => {
    setDraft(val);
    api
      .setBrightness(val)
      .then((res) => {
        if (!res.ok) showToast('Brightness control not supported on this monitor', 'error');
        onRefresh();
      })
      .catch(() => showToast('Brightness unavailable', 'error'));
  };

  return (
    <Sheet
      open={open}
      title="Display"
      subtitle={telemetry.brightness.supported ? `${draft}% brightness` : 'External display — brightness N/A'}
      icon={<Sun size={19} strokeWidth={1.8} />}
      iconColor="#c99438"
      onClose={onClose}
    >
      <div className="sheet-slider-panel">
        <AppleSlider
          variant="large"
          label="Brightness"
          value={telemetry.brightness.supported ? draft : 0}
          disabled={!telemetry.brightness.supported}
          icon={<Sun size={18} strokeWidth={1.8} />}
          onChange={setDraft}
          onCommit={commit}
        />
        {telemetry.brightness.supported && (
          <div className="preset-row" role="group" aria-label="Brightness presets">
            {[25, 50, 75, 100].map((lvl) => (
              <button
                key={lvl}
                type="button"
                className={`preset-btn ${Math.abs(draft - lvl) <= 3 ? 'active' : ''}`}
                onClick={() => {
                  triggerHapticTick();
                  commit(lvl);
                }}
              >
                {lvl}%
              </button>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}

export function SpacesSheet({
  open,
  telemetry,
  onClose,
  onRefresh,
  showToast,
}: {
  open: boolean;
  telemetry: TelemetryState;
  onClose: () => void;
  onRefresh: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const count = Math.max(1, telemetry.desktops?.count || 1);
  const current = telemetry.desktops?.current || 1;
  const [draft, setDraft] = useState(current);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!busy && telemetry.desktops?.current) {
      setDraft(telemetry.desktops.current);
    }
  }, [telemetry.desktops?.current, busy]);

  const switchTo = async (num: number) => {
    if (busy) return;
    triggerHapticTick();
    setBusy(true);
    setDraft(num);
    try {
      const res = await api.switchDesktop(num);
      setDraft(res.current);
      showToast(`Switched to Space ${res.current}`, 'success');
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not switch Space', 'error');
      setDraft(current);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      title="Spaces"
      subtitle={`Space ${draft} of ${count}`}
      icon={<LayoutGrid size={18} strokeWidth={1.8} />}
      iconColor="#3a88a8"
      onClose={onClose}
    >
      <div className="stack-md">
        <div className="spaces-sheet-segmented" role="group" aria-label="Virtual Desktops">
          {Array.from({ length: count }, (_, i) => i + 1).map((num) => (
            <button
              key={num}
              type="button"
              className={`spaces-sheet-btn ${draft === num ? 'active' : ''}`}
              disabled={busy}
              aria-pressed={draft === num}
              aria-label={`Switch to Space ${num}`}
              onClick={() => switchTo(num)}
            >
              {num}
            </button>
          ))}
        </div>

        <div className="sheet-group">
          <button
            type="button"
            className="sheet-row"
            onClick={() => {
              triggerHapticTick();
              api
                .showDesktop()
                .then(() => showToast('Showing desktop', 'info'))
                .catch(() => showToast('Could not show desktop', 'error'));
            }}
          >
            <span className="sheet-row-icon">
              <Monitor size={18} strokeWidth={1.8} />
            </span>
            <span className="sheet-row-text">
              <span className="sheet-row-title">Show Desktop</span>
              <span className="sheet-row-sub">Minimize all windows on Space {draft}</span>
            </span>
            <ChevronRight size={16} strokeWidth={1.8} className="sheet-row-chevron" />
          </button>
        </div>
      </div>
    </Sheet>
  );
}

export function InstallSheet({
  open,
  isSecure,
  onClose,
}: {
  open: boolean;
  isSecure: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      title="Add to Home Screen"
      subtitle="Install Room as a standalone iPhone app"
      icon={<Smartphone size={18} strokeWidth={1.8} />}
      iconColor="#4a78b5"
      onClose={onClose}
    >
      <div className="stack-md">
        <div className="sheet-group">
          <div className="sheet-row is-static-row">
            <span className="sheet-row-icon">
              <Share size={18} strokeWidth={1.8} />
            </span>
            <span className="sheet-row-text">
              <span className="sheet-row-title">1. Tap Share in Safari</span>
              <span className="sheet-row-sub">The square with an upward arrow in the Safari bar</span>
            </span>
          </div>
          <div className="sheet-row is-static-row">
            <span className="sheet-row-icon">
              <PlusSquare size={18} strokeWidth={1.8} />
            </span>
            <span className="sheet-row-text">
              <span className="sheet-row-title">2. Choose &ldquo;Add to Home Screen&rdquo;</span>
              <span className="sheet-row-sub">Scroll down in the share sheet if needed</span>
            </span>
          </div>
          <div className="sheet-row is-static-row">
            <span className="sheet-row-icon">
              <Smartphone size={18} strokeWidth={1.8} />
            </span>
            <span className="sheet-row-text">
              <span className="sheet-row-title">3. Tap &ldquo;Add&rdquo;</span>
              <span className="sheet-row-sub">Launches full-screen with its own icon and splash screen</span>
            </span>
          </div>
        </div>

        {!isSecure && (
          <p className="muted" style={{ margin: 0, lineHeight: 1.45, fontSize: 12.5 }}>
            Note: Over plain HTTP on local Wi-Fi, iOS still installs the standalone app, icon, and splash screen. Offline shell caching requires HTTPS.
          </p>
        )}

        <button type="button" className="pill-btn primary" style={{ width: '100%' }} onClick={onClose}>
          Done
        </button>
      </div>
    </Sheet>
  );
}
