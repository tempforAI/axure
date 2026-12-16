/** In-place text editing overlay (double-click a widget with text). */
import { useEffect, useRef, useState } from 'react';
import { getDiagram, resolveStyle } from '@prototyle/core';
import { t } from '../i18n';
import { applyToDiagram, patchWidget, useDocStore, useUi, useViewport, viewRect, viewWidget } from '../store';

export function TextEditor() {
  const edit = useUi((s) => s.textEdit);
  if (!edit) return null;
  return <TextEditorInner key={edit.widgetId} id={edit.widgetId} />;
}

function TextEditorInner({ id }: { id: string }) {
  const project = useDocStore.getState().project;
  const dref = useViewport.getState().diagram;
  const viewId = useViewport.getState().viewId;
  const d = project && dref ? getDiagram(project, dref) : undefined;
  const base = d?.widgets[id];
  const w = base && project ? viewWidget(project, base, viewId) : undefined;
  const [text, setText] = useState(w?.text ?? '');
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);
  if (!project || !d || !w) return null;
  const r = viewRect(project, d, id, viewId);
  const style = resolveStyle(w, project.styles);
  const ts = style.text;
  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commit && text !== w.text) applyToDiagram(t('Edit Text'), (dd) => patchWidget(dd as typeof d, id, { text }, viewId));
    useUi.setState({ textEdit: null });
  };
  const isConnector = w.type === 'connector';
  const vAlign = ts.verticalAlign === 'middle' ? 'center' : ts.verticalAlign === 'bottom' ? 'flex-end' : 'flex-start';
  return (
    <div
      className="pe-text-editor"
      style={{
        left: isConnector ? r.x + r.width / 2 - 80 : r.x,
        top: isConnector ? r.y + r.height / 2 - 12 : r.y,
        width: isConnector ? 160 : Math.max(20, r.width),
        height: isConnector ? 24 : Math.max(16, r.height),
        transform: w.rotation ? `rotate(${w.rotation}deg)` : undefined,
        alignItems: vAlign,
        padding: `${style.padding.top}px ${style.padding.right}px ${style.padding.bottom}px ${style.padding.left}px`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <textarea
        ref={ref}
        aria-label={t('Edit Text')}
        value={text}
        rows={Math.max(1, text.split('\n').length)}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') finish(false);
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) finish(true);
        }}
        style={{
          fontFamily: ts.fontFamily,
          fontSize: ts.fontSize,
          fontWeight: ts.fontWeight,
          fontStyle: ts.italic ? 'italic' : undefined,
          color: ts.color,
          lineHeight: ts.lineHeight ? `${ts.lineHeight}px` : 'normal',
          letterSpacing: ts.letterSpacing ? `${ts.letterSpacing}px` : undefined,
          textAlign: ts.align,
        }}
      />
    </div>
  );
}
