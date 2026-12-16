import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail, Trash2, UserPlus, Users } from 'lucide-react';
import { ROLES, type Role } from '@prototyle/api';
import { ConfirmDialog } from '../../components/Modal';
import { CreateTeamDialog } from '../../components/WorkspaceSwitcher';
import { Avatar, Badge, Empty, Field, Spinner } from '../../components/ui';
import { useT } from '../../i18n';
import { reportError } from '../../lib/errors';
import { formatDate } from '../../lib/format';
import { planName } from '../../lib/plans';
import { useAuth, useWorkspace } from '../../store/auth';
import { toast } from '../../store/ui';
import { LoadError, Section, SettingsPage, useCanManage, useLoad } from './common';

export function roleLabel(r: Role, t: (k: string) => string): string {
  return { owner: t('Owner'), admin: t('Admin'), editor: t('Editor'), commenter: t('Commenter'), viewer: t('Viewer') }[r];
}

function parseEmails(raw: string): string[] {
  return [...new Set(raw.split(/[\s,;，；]+/).map((s) => s.trim().toLowerCase()).filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)))];
}

export function WorkspaceSettings() {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const me = useAuth((s) => s.user)!;
  const reloadWorkspaces = useAuth((s) => s.reloadWorkspaces);
  const ws = useWorkspace()!;
  const canAdmin = useCanManage('admin');
  const isOwner = ws.role === 'owner';
  const navigate = useNavigate();
  const [name, setName] = useState(ws.name);
  const [slug, setSlug] = useState(ws.slug);
  const [saving, setSaving] = useState(false);
  const [emails, setEmails] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('editor');
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState<{ userId: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [creatingTeam, setCreatingTeam] = useState(false);
  const members = useLoad(() => api.members(ws.id), [api, ws.id]);
  const invitations = useLoad(() => (canAdmin && ws.kind === 'team' ? api.invitations(ws.id) : Promise.resolve([])), [api, ws.id, canAdmin, ws.kind]);

  useEffect(() => {
    setName(ws.name);
    setSlug(ws.slug);
  }, [ws.id, ws.name, ws.slug]);

  const assignable = ROLES.filter((r) => r !== 'owner' || isOwner);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateWorkspace(ws.id, { name: name.trim(), slug: slug.trim() });
      await reloadWorkspaces();
      toast(t('Workspace saved.'), 'success');
    } catch (err) {
      reportError(err);
    } finally {
      setSaving(false);
    }
  };

  const invite = async (e: FormEvent) => {
    e.preventDefault();
    const list = parseEmails(emails);
    if (!list.length) {
      toast(t('Enter at least one valid email address.'), 'error');
      return;
    }
    setInviting(true);
    try {
      await api.invite(ws.id, list, inviteRole);
      setEmails('');
      toast(t('Invitations sent to {n} people.', { n: list.length }), 'success');
      await invitations.reload();
    } catch (err) {
      reportError(err);
    } finally {
      setInviting(false);
    }
  };

  return (
    <SettingsPage title={t('Workspace')} description={t('Manage {name} and its members.', { name: ws.kind === 'personal' ? t('your personal workspace') : ws.name })}>
      <Section title={t('General')}>
        <form className="pw-form pw-narrow" onSubmit={save}>
          <Field label={t('Workspace name')} htmlFor="ws-name">
            <input id="ws-name" className="pw-input" required maxLength={80} disabled={!canAdmin} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t('URL slug')} htmlFor="ws-slug" hint={t('Lowercase letters, numbers and dashes.')}>
            <input id="ws-slug" className="pw-input" required pattern="[a-z0-9][a-z0-9-]{1,62}" disabled={!canAdmin} value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} />
          </Field>
          <div className="pw-row">
            <Badge tone="blue">{planName(ws.plan)}</Badge>
            {ws.kind === 'team' && <span className="pw-muted">{t('{used} of {seats} seats used', { used: ws.seatsUsed, seats: ws.seats })}</span>}
          </div>
          {canAdmin && (
            <div>
              <button type="submit" className="pw-btn pw-btn-primary" disabled={saving}>
                {saving && <Spinner size={15} />} {t('Save changes')}
              </button>
            </div>
          )}
        </form>
      </Section>

      {ws.kind === 'personal' ? (
        <Section title={t('Members')}>
          <Empty
            icon={<Users size={28} />}
            title={t('Collaborate with a team')}
            action={
              <button type="button" className="pw-btn pw-btn-primary" onClick={() => setCreatingTeam(true)}>
                {t('Create team')}
              </button>
            }
          >
            {t('Personal workspaces are just for you. Create a team workspace to invite people, assign roles and co-edit in real time.')}
          </Empty>
        </Section>
      ) : (
        <>
          {canAdmin && (
            <Section title={t('Invite people')} description={t('They will get an email with a link to join.')}>
              <form className="pw-form" onSubmit={invite}>
                <Field label={t('Email addresses')} htmlFor="inv-emails" hint={t('Separate multiple addresses with commas or new lines.')}>
                  <textarea id="inv-emails" className="pw-input" rows={2} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="alex@example.com, sam@example.com" />
                </Field>
                <div className="pw-row">
                  <select className="pw-select" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Role)} aria-label={t('Role')}>
                    {assignable
                      .filter((r) => r !== 'owner')
                      .map((r) => (
                        <option key={r} value={r}>
                          {roleLabel(r, t)}
                        </option>
                      ))}
                  </select>
                  <button type="submit" className="pw-btn pw-btn-primary" disabled={inviting || !emails.trim()}>
                    <UserPlus size={15} /> {t('Send invitations')}
                  </button>
                </div>
              </form>
            </Section>
          )}
          <Section title={t('Members')} description={t('Roles: owners and admins manage the workspace and billing; editors edit projects; commenters and viewers can only review.')}>
            {members.error && <LoadError error={members.error} onRetry={() => void members.reload()} />}
            {members.loading && !members.data ? (
              <Spinner />
            ) : (
              <div className="pw-table-scroll">
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>{t('Member')}</th>
                      <th>{t('Role')}</th>
                      <th className="pw-hide-sm">{t('Joined')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {(members.data ?? []).map((m) => {
                      const self = m.userId === me.id;
                      const editable = canAdmin && !self && (m.role !== 'owner' || isOwner);
                      return (
                        <tr key={m.userId}>
                          <td>
                            <div className="pw-member">
                              <Avatar name={m.name} url={m.avatarUrl} size={30} />
                              <div>
                                <b>
                                  {m.name} {self && <Badge>{t('You')}</Badge>}
                                </b>
                                <small className="pw-muted">{m.email}</small>
                              </div>
                            </div>
                          </td>
                          <td>
                            {editable ? (
                              <select
                                className="pw-select pw-select-sm"
                                value={m.role}
                                aria-label={t('Role of {name}', { name: m.name })}
                                onChange={async (e) => {
                                  const role = e.target.value as Role;
                                  try {
                                    const updated = await api.updateMember(ws.id, m.userId, role);
                                    members.setData((list) => (list ?? []).map((x) => (x.userId === m.userId ? { ...x, ...updated } : x)));
                                    toast(t('Role updated.'), 'success');
                                  } catch (err) {
                                    reportError(err);
                                  }
                                }}
                              >
                                {assignable.map((r) => (
                                  <option key={r} value={r}>
                                    {roleLabel(r, t)}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              roleLabel(m.role, t)
                            )}
                          </td>
                          <td className="pw-hide-sm">{formatDate(m.joinedAt)}</td>
                          <td className="pw-right">
                            {(editable || (self && m.role !== 'owner')) && (
                              <button type="button" className="pw-btn pw-btn-sm" onClick={() => setRemoving({ userId: m.userId, name: self ? t('yourself') : m.name })}>
                                {self ? t('Leave') : t('Remove')}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
          {canAdmin && (
            <Section title={t('Pending invitations')}>
              {invitations.error && <LoadError error={invitations.error} onRetry={() => void invitations.reload()} />}
              {(invitations.data ?? []).filter((i) => !i.accepted).length === 0 ? (
                <p className="pw-muted">{t('No pending invitations.')}</p>
              ) : (
                <div className="pw-list">
                  {(invitations.data ?? [])
                    .filter((i) => !i.accepted)
                    .map((inv) => (
                      <div key={inv.id} className="pw-list-row">
                        <Mail size={18} className="pw-muted" />
                        <span className="pw-grow">
                          <b>{inv.email}</b>
                          <small className="pw-muted">
                            {roleLabel(inv.role, t)} · {t('Expires {date}', { date: formatDate(inv.expiresAt) })}
                          </small>
                        </span>
                        <button
                          type="button"
                          className="pw-btn pw-btn-sm"
                          onClick={async () => {
                            try {
                              await api.revokeInvitation(ws.id, inv.id);
                              invitations.setData((list) => (list ?? []).filter((x) => x.id !== inv.id));
                            } catch (err) {
                              reportError(err);
                            }
                          }}
                        >
                          {t('Revoke')}
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </Section>
          )}
          {isOwner && (
            <Section title={t('Delete workspace')} description={t('Deletes all projects, shares, comments and connectors in this workspace.')} danger>
              <button type="button" className="pw-btn pw-btn-danger" onClick={() => setDeleting(true)}>
                <Trash2 size={15} /> {t('Delete workspace')}
              </button>
            </Section>
          )}
        </>
      )}

      {removing && (
        <ConfirmDialog
          title={removing.userId === me.id ? t('Leave workspace?') : t('Remove member?')}
          message={removing.userId === me.id ? t('You will lose access to {ws}.', { ws: ws.name }) : t('{name} will lose access to {ws}.', { name: removing.name, ws: ws.name })}
          confirmLabel={removing.userId === me.id ? t('Leave') : t('Remove')}
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            try {
              await api.removeMember(ws.id, removing.userId);
              if (removing.userId === me.id) {
                await reloadWorkspaces();
                navigate('/app');
              } else members.setData((list) => (list ?? []).filter((x) => x.userId !== removing.userId));
            } catch (err) {
              reportError(err);
            } finally {
              setRemoving(null);
            }
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={t('Delete workspace?')}
          message={t('“{name}” and everything in it will be permanently deleted. Active subscriptions are cancelled.', { name: ws.name })}
          confirmLabel={t('Delete workspace')}
          danger
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            try {
              await api.deleteWorkspace(ws.id);
              await reloadWorkspaces();
              toast(t('Workspace deleted.'), 'success');
              navigate('/app');
            } catch (err) {
              reportError(err);
            } finally {
              setDeleting(false);
            }
          }}
        />
      )}
      {creatingTeam && <CreateTeamDialog onClose={() => setCreatingTeam(false)} />}
    </SettingsPage>
  );
}

