import { useEffect, useRef, useState } from 'react';
import { migrateProject, type Project } from '@prototyle/core';
import { mountPrototypeViewer, type ViewerHandle } from '@prototyle/runtime';
import { useT } from '@prototyle/editor';
import { getDesktop } from './desktop';

/** `#/preview`: the interactive prototype in its own window; the project arrives over IPC. */
export function PreviewApp() {
  const t = useT();
  const container = useRef<HTMLDivElement>(null);
  const handle = useRef<ViewerHandle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(true);

  useEffect(() => {
    const desktop = getDesktop();
    const off = desktop.onPreviewProject(({ project, pageId }) => {
      if (!container.current) return;
      handle.current?.destroy();
      handle.current = null;
      container.current.replaceChildren();
      try {
        const p = migrateProject(project as Project);
        document.title = `${p.name} — ${t('Preview')}`;
        desktop.setTitle(document.title);
        handle.current = mountPrototypeViewer(container.current, p, {
          startPageId: pageId ?? undefined,
          showSitemap: true,
          showNotes: false,
          scale: 'fit',
          onOpenUrl(url, target) {
            if (target === 'close') window.close();
            else if (/^https?:\/\//i.test(url)) desktop.openExternal(url);
          },
        });
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setWaiting(false);
      }
    });
    return () => {
      off();
      handle.current?.destroy();
      handle.current = null;
    };
  }, [t]);

  return (
    <div className="pd-preview">
      {waiting && <div className="pd-loading" />}
      {error && <div className="pd-error pd-preview-error">{error}</div>}
      <div ref={container} className="pd-preview-stage" />
    </div>
  );
}
