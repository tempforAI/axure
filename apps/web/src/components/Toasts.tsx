import clsx from 'clsx';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useUi } from '../store/ui';

export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  const dismiss = useUi((s) => s.dismiss);
  return (
    <div className="pw-toasts" aria-live="polite">
      {toasts.map((tt) => (
        <div key={tt.id} className={clsx('pw-toast', `pw-toast-${tt.kind}`)} role={tt.kind === 'error' ? 'alert' : 'status'}>
          {tt.kind === 'success' ? <CheckCircle2 size={18} /> : tt.kind === 'error' ? <XCircle size={18} /> : <Info size={18} />}
          <span className="pw-toast-msg">{tt.message}</span>
          {tt.action && (
            <button
              type="button"
              className="pw-toast-action"
              onClick={() => {
                tt.action!.run();
                dismiss(tt.id);
              }}
            >
              {tt.action.label}
            </button>
          )}
          <button type="button" className="pw-toast-x" onClick={() => dismiss(tt.id)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
