import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, MonitorOff, Pause, Play, RotateCcw, Square } from 'lucide-react';
import { api } from '../../api';
import { Sheet } from '../HomeSheets';
import type { KeyboardPayload } from '../TrackpadModal';

function formatElapsed(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function PresentationSheet({
  open,
  onClose,
  onKeyboard,
  showToast,
}: {
  open: boolean;
  onClose: () => void;
  onKeyboard: (payload: KeyboardPayload) => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setElapsed((v) => v + 1), 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const sendMacro = (combo: string, label?: string) => {
    api
      .sendMacro(combo)
      .then(() => {
        if (label) showToast(label, 'info');
      })
      .catch(() => onKeyboard({ action: 'macro', combo }));
  };

  return (
    <Sheet
      open={open}
      title="Presentation & Macros"
      subtitle="Slide controls, blank screen, timer & quick shortcuts"
      onClose={onClose}
      maxWidth={440}
    >
      <div className="stack-md">
        {/* Elapsed Presentation Timer */}
        <div className="row-between" style={{ padding: '12px 14px', borderRadius: 14, background: 'rgba(255,255,255,0.05)', border: '1px solid var(--hairline)' }}>
          <div>
            <div className="muted" style={{ fontSize: 11.5 }}>Presentation Timer</div>
            <div style={{ fontSize: 24, fontWeight: 700, fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>
              {formatElapsed(elapsed)}
            </div>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="pill-btn pill-sm" onClick={() => setRunning((r) => !r)}>
              {running ? <Pause size={14} /> : <Play size={14} />}
              {running ? 'Pause' : 'Start'}
            </button>
            <button
              type="button"
              className="icon-circle-btn"
              aria-label="Reset timer"
              onClick={() => {
                setRunning(false);
                setElapsed(0);
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Slide Navigation */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 10 }}>
          <button
            type="button"
            className="pill-btn"
            style={{ minHeight: 74, flexDirection: 'column', gap: 6, fontSize: 14 }}
            onClick={() => sendMacro('left')}
          >
            <ChevronLeft size={26} />
            Previous
          </button>
          <button
            type="button"
            className="pill-btn primary"
            style={{ minHeight: 74, flexDirection: 'column', gap: 6, fontSize: 15 }}
            onClick={() => sendMacro('right')}
          >
            <ChevronRight size={28} />
            Next Slide
          </button>
        </div>

        {/* Presentation Controls */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <button type="button" className="pill-btn pill-sm" onClick={() => sendMacro('f5', 'Start slideshow')}>
            <Play size={13} />
            Start F5
          </button>
          <button type="button" className="pill-btn pill-sm" onClick={() => sendMacro('b', 'Toggled blank screen')}>
            <MonitorOff size={13} />
            Blank B
          </button>
          <button type="button" className="pill-btn pill-sm" onClick={() => sendMacro('esc', 'Exit slideshow')}>
            <Square size={13} />
            Esc
          </button>
        </div>

        {/* Quick System Macros */}
        <div className="stack-sm">
          <h3 className="panel-heading">Quick Keyboard Macros</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
            <button type="button" className="pill-btn pill-sm" onClick={() => sendMacro('win+shift+s', 'Snipping Tool')}>
              Snip (Win+Shift+S)
            </button>
            <button type="button" className="pill-btn pill-sm" onClick={() => sendMacro('ctrl+shift+esc', 'Task Manager')}>
              Task Mgr (Ctrl+Shift+Esc)
            </button>
            <button type="button" className="pill-btn pill-sm" onClick={() => sendMacro('win+tab', 'Task View')}>
              Task View (Win+Tab)
            </button>
            <button type="button" className="pill-btn pill-sm" onClick={() => sendMacro('ctrl+l', 'Laser / Address')}>
              Ctrl + L (Laser)
            </button>
            <button type="button" className="pill-btn pill-sm" onClick={() => sendMacro('alt+f4', 'Sent Alt+F4')}>
              Close Window (Alt+F4)
            </button>
            <button type="button" className="pill-btn pill-sm" onClick={() => sendMacro('win+e', 'Opened Explorer')}>
              Explorer (Win+E)
            </button>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
