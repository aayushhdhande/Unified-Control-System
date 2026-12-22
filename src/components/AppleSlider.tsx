import { useRef, useState } from 'react';
import type { ReactNode } from 'react';

interface AppleSliderProps {
  label: string;
  value: number;
  icon: ReactNode;
  disabled?: boolean;
  suffix?: string;
  variant?: 'default' | 'large' | 'compact';
  hideMeta?: boolean;
  onChange: (nextValue: number) => void;
  onCommit: (nextValue: number) => void;
}

export function AppleSlider({
  label,
  value,
  icon,
  disabled = false,
  suffix = '%',
  variant = 'default',
  hideMeta = false,
  onChange,
  onCommit,
}: AppleSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const clamped = Math.max(0, Math.min(100, Math.round(value)));

  const computePct = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return clamped;
    return Math.max(0, Math.min(100, Math.round(((clientX - rect.left) / rect.width) * 100)));
  };

  return (
    <div className={`apple-slider-wrap variant-${variant} ${disabled ? 'disabled' : ''}`}>
      {!hideMeta && (
        <div className="apple-slider-meta">
          <span className="apple-slider-label">
            {icon}
            <span>{label}</span>
          </span>
          <span className="apple-slider-value">
            {clamped}
            {suffix}
          </span>
        </div>
      )}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        aria-valuetext={`${clamped}${suffix}`}
        className={`apple-slider ${disabled ? 'disabled' : ''} ${dragging ? 'dragging' : ''}`}
        onPointerDown={(e) => {
          if (disabled) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          onChange(computePct(e.clientX));
        }}
        onPointerMove={(e) => {
          if (!dragging || disabled) return;
          onChange(computePct(e.clientX));
        }}
        onPointerUp={(e) => {
          if (!dragging || disabled) return;
          setDragging(false);
          onCommit(computePct(e.clientX));
        }}
        onPointerCancel={() => setDragging(false)}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            const next = Math.min(100, clamped + 5);
            onChange(next);
            onCommit(next);
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            const next = Math.max(0, clamped - 5);
            onChange(next);
            onCommit(next);
          }
        }}
      >
        <div className="apple-slider-track">
          <div className="apple-slider-fill" style={{ width: `${clamped}%` }} />
          {variant !== 'large' && (
            <div
              className="apple-slider-thumb"
              style={{ left: `clamp(10px, ${clamped}%, calc(100% - 10px))` }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
