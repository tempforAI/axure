/** Comment thread UI shared by the comments panel and canvas pin popovers. */
import clsx from 'clsx';
import { Check, MoreHorizontal, RotateCcw, SmilePlus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Comment } from '@prototyle/api';
import { Button, Dropdown } from '../components';
import { getLocale, t, useT } from '../i18n';
import { addComment, currentUserId, deleteComment, editComment, reactComment, resolveComment, searchMentions } from './session';
import { colorFor, initials, repliesOf, useCollab } from './store';

export const REACTIONS = ['👍', '❤️', '🎉', '😄', '👀', '✅'];

export function Avatar({ name, url, color, size = 24, title }: { name: string; url?: string | null; color?: string; size?: number; title?: string }) {
  return (
    <span className="pe-avatar" title={title ?? name} style={{ width: size, height: size, background: url ? undefined : color ?? colorFor(name), fontSize: size * 0.42 }}>
      {url ? <img src={url} alt="" /> : initials(name)}
    </span>
  );
}

export function timeAgo(iso: string): string {
  const d = new Date(iso);
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return t('just now');
  if (s < 3600) return t('{n} min ago', { n: Math.floor(s / 60) });
  if (s < 86400) return t('{n} h ago', { n: Math.floor(s / 3600) });
  return d.toLocaleDateString(getLocale());
}

/** Textarea with @mention autocomplete. */
export function MentionInput({ value, onChange, onSubmit, placeholder, autoFocus }: { value: string; onChange(v: string): void; onSubmit(): void; placeholder?: string; autoFocus?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [items, setItems] = useState<Array<{ userId: string; name: string; email: string | null }>>([]);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (query === null) return setItems([]);
    let live = true;
    const h = setTimeout(() => {
      void searchMentions(query).then((r) => live && (setItems(r.slice(0, 8)), setIndex(0)));
    }, 150);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [query]);
  const detect = (text: string, caret: number) => {
    const m = /(^|\s)@([^\s@]*)$/.exec(text.slice(0, caret));
    setQuery(m ? m[2]! : null);
  };
  const pick = (name: string) => {
    const el = ref.current!;
    const caret = el.selectionStart ?? value.length;
    const before = value.slice(0, caret).replace(/@([^\s@]*)$/, `@${name} `);
    const next = before + value.slice(caret);
    onChange(next);
    setQuery(null);
    requestAnimationFrame(() => {
      el.focus();
      el.selectionStart = el.selectionEnd = before.length;
    });
  };
  return (
    <div className="pe-mention">
      <textarea
        ref={ref}
        className="pe-input pe-comment-input"
        value={value}
        placeholder={placeholder}
        autoFocus={autoFocus}
        rows={2}
        onChange={(e) => {
          onChange(e.target.value);
          detect(e.target.value, e.target.selectionStart ?? e.target.value.length);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (items.length && query !== null) {
            if (e.key === 'ArrowDown') return e.preventDefault(), setIndex((index + 1) % items.length);
            if (e.key === 'ArrowUp') return e.preventDefault(), setIndex((index - 1 + items.length) % items.length);
            if (e.key === 'Enter' || e.key === 'Tab') return e.preventDefault(), pick(items[index]!.name);
            if (e.key === 'Escape') return e.preventDefault(), setQuery(null);
          }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onSubmit();
          }
        }}
      />
      {query !== null && items.length > 0 && (
        <div className="pe-mention-list" role="listbox">
          {items.map((m, i) => (
            <button key={m.userId} type="button" role="option" aria-selected={i === index} className={clsx('pe-mention-item', i === index && 'pe-active')} onMouseDown={(e) => (e.preventDefault(), pick(m.name))}>
              <Avatar name={m.name} size={18} />
              <span>{m.name}</span>
              {m.email && <span className="pe-muted">{m.email}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Body({ text }: { text: string }) {
  const parts = text.split(/(@[^\s@]+(?: [A-Z][^\s@]*)?)/g);
  return (
    <div className="pe-comment-body">
      {parts.map((p, i) => (p.startsWith('@') ? <span key={i} className="pe-mention-tag">{p}</span> : p))}
    </div>
  );
}

function CommentItem({ c, canEdit }: { c: Comment; canEdit: boolean }) {
  useT();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(c.body);
  const [react, setReact] = useState(false);
  const me = currentUserId();
  const own = me && c.authorId === me;
  return (
    <div className="pe-comment">
      <div className="pe-comment-meta">
        <Avatar name={c.authorName} url={c.authorAvatar} size={22} />
        <span className="pe-comment-author">{c.authorName}</span>
        <span className="pe-muted">{timeAgo(c.createdAt)}</span>
        <span className="pe-spacer" />
        {(own || canEdit) && (
          <Dropdown
            className="pe-icon-btn"
            title={t('More')}
            trigger={<MoreHorizontal size={14} />}
            items={[
              ...(own ? [{ label: t('Edit'), onSelect: () => setEditing(true) }] : []),
              { label: t('Delete'), danger: true, onSelect: () => void deleteComment(c.id) },
            ]}
          />
        )}
      </div>
      {editing ? (
        <div>
          <MentionInput value={text} onChange={setText} autoFocus onSubmit={() => (void editComment(c.id, text), setEditing(false))} />
          <div className="pe-row pe-gap pe-end">
            <Button size="sm" onClick={() => (setEditing(false), setText(c.body))}>
              {t('Cancel')}
            </Button>
            <Button size="sm" variant="primary" onClick={() => (void editComment(c.id, text), setEditing(false))}>
              {t('Save')}
            </Button>
          </div>
        </div>
      ) : (
        <Body text={c.body} />
      )}
      <div className="pe-reactions">
        {Object.entries(c.reactions ?? {})
          .filter(([, users]) => users.length)
          .map(([emoji, users]) => (
            <button key={emoji} type="button" className={clsx('pe-reaction', me && users.includes(me) && 'pe-active')} onClick={() => void reactComment(c.id, emoji)}>
              {emoji} {users.length}
            </button>
          ))}
        <span className="pe-react-wrap">
          <button type="button" className="pe-icon-btn" title={t('Add reaction')} onClick={() => setReact(!react)}>
            <SmilePlus size={13} />
          </button>
          {react && (
            <span className="pe-react-pop">
              {REACTIONS.map((r) => (
                <button key={r} type="button" onClick={() => (void reactComment(c.id, r), setReact(false))}>
                  {r}
                </button>
              ))}
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

export function CommentThreadView({ thread, compact }: { thread: Comment; compact?: boolean }) {
  useT();
  const comments = useCollab((s) => s.comments);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const replies = repliesOf(comments, thread.id);
  const submit = async () => {
    if (!reply.trim() || busy) return;
    setBusy(true);
    const ok = await addComment({ pageId: thread.pageId, parentId: thread.id, body: reply.trim() });
    setBusy(false);
    if (ok) setReply('');
  };
  return (
    <div className={clsx('pe-thread', compact && 'pe-compact', thread.resolved && 'pe-resolved')}>
      <div className="pe-thread-head">
        <span className="pe-pin-num">{thread.number ?? '•'}</span>
        <span className="pe-spacer" />
        <button type="button" className="pe-icon-btn" title={thread.resolved ? t('Reopen') : t('Resolve')} onClick={() => void resolveComment(thread.id, !thread.resolved)}>
          {thread.resolved ? <RotateCcw size={14} /> : <Check size={14} />}
        </button>
      </div>
      <CommentItem c={thread} canEdit={false} />
      {replies.map((r) => (
        <CommentItem key={r.id} c={r} canEdit={false} />
      ))}
      <MentionInput value={reply} onChange={setReply} onSubmit={() => void submit()} placeholder={t('Reply… (@ to mention)')} />
      {reply.trim() && (
        <div className="pe-row pe-end">
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void submit()}>
            {t('Reply')}
          </Button>
        </div>
      )}
    </div>
  );
}

export function CommentComposerBox({ onDone }: { onDone(): void }) {
  useT();
  const composer = useCollab((s) => s.composer);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  if (!composer) return null;
  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await addComment({ ...composer, body: text.trim() });
    setBusy(false);
    if (ok) {
      setText('');
      useCollab.setState({ composer: null });
      onDone();
    }
  };
  return (
    <div className="pe-comment-composer" onPointerDown={(e) => e.stopPropagation()}>
      <MentionInput value={text} onChange={setText} onSubmit={() => void submit()} placeholder={t('Add a comment… (@ to mention)')} autoFocus />
      <div className="pe-row pe-gap pe-end">
        <Button size="sm" onClick={() => (useCollab.setState({ composer: null }), onDone())}>
          {t('Cancel')}
        </Button>
        <Button size="sm" variant="primary" disabled={!text.trim() || busy} onClick={() => void submit()}>
          {t('Comment')}
        </Button>
      </div>
    </div>
  );
}
