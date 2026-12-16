import clsx from 'clsx';
import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { portalRoot } from './Popover';
import { t } from '../i18n';

export interface DialogProps {
  title: ReactNode;
  onClose(): void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number | string;
  className?: string;
  /** Full-height dialogs for managers (styles, versions…). */
  tall?: boolean;
}

export function Dialog({ title, onClose, children, footer, width = 520, className, tall }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const backdrop = ref.current?.parentElement;
      const all = document.querySelectorAll('.pe-dialog-backdrop');
      const topmost = !backdrop || all[all.length - 1] === backdrop;
      if (e.key === 'Escape' && topmost && !document.querySelector('.pe-popover')) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', key, true);
    const first = ref.current?.querySelector<HTMLElement>('input,select,textarea,button.pe-btn-primary');
    first?.focus();
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);
  return createPortal(
    <div className="pe-dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" className={clsx('pe-dialog', tall && 'pe-dialog-tall', className)} style={{ width }} onKeyDown={(e) => e.stopPropagation()}>
        <div className="pe-dialog-head">
          <div className="pe-dialog-title">{title}</div>
          <button type="button" className="pe-icon-btn" aria-label={t('Close')} title={t('Close')} onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="pe-dialog-body">{children}</div>
        {footer && <div className="pe-dialog-foot">{footer}</div>}
      </div>
    </div>,
    portalRoot(),
  );
}
