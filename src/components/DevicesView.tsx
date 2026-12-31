import { useState } from 'react';
import { Bell, Laptop, Plus, Power, Send, Smartphone, Tablet, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { ClientRole, CompanionDevice, PairedClient, UnifiedState } from '../types';
import { Sheet } from './HomeSheets';

export function DevicesView({
  state,
  isHost,
  currentClientId,
  onOpenLaptop,
  onOpenCompanion,
  onOpenPair,
  onRefresh,
  showToast,
}: {
  state: UnifiedState;
  isHost: boolean;
  currentClientId?: string | null;
  onOpenLaptop: () => void;
  onOpenCompanion: (device: CompanionDevice) => void;
  onOpenPair: () => void;
  onRefresh: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [targetType, setTargetType] = useState('all');
  const [kind, setKind] = useState<'ping' | 'url' | 'note'>('note');
  const [value, setValue] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<PairedClient | null>(null);
  const [removing, setRemoving] = useState(false);

  const sendHandoff = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.sendHandoff({
        targetType,
        kind,
        url: kind === 'url' ? value.trim() : undefined,
        text: kind === 'note' ? value.trim() : 'Ping from Unified Control System',
      });
      setValue('');
      showToast('Sent to connected devices', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send', 'error');
    }
  };

  return (
    <div className="devices-view stack-md">
      <section className="glass-panel stack-sm" aria-labelledby="managed-devices-title">
        <div className="row-between">
          <div>
            <h2 id="managed-devices-title" className="panel-title">Managed Devices</h2>
            <div className="muted">Tap any device to control or configure</div>
          </div>
          {isHost && (
            <button type="button" className="pill-btn primary" style={{ whiteSpace: 'nowrap', flexShrink: 0 }} onClick={onOpenPair}>
              <Plus size={15} />
              Pair Device
            </button>
          )}
        </div>

        <div className="list-stack" style={{ marginTop: 6 }}>
          <button type="button" className="list-row list-row-button" onClick={onOpenLaptop}>
            <div className="tile-icon-badge" style={{ width: 40, height: 40, background: '#4a78b5' }}>
              <Laptop size={18} color="#fff" strokeWidth={1.8} />
            </div>
            <div className="list-row-info">
              <div className="list-row-title">{state.config.laptopDevice.name}</div>
              <div className="list-row-sub">
                {state.config.laptopDevice.platform} · Full control (Media, Apps, Power)
              </div>
            </div>
            <span className="tile-badge-pill online">Online</span>
          </button>

          {state.config.companionDevices.map((dev) => {
            const Icon = dev.type === 'ipad' ? Tablet : Smartphone;
            const online = state.presence.some((p) => p.type === dev.type);
            return (
              <button
                type="button"
                className="list-row list-row-button"
                key={dev.id}
                onClick={() => onOpenCompanion(dev)}
              >
                <div
                  className="tile-icon-badge"
                  style={{
                    width: 40,
                    height: 40,
                    background: dev.type === 'android' ? '#3f8a6e' : dev.type === 'ipad' ? '#6b68b3' : '#3a88a8',
                  }}
                >
                  <Icon size={18} color="#fff" strokeWidth={1.8} />
                </div>
                <div className="list-row-info">
                  <div className="list-row-title">{dev.name}</div>
                  <div className="list-row-sub">
                    {dev.platform} · {online ? 'Connected live' : dev.statusLabel}
                  </div>
                </div>
                <span className={`tile-badge-pill ${online ? 'online' : ''}`}>
                  {online ? 'Live' : dev.optional ? 'Optional' : 'Ready'}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Cross-device Handoff */}
      <form className="glass-panel stack-sm" onSubmit={sendHandoff} aria-labelledby="handoff-title">
        <h2 id="handoff-title" className="panel-title">Cross-Device Handoff</h2>
        <p className="muted" style={{ margin: 0 }}>
          Beam a chime, URL, or clipboard note straight to any phone, iPad, or laptop browser open on your Wi-Fi.
        </p>
        <div className="row-wrap">
          <select
            className="input-field"
            aria-label="Handoff target device"
            style={{ width: 'auto', minWidth: 140 }}
            value={targetType}
            onChange={(e) => setTargetType(e.target.value)}
          >
            <option value="all">All Devices</option>
            <option value="iphone">iPhone</option>
            <option value="laptop">Laptop</option>
          </select>
          <select
            className="input-field"
            aria-label="Handoff content type"
            style={{ width: 'auto', minWidth: 140 }}
            value={kind}
            onChange={(e) => setKind(e.target.value as 'ping' | 'url' | 'note')}
          >
            <option value="note">Clipboard Note</option>
            <option value="url">Web Link</option>
            <option value="ping">Ping / Chime</option>
          </select>
        </div>

        {kind !== 'ping' && (
          <input
            className="input-field"
            aria-label={kind === 'url' ? 'Web link to send' : 'Text or snippet to send'}
            placeholder={kind === 'url' ? 'https://...' : 'Type text or snippet to beam...'}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            required
          />
        )}

        <button className="pill-btn primary" type="submit">
          {kind === 'ping' ? <Bell size={15} /> : <Send size={15} />}
          {kind === 'ping' ? 'Ring & Flash Devices' : 'Send Now'}
        </button>
      </form>

      {/* Paired Controllers */}
      <section className="glass-panel stack-sm" aria-labelledby="paired-controllers-title">
        <div className="row-between">
          <h2 id="paired-controllers-title" className="panel-title">Paired Controllers</h2>
          <span className="muted">{state.pairedClients.length} paired</span>
        </div>
        {state.pairedClients.length === 0 ? (
          <div className="empty-box">
            No phones or tablets paired yet. Open this app on your laptop and tap the QR icon to pair.
          </div>
        ) : (
          <div className="list-stack">
            {state.pairedClients.map((client) => {
              const isSelf = Boolean(currentClientId && client.id === currentClientId);
              return (
                <div className="list-row" key={client.id}>
                  <div className="list-row-info">
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <div className="list-row-title">{client.name}</div>
                      <span className="tile-badge-pill">{client.role === 'media_only' ? 'Media' : client.role === 'admin' ? 'Admin' : 'Full'}</span>
                      {isSelf && <span className="tile-badge-pill">This device</span>}
                    </div>
                    <div className="list-row-sub">
                      {client.type} · IP {client.lastIp}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                    {isHost && (
                      <select
                        className="input-field"
                        style={{ width: 'auto', minHeight: 44, padding: '4px 8px', fontSize: 12 }}
                        value={client.role || 'full'}
                        onChange={(e) =>
                          api
                            .setClientRole(client.id, e.target.value as ClientRole)
                            .then(() => {
                              onRefresh();
                              showToast(`Updated ${client.name} role`, 'success');
                            })
                            .catch(() => showToast('Could not update role', 'error'))
                        }
                        aria-label={`Role for ${client.name}`}
                      >
                        <option value="admin">Admin</option>
                        <option value="full">Full</option>
                        <option value="media_only">Media Only</option>
                      </select>
                    )}
                    <button
                      type="button"
                      className="icon-circle-btn tone-danger"
                      style={{ flexShrink: 0 }}
                      onClick={() => setConfirmRemove(client)}
                      title={`Remove ${client.name}`}
                      aria-label={`Remove ${client.name}`}
                    >
                      <Trash2 size={15} strokeWidth={1.8} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Wake-on-LAN LAN Devices */}
      {(state.config.wakeDevices || []).length > 0 && (
        <section className="glass-panel stack-sm" aria-labelledby="wol-title">
          <h2 id="wol-title" className="panel-title">Wake-on-LAN</h2>
          <div className="list-stack">
            {(state.config.wakeDevices || []).map((wd) => (
              <div className="list-row" key={wd.id}>
                <div className="list-row-info">
                  <div className="list-row-title">{wd.name}</div>
                  <div className="list-row-sub">{wd.mac}</div>
                </div>
                <button
                  type="button"
                  className="pill-btn primary pill-sm"
                  onClick={() =>
                    api
                      .sendWakeOnLan(wd.mac, wd.broadcast || '255.255.255.255')
                      .then(() => showToast(`Sent magic packet to ${wd.name}`, 'success'))
                      .catch((err) => showToast(err instanceof Error ? err.message : 'Wake failed', 'error'))
                  }
                >
                  <Power size={13} />
                  Wake
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <Sheet
        open={Boolean(confirmRemove)}
        title={confirmRemove ? `Remove ${confirmRemove.name}?` : 'Remove Device'}
        subtitle={
          confirmRemove && currentClientId === confirmRemove.id
            ? 'This will unpair this device immediately'
            : 'Revokes access until paired again via QR or PIN'
        }
        onClose={() => (removing ? undefined : setConfirmRemove(null))}
        maxWidth={400}
      >
        <div className="stack-md">
          <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>
            {confirmRemove && currentClientId === confirmRemove.id
              ? 'You will need to scan the QR code or enter the 6-digit PIN from your laptop to reconnect this device.'
              : 'This controller will be disconnected immediately and removed from your paired list.'}
          </p>
          <div className="row">
            <button
              type="button"
              className="pill-btn"
              style={{ flex: 1 }}
              disabled={removing}
              onClick={() => setConfirmRemove(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="pill-btn danger"
              style={{ flex: 1 }}
              disabled={removing || !confirmRemove}
              onClick={async () => {
                if (!confirmRemove) return;
                setRemoving(true);
                try {
                  await api.revokeClient(confirmRemove.id);
                  const removedName = confirmRemove.name;
                  setConfirmRemove(null);
                  onRefresh();
                  showToast(`Removed ${removedName}`, 'info');
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Could not remove device', 'error');
                } finally {
                  setRemoving(false);
                }
              }}
            >
              {removing ? 'Removing…' : 'Remove'}
            </button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
