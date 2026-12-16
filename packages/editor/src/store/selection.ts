import { create } from 'zustand';
import type { Id } from '@prototyle/core';

export interface SelectionState {
  ids: Id[];
  hoverId: Id | null;
}

export const useSelection = create<SelectionState>(() => ({ ids: [], hoverId: null }));

export function select(ids: Id[]): void {
  const cur = useSelection.getState().ids;
  if (cur.length === ids.length && cur.every((id, i) => id === ids[i])) return;
  useSelection.setState({ ids: [...new Set(ids)] });
}

export function toggleSelect(id: Id): void {
  const cur = useSelection.getState().ids;
  select(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
}

export function addToSelection(ids: Id[]): void {
  select([...useSelection.getState().ids, ...ids]);
}

export function clearSelection(): void {
  select([]);
}

export function getSelection(): Id[] {
  return useSelection.getState().ids;
}

export function setHover(id: Id | null): void {
  if (useSelection.getState().hoverId !== id) useSelection.setState({ hoverId: id });
}
