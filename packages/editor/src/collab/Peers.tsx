/** Avatars of collaborators currently in the project (toolbar). */
import { useCollab } from './store';
import { Avatar } from './CommentThread';
import { openPage } from '../commands';
import { t, useT } from '../i18n';

export function PeerAvatars() {
  useT();
  const peers = useCollab((s) => s.peers);
  const joined = useCollab((s) => s.joined);
  if (!joined || !peers.length) return null;
  const unique = [...new Map(peers.map((p) => [p.userId, p])).values()];
  return (
    <div className="pe-peers" aria-label={t('Collaborators')}>
      {unique.slice(0, 5).map((p) => (
        <button key={p.clientId} type="button" className="pe-peer" style={{ borderColor: p.color }} title={t('{name} — click to follow', { name: p.name })} onClick={() => p.pageId && openPage(p.pageId)}>
          <Avatar name={p.name} url={p.avatarUrl} color={p.color} size={24} />
        </button>
      ))}
      {unique.length > 5 && <span className="pe-peer-more">+{unique.length - 5}</span>}
    </div>
  );
}
