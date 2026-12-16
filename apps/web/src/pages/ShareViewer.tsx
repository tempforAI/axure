import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import { CheckCircle2, Clock, Download, Lock, LogIn, MessageSquare, MessageSquarePlus, RotateCcw, Send, X } from 'lucide-react';
import { ApiError, type Comment, type PublicShareInfo, type PublishedPrototype } from '@prototyle/api';
import { exportSingleHtml, mountPrototypeViewer, type ViewerHandle } from '@prototyle/runtime';
import { LanguageSwitcher } from '../components/Controls';
import { CloudNotConfigured } from '../components/Guards';
import { LogoMark } from '../components/Logo';
import { Avatar, Field, PageLoading, Spinner } from '../components/ui';
import { useT } from '../i18n';
import { reportError } from '../lib/errors';
import { errorMessage, relativeTime } from '../lib/format';
import { downloadBlob, loadPlayerScript } from '../lib/platform';
import { loginPath } from '../lib/redirect';
import { useAuth } from '../store/auth';
import { toast } from '../store/ui';

const TOKEN_PREFIX = 'prototyle.share.';
const GUEST_KEY = 'prototyle.guestName';

export function readShareToken(slug: string): string | undefined {
  try {
    return sessionStorage.getItem(TOKEN_PREFIX + slug) ?? undefined;
  } catch {
    return undefined;
  }
}

function writeShareToken(slug: string, token: string | null): void {
  try {
    if (token) sessionStorage.setItem(TOKEN_PREFIX + slug, token);
    else sessionStorage.removeItem(TOKEN_PREFIX + slug);
  } catch {
    /* ignore */
  }
}

type Phase =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'notFound' }
  | { kind: 'expired'; info?: PublicShareInfo }
  | { kind: 'login'; info: PublicShareInfo; denied: boolean }
  | { kind: 'password'; info: PublicShareInfo; error?: string }
  | { kind: 'ready'; info: PublicShareInfo; proto: PublishedPrototype; token?: string };

function Gate({ icon, title, children }: { icon: JSX.Element; title: string; children: ReactNode }) {
  return (
    <div className="pw-share-gate">
      <div className="pw-share-gate-card">
        <div className="pw-share-gate-icon">{icon}</div>
        <h1>{title}</h1>
        {children}
      </div>
      <div className="pw-share-gate-brand">
        <LogoMark size={20} /> Prototyle
      </div>
    </div>
  );
}

function PasswordGate({ info, error, onUnlock }: { info: PublicShareInfo; error?: string; onUnlock(password: string): Promise<void> }) {
  const t = useT();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onUnlock(password);
    } finally {
      setBusy(false);
      setPassword('');
    }
  };
  return (
    <Gate icon={<Lock size={26} />} title={info.name || info.projectName}>
      <p className="pw-muted">{t('This prototype is protected. Enter the password to view it.')}</p>
      <form onSubmit={submit} className="pw-form" aria-label={t('Unlock prototype')}>
        <Field label={t('Password')} htmlFor="share-pw" error={error}>
          <input id="share-pw" className="pw-input" type="password" required autoFocus autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <button type="submit" className="pw-btn pw-btn-primary pw-btn-block" disabled={busy || !password}>
          {busy && <Spinner size={15} />} {t('View prototype')}
        </button>
      </form>
    </Gate>
  );
}

export function ShareViewer() {
  const t = useT();
  const { slug = '' } = useParams();
  const api = useAuth((s) => s.api);
  const status = useAuth((s) => s.status);
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });

  const load = useCallback(async () => {
    if (!api) return;
    setPhase({ kind: 'loading' });
    let info: PublicShareInfo;
    try {
      info = await api.publicShare(slug);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return setPhase({ kind: 'notFound' });
      if (e instanceof ApiError && e.status === 410) return setPhase({ kind: 'expired' });
      return setPhase({ kind: 'error', message: errorMessage(e) });
    }
    if (info.expired) return setPhase({ kind: 'expired', info });
    if (info.needsLogin) return setPhase({ kind: 'login', info, denied: useAuth.getState().status === 'signedIn' });
    const token = readShareToken(slug);
    if (info.needsPassword && !token) return setPhase({ kind: 'password', info });
    try {
      const proto = await api.publishedPrototype(slug, token);
      setPhase({ kind: 'ready', info: { ...info, ...proto.info }, proto, token });
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        if (info.needsPassword || e.code === 'password_required' || e.code === 'invalid_share_token') {
          writeShareToken(slug, null);
          return setPhase({ kind: 'password', info: { ...info, needsPassword: true } });
        }
        return setPhase({ kind: 'login', info, denied: useAuth.getState().status === 'signedIn' });
      }
      if (e instanceof ApiError && e.status === 410) return setPhase({ kind: 'expired', info });
      if (e instanceof ApiError && e.status === 404) return setPhase({ kind: 'notFound' });
      setPhase({ kind: 'error', message: errorMessage(e) });
    }
  }, [api, slug]);

  useEffect(() => {
    if (status === 'loading') return;
    void load();
  }, [load, status]);

  const unlock = async (password: string) => {
    if (!api || phase.kind !== 'password') return;
    try {
      const { shareToken } = await api.unlockShare(slug, password);
      writeShareToken(slug, shareToken);
      await load();
    } catch (e) {
      const wrong = e instanceof ApiError && (e.status === 401 || e.status === 403 || e.code === 'invalid_password');
      setPhase({ ...phase, error: wrong ? t('Incorrect password. Try again.') : e instanceof ApiError && e.status === 429 ? t('Too many attempts. Please wait a moment and try again.') : errorMessage(e) });
    }
  };

  if (status === 'offline' || !api) return <CloudNotConfigured />;
  switch (phase.kind) {
    case 'loading':
      return <PageLoading label={t('Loading prototype…')} />;
    case 'notFound':
      return (
        <Gate icon={<X size={26} />} title={t('Prototype not found')}>
          <p className="pw-muted">{t('The link may be mistyped, or the prototype was unpublished.')}</p>
        </Gate>
      );
    case 'expired':
      return (
        <Gate icon={<Clock size={26} />} title={t('This link has expired')}>
          <p className="pw-muted">{t('Ask the person who shared it for a new link.')}</p>
        </Gate>
      );
    case 'error':
      return (
        <Gate icon={<X size={26} />} title={t('Could not load the prototype')}>
          <p className="pw-muted">{phase.message}</p>
          <button type="button" className="pw-btn pw-btn-primary" onClick={() => void load()}>
            <RotateCcw size={15} /> {t('Try again')}
          </button>
        </Gate>
      );
    case 'login':
      return (
        <Gate icon={<LogIn size={26} />} title={phase.denied ? t('You do not have access') : t('Sign in to view this prototype')}>
          <p className="pw-muted">
            {phase.denied ? t('This prototype is only shared with specific people or a workspace. Ask the owner for access, or sign in with another account.') : t('“{name}” is only available to signed-in members.', { name: phase.info.name || phase.info.projectName })}
          </p>
          <Link to={loginPath(`/s/${slug}`)} className="pw-btn pw-btn-primary" onClick={() => (phase.denied ? void useAuth.getState().logout() : undefined)}>
            {phase.denied ? t('Switch account') : t('Sign in')}
          </Link>
        </Gate>
      );
    case 'password':
      return <PasswordGate info={phase.info} error={phase.error} onUnlock={unlock} />;
    case 'ready':
      return <ShareStage slug={slug} info={phase.info} proto={phase.proto} token={phase.token} />;
  }
}

// ---------------------------------------------------------------------------
// Viewer with comments
// ---------------------------------------------------------------------------

interface Draft {
  pageId: string;
  x: number;
  y: number;
}

function getGuestName(): string {
  try {
    return localStorage.getItem(GUEST_KEY) ?? '';
  } catch {
    return '';
  }
}

function ShareStage({ slug, info, proto, token }: { slug: string; info: PublicShareInfo; proto: PublishedPrototype; token?: string }) {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const user = useAuth((s) => s.user);
  const [params] = useSearchParams();
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<ViewerHandle | null>(null);
  const [pageId, setPageId] = useState<string>(proto.startPageId ?? '');
  const [scale, setScale] = useState(1);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentMode, setCommentMode] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [showResolved, setShowResolved] = useState(false);
  const [openThread, setOpenThread] = useState<string | null>(params.get('comment'));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [downloading, setDownloading] = useState(false);
  const project = proto.project;

  useEffect(() => {
    document.title = `${info.name || info.projectName} — Prototyle`;
    return () => {
      document.title = 'Prototyle';
    };
  }, [info]);

  // Mount the viewer once per prototype.
  useEffect(() => {
    if (!host.current) return;
    const v = mountPrototypeViewer(host.current, project, {
      startPageId: proto.startPageId ?? undefined,
      showSitemap: info.showSitemap,
      showNotes: info.showNotes,
      watermark: info.watermark,
      onPageChange: (id) => {
        setPageId(id);
        setDraft(null);
      },
    });
    viewer.current = v;
    setPageId(v.player.currentPageId);
    setScale(v.player.currentScale);
    const offScale = v.player.on('scaleChange', () => setScale(v.player.currentScale));
    const stage = host.current.querySelector<HTMLElement>('.pty-player-stage');
    let pinLayer: HTMLElement | null = null;
    if (stage) {
      pinLayer = document.createElement('div');
      pinLayer.className = 'pw-pin-layer';
      stage.appendChild(pinLayer);
      setLayer(pinLayer);
    }
    return () => {
      offScale();
      pinLayer?.remove();
      setLayer(null);
      v.destroy();
      viewer.current = null;
    };
  }, [project, proto.startPageId, info.showSitemap, info.showNotes, info.watermark]);

  const loadComments = useCallback(async () => {
    if (!info.allowComments) return;
    try {
      setComments(await api.shareComments(slug, token));
    } catch {
      /* comments are optional */
    }
  }, [api, slug, token, info.allowComments]);

  useEffect(() => {
    void loadComments();
    if (!info.allowComments) return;
    const timer = setInterval(() => document.visibilityState === 'visible' && void loadComments(), 30_000);
    return () => clearInterval(timer);
  }, [loadComments, info.allowComments]);

  // Deep link (?comment=id): jump to the thread's page.
  useEffect(() => {
    if (!openThread) return;
    const c = comments.find((x) => x.id === openThread);
    if (c && c.pageId !== viewer.current?.player.currentPageId) viewer.current?.goToPage(c.pageId);
  }, [openThread, comments]);

  const threads = useMemo(() => comments.filter((c) => !c.parentId), [comments]);
  const repliesOf = useCallback((id: string) => comments.filter((c) => c.parentId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [comments]);
  const pins = threads.filter((c) => c.pageId === pageId && c.x !== null && c.y !== null && (showResolved || !c.resolved || c.id === openThread));
  const openCount = threads.filter((c) => !c.resolved).length;

  const post = async (body: string, extra: { parentId?: string; draft?: Draft }, guestName?: string) => {
    const req = extra.draft ? { pageId: extra.draft.pageId, x: Math.round(extra.draft.x), y: Math.round(extra.draft.y), body } : { pageId, parentId: extra.parentId, body };
    const c = await api.addShareComment(slug, { ...req, guestName: user ? undefined : guestName }, token);
    setComments((list) => [...list.filter((x) => x.id !== c.id), c]);
    return c;
  };

  const resolve = async (c: Comment) => {
    try {
      const updated = await api.resolveComment(c.id, !c.resolved);
      setComments((list) => list.map((x) => (x.id === updated.id ? updated : x)));
      if (updated.resolved && !showResolved) setOpenThread(null);
    } catch (e) {
      reportError(e);
    }
  };

  const onStageClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!layer) return;
    const rect = layer.getBoundingClientRect();
    const s = scale || 1;
    setOpenThread(null);
    setDraft({ pageId, x: (e.clientX - rect.left) / s, y: (e.clientY - rect.top) / s });
  };

  const download = async () => {
    setDownloading(true);
    try {
      const runtimeScript = await loadPlayerScript();
      const html = exportSingleHtml(project, {
        runtimeScript,
        title: info.name || project.name,
        startPageId: proto.startPageId ?? undefined,
        showSitemap: info.showSitemap,
        includeNotes: info.showNotes,
        watermark: info.watermark,
      });
      downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${(info.name || project.name).replace(/[\\/:*?"<>|]+/g, '_')}.html`);
    } catch (e) {
      toast(t('Download failed: {error}', { error: errorMessage(e) }), 'error');
    } finally {
      setDownloading(false);
    }
  };

  const pageName = (id: string) => project.pages[id]?.name ?? t('Unknown page');

  return (
    <div className="pw-share">
      <header className="pw-share-bar">
        <Link to="/" className="pw-share-brand" aria-label="Prototyle">
          <LogoMark size={22} />
        </Link>
        <span className="pw-share-title" title={info.name || info.projectName}>
          {info.name || info.projectName}
        </span>
        <span className="pw-grow" />
        {info.allowComments && (
          <>
            <button type="button" className={clsx('pw-btn pw-btn-sm', commentMode && 'pw-btn-primary')} aria-pressed={commentMode} onClick={() => { setCommentMode((v) => !v); setDraft(null); }}>
              <MessageSquarePlus size={15} /> <span className="pw-hide-sm">{commentMode ? t('Done commenting') : t('Comment')}</span>
            </button>
            <button type="button" className={clsx('pw-btn pw-btn-sm', listOpen && 'pw-on')} aria-pressed={listOpen} onClick={() => setListOpen((v) => !v)}>
              <MessageSquare size={15} /> <span className="pw-count">{openCount}</span>
            </button>
          </>
        )}
        {info.allowDownload && (
          <button type="button" className="pw-btn pw-btn-sm" onClick={() => void download()} disabled={downloading} title={t('Download as offline HTML')}>
            {downloading ? <Spinner size={15} /> : <Download size={15} />} <span className="pw-hide-sm">{t('Download')}</span>
          </button>
        )}
        <LanguageSwitcher compact />
        {user ? (
          <Avatar name={user.name} url={user.avatarUrl} size={26} />
        ) : (
          <Link to={loginPath(`/s/${slug}`)} className="pw-btn pw-btn-sm pw-btn-ghost">
            {t('Sign in')}
          </Link>
        )}
      </header>
      <div className="pw-share-body">
        <div ref={host} className={clsx('pw-viewer-host', commentMode && 'pw-commenting')} />
        {listOpen && (
          <aside className="pw-comment-list" aria-label={t('Comments')}>
            <div className="pw-comment-list-head">
              <b>{t('Comments')}</b>
              <label className="pw-check">
                <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> {t('Show resolved')}
              </label>
              <button type="button" className="pw-icon-btn" onClick={() => setListOpen(false)} aria-label={t('Close')}>
                <X size={16} />
              </button>
            </div>
            {threads.filter((c) => showResolved || !c.resolved).length === 0 ? (
              <p className="pw-muted pw-pad">{t('No comments yet. Turn on comment mode and click anywhere on the page.')}</p>
            ) : (
              Object.entries(
                threads
                  .filter((c) => showResolved || !c.resolved)
                  .reduce<Record<string, Comment[]>>((acc, c) => ((acc[c.pageId] ??= []).push(c), acc), {}),
              ).map(([pid, list]) => (
                <div key={pid} className="pw-comment-group">
                  <div className="pw-comment-page">{pageName(pid)}</div>
                  {list.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={clsx('pw-comment-item', openThread === c.id && 'pw-active', c.resolved && 'pw-resolved')}
                      onClick={() => {
                        setDraft(null);
                        setOpenThread(c.id);
                        if (c.pageId !== viewer.current?.player.currentPageId) viewer.current?.goToPage(c.pageId);
                      }}
                    >
                      <span className="pw-pin-num">{c.number ?? '•'}</span>
                      <span className="pw-comment-item-body">
                        <b>{c.authorName}</b> <time>{relativeTime(c.createdAt)}</time>
                        <span>{c.body}</span>
                        {repliesOf(c.id).length > 0 && <small>{t('{n} replies', { n: repliesOf(c.id).length })}</small>}
                      </span>
                    </button>
                  ))}
                </div>
              ))
            )}
          </aside>
        )}
      </div>
      {layer &&
        info.allowComments &&
        createPortal(
          <>
            {commentMode && <div className="pw-comment-capture" onClick={onStageClick} title={t('Click to add a comment')} />}
            {pins.map((c) => (
              <div key={c.id} className="pw-pin-anchor" style={{ left: c.x! * scale, top: c.y! * scale }}>
                <button
                  type="button"
                  className={clsx('pw-pin', c.resolved && 'pw-resolved', openThread === c.id && 'pw-active')}
                  onClick={(e) => {
                    e.stopPropagation();
                    setDraft(null);
                    setOpenThread(openThread === c.id ? null : c.id);
                  }}
                  aria-label={t('Comment {n}', { n: c.number ?? '' })}
                >
                  {c.number ?? '•'}
                </button>
                {openThread === c.id && <ThreadPopover root={c} replies={repliesOf(c.id)} canResolve={!!user} onReply={(body, guest) => post(body, { parentId: c.id }, guest)} onResolve={() => void resolve(c)} onClose={() => setOpenThread(null)} />}
              </div>
            ))}
            {draft && draft.pageId === pageId && (
              <div className="pw-pin-anchor" style={{ left: draft.x * scale, top: draft.y * scale }}>
                <span className="pw-pin pw-pin-draft">+</span>
                <NewCommentPopover
                  needsName={!user}
                  onSubmit={async (body, guest) => {
                    const c = await post(body, { draft }, guest);
                    setDraft(null);
                    setOpenThread(c.id);
                  }}
                  onCancel={() => setDraft(null)}
                />
              </div>
            )}
          </>,
          layer,
        )}
      {/* Threads without a pin (e.g. from the list) open in the sidebar flow. */}
      {openThread && listOpen && !pins.some((p) => p.id === openThread) && threads.find((c) => c.id === openThread) && (
        <div className="pw-floating-thread">
          <ThreadPopover
            root={threads.find((c) => c.id === openThread)!}
            replies={repliesOf(openThread)}
            canResolve={!!user}
            onReply={(body, guest) => post(body, { parentId: openThread }, guest)}
            onResolve={() => void resolve(threads.find((c) => c.id === openThread)!)}
            onClose={() => setOpenThread(null)}
          />
        </div>
      )}
    </div>
  );
}

function GuestName({ value, onChange }: { value: string; onChange(v: string): void }) {
  const t = useT();
  return <input className="pw-input pw-input-sm" placeholder={t('Your name')} aria-label={t('Your name')} required maxLength={60} value={value} onChange={(e) => onChange(e.target.value)} />;
}

function useGuestName(): [string, (v: string) => void] {
  const [name, setName] = useState(getGuestName);
  return [
    name,
    (v: string) => {
      setName(v);
      try {
        localStorage.setItem(GUEST_KEY, v);
      } catch {
        /* ignore */
      }
    },
  ];
}

function NewCommentPopover({ needsName, onSubmit, onCancel }: { needsName: boolean; onSubmit(body: string, guestName?: string): Promise<void>; onCancel(): void }) {
  const t = useT();
  const [body, setBody] = useState('');
  const [guest, setGuest] = useGuestName();
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="pw-thread"
      onClick={(e) => e.stopPropagation()}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!body.trim()) return;
        setBusy(true);
        try {
          await onSubmit(body.trim(), needsName ? guest.trim() : undefined);
        } catch (err) {
          reportError(err);
        } finally {
          setBusy(false);
        }
      }}
    >
      {needsName && <GuestName value={guest} onChange={setGuest} />}
      <textarea className="pw-input" rows={3} autoFocus placeholder={t('Add a comment…')} value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} />
      <div className="pw-row pw-end">
        <button type="button" className="pw-btn pw-btn-sm" onClick={onCancel}>
          {t('Cancel')}
        </button>
        <button type="submit" className="pw-btn pw-btn-sm pw-btn-primary" disabled={busy || !body.trim() || (needsName && !guest.trim())}>
          <Send size={14} /> {t('Post')}
        </button>
      </div>
    </form>
  );
}

function ThreadPopover({ root, replies, canResolve, onReply, onResolve, onClose }: { root: Comment; replies: Comment[]; canResolve: boolean; onReply(body: string, guestName?: string): Promise<unknown>; onResolve(): void; onClose(): void }) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const [body, setBody] = useState('');
  const [guest, setGuest] = useGuestName();
  const [busy, setBusy] = useState(false);
  const entry = (c: Comment) => (
    <div key={c.id} className="pw-thread-entry">
      <Avatar name={c.authorName} url={c.authorAvatar} size={24} />
      <div>
        <div className="pw-thread-meta">
          <b>{c.authorName}</b> <time>{relativeTime(c.createdAt)}</time>
        </div>
        <p>{c.body}</p>
      </div>
    </div>
  );
  return (
    <div className="pw-thread" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('Comment thread')}>
      <div className="pw-thread-head">
        <span className="pw-pin-num">{root.number ?? '•'}</span>
        {root.resolved && (
          <span className="pw-badge pw-badge-green">
            <CheckCircle2 size={12} /> {t('Resolved')}
          </span>
        )}
        <span className="pw-grow" />
        {canResolve && (
          <button type="button" className="pw-btn pw-btn-sm pw-btn-ghost" onClick={onResolve}>
            {root.resolved ? t('Reopen') : t('Resolve')}
          </button>
        )}
        <button type="button" className="pw-icon-btn" onClick={onClose} aria-label={t('Close')}>
          <X size={15} />
        </button>
      </div>
      <div className="pw-thread-entries">
        {entry(root)}
        {replies.map(entry)}
      </div>
      <form
        className="pw-thread-reply"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!body.trim()) return;
          setBusy(true);
          try {
            await onReply(body.trim(), user ? undefined : guest.trim());
            setBody('');
          } catch (err) {
            reportError(err);
          } finally {
            setBusy(false);
          }
        }}
      >
        {!user && <GuestName value={guest} onChange={setGuest} />}
        <textarea className="pw-input" rows={2} placeholder={t('Reply…')} value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} />
        <div className="pw-row pw-end">
          <button type="submit" className="pw-btn pw-btn-sm pw-btn-primary" disabled={busy || !body.trim() || (!user && !guest.trim())}>
            <Send size={14} /> {t('Reply')}
          </button>
        </div>
      </form>
    </div>
  );
}
