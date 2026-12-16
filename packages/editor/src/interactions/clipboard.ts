import type { Id, Interaction } from '@prototyle/core';
import { t } from '../i18n';
import { toast } from '../store/ui';
import { editInteractions, mergeInteractions } from './helpers';

let copied: Interaction[] | null = null;

export function copyInteractions(list: Interaction[]): void {
  copied = JSON.parse(JSON.stringify(list)) as Interaction[];
  toast(t('Interactions copied'));
}

export function hasCopiedInteractions(): boolean {
  return !!copied?.length;
}

export function pasteInteractions(targets: Array<Id | 'page'>): void {
  if (!copied) return;
  const data = copied;
  for (const id of targets) editInteractions(id, t('Paste Interactions'), (list) => mergeInteractions(list, data));
}
