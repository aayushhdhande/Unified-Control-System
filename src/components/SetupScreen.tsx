import { useState } from 'react';
import { ArrowRight, Globe, Laptop, Smartphone, Tablet } from 'lucide-react';
import { api } from '../api';
import type { BrowserId } from '../types';

type CompanionChoice = 'iphone' | 'ipad' | 'android';

const DEVICES: { id: CompanionChoice; label: string; defaultName: string }[] = [
  { id: 'iphone', label: 'iPhone', defaultName: 'iPhone' },
  { id: 'ipad', label: 'iPad', defaultName: 'iPad' },
  { id: 'android', label: 'Android', defaultName: 'Android Phone' },
];

export function SetupScreen({
  detectedHostname,
  onComplete,
  showToast,
}: {
  detectedHostname: string;
  onComplete: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [ownerName, setOwnerName] = useState('');
  const [roomEdited, setRoomEdited] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [laptopName, setLaptopName] = useState(detectedHostname || 'Windows Laptop');
  const [deviceType, setDeviceType] = useState<CompanionChoice>('iphone');
  const [deviceName, setDeviceName] = useState('iPhone');
  const [preferredBrowser, setPreferredBrowser] = useState<BrowserId>('brave');
  const [saving, setSaving] = useState(false);

  const previewRoom = roomEdited
    ? roomName
    : ownerName.trim()
      ? `${ownerName.trim()}'s Room`
      : 'My Room';

  const handleSelectType = (next: CompanionChoice) => {
    const prevDefault = DEVICES.find((d) => d.id === deviceType)?.defaultName;
    const nextDefault = DEVICES.find((d) => d.id === next)?.defaultName || 'Phone';
    setDeviceType(next);
    if (!deviceName.trim() || deviceName.trim() === prevDefault) {
      setDeviceName(nextDefault);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.completeSetup({
        ownerName: ownerName.trim(),
        roomName: previewRoom.trim() || 'My Room',
        laptopName: laptopName.trim() || detectedHostname || 'Windows Laptop',
        companionType: deviceType,
        companionName: deviceName.trim(),
        preferredBrowser,
      });
      showToast('Setup complete!', 'success');
      onComplete();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save setup', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pair-gate setup-splash" role="dialog" aria-modal="true" aria-label="First-time setup">
      <form className="pair-card setup-card stack-md" onSubmit={handleSubmit}>
        <div className="setup-brand-mark" aria-hidden="true">
          <img src="./icons/icon-192x192.png" alt="" width={60} height={60} />
        </div>

        <div className="stack-sm" style={{ gap: 6 }}>
          <h1 className="modal-title" style={{ fontSize: 26 }}>Welcome</h1>
          <p className="muted" style={{ margin: 0, lineHeight: 1.45 }}>
            Set up your room name, laptop, and primary device. This only appears once.
          </p>
        </div>

        <div className="stack-sm" style={{ textAlign: 'left', gap: 12 }}>
          <label className="stack-sm" style={{ gap: 5 }}>
            <span className="muted" style={{ fontWeight: 600 }}>Your Name</span>
            <input
              className="input-field"
              placeholder="e.g., Alex"
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              maxLength={32}
              autoFocus
            />
          </label>

          <label className="stack-sm" style={{ gap: 5 }}>
            <span className="muted" style={{ fontWeight: 600 }}>Room Name</span>
            <input
              className="input-field"
              placeholder="My Room"
              value={previewRoom}
              onChange={(e) => {
                setRoomEdited(true);
                setRoomName(e.target.value);
              }}
              maxLength={48}
            />
          </label>

          <label className="stack-sm" style={{ gap: 5 }}>
            <span className="row-between muted" style={{ fontWeight: 600 }}>
              <span className="row" style={{ gap: 6 }}>
                <Laptop size={14} strokeWidth={1.8} />
                Laptop Name
              </span>
              <span style={{ fontSize: 11, fontWeight: 500, opacity: 0.72 }}>Auto-detected</span>
            </span>
            <input
              className="input-field"
              placeholder={detectedHostname || 'Windows Laptop'}
              value={laptopName}
              onChange={(e) => setLaptopName(e.target.value)}
              maxLength={48}
              required
            />
          </label>

          <div className="stack-sm" style={{ gap: 6 }}>
            <span className="muted" style={{ fontWeight: 600 }}>Primary Device</span>
            <div className="setup-device-grid" role="group" aria-label="Primary Device">
              {DEVICES.map((d) => {
                const Icon = d.id === 'ipad' ? Tablet : Smartphone;
                const active = deviceType === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    className={`setup-device-btn ${active ? 'active' : ''}`}
                    onClick={() => handleSelectType(d.id)}
                    aria-pressed={active}
                  >
                    <Icon size={17} strokeWidth={1.8} />
                    <span>{d.label}</span>
                  </button>
                );
              })}
            </div>
            <input
              className="input-field"
              placeholder="Device label (e.g., My iPhone)"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              maxLength={36}
            />
          </div>

          <label className="stack-sm" style={{ gap: 5 }}>
            <span className="row muted" style={{ fontWeight: 600, gap: 6 }}>
              <Globe size={14} strokeWidth={1.8} />
              Preferred Browser for Links
            </span>
            <select
              className="input-field"
              value={preferredBrowser}
              onChange={(e) => setPreferredBrowser(e.target.value as BrowserId)}
            >
              <option value="brave">Brave Browser</option>
              <option value="default">Windows Default Browser</option>
              <option value="chrome">Google Chrome</option>
              <option value="edge">Microsoft Edge</option>
              <option value="firefox">Firefox</option>
            </select>
          </label>
        </div>

        <button type="submit" className="pill-btn primary" disabled={saving} style={{ width: '100%' }}>
          <span>{saving ? 'Saving…' : 'Get Started'}</span>
          <ArrowRight size={16} strokeWidth={2} />
        </button>
      </form>
    </div>
  );
}
