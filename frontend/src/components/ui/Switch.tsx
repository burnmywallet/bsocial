import { useId } from 'react';

interface SwitchProps {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
  /**
   * Compact puts the caption under the track and nothing beside it. A settings
   * table needs that: two switches and their names have to share a row with the
   * setting they belong to, and the row layout would squeeze all three.
   */
  compact?: boolean;
}

/**
 * A switch, drawn by the platform skin.
 *
 * The track and thumb carry no sizes of their own: `--switch-w`, `--switch-h` and
 * `--switch-thumb` come from the platform layer, so the same control is a Material
 * switch on Android and the 51x31 iOS switch on iOS without a second component.
 */
export function Switch({ checked, onChange, label, hint, disabled, compact = false }: SwitchProps) {
  const id = useId();

  const track = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="switch-track"
      data-compact={compact ? 'true' : undefined}
    >
      <span className="switch-thumb" />
    </button>
  );

  if (compact) {
    return (
      <div className="flex w-[58px] shrink-0 flex-col items-center gap-1">
        {track}
        <span className="text-[10px] leading-none text-muted">{label}</span>
      </div>
    );
  }

  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div>
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {hint ? <p className="mt-0.5 text-xs text-muted">{hint}</p> : null}
      </div>
      {track}
    </div>
  );
}
