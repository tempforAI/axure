import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { mountPrototypeViewer, type ViewerHandle } from '@prototyle/runtime';
import { Empty, PageLoading } from '../components/ui';
import { useT } from '../i18n';
import { receivePreview, type PreviewPayload } from '../lib/handoff';

export function PreviewPage() {
  const t = useT();
  const { key = '' } = useParams();
  const [params] = useSearchParams();
  const [payload, setPayload] = useState<PreviewPayload | null>(null);
  const [missing, setMissing] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<ViewerHandle | null>(null);

  useEffect(() => {
    setMissing(false);
    return receivePreview(key, (p) => {
      if (!p.project) setMissing(true);
      else setPayload(p);
    });
  }, [key]);

  useEffect(() => {
    if (!payload?.project || !host.current) return;
    const current = viewer.current?.player.currentPageId;
    viewer.current?.destroy();
    document.title = `${payload.project.name} — ${t('Preview')}`;
    viewer.current = mountPrototypeViewer(host.current, payload.project, {
      startPageId: current ?? payload.pageId ?? params.get('page') ?? undefined,
      showSitemap: true,
      showNotes: false,
    });
    return undefined;
  }, [payload, params, t]);

  useEffect(() => () => viewer.current?.destroy(), []);

  if (missing && !payload) {
    return (
      <div className="pw-fullscreen-center">
        <Empty title={t('Preview not available')} action={<Link to="/app" className="pw-btn pw-btn-primary">{t('Go to dashboard')}</Link>}>
          {t('Open the preview again from the editor. Previews are handed over between tabs and are not stored.')}
        </Empty>
      </div>
    );
  }
  return (
    <div className="pw-viewer-page">
      {!payload && <PageLoading label={t('Loading preview…')} />}
      <div ref={host} className="pw-viewer-host" />
    </div>
  );
}
