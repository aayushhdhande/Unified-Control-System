import { useState } from 'react';
import { AlertTriangle, Lock, Moon, Power, RotateCcw, MonitorOff, Disc3, X, XCircle } from 'lucide-react';
import type { PendingPower, PowerAction } from '../types';
import { useDialogFocus } from '../hooks/useDialogFocus';

const ACTION_META: Record<
  Exclude<PowerAction, 'abort'>,
  { title: string; description: string; cta: string; tone: 'default' | 'warn' | 'danger' }
> = {
  lock: {
    title: 'Lock Laptop?',
    description: 'Immediately locks your Windows session and requires your PIN or password to unlock.',
    cta: 'Lock Now',
    tone: 'warn',
  },
  displayoff: {
    title: 'Turn Off Screen?',
    description: 'Turns off your laptop display while keeping background apps and music running.',
    cta: 'Turn Off Screen',
    tone: 'default',
  },
  sleep: {
    title: 'Put Laptop to Sleep?',
    description: 'Suspends Windows to low-power RAM state. Your open apps will remain ready when you wake it.',
    cta: 'Sleep Now',
    tone: 'warn',
  },
  hibernate: {
    title: 'Hibernate Laptop?',
    description: 'Saves your open session to disk and powers off completely. Takes slightly longer to wake.',
    cta: 'Hibernate',
    tone: 'warn',
  },
  restart: {
    title: 'Restart Laptop?',
    description: 'Schedules a restart with a grace countdown so you can cancel if tapped by accident.',
    cta: 'Restart',
    tone: 'danger',
  },
  shutdown: {
    title: 'Shut Down Laptop?',
    description: 'Schedules a full shutdown with a grace countdown. You can cancel before the timer finishes.',
    cta: 'Shut Down',
    tone: 'danger',
  },
};

function ActionIcon({ action }: { action: Exclude<PowerAction, 'abort'> }) {
  if (action === 'lock') return <Lock size={22} />;
  if (action === 'displayoff') return <MonitorOff size={22} />;
  if (action === 'sleep') return <Moon size={22} />;
  if (action === 'hibernate') return <Disc3 size={22} />;
  if (action === 'restart') return <RotateCcw size={22} />;
  return <Power size={22} />;
}

export function PowerConfirmModal({
  action,
  delaySec,
  onCancel,
  onConfirm,
}: {
  action: Exclude<PowerAction, 'abort'> | null;
  delaySec: number;
  onCancel: () => void;
  onConfirm: (action: Exclude<PowerAction, 'abort'>) => void;
}) {
  const dialogRef = useDialogFocus<HTMLDivElement>(Boolean(action), onCancel);
  if (!action) return null;
  const meta = ACTION_META[action];
  const usesCountdown = action === 'shutdown' || action === 'restart';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={meta.title} onClick={onCancel}>
      <div
        ref={dialogRef}
        className="modal-sheet"
        style={{ maxWidth: 420 }}
        tabIndex={-1}
        data-dialog-autofocus
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />
        <div className="modal-header">
          <div className="modal-title-wrap">
            <div
              className="sheet-icon-disc"
              style={{
                background:
                  meta.tone === 'danger'
                    ? 'var(--danger-bg)'
                    : meta.tone === 'warn'
                      ? 'var(--warn-bg)'
                      : 'var(--surface-3)',
                color:
                  meta.tone === 'danger'
                    ? 'var(--danger-ink)'
                    : meta.tone === 'warn'
                      ? 'var(--warn-ink)'
                      : 'var(--ink)',
              }}
            >
              <ActionIcon action={action} />
            </div>
            <div>
              <h3 className="modal-title">{meta.title}</h3>
              {usesCountdown && <p className="modal-subtitle">{delaySec}s safety countdown</p>}
            </div>
          </div>
          <button className="icon-circle-btn" onClick={onCancel} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <p className="muted" style={{ lineHeight: 1.5, marginTop: 0 }}>
          {meta.description}
        </p>

        <div className="row" style={{ marginTop: 20 }}>
          <button className="pill-btn" style={{ flex: 1 }} onClick={onCancel}>
            Cancel
          </button>
          <button
            className={`pill-btn ${meta.tone === 'danger' ? 'danger' : 'primary'}`}
            style={{ flex: 1 }}
            onClick={() => onConfirm(action)}
          >
            {meta.cta}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PendingPowerBanner({
  pending,
  onAbort,
}: {
  pending: PendingPower | null;
  onAbort: () => void;
}) {
  if (!pending) return null;
  return (
    <div className="alert-banner">
      <div className="row">
        <AlertTriangle size={20} color="#fca5a5" />
        <div>
          <div style={{ fontWeight: 700, fontSize: 14 }}>
            Laptop {pending.action === 'restart' ? 'restarting' : 'shutting down'} in {pending.remainingSec}s
          </div>
          <div style={{ fontSize: 12, opacity: 0.82 }}>Tap Cancel to stop immediately</div>
        </div>
      </div>
      <button className="pill-btn primary" onClick={onAbort}>
        Cancel
      </button>
    </div>
  );
}

export function CloseAllConfirmModal({
  open,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (includeTray: boolean) => void;
}) {
  const [includeTray, setIncludeTray] = useState(true);
  const dialogRef = useDialogFocus<HTMLDivElement>(open, busy ? undefined : onCancel);
  if (!open) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Close All Open Apps" onClick={busy ? undefined : onCancel}>
      <div
        ref={dialogRef}
        className="modal-sheet"
        style={{ maxWidth: 440 }}
        tabIndex={-1}
        data-dialog-autofocus
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />
        <div className="modal-header">
          <div className="modal-title-wrap">
            <div className="sheet-icon-disc" style={{ background: 'var(--danger-bg)', color: 'var(--danger-ink)' }}>
              <XCircle size={20} strokeWidth={1.85} />
            </div>
            <div>
              <h3 className="modal-title">Close All Open Apps?</h3>
              <p className="modal-subtitle">Ends full process trees (no tray leftovers)</p>
            </div>
          </div>
          <button className="icon-circle-btn" onClick={onCancel} disabled={busy} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <p className="muted" style={{ lineHeight: 1.5, marginTop: 0 }}>
          Closes all open user windows and force-ends their background tasks so apps like Epic Games, Steam, or Discord don&apos;t stay hiding in the system tray. Unsaved work will be lost.
        </p>

        <label className="row checkbox-row" style={{ cursor: 'pointer', marginTop: 12, fontSize: 13.5 }}>
          <input
            type="checkbox"
            checked={includeTray}
            onChange={(e) => setIncludeTray(e.target.checked)}
            disabled={busy}
          />
          <span>Also end hidden background tray apps (Epic Games, Steam, Discord, Spotify, etc.)</span>
        </label>

        <p className="muted" style={{ fontSize: 12, marginTop: 10, marginBottom: 0 }}>
          Windows system processes, taskbar, Unified Control server, and Antigravity stay running.
        </p>

        <div className="row" style={{ marginTop: 20 }}>
          <button className="pill-btn" style={{ flex: 1 }} onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            className="pill-btn danger"
            style={{ flex: 1 }}
            disabled={busy}
            onClick={() => onConfirm(includeTray)}
          >
            {busy ? 'Ending Tasks...' : 'End All Apps'}
          </button>
        </div>
      </div>
    </div>
  );
}
