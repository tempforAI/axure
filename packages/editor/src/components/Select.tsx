import clsx from 'clsx';
import type { ReactNode } from 'react';

export interface SelectOption<T extends string = string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

export interface SelectProps<T extends string> {
  value: T | '';
  options: Array<SelectOption<T> | { group: string; options: SelectOption<T>[] }>;
  onChange(value: T): void;
  className?: string;
  title?: string;
  disabled?: boolean;
  placeholder?: string;
  'aria-label'?: string;
}

export function Select<T extends string>({ value, options, onChange, className, title, disabled, placeholder, ...rest }: SelectProps<T>) {
  return (
    <select className={clsx('pe-select', className)} value={value} title={title} disabled={disabled} aria-label={rest['aria-label'] ?? title} onChange={(e) => onChange(e.target.value as T)} onKeyDown={(e) => e.stopPropagation()}>
      {placeholder !== undefined && (
        <option value="" disabled>
          {placeholder}
        </option>
      )}
      {options.map((o, i) =>
        'group' in o ? (
          <optgroup key={`g${i}`} label={o.group}>
            {o.options.map((x) => (
              <option key={x.value} value={x.value} disabled={x.disabled}>
                {x.label as string}
              </option>
            ))}
          </optgroup>
        ) : (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label as string}
          </option>
        ),
      )}
    </select>
  );
}

export function Checkbox({ checked, onChange, label, disabled, title }: { checked: boolean; onChange(v: boolean): void; label?: ReactNode; disabled?: boolean; title?: string }) {
  return (
    <label className={clsx('pe-check', disabled && 'pe-disabled')} title={title}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label !== undefined && <span>{label}</span>}
    </label>
  );
}

export function Field({ label, children, inline, className }: { label: ReactNode; children: ReactNode; inline?: boolean; className?: string }) {
  return (
    <div className={clsx('pe-field', inline && 'pe-field-inline', className)}>
      <span className="pe-field-label">{label}</span>
      <div className="pe-field-body">{children}</div>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: Array<{ value: T; label: ReactNode; title?: string }>; onChange(v: T): void }) {
  return (
    <div className="pe-seg" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} title={o.title} className={clsx('pe-seg-item', o.value === value && 'pe-active')} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
