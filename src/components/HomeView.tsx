import {
  Check,
  Clock,
  Film,
  Gamepad2,
  Globe,
  Grid2x2,
  Laptop,
  LayoutGrid,
  Lock,
  MonitorOff,
  Moon,
  MousePointer2,
  Music,
  Pencil,
  Plus,
  Power,
  Smartphone,
  Sparkles,
  Sun,
  Tablet,
  VolumeX,
} from 'lucide-react';
import type {
  UnifiedState,
  CompanionDevice,
  PowerAction,
  SceneItem,
} from '../types';
import { getMutedSceneColor, isLowBattery, triggerHapticTick } from '../utils/color';
import { DeviceTile } from './DeviceTile';
import { NowPlayingCard } from './NowPlayingCard';

function SceneIcon({ name }: { name: string }) {
  const props = { size: 17, strokeWidth: 1.85 };
  if (name === 'film') return <Film {...props} />;
  if (name === 'volume-x') return <VolumeX {...props} />;
  if (name === 'lock') return <Lock {...props} />;
  if (name === 'moon') return <Moon {...props} />;
  if (name === 'clock') return <Clock {...props} />;
  if (name === 'gamepad') return <Gamepad2 {...props} />;
  if (name === 'power') return <Power {...props} />;
  if (name === 'globe') return <Globe {...props} />;
  if (name === 'music') return <Music {...props} />;
  if (name === 'monitor-off') return <MonitorOff {...props} />;
  return <Sparkles {...props} />;
}

export function HomeView({
  state,
  isHost,
  wsConnected,
  isOffline,
  runningSceneId,
  activeSceneId,
  editingScenesMode,
  pendingShutdownScene,
  onToggleEditScenes,
  onAddScene,
  onEditScene,
  onRunScene,
  onGoDevices,
  onOpenLaptop,
  onOpenCompanion,
  onOpenPair,
  onRequestPower,
  onOpenPowerSheet,
  onOpenDisplaySheet,
  onOpenSpacesSheet,
  onOpenScreenSleepSheet,
  onRefresh,
  showToast,
}: {
  state: UnifiedState;
  isHost: boolean;
  wsConnected: boolean;
  isOffline: boolean;
  runningSceneId: string | null;
  activeSceneId: string | null;
  editingScenesMode: boolean;
  pendingShutdownScene: string | undefined;
  onToggleEditScenes: () => void;
  onAddScene: () => void;
  onEditScene: (scene: SceneItem) => void;
  onRunScene: (scene: SceneItem) => void;
  onGoDevices: () => void;
  onOpenLaptop: (tab: 'controls' | 'music' | 'apps' | 'system', openTrackpad?: boolean) => void;
  onOpenCompanion: (companion: CompanionDevice) => void;
  onOpenPair: () => void;
  onRequestPower: (action: Exclude<PowerAction, 'abort'>) => void;
  onOpenPowerSheet: () => void;
  onOpenDisplaySheet: () => void;
  onOpenSpacesSheet: () => void;
  onOpenScreenSleepSheet: () => void;
  onRefresh: () => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const { config, telemetry, media, presence } = state;
  const battery = telemetry.battery;
  const batteryLow = isLowBattery(battery.percent, battery.charging);
  const desktopCount = Math.max(1, telemetry.desktops?.count || 1);
  const desktopCurrent = telemetry.desktops?.current || 1;
  const favCount = Array.isArray(config.favoriteAppIds) ? config.favoriteAppIds.length : 0;

  const companion: CompanionDevice | null = config.companionDevices[0] || null;
  const companionLive = companion ? presence.find((p) => p.type === companion.type) : undefined;
  const CompanionIcon = companion?.type === 'ipad' ? Tablet : Smartphone;

  return (
    <div className={`view-fade ${isOffline ? 'controls-offline' : ''}`} aria-disabled={isOffline || undefined}>
      {/* 2. Scenes */}
      <section className="home-section" aria-labelledby="section-scenes">
        <div className="section-header">
          <h2 id="section-scenes" className="section-title">Scenes</h2>
          <div className="section-actions">
            <button
              type="button"
              className={`section-text-btn ${editingScenesMode ? 'is-active' : ''}`}
              onClick={onToggleEditScenes}
              aria-pressed={editingScenesMode}
            >
              {editingScenesMode ? 'Done' : 'Edit'}
            </button>
            <button
              type="button"
              className="section-plus-btn"
              onClick={onAddScene}
              aria-label="Add new scene"
              title="Add Scene"
            >
              <Plus size={18} strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="scene-grid">
          {config.scenes.map((scene) => {
            const isRunning = runningSceneId === scene.id;
            const isActive =
              !editingScenesMode && (activeSceneId === scene.id || pendingShutdownScene === scene.id);
            const accent = getMutedSceneColor(scene);
            return (
              <button
                key={scene.id}
                type="button"
                className={`scene-capsule ${isActive ? 'is-active' : ''} ${isRunning ? 'is-running' : ''} ${editingScenesMode ? 'is-editing' : ''}`}
                aria-pressed={editingScenesMode ? undefined : isActive}
                onClick={() => {
                  if (editingScenesMode) {
                    onEditScene(scene);
                  } else {
                    onRunScene(scene);
                  }
                }}
              >
                <span className="scene-disc" style={{ background: accent }}>
                  <SceneIcon name={scene.icon} />
                </span>
                <span className="scene-capsule-name">{scene.name}</span>
                {editingScenesMode ? (
                  <Pencil size={14} strokeWidth={1.85} className="scene-trailing-icon" aria-hidden="true" />
                ) : isActive ? (
                  <Check size={15} strokeWidth={2.2} className="scene-trailing-icon" aria-hidden="true" />
                ) : null}
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. Devices */}
      <section className="home-section" aria-labelledby="section-devices">
        <div className="section-header">
          <h2 id="section-devices" className="section-title">Devices</h2>
          <button type="button" className="section-text-btn" onClick={onGoDevices}>
            Manage
          </button>
        </div>

        <div className="home-tile-grid">
          <DeviceTile
            active={wsConnected}
            offline={!wsConnected}
            warning={wsConnected && batteryLow}
            title={config.laptopDevice.name}
            subtitle={
              !wsConnected
                ? 'Reconnecting…'
                : battery.hasBattery && battery.percent !== null
                  ? battery.charging
                    ? `${battery.percent}% · Charging`
                    : batteryLow
                      ? `Low · ${battery.percent}%`
                      : `Online · ${battery.percent}%`
                  : 'Online · AC Power'
            }
            icon={<Laptop size={20} strokeWidth={1.8} />}
            iconColor="#4a78b5"
            statusDot={!wsConnected ? 'offline' : batteryLow ? 'warn' : 'online'}
            onClick={() => onOpenLaptop('controls')}
          />

          {companion ? (
            <DeviceTile
              active={Boolean(companionLive)}
              title={companion.name}
              subtitle={
                companionLive
                  ? companionLive.battery?.percent !== null && companionLive.battery?.percent !== undefined
                    ? `Battery ${companionLive.battery.percent}%`
                    : 'Connected'
                  : companion.statusLabel
              }
              icon={<CompanionIcon size={20} strokeWidth={1.8} />}
              iconColor="#3a88a8"
              statusDot={companionLive ? 'online' : 'none'}
              statusText={companionLive ? 'Live' : 'Ready'}
              onClick={() => onOpenCompanion(companion)}
            />
          ) : (
            <DeviceTile
              title="Pair Device"
              subtitle="Connect phone or tablet"
              icon={<Smartphone size={20} strokeWidth={1.8} />}
              onClick={isHost ? onOpenPair : onGoDevices}
            />
          )}
        </div>

        {/* Quick Action Row: Trackpad, Apps, Sleep, Power */}
        <div className="quick-action-row" role="group" aria-label="Quick laptop actions">
          <button
            type="button"
            className="quick-action-item"
            onClick={() => {
              triggerHapticTick();
              onOpenLaptop('controls', true);
            }}
          >
            <span className="quick-action-circle">
              <MousePointer2 size={20} strokeWidth={1.75} />
            </span>
            <span className="quick-action-label">Trackpad</span>
          </button>

          <button
            type="button"
            className="quick-action-item"
            onClick={() => {
              triggerHapticTick();
              onOpenLaptop('apps', false);
            }}
          >
            <span className="quick-action-circle">
              <Grid2x2 size={20} strokeWidth={1.75} />
            </span>
            <span className="quick-action-label">Apps</span>
          </button>

          <button
            type="button"
            className="quick-action-item"
            onClick={() => {
              triggerHapticTick();
              onRequestPower('sleep');
            }}
          >
            <span className="quick-action-circle">
              <Moon size={20} strokeWidth={1.75} />
            </span>
            <span className="quick-action-label">Sleep</span>
          </button>

          <button
            type="button"
            className="quick-action-item"
            onClick={() => {
              triggerHapticTick();
              onOpenPowerSheet();
            }}
          >
            <span className="quick-action-circle">
              <Power size={20} strokeWidth={1.75} />
            </span>
            <span className="quick-action-label">Power</span>
          </button>
        </div>
      </section>

      {/* 4. Now Playing */}
      <section className="home-section" aria-labelledby="section-media">
        <div className="section-header">
          <h2 id="section-media" className="section-title">Now Playing</h2>
        </div>

        <NowPlayingCard
          media={media}
          telemetry={telemetry}
          onOpenControls={() => onOpenLaptop('controls')}
          onRefresh={onRefresh}
          showToast={showToast}
        />
      </section>

      {/* 5. Controls (2x2 accessory tiles) */}
      <section className="home-section" aria-labelledby="section-controls">
        <div className="section-header">
          <h2 id="section-controls" className="section-title">Controls</h2>
        </div>

        <div className="home-tile-grid">
          <DeviceTile
            compact
            active={telemetry.brightness.supported && telemetry.brightness.level > 0}
            title="Display"
            subtitle={
              telemetry.brightness.supported
                ? `Brightness ${telemetry.brightness.level}%`
                : 'Brightness unavailable'
            }
            icon={<Sun size={19} strokeWidth={1.8} />}
            iconColor="#c99438"
            levelPct={telemetry.brightness.supported ? telemetry.brightness.level : undefined}
            onClick={onOpenDisplaySheet}
          />

          <DeviceTile
            compact
            title="App Deck"
            subtitle={favCount > 0 ? `${favCount} favorite${favCount === 1 ? '' : 's'}` : 'Launch apps'}
            icon={<Grid2x2 size={19} strokeWidth={1.8} />}
            iconColor="#4a78b5"
            onClick={() => onOpenLaptop('apps')}
          />

          <DeviceTile
            compact
            title="Spaces"
            subtitle={`Space ${desktopCurrent} of ${desktopCount}`}
            icon={<LayoutGrid size={19} strokeWidth={1.8} />}
            iconColor="#3a88a8"
            onClick={onOpenSpacesSheet}
          />

          <DeviceTile
            compact
            title="Screen & Sleep"
            subtitle={
              telemetry.brightness.supported
                ? `Screen ${telemetry.brightness.level}%`
                : 'Screen off & sleep'
            }
            icon={<MonitorOff size={19} strokeWidth={1.8} />}
            iconColor="#5e64b8"
            onClick={onOpenScreenSleepSheet}
          />
        </div>
      </section>
    </div>
  );
}
