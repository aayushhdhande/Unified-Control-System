import { Moon, WifiOff } from 'lucide-react';
import type { ThemeId } from '../types';
import { Wallpaper } from './Wallpaper';

export interface ToastItem {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}

export function ToastStack({ toasts }: { toasts: ToastItem[] }) {
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function UpdateBanner({
  onDismiss,
  onApply,
}: {
  onDismiss: () => void;
  onApply: () => void;
}) {
  return (
    <div className="update-banner" role="status" aria-live="polite">
      <span className="update-banner-text">Update available</span>
      <div className="update-banner-actions">
        <button type="button" className="update-btn-quiet" onClick={onDismiss}>
          Later
        </button>
        <button type="button" className="update-btn-primary" onClick={onApply}>
          Reload
        </button>
      </div>
    </div>
  );
}

export function LoadingShell({ theme }: { theme: ThemeId }) {
  return (
    <>
      <Wallpaper theme={theme} />
      <div className="app-shell loading-shell" aria-busy="true" aria-label="Loading room controller">
        <div className="skeleton-line skeleton-title" />
        <div className="skeleton-line skeleton-sub" />
        <div className="skeleton-grid-2" style={{ marginTop: 28 }}>
          <div className="skeleton-capsule" />
          <div className="skeleton-capsule" />
          <div className="skeleton-capsule" />
          <div className="skeleton-capsule" />
        </div>
        <div className="skeleton-grid-2" style={{ marginTop: 28 }}>
          <div className="skeleton-tile" />
          <div className="skeleton-tile" />
        </div>
        <div className="skeleton-media" style={{ marginTop: 28 }} />
      </div>
    </>
  );
}

export function OfflineGate({
  theme,
  title,
  message,
  onRetry,
}: {
  theme: ThemeId;
  title: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <>
      <Wallpaper theme={theme} />
      <div className="pair-gate">
        <div className="pair-card stack-md offline-card">
          <div className="offline-icon-disc" aria-hidden="true">
            <WifiOff size={26} strokeWidth={1.75} />
          </div>
          <div className="stack-sm" style={{ gap: 6 }}>
            <h1 className="modal-title" style={{ fontSize: 22 }}>
              {title}
            </h1>
            <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>
              {message}
            </p>
          </div>
          <button type="button" className="pill-btn primary" onClick={onRetry}>
            Retry
          </button>
        </div>
      </div>
    </>
  );
}

export function GoodNightSplash({
  phase,
  onCancel,
}: {
  phase: 'showing' | 'leaving';
  onCancel: () => void;
}) {
  return (
    <div
      className={`goodnight-splash ${phase === 'leaving' ? 'is-leaving' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Good Night, shutting down laptop"
    >
      <div className="goodnight-content">
        <div className="goodnight-icon-ring" aria-hidden="true">
          <div className="goodnight-icon-disc">
            <Moon size={34} strokeWidth={1.65} />
          </div>
        </div>
        <h1 className="goodnight-title">Good Night</h1>
        <p className="goodnight-subtitle">Shutting down laptop…</p>
        <div className="goodnight-progress-track" aria-hidden="true">
          <div className="goodnight-progress-fill" />
        </div>
      </div>

      <button type="button" className="goodnight-cancel-btn" onClick={onCancel}>
        Cancel Shutdown
      </button>
    </div>
  );
}
