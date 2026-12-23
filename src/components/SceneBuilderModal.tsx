import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Film,
  Gamepad2,
  Globe,
  Keyboard,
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

const SPECIAL_KEY_MAP: Record<string, string> = {
  Enter: 'enter',
  Backspace: 'backspace',
  Tab: 'tab',
  Escape: 'esc',
  ' ': 'space',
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

function eventToShortcutCombo(e: React.KeyboardEvent): string | null {
  const key = e.key;
  if (key === 'Control' || key === 'Alt' || key === 'Shift' || key === 'Meta') return null;

  let main = SPECIAL_KEY_MAP[key] || '';
  if (!main && /^F([1-9]|1[0-2])$/i.test(key)) main = key.toLowerCase();
  if (!main && /^[a-z0-9]$/i.test(key)) main = key.toLowerCase();
  if (!main) return null;

  const mods: string[] = [];
  if (e.ctrlKey) mods.push('ctrl');
  if (e.altKey) mods.push('alt');
  if (e.shiftKey) mods.push('shift');
  if (e.metaKey) mods.push('win');
  return [...mods.slice(0, 3), main].join('+');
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
  return { type, command: 'lock' };
}

export function SceneBuilderModal({
  open,
  editingScene,
  onClose,
  onSaved,
  showToast,
}: {
  open: boolean;
  editingScene: SceneItem | null;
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
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      setRecordingIdx(null);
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
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={editingScene ? 'Edit Scene' : 'New Scene'} onClick={onClose}>
      <div className="modal-sheet" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="modal-header">
          <div className="modal-title-wrap">
            <div className="tile-icon-badge" style={{ background: color }}>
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
          <button className="icon-circle-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form className="stack-md" onSubmit={handleSave}>
          <input
            className="input-field"
            style={{ fontSize: 16, fontWeight: 650 }}
            placeholder="Scene name (e.g., Study Mode)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            required
          />

          {/* Color & Icon Pickers */}
          <div className="stack-sm">
            <div className="row-wrap">
              {COLOR_OPTIONS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  onClick={() => setColor(c)}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    border: color === c ? '3px solid #ffffff' : '2px solid transparent',
                    background: c,
                    boxShadow: '0 4px 10px rgba(0,0,0,0.22)',
                  }}
                />
              ))}
            </div>
            <div className="row-wrap">
              {ICON_OPTIONS.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  title={label}
                  onClick={() => setIcon(id)}
                  className="icon-circle-btn"
                  style={{
                    width: 38,
                    height: 38,
                    background: icon === id ? 'var(--active-tile-bg)' : undefined,
                    color: icon === id ? 'var(--active-tile-ink)' : undefined,
                  }}
                >
                  <Icon size={16} />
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
                            className="icon-circle-btn"
                            style={{ width: 30, height: 30 }}
                            disabled={idx === 0}
                            onClick={() => moveStep(idx, -1)}
                            title="Move up"
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-circle-btn"
                            style={{ width: 30, height: 30 }}
                            disabled={idx === steps.length - 1}
                            onClick={() => moveStep(idx, 1)}
                            title="Move down"
                          >
                            <ArrowDown size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-circle-btn"
                            style={{ width: 30, height: 30, color: '#fca5a5' }}
                            onClick={() => removeStep(idx)}
                            title="Remove step"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      <div className="shortcut-card-body">
                        {step.type === 'launchApp' && (
                          <select
                            className="input-field"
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
                              value={step.url || ''}
                              onChange={(e) => updateStep(idx, { url: e.target.value })}
                              required
                            />
                            <div className="row-wrap" style={{ gap: 16, fontSize: 13 }}>
                              <label className="row" style={{ gap: 6, cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={Boolean(step.newWindow)}
                                  onChange={(e) => updateStep(idx, { newWindow: e.target.checked })}
                                />
                                New window
                              </label>
                              <label className="row" style={{ gap: 6, cursor: 'pointer' }}>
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
                                placeholder="e.g., ctrl+shift+s, alt+f4, f11"
                                value={recordingIdx === idx ? 'Press key combination…' : step.combo || ''}
                                readOnly={recordingIdx === idx}
                                onChange={(e) => updateStep(idx, { combo: e.target.value.toLowerCase() })}
                                onKeyDown={(e) => {
                                  if (recordingIdx !== idx) return;
                                  e.preventDefault();
                                  e.stopPropagation();
                                  if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
                                    setRecordingIdx(null);
                                    return;
                                  }
                                  const recorded = eventToShortcutCombo(e);
                                  if (recorded) {
                                    updateStep(idx, { combo: recorded });
                                    setRecordingIdx(null);
                                  }
                                }}
                                onBlur={() => {
                                  if (recordingIdx === idx) setRecordingIdx(null);
                                }}
                                autoComplete="off"
                                autoCapitalize="off"
                                spellCheck={false}
                                required
                              />
                              <button
                                type="button"
                                className={`pill-btn pill-sm ${recordingIdx === idx ? 'primary' : ''}`}
                                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                                onClick={(e) => {
                                  const next = recordingIdx === idx ? null : idx;
                                  setRecordingIdx(next);
                                  if (next !== null) {
                                    const input = e.currentTarget.previousElementSibling as HTMLInputElement | null;
                                    input?.focus();
                                  }
                                }}
                              >
                                <Keyboard size={14} />
                                {recordingIdx === idx ? 'Listening…' : 'Record'}
                              </button>
                            </div>
                            <div className="row-wrap" style={{ gap: 6 }}>
                              {SHORTCUT_PRESETS.map((preset) => (
                                <button
                                  key={preset.combo}
                                  type="button"
                                  className={`trackpad-key-chip ${step.combo === preset.combo ? 'active' : ''}`}
                                  style={{ height: 26, padding: '0 8px', fontSize: 11 }}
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
                              Modifiers: ctrl, alt, shift, win · Keys: A-Z, 0-9, F1-F12, Enter, Esc, Tab, Space, arrows, Del
                            </span>
                          </div>
                        )}

                        {step.type === 'power' && (
                          <select
                            className="input-field"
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

          <div className="row" style={{ marginTop: 4 }}>
            {editingScene && (
              <button
                type="button"
                className="pill-btn danger"
                onClick={handleDelete}
                disabled={saving}
              >
                <Trash2 size={15} />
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
