import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  detectDeviceInfo,
  getLocalDeviceId,
  getLocalDeviceName,
  getStoredToken,
  getWsBase,
  probeEndpoint,
  setApiBase,
  setStoredToken,
} from '../api';
import {
  SLOW_RELAY_THRESHOLD_MS,
  inferOriginEndpoint,
  isLocalhostOrigin,
  loadKnownEndpoints,
  loadManualEndpoint,
  mergeEndpoints,
  probeAllEndpoints,
  saveKnownEndpoints,
  saveManualEndpoint,
} from '../services/connectionManager';
import type { ConnectionEndpoint, HandoffEvent, SessionInfo, UnifiedState } from '../types';

export interface ToastMessage {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}

export type ConnectionMode = 'direct' | 'relay' | 'fallback' | 'reconnecting' | 'offline';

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

  // Local-first multi-transport fallback state
  const [endpoints, setEndpoints] = useState<ConnectionEndpoint[]>(() => loadKnownEndpoints());
  const [activeEndpoint, setActiveEndpoint] = useState<ConnectionEndpoint>(() => inferOriginEndpoint());
  const [blockedLocalEndpoints, setBlockedLocalEndpoints] = useState<ConnectionEndpoint[]>([]);
  const [manualEndpoint, setManualEndpoint] = useState<string>(() => loadManualEndpoint());
  const [probing, setProbing] = useState(false);
  const [endpointVersion, setEndpointVersion] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<number | null>(null);
  const offlineRetryTimer = useRef<number | null>(null);
  const backoffMsRef = useRef(1000);
  const toastSeq = useRef(0);
  const localDeviceId = useRef(getLocalDeviceId());
  const localDeviceMeta = useRef(detectDeviceInfo());
  const endpointsRef = useRef(endpoints);
  endpointsRef.current = endpoints;
  const activeEndpointRef = useRef(activeEndpoint);
  activeEndpointRef.current = activeEndpoint;
  const manualEndpointRef = useRef(manualEndpoint);
  manualEndpointRef.current = manualEndpoint;
  const probingRef = useRef(false);

  const showToast = useCallback((text: string, kind: 'info' | 'success' | 'error' = 'info') => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const syncEndpointsFromState = useCallback((nextState: UnifiedState) => {
    const serverEps = Array.isArray(nextState?.config?.endpoints) ? nextState.config.endpoints : [];
    const originEp = inferOriginEndpoint();
    const merged = mergeEndpoints([originEp], [...endpointsRef.current, ...serverEps]);
    setEndpoints(merged);
    saveKnownEndpoints(merged);
  }, []);

  const switchToEndpoint = useCallback(
    (ep: ConnectionEndpoint, notify = false, markReachable = true) => {
      const prevUrl = activeEndpointRef.current.url;
      setApiBase(ep.url);
      setActiveEndpoint(ep);
      if (markReachable) {
        setServerReachable(true);
        backoffMsRef.current = 1000;
      }
      if (prevUrl !== ep.url) {
        setEndpointVersion((v) => v + 1);
        if (notify) {
          showToast(`Switched to ${ep.label} (${ep.host})`, 'info');
        }
      }
    },
    [showToast]
  );

  const probeAndSwitch = useCallback(
    async (notifySwitch = false, includeRelay = true): Promise<ConnectionEndpoint | null> => {
      if (probingRef.current) return null;
      probingRef.current = true;
      setProbing(true);
      try {
        const list = endpointsRef.current;
        const candidates = includeRelay ? list : list.filter((e) => e.transport !== 'relay');
        const { results, best, blockedLocalUrls } = await probeAllEndpoints(
          candidates.length > 0 ? candidates : list,
          1300
        );
        setBlockedLocalEndpoints(blockedLocalUrls);
        if (includeRelay) {
          setEndpoints(results);
        } else {
          setEndpoints((prev) => mergeEndpoints(prev, results));
        }

        if (best) {
          const current = activeEndpointRef.current;
          const pinned = manualEndpointRef.current;
          const onLocalhost = isLocalhostOrigin();
          if (!pinned) {
            if (onLocalhost) {
              // Never auto-switch a host localhost tab to a LAN IP (that drops host auto-trust).
              const localOrigin = results.find((e) => e.url === window.location.origin && e.reachable);
              if (localOrigin) {
                switchToEndpoint(localOrigin, false, false);
              }
            } else {
              const switchingFromRelay = current.transport === 'relay' && best.transport !== 'relay';
              const switchingToReachable = best.url !== current.url && (!serverReachable || switchingFromRelay);
              if (switchingToReachable || best.url === current.url) {
                switchToEndpoint(best, notifySwitch && switchingToReachable, false);
              }
            }
          }
        }
        return best;
      } finally {
        probingRef.current = false;
        setProbing(false);
      }
    },
    [serverReachable, switchToEndpoint]
  );

  const selectEndpoint = useCallback(
    async (url: string) => {
      const clean = url.trim().replace(/\/+$/, '');
      setManualEndpoint(clean);
      saveManualEndpoint(clean);
      if (!clean) {
        const best = await probeAndSwitch(true, true);
        if (!best) showToast('Auto mode enabled — scanning endpoints', 'info');
        return;
      }
      const match =
        endpointsRef.current.find((e) => e.url === clean) || inferOriginEndpoint(clean);
      const probe = await probeEndpoint(clean, 1800);
      if (!probe.ok) {
        showToast(`Could not reach ${match.label} (${match.host})`, 'error');
        return;
      }
      switchToEndpoint({ ...match, reachable: true, latencyMs: probe.latencyMs }, true);
    },
    [probeAndSwitch, showToast, switchToEndpoint]
  );

  const checkSession = useCallback(async () => {
    try {
      const info = await api.getSession();
      setSession(info);
      setServerReachable(true);
      backoffMsRef.current = 1000;
      if (info.authenticated) {
        const res = await api.getState();
        setState(res.state);
        syncEndpointsFromState(res.state);
      }
      return info;
    } catch {
      setServerReachable(false);
      setWsConnected(false);
      return null;
    } finally {
      setLoading(false);
    }
  }, [syncEndpointsFromState]);

  const refreshState = useCallback(async () => {
    try {
      const res = await api.getState();
      setState(res.state);
      syncEndpointsFromState(res.state);
      setServerReachable(true);
      backoffMsRef.current = 1000;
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
  }, [syncEndpointsFromState]);

  // Honor saved manual endpoint on initial boot (if reachable)
  useEffect(() => {
    const pinned = loadManualEndpoint();
    if (pinned) {
      const ep = inferOriginEndpoint(pinned);
      setApiBase(pinned);
      setActiveEndpoint(ep);
    }
  }, []);

  // Track browser online / offline events cleanly
  useEffect(() => {
    const onOnline = () => {
      setBrowserOnline(true);
      backoffMsRef.current = 1000;
      probeAndSwitch(true, true).then(() => checkSession());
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
  }, [checkSession, probeAndSwitch]);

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

  // Exponential-backoff local-first failover retry when unreachable (never queues commands)
  useEffect(() => {
    if (serverReachable && browserOnline) {
      if (offlineRetryTimer.current) {
        window.clearTimeout(offlineRetryTimer.current);
        offlineRetryTimer.current = null;
      }
      backoffMsRef.current = 1000;
      return;
    }

    let cancelled = false;
    const tick = async () => {
      if (cancelled) return;
      if (navigator.onLine !== false) {
        const best = await probeAndSwitch(true, true);
        if (best) {
          const info = await checkSession();
          if (info) return;
        }
      }
      if (cancelled) return;
      const delay = backoffMsRef.current;
      backoffMsRef.current = Math.min(10000, Math.round(backoffMsRef.current * 1.8));
      offlineRetryTimer.current = window.setTimeout(tick, delay);
    };

    offlineRetryTimer.current = window.setTimeout(tick, backoffMsRef.current);
    return () => {
      cancelled = true;
      if (offlineRetryTimer.current) {
        window.clearTimeout(offlineRetryTimer.current);
        offlineRetryTimer.current = null;
      }
    };
  }, [serverReachable, browserOnline, checkSession, probeAndSwitch]);

  // Slow-relay detector: if connected over a remote relay and latency spikes, probe local Wi-Fi / Bluetooth tether
  useEffect(() => {
    if (!session?.authenticated || !serverReachable) return;
    if (activeEndpoint.transport !== 'relay' || manualEndpoint) return;

    const id = window.setInterval(async () => {
      const check = await probeEndpoint(activeEndpointRef.current.url, 2200);
      setActiveEndpoint((prev) => (prev.url === activeEndpointRef.current.url ? { ...prev, latencyMs: check.latencyMs } : prev));
      if (!check.ok || check.latencyMs > SLOW_RELAY_THRESHOLD_MS) {
        const localWinner = await probeAndSwitch(true, false);
        if (localWinner && localWinner.transport !== 'relay') {
          await checkSession();
        }
      }
    }, 12000);
    return () => window.clearInterval(id);
  }, [session?.authenticated, serverReachable, activeEndpoint.transport, manualEndpoint, probeAndSwitch, checkSession]);

  // Refresh state & prefer local transport when returning to foreground (crucial on iOS standalone)
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        if (!manualEndpointRef.current && activeEndpointRef.current.transport === 'relay') {
          probeAndSwitch(true, false).then(() => checkSession());
        } else {
          checkSession();
        }
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [checkSession, probeAndSwitch]);

  // WebSocket live state sync bound to active winning endpoint
  useEffect(() => {
    if (!session?.authenticated) return;

    let cancelled = false;
    const connect = () => {
      if (cancelled) return;
      const wsBase = getWsBase();
      const token = getStoredToken();
      const params = new URLSearchParams({
        token,
        deviceId: localDeviceId.current,
        name: getLocalDeviceName(),
        type: localDeviceMeta.current.type,
      });
      const ws = new WebSocket(`${wsBase}/ws?${params.toString()}`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        setServerReachable(true);
        backoffMsRef.current = 1000;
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
            syncEndpointsFromState(msg.payload);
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
          reconnectTimer.current = window.setTimeout(connect, 2400);
        }
      };
    };

    connect();
    return () => {
      cancelled = true;
      if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
    };
  }, [session?.authenticated, endpointVersion, showToast, refreshState, syncEndpointsFromState]);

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
  const originUrl = window.location.origin;
  const connectionMode: ConnectionMode = isOffline
    ? 'offline'
    : !wsConnected
      ? 'reconnecting'
      : activeEndpoint.transport === 'relay'
        ? 'relay'
        : activeEndpoint.url !== originUrl
          ? 'fallback'
          : 'direct';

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
    connection: {
      mode: connectionMode,
      activeEndpoint,
      endpoints,
      blockedLocalEndpoints,
      manualEndpoint,
      probing,
      probeAndSwitch,
      selectEndpoint,
    },
    showToast,
    checkSession,
    refreshState,
    dismissHandoff,
    reportPresenceName,
    sendMouse,
    sendKeyboard,
  };
}
