import { useState } from 'react';
import { Bell, Send, Smartphone, Tablet, Webhook, X } from 'lucide-react';
import { api } from '../../api';
import type { CompanionDevice } from '../../types';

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
          <div className="glass-panel stack-sm" style={{ padding: 14 }}>
            <div className="row-between">
              <strong style={{ fontSize: 14 }}>Live Handoff</strong>
              <button className="pill-btn primary" onClick={() => sendHandoff('ping')}>
                <Bell size={14} />
                Ping Device
              </button>
            </div>
            <div className="row">
              <input
                className="input-field"
                placeholder={`Send link to ${device.name}...`}
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
              />
              <button className="pill-btn" onClick={() => sendHandoff('url')} disabled={!urlInput.trim()}>
                <Send size={14} />
              </button>
            </div>
            <div className="row">
              <input
                className="input-field"
                placeholder="Send clipboard note..."
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
              />
              <button className="pill-btn" onClick={() => sendHandoff('note')} disabled={!noteInput.trim()}>
                <Send size={14} />
              </button>
            </div>
          </div>

          <div className="glass-panel stack-sm" style={{ padding: 14 }}>
            <div className="row">
              <Webhook size={16} />
              <strong style={{ fontSize: 14 }}>{device.webhookLabel || 'Automation Webhook'}</strong>
            </div>
            <p className="muted" style={{ margin: 0, lineHeight: 1.45 }}>
              {device.notes}
            </p>
            <div className="row">
              <input
                className="input-field"
                placeholder="https://... (optional public webhook)"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
              />
              <button className="pill-btn" onClick={saveWebhook} disabled={saving}>
                Save
              </button>
            </div>
            {device.webhookUrl && (
              <div className="row-wrap">
                <button className="pill-btn" onClick={() => fireWebhook('ping')}>Test Ping</button>
                <button className="pill-btn" onClick={() => fireWebhook('mute')}>Mute</button>
                <button className="pill-btn" onClick={() => fireWebhook('dnd')}>Do Not Disturb</button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
