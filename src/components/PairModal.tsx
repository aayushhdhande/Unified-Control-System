import { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, ShieldCheck, Smartphone, X } from 'lucide-react';
import { api, detectDeviceInfo, getLocalDeviceId, getLocalDeviceName, setLocalDeviceName, setStoredToken } from '../api';
import type { PairingBundle } from '../types';
import { useDialogFocus } from '../hooks/useDialogFocus';

export function HostPairModal({
  open,
  onClose,
  showToast,
}: {
  open: boolean;
  onClose: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [bundle, setBundle] = useState<PairingBundle | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const dialogRef = useDialogFocus<HTMLDivElement>(open, onClose);

  const load = async () => {
    try {
      setError('');
      const res = await api.getPairing();
      setBundle(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load pairing info');
    }
  };

  useEffect(() => {
    if (open) load();
  }, [open]);

  if (!open) return null;

  const rotate = async () => {
    try {
      const res = await api.rotatePairing();
      setBundle(res);
      showToast('Generated a new pairing PIN & QR link', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to rotate code', 'error');
    }
  };

  const copyUrl = async () => {
    if (!bundle) return;
    try {
      await navigator.clipboard.writeText(bundle.lanUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      showToast('LAN URL copied', 'success');
    } catch {
      showToast(bundle.lanUrl, 'info');
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Pair Phone or iPad" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal-sheet"
        style={{ maxWidth: 440, textAlign: 'center' }}
        tabIndex={-1}
        data-dialog-autofocus
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />
        <div className="modal-header">
          <div className="modal-title-wrap" style={{ textAlign: 'left' }}>
            <div className="sheet-icon-disc" style={{ background: 'var(--accent-blue-soft)', color: '#7cb1f0' }}>
              <Smartphone size={20} strokeWidth={1.8} />
            </div>
            <div>
              <h3 className="modal-title">Pair Phone or iPad</h3>
              <p className="modal-subtitle">Scan on the same Wi-Fi network</p>
            </div>
          </div>
          <button className="icon-circle-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {error ? (
          <div className="empty-box">{error}</div>
        ) : !bundle ? (
          <div className="empty-box">Generating QR code...</div>
        ) : (
          <div className="stack-md" style={{ alignItems: 'center' }}>
            <div className="qr-frame">
              <img src={bundle.qrDataUrl} alt="Pair device QR code" />
            </div>

            <div>
              <div className="muted">Or open this address and enter the PIN</div>
              <div className="pin-display">{bundle.pin}</div>
            </div>

            <div className="row" style={{ width: '100%' }}>
              <div className="input-field" style={{ flex: 1, textAlign: 'left', fontSize: 13 }}>
                {bundle.lanUrl}
              </div>
              <button className="icon-circle-btn" onClick={copyUrl} aria-label="Copy URL">
                {copied ? <Check size={16} /> : <Copy size={16} />}
              </button>
            </div>

            <div className="row" style={{ width: '100%' }}>
              <button className="pill-btn" style={{ flex: 1 }} onClick={rotate}>
                <RefreshCw size={15} />
                New Code
              </button>
              <button className="pill-btn primary" style={{ flex: 1 }} onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function PairGateScreen({
  homeName,
  laptopName,
  onPaired,
}: {
  homeName: string;
  laptopName: string;
  onPaired: () => void;
}) {
  const [pin, setPin] = useState('');
  const [deviceName, setDeviceName] = useState(getLocalDeviceName());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const info = detectDeviceInfo();
      setLocalDeviceName(deviceName);
      const res = await api.pair({
        pin: pin.trim(),
        deviceName: deviceName.trim() || info.defaultName,
        deviceType: info.type,
        deviceId: getLocalDeviceId(),
      });
      setStoredToken(res.token);
      onPaired();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to pair');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pair-gate">
      <form className="pair-card stack-md" onSubmit={handleSubmit}>
        <div
          className="tile-icon-badge"
          style={{ width: 64, height: 64, margin: '0 auto', background: '#4a78b5' }}
        >
          <ShieldCheck size={30} color="#fff" strokeWidth={1.8} />
        </div>
        <div>
          <h1 className="modal-title" style={{ fontSize: 24 }}>
            {homeName}
          </h1>
          <p className="muted" style={{ marginTop: 6 }}>
            Enter the 6-digit pairing PIN shown on <strong>{laptopName}</strong> to connect this device.
          </p>
        </div>

        <input
          className="input-field"
          aria-label="6-digit pairing PIN"
          style={{ textAlign: 'center', fontSize: 28, letterSpacing: '0.24em', fontWeight: 700 }}
          placeholder="000000"
          inputMode="numeric"
          maxLength={6}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
          autoFocus
        />

        <input
          className="input-field"
          aria-label="This device's name"
          placeholder="Device name (e.g., My iPhone)"
          value={deviceName}
          onChange={(e) => setDeviceName(e.target.value)}
        />

        {error && (
          <div style={{ color: '#fca5a5', fontSize: 13, fontWeight: 600 }}>{error}</div>
        )}

        <button className="pill-btn primary" type="submit" disabled={busy || pin.length < 6}>
          {busy ? 'Pairing...' : 'Connect to Laptop'}
        </button>

        <p className="muted" style={{ fontSize: 12, margin: 0 }}>
          Tip: Scanning the QR code on your laptop pairs automatically without typing a PIN.
        </p>
      </form>
    </div>
  );
}
