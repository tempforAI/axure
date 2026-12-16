import { applyPatches, enablePatches, produceWithPatches, type Patch, type Draft } from 'immer';
import type { Project } from './model';

enablePatches();

export type { Patch };

export interface Change {
  patches: Patch[];
  inverse: Patch[];
  label: string;
  /** Selection to restore on undo/redo. */
  selection?: string[];
  timestamp: number;
}

/** Apply a mutation recipe to a project and return the next state with its patches. */
export function change(project: Project, recipe: (draft: Draft<Project>) => void): { next: Project; patches: Patch[]; inverse: Patch[] } {
  const [next, patches, inverse] = produceWithPatches(project, (d) => {
    recipe(d);
  });
  return { next, patches, inverse };
}

export function applyProjectPatches(project: Project, patches: Patch[]): Project {
  return applyPatches(project, patches);
}

/**
 * Undo/redo stack built on immer patches. Consecutive changes with the same `mergeKey`
 * inside `mergeWindow` ms are merged (e.g. typing in a field or nudging with arrows).
 */
export class History {
  private undoStack: Change[] = [];
  private redoStack: Change[] = [];
  private lastMergeKey: string | null = null;

  constructor(
    public limit = 200,
    public mergeWindow = 800,
  ) {}

  push(c: Change, mergeKey?: string): void {
    const prev = this.undoStack[this.undoStack.length - 1];
    if (mergeKey && prev && this.lastMergeKey === mergeKey && c.timestamp - prev.timestamp < this.mergeWindow) {
      prev.patches = [...prev.patches, ...c.patches];
      prev.inverse = [...c.inverse, ...prev.inverse];
      prev.timestamp = c.timestamp;
    } else {
      this.undoStack.push(c);
      if (this.undoStack.length > this.limit) this.undoStack.shift();
    }
    this.lastMergeKey = mergeKey ?? null;
    this.redoStack = [];
  }

  undo(project: Project): { project: Project; change: Change } | null {
    const c = this.undoStack.pop();
    if (!c) return null;
    this.redoStack.push(c);
    this.lastMergeKey = null;
    return { project: applyPatches(project, c.inverse), change: c };
  }

  redo(project: Project): { project: Project; change: Change } | null {
    const c = this.redoStack.pop();
    if (!c) return null;
    this.undoStack.push(c);
    this.lastMergeKey = null;
    return { project: applyPatches(project, c.patches), change: c };
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  get undoLabel(): string | undefined {
    return this.undoStack[this.undoStack.length - 1]?.label;
  }
  get redoLabel(): string | undefined {
    return this.redoStack[this.redoStack.length - 1]?.label;
  }
  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.lastMergeKey = null;
  }
}
