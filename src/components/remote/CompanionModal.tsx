import { useRef, useState } from 'react';
import { Bell, Clipboard, Copy, Download, Send, Smartphone, Tablet } from 'lucide-react';
import { api } from '../../api';
import type { CompanionDevice, PresenceItem } from '../../types';
import { Sheet } from '../HomeSheets';

export function CompanionModal({
  device,
  online,
  battery,
  presence = [],
  receivingReady = false,
  onToggleReceivingReady,
  onClose,
  showToast,
}: {
  device: CompanionDevice;
  online: boolean;
  battery: { percent: number | null; charging: boolean } | null;
  presence?: PresenceItem[];
  receivingReady?: boolean;
  onToggleReceivingReady?: (ready: boolean) => void;
  onClose: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
  onRefresh?: () => void;
}) {
  const [urlInput, setUrlInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [clipText, setClipText] = useState('');
  const [clipBusy, setClipBusy] = useState(false);
  const [sendingFile, setSendingFile] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const readyMatching = presence.filter((p) => p.online && p.receiving && p.type === device.type);
  const readyTarget = readyMatching[0] || presence.find((p) => p.online && p.receiving) || null;

  const handleSendFile = async (file: File | undefined) => {
    if (!file) return;
    setSendingFile(true);
    try {
      const targetId = readyMatching.length === 1 ? readyMatching[0].id : readyTarget?.id || '';
      const res = await api.sendFileToPhone(file, targetId);
      const names = res.offer.sentTo.map((d) => d.name).join(', ');
      showToast(`Sent ${res.offer.filename} to ${names}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not send file', 'error');
    } finally {
      setSendingFile(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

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
        <section
          className="glass-panel stack-sm"
          style={{
            padding: 14,
            background: receivingReady ? 'rgba(48,209,88,0.10)' : undefined,
            borderColor: receivingReady ? 'rgba(48,209,88,0.32)' : undefined,
          }}
          aria-labelledby="companion-files-title"
        >
          <div className="row-between" style={{ gap: 8 }}>
            <div className="row" style={{ gap: 7 }}>
              <Download size={16} aria-hidden="true" />
              <h3 id="companion-files-title" className="panel-heading">File Transfer</h3>
            </div>
            {readyTarget && (
              <span className="row" style={{ gap: 5, fontSize: 11.5, fontWeight: 600 }}>
                <span className="state-dot state-online" aria-hidden="true" />
                Ready
              </span>
            )}
          </div>

          <div className="row-wrap" style={{ gap: 8 }}>
            {onToggleReceivingReady && (
              <button
                type="button"
                className={`pill-btn pill-sm ${receivingReady ? 'primary' : ''}`}
                aria-pressed={receivingReady}
                onClick={() => {
                  const next = !receivingReady;
                  onToggleReceivingReady(next);
                  showToast(next ? 'Ready to receive files — keep this screen open' : 'Stopped receiving files', 'info');
                }}
              >
                <Download size={14} strokeWidth={1.85} />
                {receivingReady ? 'Waiting for File… (Stop)' : 'Ready to Receive'}
              </button>
            )}

            <button
              type="button"
              className="pill-btn pill-sm"
              disabled={sendingFile || !readyTarget}
              onClick={() => fileRef.current?.click()}
            >
              <Send size={13} strokeWidth={1.85} />
              {sendingFile ? 'Sending…' : `Send File to ${device.name}`}
            </button>

            <input
              ref={fileRef}
              type="file"
              aria-label={`Choose a file to send to ${device.name}`}
              style={{ display: 'none' }}
              onChange={(e) => handleSendFile(e.target.files?.[0])}
            />
          </div>

          <p className="muted" style={{ margin: 0, fontSize: 12, lineHeight: 1.45 }}>
            {readyTarget
              ? `${readyTarget.name} is ready to receive. Pick a file to send (max 250 MB).`
              : `Open this site on ${device.name} and tap Ready to Receive, then send from your laptop.`}
          </p>
        </section>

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

        <section className="glass-panel stack-sm" style={{ padding: 14 }} aria-labelledby="companion-clipboard-title">
          <div className="row-between">
            <div className="row" style={{ gap: 7 }}>
              <Clipboard size={16} aria-hidden="true" />
              <h3 id="companion-clipboard-title" className="panel-heading">Clipboard Sync</h3>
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
            aria-label="Clipboard text to push to the laptop"
            rows={2}
            style={{ resize: 'vertical', fontSize: 13 }}
            placeholder="Paste text to push to laptop, or tap Pull to fetch laptop clipboard…"
            value={clipText}
            onChange={(e) => setClipText(e.target.value)}
          />
        </section>
      </div>
    </Sheet>
  );
}
