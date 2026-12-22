import type { ReactNode } from 'react';

interface DeviceTileProps {
  title: string;
  subtitle: string;
  icon: ReactNode;
  iconColor?: string;
  active?: boolean;
  offline?: boolean;
  warning?: boolean;
  statusDot?: 'online' | 'offline' | 'warn' | 'none';
  statusText?: string;
  levelPct?: number;
  compact?: boolean;
  onClick?: () => void;
}

export function DeviceTile({
  title,
  subtitle,
  icon,
  iconColor = '#4a78b5',
  active = false,
  offline = false,
  warning = false,
  statusDot = 'none',
  statusText,
  levelPct,
  compact = false,
  onClick,
}: DeviceTileProps) {
  const classes = [
    'home-tile',
    active ? 'is-active' : '',
    offline ? 'is-offline' : '',
    warning ? 'is-warning' : '',
    compact ? 'is-compact' : '',
    !onClick ? 'is-static' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const content = (
    <>
      <div className="home-tile-top">
        <div
          className="home-tile-icon"
          style={active && !offline ? { background: iconColor, color: '#ffffff' } : undefined}
        >
          {icon}
        </div>
        {(statusDot !== 'none' || statusText) && (
          <span className="home-tile-status">
            {statusDot !== 'none' && <span className={`state-dot state-${statusDot}`} aria-hidden="true" />}
            {statusText && <span>{statusText}</span>}
          </span>
        )}
      </div>

      <div className="home-tile-bottom">
        <div className="home-tile-title">{title}</div>
        <div className="home-tile-subtitle">{subtitle}</div>
        {typeof levelPct === 'number' && (
          <div className="mini-level-track" aria-hidden="true">
            <div
              className="mini-level-fill"
              style={{ width: `${Math.max(0, Math.min(100, Math.round(levelPct)))}%` }}
            />
          </div>
        )}
      </div>
    </>
  );

  if (!onClick) {
    return <div className={classes}>{content}</div>;
  }

  return (
    <button type="button" className={classes} onClick={onClick}>
      {content}
    </button>
  );
}
