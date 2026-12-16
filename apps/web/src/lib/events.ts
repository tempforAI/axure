import type { NotificationEvent } from '@prototyle/api';
import { t } from '../i18n';

export function eventLabel(e: NotificationEvent): string {
  const labels: Record<NotificationEvent, string> = {
    'comment.created': t('New comment'),
    'comment.replied': t('Reply to a comment'),
    'comment.mentioned': t('Mentioned in a comment'),
    'comment.resolved': t('Comment resolved'),
    'project.published': t('Prototype published'),
    'project.updated': t('Project updated'),
    'member.invited': t('Member invited'),
    'member.joined': t('Member joined'),
    'billing.paid': t('Payment succeeded'),
    'billing.failed': t('Payment failed'),
    'billing.expiring': t('Plan expiring soon'),
  };
  return labels[e];
}

export function eventGroup(e: NotificationEvent): string {
  if (e.startsWith('comment.')) return t('Comments');
  if (e.startsWith('project.')) return t('Projects');
  if (e.startsWith('member.')) return t('Members');
  return t('Billing');
}
