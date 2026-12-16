/** Scaled static rendering of widgets (library items, masters). */
import { memo, useLayoutEffect, useRef } from 'react';
import { renderDiagramStatic } from '@prototyle/runtime';
import type { Diagram, Project, Widget } from '@prototyle/core';

export const DiagramThumb = memo(function DiagramThumb({ project, widgets, rootIds, width, height, box = 48 }: { project: Project; widgets: Record<string, Widget>; rootIds: string[]; width: number; height: number; box?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    try {
      const d: Diagram = { id: 'thumb', name: '', widgets, rootIds, notes: {}, interactions: [] };
      const el = renderDiagramStatic(project, d, { mode: 'editor' });
      const scale = Math.min(box / Math.max(1, width), box / Math.max(1, height), 1);
      const wrap = document.createElement('div');
      wrap.style.cssText = `transform:scale(${scale});transform-origin:0 0;width:${width}px;height:${height}px;position:relative;pointer-events:none`;
      wrap.appendChild(el);
      host.replaceChildren(wrap);
      host.style.width = `${Math.ceil(width * scale)}px`;
      host.style.height = `${Math.ceil(height * scale)}px`;
    } catch {
      host.replaceChildren();
    }
  }, [project, widgets, rootIds, width, height, box]);
  return <div ref={ref} className="pe-thumb" />;
});
