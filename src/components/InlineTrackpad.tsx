import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Keyboard, Send, Settings2, X } from 'lucide-react';
import { api } from '../api';
import { triggerHapticTick } from '../utils/color';
import type { KeyboardPayload, MousePayload } from './TrackpadModal';

const SENS_KEY = 'ucs_trackpad_sens_num';
const HAPTICS_KEY = 'ucs_trackpad_haptics';

const QUICK_KEYS: { label: string; key: string }[] = [
  { label: 'Enter', key: 'enter' },
  { label: '⌫', key: 'backspace' },
  { label: 'Esc', key: 'esc' },
  { label: 'Space', key: 'space' },
  { label: 'Tab', key: 'tab' },
  { label: '←', key: 'left' },
  { label: '↑', key: 'up' },
  { label: '↓', key: 'down' },
  { label: '→', key: 'right' },
  { label: 'Del', key: 'delete' },
  { label: 'Ctrl+A', key: 'selectall' },
  { label: 'Ctrl+C', key: 'copy' },
  { label: 'Ctrl+V', key: 'paste' },
  { label: 'Ctrl+Z', key: 'undo' },
  { label: 'Alt+Tab', key: 'alttab' },
];

const MACRO_KEYS: { label: string; combo: string }[] = [
  { label: 'Snip', combo: 'win+shift+s' },
  { label: 'Alt+F4', combo: 'alt+f4' },
  { label: 'Task Mgr', combo: 'ctrl+shift+esc' },
  { label: 'Task View', combo: 'win+tab' },
];

function loadSens(): number {
  try {
    const raw = Number(localStorage.getItem(SENS_KEY));
    if (Number.isFinite(raw) && raw >= 0.8 && raw <= 4.0) return raw;
  } catch {
    // Ignore storage errors
  }
  return 2.8;
}

function loadHaptics(): boolean {
  try {
    return localStorage.getItem(HAPTICS_KEY) !== '0';
  } catch {
    return true;
  }
}

export function InlineTrackpad({
  onMouse,
  onKeyboard,
  autoFocusKeyboard = false,
}: {
  onMouse: (payload: MousePayload) => void;
  onKeyboard: (payload: KeyboardPayload) => void;
  autoFocusKeyboard?: boolean;
}) {
  const [sensitivity, setSensitivity] = useState<number>(loadSens);
  const [haptics, setHaptics] = useState<boolean>(loadHaptics);
  const [touching, setTouching] = useState(false);
  const [dragLocked, setDragLocked] = useState(false);
  const [rippleLabel, setRippleLabel] = useState('');
  const [kbdOpen, setKbdOpen] = useState(autoFocusKeyboard);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [peekEnabled, setPeekEnabled] = useState(false);
  const [peekUrl, setPeekUrl] = useState('');
  const [draftText, setDraftText] = useState('');

  const inputRef = useRef<HTMLInputElement | null>(null);
  const sensRef = useRef(sensitivity);
  sensRef.current = sensitivity;
  const hapticsRef = useRef(haptics);
  hapticsRef.current = haptics;
  const activePointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef({
    startTime: 0,
    maxPointers: 0,
    movedDist: 0,
    lastTapTime: 0,
    isDraggingButton: false,
    accumDx: 0,
    accumDy: 0,
    accumScrollY: 0,
    accumScrollX: 0,
    accumZoom: 0,
    rafId: 0,
    prevTwoMidX: 0,
    prevTwoMidY: 0,
    prevPinchDist: 0,
  });

  const buzz = () => {
    if (hapticsRef.current) triggerHapticTick();
  };

  const flashLabel = (label: string) => {
    setRippleLabel(label);
    window.setTimeout(() => {
      setRippleLabel((prev) => (prev === label ? '' : prev));
    }, 320);
  };

  useEffect(() => {
    if (kbdOpen) {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [kbdOpen]);

  // On-demand Screen Peek capture ONLY while toggled ON
  useEffect(() => {
    if (!peekEnabled) {
      setPeekUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return '';
      });
      return;
    }
    let cancelled = false;
    let currentObjUrl = '';
    const fetchFrame = async () => {
      try {
        const nextUrl = await api.getScreenshotBlob(800, 52);
        if (cancelled) {
          URL.revokeObjectURL(nextUrl);
          return;
        }
        if (currentObjUrl) URL.revokeObjectURL(currentObjUrl);
        currentObjUrl = nextUrl;
        setPeekUrl(nextUrl);
      } catch {
        // Ignore transient capture errors
      }
    };
    fetchFrame();
    const timer = window.setInterval(fetchFrame, 1200);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      if (currentObjUrl) URL.revokeObjectURL(currentObjUrl);
    };
  }, [peekEnabled]);

  useEffect(() => {
    return () => {
      const g = gestureRef.current;
      if (g.rafId) {
        window.cancelAnimationFrame(g.rafId);
        g.rafId = 0;
      }
      if (g.isDraggingButton) {
        onMouse({ action: 'up', button: 'left' });
        g.isDraggingButton = false;
      }
      activePointers.current.clear();
    };
  }, [onMouse]);

  const flushFrame = () => {
    const g = gestureRef.current;
    g.rafId = 0;

    if (Math.abs(g.accumDx) >= 1 || Math.abs(g.accumDy) >= 1) {
      const dx = Math.trunc(g.accumDx);
      const dy = Math.trunc(g.accumDy);
      g.accumDx -= dx;
      g.accumDy -= dy;
      if (dx !== 0 || dy !== 0) onMouse({ action: 'move', dx, dy });
    }

    if (Math.abs(g.accumScrollY) >= 8) {
      const step = Math.trunc(g.accumScrollY);
      g.accumScrollY -= step;
      onMouse({ action: 'scroll', dy: step });
    }

    if (Math.abs(g.accumScrollX) >= 8) {
      const step = Math.trunc(g.accumScrollX);
      g.accumScrollX -= step;
      onMouse({ action: 'hscroll', dx: step });
    }

    if (Math.abs(g.accumZoom) >= 18) {
      const step = Math.trunc(g.accumZoom);
      g.accumZoom -= step;
      onMouse({ action: 'zoom', delta: step });
    }
  };

  const scheduleFlush = () => {
    if (!gestureRef.current.rafId) {
      gestureRef.current.rafId = window.requestAnimationFrame(flushFrame);
    }
  };

  const getTwoFingerState = () => {
    const vals = Array.from(activePointers.current.values());
    if (vals.length < 2) return { midX: 0, midY: 0, dist: 0 };
    const midX = (vals[0].x + vals[1].x) / 2;
    const midY = (vals[0].y + vals[1].y) / 2;
    const dist = Math.hypot(vals[0].x - vals[1].x, vals[0].y - vals[1].y);
    return { midX, midY, dist };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const map = activePointers.current;
    const g = gestureRef.current;
    const now = performance.now();

    map.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setTouching(true);

    if (map.size === 1) {
      g.startTime = now;
      g.maxPointers = 1;
      g.movedDist = 0;
      g.accumDx = 0;
      g.accumDy = 0;
      g.accumScrollY = 0;
      g.accumScrollX = 0;
      g.accumZoom = 0;

      if (now - g.lastTapTime < 280) {
        onMouse({ action: 'down', button: 'left' });
        g.isDraggingButton = true;
        setDragLocked(true);
        buzz();
      }
    } else if (map.size === 2) {
      g.maxPointers = 2;
      const two = getTwoFingerState();
      g.prevTwoMidX = two.midX;
      g.prevTwoMidY = two.midY;
      g.prevPinchDist = two.dist;
      if (g.isDraggingButton) {
        onMouse({ action: 'up', button: 'left' });
        g.isDraggingButton = false;
        setDragLocked(false);
      }
    } else {
      g.maxPointers = Math.max(g.maxPointers, map.size);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const map = activePointers.current;
    const prev = map.get(e.pointerId);
    if (!prev) return;

    const dxRaw = e.clientX - prev.x;
    const dyRaw = e.clientY - prev.y;
    map.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const g = gestureRef.current;
    g.movedDist += Math.hypot(dxRaw, dyRaw);

    if (map.size === 1 && g.maxPointers === 1) {
      const speed = Math.hypot(dxRaw, dyRaw);
      const accel = 1 + Math.min(0.85, speed / 34);
      g.accumDx += dxRaw * sensRef.current * accel;
      g.accumDy += dyRaw * sensRef.current * accel;
      scheduleFlush();
    } else if (map.size >= 2) {
      const two = getTwoFingerState();
      const dMidX = two.midX - g.prevTwoMidX;
      const dMidY = two.midY - g.prevTwoMidY;
      const dPinch = two.dist - g.prevPinchDist;
      g.prevTwoMidX = two.midX;
      g.prevTwoMidY = two.midY;
      g.prevPinchDist = two.dist;

      if (Math.abs(dPinch) > 4.5 && Math.abs(dPinch) > Math.abs(dMidY) * 1.4 && Math.abs(dPinch) > Math.abs(dMidX) * 1.4) {
        g.accumZoom += dPinch * 3.4;
      } else {
        g.accumScrollY += dMidY * 4.2;
        if (Math.abs(dMidX) > Math.abs(dMidY) * 0.9) {
          g.accumScrollX -= dMidX * 4.2;
        }
      }
      scheduleFlush();
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const map = activePointers.current;
    const g = gestureRef.current;
    map.delete(e.pointerId);

    if (map.size > 0) return;

    setTouching(false);
    flushFrame();

    const duration = performance.now() - g.startTime;

    if (g.isDraggingButton) {
      onMouse({ action: 'up', button: 'left' });
      g.isDraggingButton = false;
      setDragLocked(false);
      g.lastTapTime = 0;
      return;
    }

    if (g.movedDist < 10 && duration < 280) {
      if (g.maxPointers >= 2) {
        onMouse({ action: 'click', button: 'right' });
        flashLabel('Right Click');
        buzz();
        g.lastTapTime = 0;
      } else if (g.maxPointers === 1) {
        onMouse({ action: 'click', button: 'left' });
        flashLabel('Click');
        buzz();
        g.lastTapTime = performance.now();
      }
    }
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftText) return;
    onKeyboard({ action: 'text', text: draftText });
    setDraftText('');
    flashLabel('Typed');
    buzz();
    inputRef.current?.focus();
  };

  const updateSensitivity = (val: number) => {
    const clamped = Math.max(0.8, Math.min(4.0, Number(val.toFixed(1))));
    setSensitivity(clamped);
    try {
      localStorage.setItem(SENS_KEY, String(clamped));
    } catch {
      // Ignore storage errors
    }
  };

  const toggleHaptics = () => {
    setHaptics((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(HAPTICS_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  return (
    <div className="inline-trackpad-wrap" role="group" aria-label="Laptop Trackpad">
      <div
        className={`inline-trackpad-surface ${touching ? 'touching' : ''} ${dragLocked ? 'dragging' : ''} ${peekEnabled && peekUrl ? 'has-peek' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onContextMenu={(e) => e.preventDefault()}
        style={
          peekEnabled && peekUrl
            ? { backgroundImage: `url(${peekUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }
            : undefined
        }
      >
        <div
          className="trackpad-overlay-tools"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className={`inline-trackpad-kbd-btn ${peekEnabled ? 'active' : ''}`}
            aria-label={peekEnabled ? 'Hide screen peek' : 'Peek laptop screen'}
            aria-pressed={peekEnabled}
            title="Peek Screen"
            onClick={(e) => {
              e.stopPropagation();
              setPeekEnabled((v) => !v);
            }}
          >
            {peekEnabled ? <EyeOff size={15} strokeWidth={1.85} /> : <Eye size={15} strokeWidth={1.85} />}
          </button>
          <button
            type="button"
            className={`inline-trackpad-kbd-btn ${settingsOpen ? 'active' : ''}`}
            aria-label="Trackpad settings"
            aria-pressed={settingsOpen}
            title="Sensitivity & haptics"
            onClick={(e) => {
              e.stopPropagation();
              setSettingsOpen((v) => !v);
            }}
          >
            <Settings2 size={15} strokeWidth={1.85} />
          </button>
          <button
            type="button"
            className={`inline-trackpad-kbd-btn ${kbdOpen ? 'active' : ''}`}
            aria-label={kbdOpen ? 'Hide keyboard' : 'Type to laptop'}
            aria-pressed={kbdOpen}
            title="Type to laptop"
            onClick={(e) => {
              e.stopPropagation();
              setKbdOpen((v) => !v);
            }}
          >
            {kbdOpen ? <X size={15} strokeWidth={1.9} /> : <Keyboard size={16} strokeWidth={1.8} />}
          </button>
        </div>

        <div className="inline-trackpad-hint">
          {rippleLabel || (dragLocked ? 'Dragging…' : peekEnabled ? 'Live Peek · Tap / Scroll / Pinch' : 'Trackpad · Scroll · Pinch')}
        </div>
      </div>

      {settingsOpen && (
        <div className="inline-trackpad-kbd" aria-label="Trackpad Settings">
          <div className="row-between" style={{ gap: 10 }}>
            <span className="muted" style={{ fontSize: 12 }}>Speed: {sensitivity.toFixed(1)}×</span>
            <input
              type="range"
              min={0.8}
              max={4.0}
              step={0.1}
              value={sensitivity}
              onChange={(e) => updateSensitivity(Number(e.target.value))}
              style={{ flex: 1, accentColor: '#8e8e98' }}
              aria-label="Trackpad sensitivity"
            />
            <button
              type="button"
              className={`trackpad-key-chip ${haptics ? 'active' : ''}`}
              style={{ height: 26, padding: '0 8px', fontSize: 11 }}
              onClick={toggleHaptics}
            >
              {haptics ? 'Haptics On' : 'Haptics Off'}
            </button>
          </div>
        </div>
      )}

      {kbdOpen && (
        <div className="inline-trackpad-kbd" aria-label="Type to laptop">
          <form className="row" style={{ gap: 6 }} onSubmit={handleSendText}>
            <input
              ref={inputRef}
              className="input-field"
              style={{ minHeight: 38, padding: '7px 11px', fontSize: 13.5 }}
              placeholder="Type or dictate to laptop..."
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="send"
            />
            <button
              type="submit"
              className="pill-btn primary"
              style={{ minHeight: 38, padding: '7px 12px', flexShrink: 0 }}
              disabled={!draftText}
              aria-label="Send text"
            >
              <Send size={14} strokeWidth={1.85} />
            </button>
          </form>
          <div className="trackpad-key-strip">
            {QUICK_KEYS.map((item) => (
              <button
                key={item.key}
                type="button"
                className="trackpad-key-chip"
                style={{ height: 28, padding: '0 9px', fontSize: 11.5 }}
                onClick={() => {
                  buzz();
                  onKeyboard({ action: 'key', key: item.key });
                }}
              >
                {item.label}
              </button>
            ))}
            {MACRO_KEYS.map((m) => (
              <button
                key={m.combo}
                type="button"
                className="trackpad-key-chip"
                style={{ height: 28, padding: '0 9px', fontSize: 11.5, borderColor: 'rgba(100,181,246,0.28)' }}
                onClick={() => {
                  buzz();
                  onKeyboard({ action: 'macro', combo: m.combo });
                }}
                title={m.combo}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="inline-trackpad-clicks">
        <button
          type="button"
          className="inline-click-btn"
          onClick={() => {
            buzz();
            onMouse({ action: 'click', button: 'left' });
            flashLabel('Click');
          }}
        >
          Left Click
        </button>
        <button
          type="button"
          className="inline-click-btn"
          onClick={() => {
            buzz();
            onMouse({ action: 'click', button: 'right' });
            flashLabel('Right Click');
          }}
        >
          Right Click
        </button>
      </div>
    </div>
  );
}
