import { useState, type CSSProperties, type ReactNode } from 'react';
import './range.css';

type Props = {
  label: string; value: number; min?: number; max: number; step?: number;
  /** What a screen reader says for a value. */
  text?: (v: number) => string;
  /** Called once, when I let go (pointer up, key up or leaving the field). */
  onCommit: (v: number) => void;
  /** Called while moving, null when done. */
  onDraft?: (v: number | null) => void;
  disabled?: boolean; className?: string;
  /** Extra marks drawn on the track, positioned with left and width in percent. */
  children?: ReactNode;
};

/** The one slider of the app. Shows the draft while moving and commits on release. */
export function Range({ label, value, min = 0, max, step = 1, text, onCommit, onDraft, disabled, className = '', children }: Props) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = Math.min(max, Math.max(min, draft ?? value));
  const part = max > min ? (shown - min) / (max - min) : 0;
  const move = (v: number) => { setDraft(v); onDraft?.(v); };
  const commit = () => { if (draft === null) return; setDraft(null); onDraft?.(null); if (draft !== value) onCommit(draft); };
  return (
    <span className={`range ${className}`} style={{ '--part': part } as CSSProperties}>
      <span className="range-track">{children}<span className="range-fill" /></span>
      <input
        type="range" aria-label={label} aria-valuetext={text?.(shown)} min={min} max={max} step={step} value={shown} disabled={disabled}
        onChange={(e) => move(Number(e.target.value))} onPointerUp={commit} onPointerCancel={commit} onKeyUp={commit} onBlur={commit}
      />
    </span>
  );
}
