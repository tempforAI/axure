/** Canvas overlay for collaboration: peer cursors and selections, comment pins and composer. */
import { useCallback, useEffect, useRef } from 'react';
import { MousePointer2 } from 'lucide-react';
import { absoluteRect, getDiagram, type Id } from '@prototyle/core';
import { toast, useDocStore, useUi, useViewport } from '../store';
import { t } from '../i18n';
import { CommentComposerBox, CommentThreadView } from './CommentThread';
import { reportCursor } from './session';
import { threadsForPage, useCollab } from './store';

/** Click handler for the comment tool: opens the composer at a diagram point. */
export function useCommentClick(): (p: { x: number; y: number }, widgetId: Id | null) => void {
  return useCallback((p, widgetId) => {
    const ref = useViewport.getState().diagram;
    const st = useCollab.getState();
    if (!st.enabled) {
      toast(t('Sign in and save to the cloud to comment.'), 'info');
      return;
    }
    if (!ref || ref.kind !== 'page') {
      toast(t('Comments can only be added on pages.'), 'info');
      return;
    }
    useCollab.setState({ composer: { pageId: ref.id, widgetId, x: Math.round(p.x), y: Math.round(p.y) }, activeThread: null });
  }, []);
}

export function CollabCanvasLayer() {
  const ref = useRef<HTMLDivElement>(null);
  const enabled = useCollab((s) => s.enabled);
  const joined = useCollab((s) => s.joined);
  const peers = useCollab((s) => s.peers);
  const comments = useCollab((s) => s.comments);
  const showResolved = useCollab((s) => s.showResolved);
  const active = useCollab((s) => s.activeThread);
  const composer = useCollab((s) => s.composer);
  const dref = useViewport((s) => s.diagram);
  const zoom = useViewport((s) => s.zoom);
  const panX = useViewport((s) => s.panX);
  const panY = useViewport((s) => s.panY);
  const project = useDocStore((s) => s.project);
  const tool = useUi((s) => s.tool);
  const rightTab = useUi((s) => s.rightTab);

  useEffect(() => {
    if (!joined) return;
    const host = ref.current?.parentElement;
    if (!host) return;
    const move = (e: PointerEvent) => {
      const r = host.getBoundingClientRect();
      const v = useViewport.getState();
      reportCursor({ x: Math.round((e.clientX - r.left - v.panX) / v.zoom), y: Math.round((e.clientY - r.top - v.panY) / v.zoom) });
    };
    const leave = () => reportCursor(null);
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerleave', leave);
    return () => {
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerleave', leave);
    };
  }, [joined]);

  if (!enabled || !dref || !project) return <div ref={ref} className="pe-collab-layer" />;
  const pageId = dref.kind === 'page' ? dref.id : null;
  const d = getDiagram(project, dref);
  const showPins = pageId && (tool === 'comment' || rightTab === 'comments');
  const threads = showPins ? threadsForPage(comments, pageId, showResolved) : [];
  const sx = (x: number) => x * zoom + panX;
  const sy = (y: number) => y * zoom + panY;
  const activeThread = active ? comments.find((c) => c.id === active) : undefined;
  return (
    <div ref={ref} className="pe-collab-layer">
      {peers
        .filter((p) => p.pageId && p.pageId === pageId)
        .map((p) => (
          <div key={p.clientId}>
            {d &&
              p.selection.map((id) => {
                if (!d.widgets[id]) return null;
                const r = absoluteRect(d, id);
                return <div key={id} className="pe-peer-sel" style={{ left: sx(r.x), top: sy(r.y), width: r.width * zoom, height: r.height * zoom, borderColor: p.color }} />;
              })}
            {p.cursor && (
              <div className="pe-peer-cursor" style={{ left: sx(p.cursor.x), top: sy(p.cursor.y), color: p.color }}>
                <MousePointer2 size={16} fill={p.color} />
                <span className="pe-peer-name" style={{ background: p.color }}>
                  {p.name}
                </span>
              </div>
            )}
          </div>
        ))}
      {threads.map((c) =>
        c.x === null || c.y === null ? null : (
          <button
            key={c.id}
            type="button"
            className={`pe-comment-pin${c.id === active ? ' pe-active' : ''}${c.resolved ? ' pe-resolved' : ''}`}
            style={{ left: sx(c.x), top: sy(c.y) }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => useCollab.setState({ activeThread: c.id === active ? null : c.id, composer: null })}
          >
            {c.number ?? '•'}
          </button>
        ),
      )}
      {activeThread && activeThread.x !== null && activeThread.y !== null && activeThread.pageId === pageId && showPins && (
        <div className="pe-pin-popover" style={{ left: sx(activeThread.x) + 18, top: sy(activeThread.y) }} onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
          <CommentThreadView thread={activeThread} compact />
        </div>
      )}
      {composer && composer.pageId === pageId && (
        <>
          <div className="pe-comment-pin pe-new" style={{ left: sx(composer.x), top: sy(composer.y) }}>
            +
          </div>
          <div className="pe-pin-popover" style={{ left: sx(composer.x) + 18, top: sy(composer.y) }}>
            <CommentComposerBox onDone={() => undefined} />
          </div>
        </>
      )}
    </div>
  );
}
