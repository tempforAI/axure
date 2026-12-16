/** In-app preview (used when the platform has no openPreview): the runtime viewer in a full-window overlay. */
import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { mountPrototypeViewer } from '@prototyle/runtime';
import { t, useT } from './i18n';
import { useDocStore, useUi, useViewport } from './store';
import { getEnv } from './context';

export function PreviewOverlay() {
  useT();
  const preview = useUi((s) => s.preview);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!preview || !ref.current) return;
    const project = useDocStore.getState().project;
    if (!project) return;
    const viewId = useViewport.getState().viewId;
    const handle = mountPrototypeViewer(ref.current, project, {
      startPageId: preview.pageId ?? undefined,
      showSitemap: true,
      showNotes: true,
      viewId: viewId ?? 'auto',
      onOpenUrl: (url, target) => {
        if (target === 'close') useUi.setState({ preview: null });
        else if (url) getEnv().platform.openExternal(url);
      },
    });
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        e.stopPropagation();
        useUi.setState({ preview: null });
      }
    };
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      handle.destroy();
    };
  }, [preview]);
  if (!preview) return null;
  return (
    <div className="pe-preview" role="dialog" aria-label={t('Preview')} data-testid="preview">
      <div className="pe-preview-bar">
        <span className="pe-preview-title">{t('Preview')}</span>
        <span className="pe-muted">{t('Press Esc to return to the editor')}</span>
        <span className="pe-spacer" />
        <button type="button" className="pe-btn" onClick={() => useUi.setState({ preview: null })}>
          <X size={14} /> {t('Close preview')}
        </button>
      </div>
      <div className="pe-preview-stage" ref={ref} />
    </div>
  );
}
