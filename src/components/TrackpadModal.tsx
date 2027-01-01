import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, Keyboard, Send } from 'lucide-react';

export type MousePayload = {
  action: 'move' | 'click' | 'down' | 'up' | 'scroll' | 'hscroll';
  dx?: number;
  dy?: number;
  button?: 'left' | 'right' | 'middle';
};

export type KeyboardPayload =
  | { action: 'text'; text: string }
  | { action: 'key'; key: string }
  | { action: 'macro'; combo: string };

type SensitivityLevel = 'low' | 'med' | 'high';

const SENS_MULT: Record<SensitivityLevel, number> = {
  low: 1.1,
  med: 1.8,
  high: 2.8,
};

const SENS_LABEL: Record<SensitivityLevel, string> = {
  low: 'Slow',
  med: 'Normal',
  high: 'Fast',
};

const SENS_ORDER: SensitivityLevel[] = ['low', 'med', 'high'];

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

const KEY_ARIA_LABELS: Record<string, string> = {
  backspace: 'Backspace',
  left: 'Left arrow',
  up: 'Up arrow',
  down: 'Down arrow',
  right: 'Right arrow',
  delete: 'Delete',
  selectall: 'Select all',
  copy: 'Copy',
  paste: 'Paste',
  undo: 'Undo',
};

export function TrackpadOverlay({
  open,
  laptopName,
  onClose,
  onMouse,
  onKeyboard,
}: {
  open: boolean;
  laptopName: string;
  onClose: () => void;
  onMouse: (payload: MousePayload) => void;
  onKeyboard: (payload: KeyboardPayload) => void;
}) {
  const [sensitivity, setSensitivity] = useState<SensitivityLevel>(() => {
    try {
      const saved = localStorage.getItem('ucs_trackpad_sens');
      if (saved === 'low' || saved === 'med' || saved === 'high') return saved;
    } catch {
      // Ignore storage errors
    }
    return 'med';
  });
  const [touching, setTouching] = useState(false);
  const [dragLocked, setDragLocked] = useState(false);
  const [rippleLabel, setRippleLabel] = useState('');
  const [kbdOpen, setKbdOpen] = useState(false);
  const [draftText, setDraftText] = useState('');

  const inputRef = useRef<HTMLInputElement | null>(null);
  const activePointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef({
    startTime: 0,
    maxPointers: 0,
    movedDist: 0,
    lastTapTime: 0,
    isDraggingButton: false,
    accumDx: 0,
    accumDy: 0,
    accumScroll: 0,
    rafId: 0,
    prevTwoMidY: 0,
  });
  const sensRef = useRef(sensitivity);
  sensRef.current = sensitivity;

  const flashLabel = (label: string) => {
    setRippleLabel(label);
    window.setTimeout(() => {
      setRippleLabel((prev) => (prev === label ? '' : prev));
    }, 320);
  };

  useEffect(() => {
    if (open && kbdOpen) {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open, kbdOpen]);

  useEffect(() => {
    if (!open) return;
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
  }, [open, onMouse]);

  if (!open) return null;

  const flushFrame = () => {
    const g = gestureRef.current;
    g.rafId = 0;

    if (Math.abs(g.accumDx) >= 1 || Math.abs(g.accumDy) >= 1) {
      const dx = Math.trunc(g.accumDx);
      const dy = Math.trunc(g.accumDy);
      g.accumDx -= dx;
      g.accumDy -= dy;
      if (dx !== 0 || dy !== 0) {
        onMouse({ action: 'move', dx, dy });
      }
    }

    if (Math.abs(g.accumScroll) >= 8) {
      const step = Math.trunc(g.accumScroll);
      g.accumScroll -= step;
      onMouse({ action: 'scroll', dy: step });
    }
  };

  const scheduleFlush = () => {
    if (!gestureRef.current.rafId) {
      gestureRef.current.rafId = window.requestAnimationFrame(flushFrame);
    }
  };

  const getTwoFingerMidY = () => {
    const vals = Array.from(activePointers.current.values());
    if (vals.length < 2) return 0;
    return (vals[0].y + vals[1].y) / 2;
  };

  const cycleSensitivity = () => {
    const next = SENS_ORDER[(SENS_ORDER.indexOf(sensitivity) + 1) % SENS_ORDER.length];
    setSensitivity(next);
    try {
      localStorage.setItem('ucs_trackpad_sens', next);
    } catch {
      // Ignore storage errors
    }
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftText) return;
    onKeyboard({ action: 'text', text: draftText });
    setDraftText('');
    flashLabel('Typed');
    inputRef.current?.focus();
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
      g.accumScroll = 0;

      if (now - g.lastTapTime < 280) {
        onMouse({ action: 'down', button: 'left' });
        g.isDraggingButton = true;
        setDragLocked(true);
      }
    } else if (map.size === 2) {
      g.maxPointers = 2;
      g.prevTwoMidY = getTwoFingerMidY();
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
      const base = SENS_MULT[sensRef.current];
      const speed = Math.hypot(dxRaw, dyRaw);
      const accel = 1 + Math.min(0.85, speed / 34);
      g.accumDx += dxRaw * base * accel;
      g.accumDy += dyRaw * base * accel;
      scheduleFlush();
    } else if (map.size >= 2) {
      const midY = getTwoFingerMidY();
      const scrollDelta = (midY - g.prevTwoMidY) * 4.2;
      g.prevTwoMidY = midY;
      g.accumScroll += scrollDelta;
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
        g.lastTapTime = 0;
      } else if (g.maxPointers === 1) {
        onMouse({ action: 'click', button: 'left' });
        flashLabel('Click');
        g.lastTapTime = performance.now();
      }
    }
  };

  return (
    <div className="trackpad-page" role="region" aria-label="Laptop Trackpad">
      <header className="device-page-header">
        <button type="button" className="icon-circle-btn" onClick={onClose} aria-label="Back">
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <div className="device-page-title-block">
          <h1 className="device-page-title">Trackpad</h1>
          <p className="device-page-subtitle">{laptopName}</p>
        </div>
        <div className="row" style={{ gap: 7 }}>
          <button
            type="button"
            className="trackpad-sens-btn"
            onClick={cycleSensitivity}
            title="Change pointer speed"
            aria-label={`Trackpad speed: ${SENS_LABEL[sensitivity]}. Change speed`}
          >
            {SENS_LABEL[sensitivity]}
          </button>
        </div>
      </header>

      <div className="trackpad-shell">
        <div
          className={`trackpad-surface ${touching ? 'touching' : ''} ${dragLocked ? 'dragging' : ''}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="trackpad-hint">
            {rippleLabel || (dragLocked ? 'Dragging…' : '1 Finger Move · 2 Fingers Scroll · 2-Finger Tap Right Click')}
          </div>
        </div>

        {kbdOpen && (
          <div className="trackpad-kbd-panel" role="group" aria-label="Type to Laptop">
            <form className="row" style={{ gap: 8 }} onSubmit={handleSendText}>
              <input
                ref={inputRef}
                className="input-field"
                style={{ padding: '10px 13px', fontSize: 14 }}
                placeholder="Type or dictate to laptop..."
                aria-label="Text to type on laptop"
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
                style={{ padding: '10px 14px', flexShrink: 0 }}
                disabled={!draftText}
                aria-label="Send text to laptop"
              >
                <Send size={15} />
              </button>
            </form>
            <div className="trackpad-key-strip">
              {QUICK_KEYS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className="trackpad-key-chip"
                  aria-label={KEY_ARIA_LABELS[item.key] || item.label}
                  onClick={() => onKeyboard({ action: 'key', key: item.key })}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="trackpad-buttons" style={{ gridTemplateColumns: '1fr 1fr auto' }}>
          <button
            type="button"
            className="trackpad-click-btn"
            onClick={() => {
              onMouse({ action: 'click', button: 'left' });
              flashLabel('Click');
            }}
          >
            Left Click
          </button>
          <button
            type="button"
            className="trackpad-click-btn"
            onClick={() => {
              onMouse({ action: 'click', button: 'right' });
              flashLabel('Right Click');
            }}
          >
            Right Click
          </button>
          <button
            type="button"
            className={`trackpad-click-btn trackpad-kbd-btn ${kbdOpen ? 'active' : ''}`}
            style={{ width: 52, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
            onClick={() => setKbdOpen((v) => !v)}
            aria-label="Toggle Keyboard"
            aria-pressed={kbdOpen}
            title="Type to Laptop"
          >
            <Keyboard size={19} strokeWidth={1.85} />
          </button>
        </div>
      </div>
    </div>
  );
}
