import { useEffect, useRef, useState } from 'react';
import { Keyboard, Send, X } from 'lucide-react';
import type { KeyboardPayload, MousePayload } from './TrackpadModal';

// Hardcoded Fast/High sensitivity per user preference — no picker shown.
const HIGH_SENSITIVITY_MULT = 2.8;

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

export function InlineTrackpad({
  onMouse,
  onKeyboard,
  autoFocusKeyboard = false,
}: {
  onMouse: (payload: MousePayload) => void;
  onKeyboard: (payload: KeyboardPayload) => void;
  autoFocusKeyboard?: boolean;
}) {
  const [touching, setTouching] = useState(false);
  const [dragLocked, setDragLocked] = useState(false);
  const [rippleLabel, setRippleLabel] = useState('');
  const [kbdOpen, setKbdOpen] = useState(autoFocusKeyboard);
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
      const speed = Math.hypot(dxRaw, dyRaw);
      const accel = 1 + Math.min(0.85, speed / 34);
      g.accumDx += dxRaw * HIGH_SENSITIVITY_MULT * accel;
      g.accumDy += dyRaw * HIGH_SENSITIVITY_MULT * accel;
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

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftText) return;
    onKeyboard({ action: 'text', text: draftText });
    setDraftText('');
    flashLabel('Typed');
    inputRef.current?.focus();
  };

  return (
    <div className="inline-trackpad-wrap" role="group" aria-label="Laptop Trackpad">
      <div
        className={`inline-trackpad-surface ${touching ? 'touching' : ''} ${dragLocked ? 'dragging' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onContextMenu={(e) => e.preventDefault()}
      >
        <button
          type="button"
          className={`inline-trackpad-kbd-btn ${kbdOpen ? 'active' : ''}`}
          aria-label={kbdOpen ? 'Hide keyboard' : 'Type to laptop'}
          aria-pressed={kbdOpen}
          title="Type to laptop"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setKbdOpen((v) => !v);
          }}
        >
          {kbdOpen ? <X size={15} strokeWidth={1.9} /> : <Keyboard size={16} strokeWidth={1.8} />}
        </button>

        <div className="inline-trackpad-hint">
          {rippleLabel || (dragLocked ? 'Dragging…' : 'Trackpad · 2-finger scroll')}
        </div>
      </div>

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
                onClick={() => onKeyboard({ action: 'key', key: item.key })}
              >
                {item.label}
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
