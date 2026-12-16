import { createProject, firstPage, getDiagram, type Diagram, type Project } from '@prototyle/core';
import { openProjectObject } from '../src/session';
import { useDocStore, useViewport } from '../src/store';

/** Open a fresh project in the editor stores (no React) and return it. */
export function openTestProject(name = 'Test'): Project {
  const project = createProject(name);
  openProjectObject({ project, role: 'owner' });
  return project;
}

export function currentPageDiagram(): Diagram {
  const p = useDocStore.getState().project!;
  const ref = useViewport.getState().diagram!;
  return getDiagram(p, ref)!;
}

export function homePageId(p: Project): string {
  return firstPage(p)!.id;
}
