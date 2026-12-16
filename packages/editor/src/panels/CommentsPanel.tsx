/** Comments tab (cloud projects): threads on the current page or all pages, resolve filter, add pin. */
import { MessageSquarePlus } from 'lucide-react';
import { useState } from 'react';
import { Button, Checkbox, Segmented } from '../components';
import { t, useT } from '../i18n';
import { setTool, useDocStore, useViewport } from '../store';
import { getEnv } from '../context';
import { CommentThreadView } from '../collab/CommentThread';
import { threadsForPage, useCollab } from '../collab/store';

export function CommentsPanel() {
  useT();
  const enabled = useCollab((s) => s.enabled);
  const comments = useCollab((s) => s.comments);
  const loaded = useCollab((s) => s.commentsLoaded);
  const error = useCollab((s) => s.commentsError);
  const showResolved = useCollab((s) => s.showResolved);
  const active = useCollab((s) => s.activeThread);
  const dref = useViewport((s) => s.diagram);
  const project = useDocStore((s) => s.project);
  const [scope, setScope] = useState<'page' | 'all'>('page');
  if (!enabled) {
    const cloud = getEnv().cloud;
    return (
      <div className="pe-panel-empty">
        <p>{cloud ? t('Save this project to the cloud to discuss it with your team.') : t('Sign in to comment and collaborate in real time.')}</p>
        {!cloud && (
          <Button variant="primary" onClick={() => getEnv().cloud?.navigate('login')}>
            {t('Sign in')}
          </Button>
        )}
      </div>
    );
  }
  if (error === 'plan')
    return (
      <div className="pe-panel-empty">
        <p>{t('Comments are not available on your current plan.')}</p>
        <Button variant="primary" onClick={() => getEnv().cloud?.navigate('billing')}>
          {t('Upgrade')}
        </Button>
      </div>
    );
  const pageId = dref?.kind === 'page' ? dref.id : null;
  const threads = threadsForPage(comments, scope === 'page' ? pageId ?? '__none__' : null, showResolved);
  return (
    <div className="pe-comments">
      <div className="pe-panel-tools">
        <Segmented value={scope} options={[{ value: 'page', label: t('This page') }, { value: 'all', label: t('All pages') }]} onChange={(v) => setScope(v as 'page' | 'all')} />
        <span className="pe-spacer" />
        <Button size="sm" icon={MessageSquarePlus} onClick={() => setTool('comment')} title={t('Click on the canvas to add a comment (C)')}>
          {t('Add')}
        </Button>
      </div>
      <div className="pe-panel-tools">
        <Checkbox checked={showResolved} label={t('Show resolved')} onChange={(v) => useCollab.setState({ showResolved: v })} />
      </div>
      {error && error !== 'plan' && <p className="pe-hint pe-error">{error}</p>}
      {!loaded && <p className="pe-hint">{t('Loading comments…')}</p>}
      {loaded && !threads.length && <p className="pe-empty">{t('No comments yet. Choose Add and click on the canvas.')}</p>}
      {threads.map((c) => (
        <div
          key={c.id}
          className={c.id === active ? 'pe-thread-card pe-active' : 'pe-thread-card'}
          onClick={() => {
            useCollab.setState({ activeThread: c.id });
            if (c.pageId !== pageId && project?.pages[c.pageId]) void import('../commands').then((m) => m.openPage(c.pageId));
          }}
        >
          {scope === 'all' && <div className="pe-muted pe-thread-page">{project?.pages[c.pageId]?.name ?? t('Deleted page')}</div>}
          <CommentThreadView thread={c} />
        </div>
      ))}
    </div>
  );
}
