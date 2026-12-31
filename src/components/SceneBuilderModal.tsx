import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Film,
  Gamepad2,
  Globe,
  Keyboard,
  LayoutGrid,
  Lock,
  MonitorOff,
  Moon,
  Music2,
  Plus,
  Power,
  Rocket,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { AppItem, SceneAction, SceneActionType, SceneItem } from '../types';
import { useDialogFocus } from '../hooks/useDialogFocus';

const ICON_OPTIONS = [
  { id: 'sparkles', label: 'Sparkles', Icon: Sparkles },
  { id: 'gamepad', label: 'Gaming', Icon: Gamepad2 },
  { id: 'clock', label: 'Standby', Icon: Clock },
  { id: 'lock', label: 'Lock', Icon: Lock },
  { id: 'moon', label: 'Night', Icon: Moon },
  { id: 'power', label: 'Power', Icon: Power },
  { id: 'globe', label: 'Web', Icon: Globe },
  { id: 'music', label: 'Music', Icon: Music2 },
  { id: 'film', label: 'Movie', Icon: Film },
  { id: 'monitor-off', label: 'Screen', Icon: MonitorOff },
  { id: 'volume-x', label: 'Mute', Icon: VolumeX },
];

const COLOR_OPTIONS = ['#b85a64', '#c97834', '#c99438', '#3f8a6e', '#3a88a8', '#4a78b5', '#5e64b8', '#6b68b3'];

const ACTION_PALETTE: { type: SceneActionType; label: string; color: string; hint: string }[] = [
  { type: 'launchApp', label: 'Launch App', color: '#4a78b5', hint: 'Open a selected app on your laptop' },
  { type: 'openUrl', label: 'Open Website', color: '#c97834', hint: 'Open a website in your preferred/default browser' },
  { type: 'wait', label: 'Wait', color: '#636c7a', hint: 'Pause before the next step' },
  { type: 'volume', label: 'Set Volume', color: '#3a88a8', hint: 'Set master laptop volume' },
  { type: 'mute', label: 'Mute / Unmute', color: '#3f8a84', hint: 'Silence or restore audio' },
  { type: 'brightness', label: 'Set Brightness', color: '#c99438', hint: 'Adjust internal display brightness' },
  { type: 'media', label: 'Media Control', color: '#8f5f8c', hint: 'Play, pause, or skip tracks' },
  { type: 'shortcut', label: 'Keyboard Shortcut', color: '#4f7a7a', hint: 'Press a key combo like Ctrl+Shift+S or F11' },
  { type: 'desktop', label: 'Switch Desktop', color: '#3a88a8', hint: 'Focus a virtual desktop (Space) on your laptop' },
  { type: 'power', label: 'Power & Screen', color: '#b85a64', hint: 'Lock, screen off, sleep, hibernate, shutdown' },
];

const SHORTCUT_PRESETS: { label: string; combo: string }[] = [
  { label: 'Win+D', combo: 'win+d' },
  { label: 'Win+Shift+S', combo: 'win+shift+s' },
  { label: 'Alt+Tab', combo: 'alt+tab' },
  { label: 'Alt+F4', combo: 'alt+f4' },
  { label: 'Ctrl+Shift+Esc', combo: 'ctrl+shift+esc' },
  { label: 'F11', combo: 'f11' },
];

const SHORTCUT_MODIFIERS = ['ctrl', 'alt', 'shift', 'win'] as const;

const ARROW_KEYS: { label: string; key: string; name: string }[] = [
  { label: '←', key: 'left', name: 'Left Arrow' },
  { label: '↑', key: 'up', name: 'Up Arrow' },
  { label: '↓', key: 'down', name: 'Down Arrow' },
  { label: '→', key: 'right', name: 'Right Arrow' },
];

const SPECIAL_KEY_MAP: Record<string, string> = {
  Enter: 'enter',
  Backspace: 'backspace',
  Tab: 'tab',
  Escape: 'esc',
  ' ': 'space',
  Spacebar: 'space',
  Delete: 'del',
  ArrowLeft: 'left',
  ArrowUp: 'up',
  ArrowRight: 'right',
  ArrowDown: 'down',
  Left: 'left',
  Up: 'up',
  Right: 'right',
  Down: 'down',
  PageUp: 'pageup',
  PageDown: 'pagedown',
  Home: 'home',
  End: 'end',
};

const CODE_KEY_MAP: Record<string, string> = {
  Enter: 'enter',
  NumpadEnter: 'enter',
  Backspace: 'backspace',
  Tab: 'tab',
  Escape: 'esc',
  Space: 'space',
  Delete: 'del',
  ArrowLeft: 'left',
  ArrowUp: 'up',
  ArrowRight: 'right',
  ArrowDown: 'down',
  PageUp: 'pageup',
  PageDown: 'pagedown',
  Home: 'home',
  End: 'end',
};

function toggleShortcutModifier(current: string | undefined, mod: string): string {
  const parts = String(current || '')
    .toLowerCase()
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  const modSet = new Set<string>(parts.slice(0, Math.max(0, parts.length - 1)).filter((p) => (SHORTCUT_MODIFIERS as readonly string[]).includes(p)));
  const last = parts[parts.length - 1] || '';
  const hasMain = last && !(SHORTCUT_MODIFIERS as readonly string[]).includes(last);
  const main = hasMain ? last : '';
  if (parts.length === 1 && (SHORTCUT_MODIFIERS as readonly string[]).includes(parts[0])) {
    modSet.add(parts[0]);
  }
  if (modSet.has(mod)) modSet.delete(mod);
  else if (modSet.size < 3) modSet.add(mod);
  const ordered = SHORTCUT_MODIFIERS.filter((m) => modSet.has(m));
  return main ? [...ordered, main].join('+') : ordered.join('+');
}

function setShortcutMainKey(current: string | undefined, mainKey: string): string {
  const parts = String(current || '')
    .toLowerCase()
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  const mods = parts.filter((p) => (SHORTCUT_MODIFIERS as readonly string[]).includes(p)).slice(0, 3);
  const ordered = SHORTCUT_MODIFIERS.filter((m) => mods.includes(m));
  return [...ordered, mainKey].join('+');
}

function getShortcutMods(current: string | undefined): Set<string> {
  const parts = String(current || '')
    .toLowerCase()
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  return new Set(parts.filter((p) => (SHORTCUT_MODIFIERS as readonly string[]).includes(p)));
}

function eventToModifiers(e: KeyboardEvent): string[] {
  const mods: string[] = [];
  if (e.ctrlKey || e.code === 'ControlLeft' || e.code === 'ControlRight' || e.key === 'Control') mods.push('ctrl');
  if (e.altKey || e.code === 'AltLeft' || e.code === 'AltRight' || e.key === 'Alt') mods.push('alt');
  if (e.shiftKey || e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.key === 'Shift') mods.push('shift');
  if (e.metaKey || e.code === 'MetaLeft' || e.code === 'MetaRight' || e.key === 'Meta' || e.key === 'OS') mods.push('win');
  return mods.slice(0, 3);
}

function eventToShortcutCombo(e: KeyboardEvent): string | null {
  const key = e.key;
  const code = e.code || '';
  if (key === 'Control' || key === 'Alt' || key === 'Shift' || key === 'Meta' || key === 'OS' ||
      code === 'ControlLeft' || code === 'ControlRight' || code === 'AltLeft' || code === 'AltRight' ||
      code === 'ShiftLeft' || code === 'ShiftRight' || code === 'MetaLeft' || code === 'MetaRight') {
    return null;
  }

  let main = SPECIAL_KEY_MAP[key] || CODE_KEY_MAP[code] || '';
  if (!main && /^F([1-9]|1[0-2])$/i.test(key)) main = key.toLowerCase();
  if (!main && /^F([1-9]|1[0-2])$/i.test(code)) main = code.toLowerCase();
  if (!main && /^[a-z0-9]$/i.test(key)) main = key.toLowerCase();
  if (!main && /^Key([A-Z])$/.test(code)) main = code.slice(3).toLowerCase();
  if (!main && /^Digit([0-9])$/.test(code)) main = code.slice(5);
  if (!main) return null;

  const mods = eventToModifiers(e);
  return [...mods, main].join('+');
}

function stepIcon(type: SceneActionType) {
  if (type === 'launchApp') return <Rocket size={15} />;
  if (type === 'openUrl' || type === 'openBrave') return <Globe size={15} />;
  if (type === 'wait') return <Clock size={15} />;
  if (type === 'volume') return <Volume2 size={15} />;
  if (type === 'mute') return <VolumeX size={15} />;
  if (type === 'brightness') return <Sun size={15} />;
  if (type === 'media') return <Music2 size={15} />;
  if (type === 'shortcut') return <Keyboard size={15} />;
  if (type === 'desktop') return <LayoutGrid size={15} />;
  return <Power size={15} />;
}

function stepMeta(type: SceneActionType) {
  const normalized = type === 'openBrave' ? 'openUrl' : type;
  return ACTION_PALETTE.find((p) => p.type === normalized) || ACTION_PALETTE[0];
}

function defaultAction(type: SceneActionType, apps: AppItem[]): SceneAction {
  if (type === 'launchApp') return { type, target: apps[0]?.id || 'app-brave' };
  if (type === 'openUrl' || type === 'openBrave') return { type: 'openUrl', url: 'https://', newWindow: false, fullscreen: false };
  if (type === 'wait') return { type, seconds: 2 };
  if (type === 'volume') return { type, value: 50 };
  if (type === 'mute') return { type, value: true };
  if (type === 'brightness') return { type, value: 60 };
  if (type === 'media') return { type, command: 'pause' };
  if (type === 'shortcut') return { type, combo: '' };
  if (type === 'desktop') return { type, value: 1 };
  return { type, command: 'lock' };
}

export function SceneBuilderModal({
  open,
  editingScene,
  desktopCount = 1,
  onClose,
  onSaved,
  showToast,
}: {
  open: boolean;
  editingScene: SceneItem | null;
  desktopCount?: number;
  onClose: () => void;
  onSaved: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('sparkles');
  const [color, setColor] = useState('#4a78b5');
  const [steps, setSteps] = useState<SceneAction[]>([]);
  const [apps, setApps] = useState<AppItem[]>([]);
  const [showPicker, setShowPicker] = useState(false);
  const [recordingIdx, setRecordingIdx] = useState<number | null>(null);
  const [recordingPreview, setRecordingPreview] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const dialogRef = useDialogFocus<HTMLDivElement>(open, onClose);

  useEffect(() => {
    setConfirmDelete(false);
    if (!open) {
      setRecordingIdx(null);
      setRecordingPreview('');
      return;
    }
    api
      .getApps(false, true)
      .then((res) => setApps(res.apps))
      .catch(() => {});

    if (editingScene) {
      setName(editingScene.name);
      setIcon(editingScene.icon);
      setColor(editingScene.color);
      setSteps(editingScene.actions.map((a) => ({ ...a })));
      setShowPicker(false);
    } else {
      setName('');
      setIcon('sparkles');
      setColor('#4a78b5');
      setSteps([]);
      setShowPicker(true);
    }
  }, [open, editingScene]);

  // Global capture-phase recorder so Record works reliably regardless of focus, readOnly, or arrow keys
  useEffect(() => {
    if (!open || recordingIdx === null) {
      setRecordingPreview('');
      return;
    }
    const targetIdx = recordingIdx;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const mods = eventToModifiers(e);
      if (e.key === 'Escape' && mods.length === 0) {
        setRecordingIdx(null);
        setRecordingPreview('');
        return;
      }
      const combo = eventToShortcutCombo(e);
      if (combo) {
        setSteps((prev) => prev.map((s, i) => (i === targetIdx ? { ...s, combo } : s)));
        setRecordingIdx(null);
        setRecordingPreview('');
      } else if (mods.length > 0) {
        setRecordingPreview(`${mods.join('+')}+…`);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const mods = eventToModifiers(e).filter((m) => {
        if (m === 'ctrl') return e.ctrlKey;
        if (m === 'alt') return e.altKey;
        if (m === 'shift') return e.shiftKey;
        if (m === 'win') return e.metaKey;
        return false;
      });
      setRecordingPreview(mods.length > 0 ? `${mods.join('+')}+…` : '');
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [open, recordingIdx]);

  if (!open) return null;

  const updateStep = (index: number, patch: Partial<SceneAction>) => {
    setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    setSteps((prev) => {
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const removeStep = (index: number) => {
    setSteps((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      showToast('Enter a scene name', 'error');
      return;
    }
    if (steps.length === 0) {
      showToast('Add at least one action step', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = { name: name.trim(), icon, color, actions: steps };
      if (editingScene) {
        await api.updateScene(editingScene.id, payload);
        showToast(`Updated "${name.trim()}"`, 'success');
      } else {
        await api.createScene(payload);
        showToast(`Created "${name.trim()}"`, 'success');
      }
      onSaved();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save scene', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingScene) return;
    setSaving(true);
    try {
      await api.deleteScene(editingScene.id);
      showToast(`Deleted "${editingScene.name}"`, 'info');
      onSaved();
      onClose();
    } catch {
      showToast('Could not delete scene', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={editingScene ? `Edit Scene: ${editingScene.name}` : 'New Scene'}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="modal-sheet"
        style={{ maxWidth: 560 }}
        tabIndex={-1}
        data-dialog-autofocus
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <div className="modal-title-wrap">
            <div className="tile-icon-badge" style={{ background: color }} aria-hidden="true">
              {(() => {
                const match = ICON_OPTIONS.find((i) => i.id === icon) || ICON_OPTIONS[0];
                const Icon = match.Icon;
                return <Icon size={20} color="#fff" />;
              })()}
            </div>
            <div>
              <h2 className="modal-title">{editingScene ? 'Edit Scene' : 'New Scene'}</h2>
              <p className="modal-subtitle">Chain actions in order, just like Shortcuts</p>
            </div>
          </div>
          <button type="button" className="icon-circle-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form className="stack-md" onSubmit={handleSave}>
          <input
            className="input-field"
            style={{ fontSize: 16, fontWeight: 650 }}
            placeholder="Scene name (e.g., Study Mode)"
            aria-label="Scene name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            required
          />

          {/* Color & Icon Pickers */}
          <div className="stack-sm">
            <div className="row-wrap scene-color-row" role="group" aria-label="Scene color">
              {COLOR_OPTIONS.map((c, i) => (
                <button
                  key={c}
                  type="button"
                  className="scene-color-swatch"
                  aria-label={`Scene color ${i + 1}`}
                  aria-pressed={color === c}
                  onClick={() => setColor(c)}
                  style={{
                    border: color === c ? '2px solid #ffffff' : '2px solid transparent',
                    background: c,
                    boxShadow: '0 4px 10px rgba(0,0,0,0.22)',
                  }}
                />
              ))}
            </div>
            <div className="row-wrap" role="group" aria-label="Scene icon">
              {ICON_OPTIONS.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={icon === id}
                  onClick={() => setIcon(id)}
                  className="icon-circle-btn"
                  style={{
                    background: icon === id ? 'var(--active-tile-bg)' : undefined,
                    color: icon === id ? 'var(--active-tile-ink)' : undefined,
                  }}
                >
                  <Icon size={16} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>

          {/* Shortcuts-style Step Flow */}
          <div className="shortcut-flow">
            {steps.length === 0 ? (
              <div className="empty-box" style={{ padding: 20 }}>
                No actions yet. Pick an action below to build your sequence.
              </div>
            ) : (
              steps.map((step, idx) => {
                const meta = stepMeta(step.type);
                return (
                  <div key={idx} className="shortcut-step-wrap">
                    {idx > 0 && (
                      <div className="shortcut-connector" aria-hidden="true">
                        <span className="shortcut-connector-line" />
                        <span className="shortcut-connector-label">THEN</span>
                      </div>
                    )}
                    <div className="shortcut-card">
                      <div className="row-between">
                        <div className="row" style={{ gap: 9 }}>
                          <div className="shortcut-step-badge" style={{ background: meta.color }}>
                            {stepIcon(step.type)}
                          </div>
                          <strong style={{ fontSize: 14 }}>
                            {idx + 1}. {meta.label}
                          </strong>
                        </div>
                        <div className="row" style={{ gap: 4 }}>
                          <button
                            type="button"
                            className="icon-circle-btn shortcut-step-action"
                            disabled={idx === 0}
                            onClick={() => moveStep(idx, -1)}
                            title="Move up"
                            aria-label={`Move step ${idx + 1} up`}
                          >
                            <ArrowUp size={13} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="icon-circle-btn shortcut-step-action"
                            disabled={idx === steps.length - 1}
                            onClick={() => moveStep(idx, 1)}
                            title="Move down"
                            aria-label={`Move step ${idx + 1} down`}
                          >
                            <ArrowDown size={13} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="icon-circle-btn shortcut-step-action"
                            style={{ color: '#fca5a5' }}
                            onClick={() => removeStep(idx)}
                            title="Remove step"
                            aria-label={`Remove step ${idx + 1}`}
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="shortcut-card-body">
                        {step.type === 'launchApp' && (
                          <select
                            className="input-field"
                            aria-label="App to launch"
                            value={step.target || ''}
                            onChange={(e) => updateStep(idx, { target: e.target.value })}
                          >
                            {apps.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                        )}

                        {(step.type === 'openUrl' || step.type === 'openBrave') && (
                          <div className="stack-sm">
                            <input
                              className="input-field"
                              placeholder="https://example.com"
                              aria-label="Website URL"
                              value={step.url || ''}
                              onChange={(e) => updateStep(idx, { url: e.target.value })}
                              required
                            />
                            <div className="row-wrap" style={{ gap: 16, fontSize: 13 }}>
                              <label className="row checkbox-row" style={{ gap: 6, cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={Boolean(step.newWindow)}
                                  onChange={(e) => updateStep(idx, { newWindow: e.target.checked })}
                                />
                                New window
                              </label>
                              <label className="row checkbox-row" style={{ gap: 6, cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={Boolean(step.fullscreen)}
                                  onChange={(e) =>
                                    updateStep(idx, {
                                      fullscreen: e.target.checked,
                                      newWindow: e.target.checked ? true : step.newWindow,
                                    })
                                  }
                                />
                                Fullscreen
                              </label>
                            </div>
                          </div>
                        )}

                        {step.type === 'wait' && (
                          <div className="row">
                            <input
                              className="input-field"
                              type="number"
                              min={0.5}
                              max={30}
                              step={0.5}
                              style={{ maxWidth: 110 }}
                              aria-label="Wait duration in seconds"
                              value={step.seconds ?? 2}
                              onChange={(e) => updateStep(idx, { seconds: Number(e.target.value) })}
                            />
                            <span className="muted">seconds before next step</span>
                          </div>
                        )}

                        {step.type === 'volume' && (
                          <div className="row">
                            <input
                              type="range"
                              min={0}
                              max={100}
                              style={{ flex: 1, accentColor: '#0ea5e9' }}
                              aria-label="Target laptop volume percentage"
                              value={Number(step.value ?? 50)}
                              onChange={(e) => updateStep(idx, { value: Number(e.target.value) })}
                            />
                            <span style={{ fontWeight: 700, minWidth: 42, textAlign: 'right' }}>
                              {Number(step.value ?? 50)}%
                            </span>
                          </div>
                        )}

                        {step.type === 'brightness' && (
                          <div className="row">
                            <input
                              type="range"
                              min={0}
                              max={100}
                              style={{ flex: 1, accentColor: '#f59e0b' }}
                              aria-label="Target screen brightness percentage"
                              value={Number(step.value ?? 60)}
                              onChange={(e) => updateStep(idx, { value: Number(e.target.value) })}
                            />
                            <span style={{ fontWeight: 700, minWidth: 42, textAlign: 'right' }}>
                              {Number(step.value ?? 60)}%
                            </span>
                          </div>
                        )}

                        {step.type === 'mute' && (
                          <select
                            className="input-field"
                            aria-label="Mute or unmute laptop audio"
                            value={step.value ? 'true' : 'false'}
                            onChange={(e) => updateStep(idx, { value: e.target.value === 'true' })}
                          >
                            <option value="true">Mute laptop audio</option>
                            <option value="false">Unmute laptop audio</option>
                          </select>
                        )}

                        {step.type === 'media' && (
                          <select
                            className="input-field"
                            aria-label="Media command"
                            value={step.command || 'pause'}
                            onChange={(e) => updateStep(idx, { command: e.target.value })}
                          >
                            <option value="play">Play</option>
                            <option value="pause">Pause</option>
                            <option value="toggle">Play / Pause Toggle</option>
                            <option value="next">Next Track</option>
                            <option value="previous">Previous Track</option>
                            <option value="stop">Stop</option>
                          </select>
                        )}

                        {step.type === 'shortcut' && (
                          <div className="stack-sm" style={{ gap: 8 }}>
                            <div className="row" style={{ gap: 8 }}>
                              <input
                                className="input-field"
                                placeholder="e.g., ctrl+shift+s, alt+left, f11"
                                aria-label="Keyboard shortcut combo"
                                value={recordingIdx === idx ? (recordingPreview || 'Press any key or combo…') : step.combo || ''}
                                readOnly={recordingIdx === idx}
                                onChange={(e) => updateStep(idx, { combo: e.target.value.toLowerCase() })}
                                autoComplete="off"
                                autoCapitalize="off"
                                spellCheck={false}
                                required
                              />
                              <button
                                type="button"
                                className={`pill-btn pill-sm ${recordingIdx === idx ? 'primary' : ''}`}
                                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                                aria-pressed={recordingIdx === idx}
                                onClick={() => {
                                  setRecordingPreview('');
                                  setRecordingIdx((prev) => (prev === idx ? null : idx));
                                }}
                              >
                                <Keyboard size={14} />
                                {recordingIdx === idx ? 'Cancel' : 'Record'}
                              </button>
                            </div>
                            <div className="row-wrap" style={{ gap: 6, alignItems: 'center' }}>
                              {SHORTCUT_MODIFIERS.map((mod) => {
                                const active = getShortcutMods(step.combo).has(mod);
                                return (
                                  <button
                                    key={mod}
                                    type="button"
                                    className={`trackpad-key-chip ${active ? 'active' : ''}`}
                                    style={{ height: 26, padding: '0 8px', fontSize: 11, textTransform: 'capitalize' }}
                                    aria-label={`${mod} modifier`}
                                    aria-pressed={active}
                                    onClick={() => {
                                      setRecordingIdx(null);
                                      updateStep(idx, { combo: toggleShortcutModifier(step.combo, mod) });
                                    }}
                                  >
                                    {mod}
                                  </button>
                                );
                              })}
                              {ARROW_KEYS.map((arrow) => {
                                const active = String(step.combo || '').toLowerCase().split('+').pop() === arrow.key;
                                return (
                                  <button
                                    key={arrow.key}
                                    type="button"
                                    className={`trackpad-key-chip ${active ? 'active' : ''}`}
                                    style={{ height: 26, minWidth: 28, padding: '0 8px', fontSize: 13 }}
                                    title={arrow.name}
                                    aria-label={arrow.name}
                                    aria-pressed={active}
                                    onClick={() => {
                                      setRecordingIdx(null);
                                      updateStep(idx, { combo: setShortcutMainKey(step.combo, arrow.key) });
                                    }}
                                  >
                                    {arrow.label}
                                  </button>
                                );
                              })}
                            </div>
                            <div className="row-wrap" style={{ gap: 6 }}>
                              {SHORTCUT_PRESETS.map((preset) => (
                                <button
                                  key={preset.combo}
                                  type="button"
                                  className={`trackpad-key-chip ${step.combo === preset.combo ? 'active' : ''}`}
                                  style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                                  aria-pressed={step.combo === preset.combo}
                                  onClick={() => {
                                    setRecordingIdx(null);
                                    updateStep(idx, { combo: preset.combo });
                                  }}
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                            <span className="muted" style={{ fontSize: 11 }}>
                              Click Record and press any key/combo (Esc cancels) — or tap modifiers + arrows above for Win+Arrow snaps.
                            </span>
                          </div>
                        )}

                        {step.type === 'desktop' && (() => {
                          const selected = Math.max(1, Number(step.value) || 1);
                          const count = Math.max(1, desktopCount, selected);
                          return (
                            <div className="row-between" style={{ gap: 10 }}>
                              <div className="row-wrap" style={{ gap: 6 }}>
                                {Array.from({ length: count }, (_, i) => i + 1).map((num) => (
                                  <button
                                    key={num}
                                    type="button"
                                    className={`desktop-pill ${selected === num ? 'active' : ''}`}
                                    onClick={() => updateStep(idx, { value: num })}
                                    aria-label={`Desktop ${num}`}
                                    aria-pressed={selected === num}
                                  >
                                    {num}
                                  </button>
                                ))}
                              </div>
                              <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                                Space {selected}
                              </span>
                            </div>
                          );
                        })()}

                        {step.type === 'power' && (
                          <select
                            className="input-field"
                            aria-label="Power or screen action"
                            value={step.command || 'lock'}
                            onChange={(e) => updateStep(idx, { command: e.target.value })}
                          >
                            <option value="lock">Lock Laptop</option>
                            <option value="displayoff">Turn Off Screen Only</option>
                            <option value="sleep">Sleep</option>
                            <option value="hibernate">Hibernate</option>
                            <option value="restart">Restart</option>
                            <option value="shutdown">Shutdown</option>
                          </select>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            {/* Add Action Button / Picker */}
            <div style={{ marginTop: 12 }}>
              {!showPicker ? (
                <button
                  type="button"
                  className="pill-btn"
                  style={{ width: '100%' }}
                  onClick={() => setShowPicker(true)}
                >
                  <Plus size={16} />
                  Add Action
                </button>
              ) : (
                <div className="action-picker-grid">
                  {ACTION_PALETTE.map((item) => (
                    <button
                      key={item.type}
                      type="button"
                      className="action-picker-tile"
                      onClick={() => {
                        setSteps((prev) => [...prev, defaultAction(item.type, apps)]);
                        setShowPicker(false);
                      }}
                    >
                      <span className="shortcut-step-badge" style={{ background: item.color }}>
                        {stepIcon(item.type)}
                      </span>
                      <div style={{ textAlign: 'left', minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700 }}>{item.label}</div>
                        <div className="muted" style={{ fontSize: 11 }}>{item.hint}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {confirmDelete && editingScene && (
            <div
              className="list-row"
              role="group"
              aria-label="Confirm scene deletion"
              style={{ gap: 10, flexWrap: 'wrap', borderColor: 'var(--danger-border)', background: 'var(--danger-bg)' }}
            >
              <span style={{ flex: '1 1 150px', fontSize: 13, lineHeight: 1.4 }}>
                Delete “{editingScene.name}”? This can&apos;t be undone.
              </span>
              <button
                type="button"
                className="pill-btn pill-sm"
                onClick={() => setConfirmDelete(false)}
                disabled={saving}
              >
                Keep Scene
              </button>
              <button
                type="button"
                className="pill-btn danger pill-sm"
                onClick={handleDelete}
                disabled={saving}
              >
                {saving ? 'Deleting…' : 'Confirm Delete'}
              </button>
            </div>
          )}

          <div className="row" style={{ marginTop: 4 }}>
            {editingScene && !confirmDelete && (
              <button
                type="button"
                className="pill-btn danger"
                onClick={() => setConfirmDelete(true)}
                disabled={saving}
              >
                <Trash2 size={15} aria-hidden="true" />
                Delete
              </button>
            )}
            <button type="button" className="pill-btn" style={{ flex: 1 }} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="pill-btn primary" style={{ flex: 1 }} disabled={saving}>
              {saving ? 'Saving...' : editingScene ? 'Save Scene' : 'Create Scene'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
