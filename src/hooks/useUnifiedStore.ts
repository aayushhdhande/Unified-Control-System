import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  detectDeviceInfo,
  getLocalDeviceId,
  getLocalDeviceName,
  getStoredToken,
  setStoredToken,
} from '../api';
import type { HandoffEvent, SessionInfo, UnifiedState } from '../types';

export interface ToastMessage {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}

function playChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [880, 1174.66, 1567.98];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.11;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.22, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.48);
    });
  } catch {
    // Ignore autoplay errors before user gesture
  }
}

export function useUnifiedStore() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [state, setState] = useState<UnifiedState | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [serverReachable, setServerReachable] = useState<boolean>(true);
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [handoff, setHandoff] = useState<HandoffEvent | null>(null);
  const [pingFlash, setPingFlash] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<number | null>(null);
  const offlineRetryTimer = useRef<number | null>(null);
  const toastSeq = useRef(0);
  const localDeviceId = useRef(getLocalDeviceId());
  const localDeviceMeta = useRef(detectDeviceInfo());

  const showToast = useCallback((text: string, kind: 'info' | 'success' | 'error' = 'info') => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const checkSession = useCallback(async () => {
    try {
      const info = await api.getSession();
      setSession(info);
      setServerReachable(true);
      if (info.authenticated) {
        const res = await api.getState();
        setState(res.state);
      }
      return info;
    } catch {
      setServerReachable(false);
      setWsConnected(false);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  // Track browser online / offline events cleanly
  useEffect(() => {
    const onOnline = () => {
      setBrowserOnline(true);
      checkSession();
    };
    const onOffline = () => {
      setBrowserOnline(false);
      setServerReachable(false);
      setWsConnected(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [checkSession]);

  // Auto-pair if launched via QR link (?pair=...)
  useEffect(() => {
    let active = true;
    (async () => {
      const url = new URL(window.location.href);
      const pairToken = url.searchParams.get('pair');
      if (pairToken) {
        try {
          const result = await api.pair({
            pairToken,
            deviceName: getLocalDeviceName(),
            deviceType: localDeviceMeta.current.type,
            deviceId: localDeviceId.current,
          });
          setStoredToken(result.token);
          url.searchParams.delete('pair');
          window.history.replaceState({}, '', url.pathname + url.search + url.hash);
          showToast('Paired with laptop successfully', 'success');
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Pairing link expired', 'error');
        }
      }
      if (active) await checkSession();
    })();
    return () => {
      active = false;
    };
  }, [checkSession, showToast]);

  // Auto-retry reaching server when offline / unreachable (never queues commands)
  useEffect(() => {
    if (serverReachable && browserOnline) {
      if (offlineRetryTimer.current) {
        window.clearInterval(offlineRetryTimer.current);
        offlineRetryTimer.current = null;
      }
      return;
    }
    if (offlineRetryTimer.current) return;
    offlineRetryTimer.current = window.setInterval(() => {
      if (navigator.onLine !== false) {
        checkSession();
      }
    }, 4000);
    return () => {
      if (offlineRetryTimer.current) {
        window.clearInterval(offlineRetryTimer.current);
        offlineRetryTimer.current = null;
      }
    };
  }, [serverReachable, browserOnline, checkSession]);

  // Refresh state when returning to foreground (crucial for iOS standalone apps)
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        checkSession();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [checkSession]);

  const refreshState = useCallback(async () => {
    try {
      const res = await api.getState();
      setState(res.state);
      setServerReachable(true);
    } catch (err) {
      const e = err as Error & { status?: number };
      if (e.status === 401) {
        setStoredToken('');
        setSession((prev) => (prev ? { ...prev, authenticated: false } : null));
      } else {
        setServerReachable(false);
        setWsConnected(false);
      }
    }
  }, []);

  // WebSocket live state sync
  useEffect(() => {
    if (!session?.authenticated) return;

    let cancelled = false;
    const connect = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getStoredToken();
      const params = new URLSearchParams({
        token,
        deviceId: localDeviceId.current,
        name: getLocalDeviceName(),
        type: localDeviceMeta.current.type,
      });
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws?${params.toString()}`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        setServerReachable(true);
        const nav = navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean }> };
        if (nav.getBattery) {
          nav
            .getBattery()
            .then((b) => {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'presence',
                    name: getLocalDeviceName(),
                    deviceType: localDeviceMeta.current.type,
                    battery: { percent: Math.round(b.level * 100), charging: b.charging },
                  })
                );
              }
            })
            .catch(() => {});
        }
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data));
          if (msg.type === 'state' && msg.payload) {
            setState(msg.payload);
            setServerReachable(true);
          } else if (msg.type === 'media' && msg.payload) {
            setState((prev) => (prev ? { ...prev, media: msg.payload } : prev));
          } else if (msg.type === 'revoked') {
            setStoredToken('');
            setSession((prev) => (prev ? { ...prev, authenticated: false } : null));
            showToast('This device was unpaired from the laptop.', 'error');
          } else if (msg.type === 'handoff' && msg.payload) {
            const ev: HandoffEvent = msg.payload;
            const matches =
              ev.targetType === 'all' ||
              ev.targetType === localDeviceMeta.current.type ||
              ev.targetId === localDeviceId.current;
            if (!matches) return;
            if (ev.kind === 'ping') {
              playChime();
              setPingFlash(true);
              window.setTimeout(() => setPingFlash(false), 2400);
            }
            setHandoff(ev);
          }
        } catch {
          // Ignore malformed payloads
        }
      };

      ws.onerror = () => {
        setWsConnected(false);
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!cancelled) {
          refreshState();
          reconnectTimer.current = window.setTimeout(connect, 2200);
        }
      };
    };

    connect();
    return () => {
      cancelled = true;
      if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
    };
  }, [session?.authenticated, showToast, refreshState]);

  const dismissHandoff = useCallback(() => setHandoff(null), []);

  const reportPresenceName = useCallback((newName: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'presence',
          name: newName,
          deviceType: localDeviceMeta.current.type,
        })
      );
    }
  }, []);

  // Strictly drop live input commands when disconnected — never queue/replay
  const sendMouse = useCallback(
    (payload: { action: 'move' | 'click' | 'down' | 'up' | 'scroll'; dx?: number; dy?: number; button?: 'left' | 'right' | 'middle' }) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'mouse', ...payload }));
      }
    },
    []
  );

  const sendKeyboard = useCallback(
    (payload: { action: 'text'; text: string } | { action: 'key'; key: string }) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'keyboard', ...payload }));
      }
    },
    []
  );

  const isOffline = !browserOnline || !serverReachable;

  return {
    session,
    state,
    wsConnected,
    serverReachable,
    browserOnline,
    isOffline,
    loading,
    toasts,
    handoff,
    pingFlash,
    localDeviceId: localDeviceId.current,
    localDeviceType: localDeviceMeta.current.type,
    showToast,
    checkSession,
    refreshState,
    dismissHandoff,
    reportPresenceName,
    sendMouse,
    sendKeyboard,
  };
}
