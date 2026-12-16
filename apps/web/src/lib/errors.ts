import { ApiError } from '@prototyle/api';
import { t } from '../i18n';
import { toast } from '../store/ui';
import { errorMessage } from './format';

export function isPlanLimit(e: unknown): boolean {
  return e instanceof ApiError && (e.code === 'plan_limit' || e.code === 'plan_required' || e.status === 402);
}

/** Show an error toast; plan limits get an "Upgrade" action that opens billing. */
export function reportError(e: unknown, fallback?: string): void {
  if (isPlanLimit(e)) {
    toast(errorMessage(e) || t('Your plan limit has been reached.'), 'error', {
      label: t('Upgrade'),
      run: () => {
        window.location.hash = '#/settings/billing';
      },
    });
    return;
  }
  if (e instanceof ApiError && e.status === 0) {
    toast(t('Cannot reach the server. Check your connection.'), 'error');
    return;
  }
  if (e instanceof TypeError && /fetch|network/i.test(e.message)) {
    toast(t('Cannot reach the server. Check your connection.'), 'error');
    return;
  }
  toast(fallback ? `${fallback}: ${errorMessage(e)}` : errorMessage(e), 'error');
}
