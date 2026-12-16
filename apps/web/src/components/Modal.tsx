import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { X } from 'lucide-react';
import { useT } from '../i18n';

export function Modal({ title, onClose, children, footer, width = 480, className }: { title: ReactNode; onClose(): void; children: ReactNode; footer?: ReactNode; width?: number; className?: string }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input,select,textarea,button:not(.pw-modal-x)')?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(
    <div className="pw-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={clsx('pw-modal', className)} role="dialog" aria-modal="true" style={{ maxWidth: width }} ref={ref}>
        <div className="pw-modal-head">
          <h2>{title}</h2>
          <button type="button" className="pw-icon-btn pw-modal-x" onClick={onClose} aria-label={t('Close')}>
            <X size={18} />
          </button>
        </div>
        <div className="pw-modal-body">{children}</div>
        {footer && <div className="pw-modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({ title, message, confirmLabel, danger, onConfirm, onClose, busy }: { title: string; message: ReactNode; confirmLabel: string; danger?: boolean; busy?: boolean; onConfirm(): void; onClose(): void }) {
  const t = useT();
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="pw-btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button type="button" className={clsx('pw-btn', danger ? 'pw-btn-danger' : 'pw-btn-primary')} onClick={onConfirm} disabled={busy}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="pw-confirm-msg">{message}</div>
    </Modal>
  );
}
