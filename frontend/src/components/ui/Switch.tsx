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

export function Switch({ checked, onChange, label, hint, disabled, compact = false }: SwitchProps) {
  const id = useId();
  if (compact) {
    return (
      <div className="flex w-[58px] shrink-0 flex-col items-center gap-1">
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={label}
          disabled={disabled}
          onClick={() => onChange(!checked)}
          className={`relative h-7 w-11 shrink-0 rounded-full transition-colors ${
            checked ? 'bg-[color:var(--primary)]' : 'bg-surface-2 ring-1 ring-inset ring-[color:var(--border)]'
          } disabled:opacity-50`}
        >
          <span
            className={`absolute start-[3px] top-[3px] rounded-full bg-white shadow transition-transform duration-200 ease-out ${
              checked ? 'translate-x-[16px] rtl:-translate-x-[16px]' : 'translate-x-0'
            }`}
            style={{ height: 22, width: 22 }}
          />
        </button>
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
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${
          checked ? 'bg-[color:var(--primary)]' : 'bg-surface-2'
        } disabled:opacity-50`}
      >
        <span
          className={`absolute start-[3px] top-[3px] rounded-full bg-white shadow transition-transform duration-200 ease-out ${
            checked ? 'translate-x-[19px] rtl:-translate-x-[19px]' : 'translate-x-0'
          }`}
          style={{ height: 16, width: 16 }}
        />
      </button>
    </div>
  );
}
