import { useEffect, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { Loader2 } from 'lucide-react';
import { initials } from '../lib/format';
import { useT } from '../i18n';

export function Spinner({ size = 18, label }: { size?: number; label?: string }) {
  return (
    <span className="pw-spinner" role="status" aria-label={label ?? 'Loading'}>
      <Loader2 size={size} className="pw-spin" />
      {label && <span>{label}</span>}
    </span>
  );
}

export function PageLoading({ label }: { label?: string }) {
  return (
    <div className="pw-page-loading">
      <Spinner size={22} label={label} />
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="pw-empty">
      {icon && <div className="pw-empty-icon">{icon}</div>}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Field({ label, hint, error, children, htmlFor }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className={clsx('pw-field', error && 'pw-field-error')}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {error ? <div className="pw-field-msg pw-error-text">{error}</div> : hint ? <div className="pw-field-msg">{hint}</div> : null}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange(v: boolean): void; label?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={clsx('pw-switch', checked && 'pw-on')}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'blue' | 'green' | 'red' | 'amber' | 'purple'; children: ReactNode }) {
  return <span className={clsx('pw-badge', `pw-badge-${tone}`)}>{children}</span>;
}

export function Progress({ value, max, label }: { value: number; max: number; label?: string }) {
  const unlimited = max < 0;
  const pct = unlimited ? 4 : max === 0 ? 100 : Math.min(100, (value / max) * 100);
  return (
    <div className="pw-progress" role="progressbar" aria-valuenow={value} aria-valuemax={unlimited ? undefined : max} aria-label={label}>
      <div className={clsx('pw-progress-bar', !unlimited && pct >= 90 && 'pw-danger', !unlimited && pct >= 70 && pct < 90 && 'pw-warn')} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Avatar({ name, url, size = 28 }: { name: string | null | undefined; url?: string | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  const hue = [...(name ?? '?')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  if (url && !broken && /^(https?:|data:image\/)/.test(url)) {
    return <img className="pw-avatar" src={url} alt="" width={size} height={size} style={{ width: size, height: size }} onError={() => setBroken(true)} referrerPolicy="no-referrer" />;
  }
  return (
    <span className="pw-avatar pw-avatar-initials" style={{ width: size, height: size, fontSize: Math.max(10, size * 0.4), background: `hsl(${hue} 65% 52%)` }} aria-hidden>
      {initials(name)}
    </span>
  );
}

/** Popover menu anchored to its trigger; closes on outside click and Escape. */
export function Dropdown({ trigger, children, align = 'right', className }: { trigger: (open: boolean, toggle: () => void) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right'; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className={clsx('pw-dropdown', className)} ref={ref}>
      {trigger(open, () => setOpen((v) => !v))}
      {open && <div className={clsx('pw-menu', align === 'left' ? 'pw-menu-left' : 'pw-menu-right')}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}

export function CopyField({ value, label }: { value: string; label?: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="pw-copy">
      {label && <span className="pw-copy-label">{label}</span>}
      <code>{value}</code>
      <button
        type="button"
        className="pw-btn pw-btn-sm"
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
      >
        {copied ? t('Copied') : t('Copy')}
      </button>
    </div>
  );
}
