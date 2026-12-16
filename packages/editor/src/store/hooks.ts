import { getDiagram, type Diagram, type Master, type Page, type Project, type Widget } from '@prototyle/core';
import { useDocStore } from './document';
import { useViewport } from './viewport';
import { useSelection } from './selection';

export function useProject(): Project | null {
  return useDocStore((s) => s.project);
}

/** The diagram (page or master) open in the canvas. */
export function useDiagram(): Page | Master | undefined {
  const project = useDocStore((s) => s.project);
  const ref = useViewport((s) => s.diagram);
  return project && ref ? getDiagram(project, ref) : undefined;
}

export function currentDiagram(): Page | Master | undefined {
  const project = useDocStore.getState().project;
  const ref = useViewport.getState().diagram;
  return project && ref ? getDiagram(project, ref) : undefined;
}

export function useSelectedWidgets(): Widget[] {
  const d = useDiagram();
  const ids = useSelection((s) => s.ids);
  if (!d) return [];
  return ids.map((id) => d.widgets[id]).filter((w): w is Widget => !!w);
}

export function selectedWidgets(): Widget[] {
  const d = currentDiagram();
  if (!d) return [];
  return useSelection.getState().ids.map((id) => d.widgets[id]).filter((w): w is Widget => !!w);
}

export function isPageDiagram(d: Diagram | undefined): d is Page {
  return !!d && (d as Page).style !== undefined && (d as Page).diagramType !== undefined;
}
