import { useState } from 'react';
import { Bell, Send, Smartphone, Tablet, Webhook } from 'lucide-react';
import { api } from '../../api';
import type { CompanionDevice } from '../../types';
import { Sheet } from '../HomeSheets';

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
    <Sheet
      open
      title={device.name}
      subtitle={`${device.platform} · ${online ? 'Connected now' : device.statusLabel}${
        battery?.percent !== null && battery?.percent !== undefined ? ` · ${battery.percent}%` : ''
      }`}
      icon={<Icon size={20} color="#fff" />}
      iconColor={accent}
      onClose={onClose}
    >
      <div className="stack-md">
        <section className="glass-panel stack-sm" style={{ padding: 14 }} aria-labelledby="companion-handoff-title">
          <div className="row-between">
            <h3 id="companion-handoff-title" className="panel-heading">Live Handoff</h3>
            <button type="button" className="pill-btn primary" onClick={() => sendHandoff('ping')}>
              <Bell size={14} />
              Ping Device
            </button>
          </div>
          <div className="row">
            <input
              className="input-field"
              aria-label={`Send link to ${device.name}`}
              placeholder={`Send link to ${device.name}...`}
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
            />
            <button
              type="button"
              className="pill-btn"
              aria-label="Send link"
              onClick={() => sendHandoff('url')}
              disabled={!urlInput.trim()}
            >
              <Send size={14} />
            </button>
          </div>
          <div className="row">
            <input
              className="input-field"
              aria-label="Send clipboard note"
              placeholder="Send clipboard note..."
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
            />
            <button
              type="button"
              className="pill-btn"
              aria-label="Send clipboard note"
              onClick={() => sendHandoff('note')}
              disabled={!noteInput.trim()}
            >
              <Send size={14} />
            </button>
          </div>
        </section>

        <section className="glass-panel stack-sm" style={{ padding: 14 }} aria-labelledby="companion-webhook-title">
          <div className="row">
            <Webhook size={16} aria-hidden="true" />
            <h3 id="companion-webhook-title" className="panel-heading">
              {device.webhookLabel || 'Automation Webhook'}
            </h3>
          </div>
          <p className="muted" style={{ margin: 0, lineHeight: 1.45 }}>
            {device.notes}
          </p>
          <div className="row">
            <input
              className="input-field"
              aria-label="Automation webhook URL"
              placeholder="https://... (optional public webhook)"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
            />
            <button type="button" className="pill-btn" onClick={saveWebhook} disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
          {device.webhookUrl && (
            <div className="row-wrap">
              <button type="button" className="pill-btn" onClick={() => fireWebhook('ping')}>Test Ping</button>
              <button type="button" className="pill-btn" onClick={() => fireWebhook('mute')}>Mute</button>
              <button type="button" className="pill-btn" onClick={() => fireWebhook('dnd')}>Do Not Disturb</button>
            </div>
          )}
        </section>
      </div>
    </Sheet>
  );
}
