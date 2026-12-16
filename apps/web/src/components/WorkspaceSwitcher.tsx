import { useState, type FormEvent } from 'react';
import clsx from 'clsx';
import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import { useT } from '../i18n';
import { reportError } from '../lib/errors';
import { planName } from '../lib/plans';
import { useAuth, useWorkspace } from '../store/auth';
import { toast } from '../store/ui';
import { Modal } from './Modal';
import { Avatar, Dropdown, Field } from './ui';

export function CreateTeamDialog({ onClose }: { onClose(): void }) {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const reload = useAuth((s) => s.reloadWorkspaces);
  const setWorkspace = useAuth((s) => s.setWorkspace);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const ws = await api.createWorkspace(name.trim());
      await reload();
      setWorkspace(ws.id);
      toast(t('Team “{name}” created.', { name: ws.name }), 'success');
      onClose();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={t('Create a team')} onClose={onClose}>
      <form onSubmit={submit} className="pw-form">
        <p className="pw-muted">{t('Teams share projects, libraries and connectors. You can invite people after creating it.')}</p>
        <Field label={t('Team name')} htmlFor="team-name">
          <input id="team-name" className="pw-input" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="pw-row pw-end">
          <button type="button" className="pw-btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button type="submit" className="pw-btn pw-btn-primary" disabled={busy || !name.trim()}>
            {t('Create team')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function WorkspaceSwitcher() {
  const t = useT();
  const workspaces = useAuth((s) => s.workspaces);
  const setWorkspace = useAuth((s) => s.setWorkspace);
  const current = useWorkspace();
  const [creating, setCreating] = useState(false);
  if (!current) return null;
  return (
    <>
      <Dropdown
        align="left"
        className="pw-ws-switcher"
        trigger={(_o, toggle) => (
          <button type="button" className="pw-ws-btn" onClick={toggle} aria-label={t('Switch workspace')}>
            <Avatar name={current.name} url={current.avatarUrl} size={28} />
            <span className="pw-ws-name">
              <b>{current.kind === 'personal' ? t('Personal') : current.name}</b>
              <small>{planName(current.plan)}</small>
            </span>
            <ChevronsUpDown size={15} />
          </button>
        )}
      >
        {(close) => (
          <div className="pw-menu-list">
            <div className="pw-menu-title">{t('Workspaces')}</div>
            {workspaces.map((w) => (
              <button
                key={w.id}
                type="button"
                className={clsx(w.id === current.id && 'pw-active')}
                onClick={() => {
                  setWorkspace(w.id);
                  close();
                }}
              >
                <Avatar name={w.name} url={w.avatarUrl} size={22} />
                <span className="pw-grow">{w.kind === 'personal' ? t('Personal') : w.name}</span>
                <small className="pw-muted">{planName(w.plan)}</small>
                {w.id === current.id && <Check size={15} />}
              </button>
            ))}
            <hr />
            <button
              type="button"
              onClick={() => {
                close();
                setCreating(true);
              }}
            >
              <Plus size={16} /> {t('Create team')}
            </button>
          </div>
        )}
      </Dropdown>
      {creating && <CreateTeamDialog onClose={() => setCreating(false)} />}
    </>
  );
}
