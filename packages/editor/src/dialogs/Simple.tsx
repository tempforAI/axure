/** Small dialogs: confirm, prompt, about, keyboard shortcuts, master usage, library item, CSV paste. */
import { useMemo, useState } from 'react';
import { masterUsage, type Id } from '@prototyle/core';
import { Button, Dialog, Input, Select, TextArea } from '../components';
import { t, useT } from '../i18n';
import { useDocStore } from '../store';
import { openMaster, openPage, saveSelectionAsLibraryItem } from '../commands';
import { SHORTCUTS } from '../menus/shortcuts';
import { keyLabel } from '../menus/keys';
import { datasetFromCsv } from '../panels/style/RepeaterData';
import { applyToDiagram } from '../store';

export interface Closeable {
  onClose(): void;
}

export function ConfirmDialog({ message, title, ok, cancel, danger, extra, resolve, onClose }: Closeable & { message: string; title?: string; ok?: string; cancel?: string; danger?: boolean; extra?: Array<{ label: string; value: string }>; resolve?(v: string | false): void }) {
  useT();
  const done = (v: string | false) => {
    resolve?.(v);
    onClose();
  };
  return (
    <Dialog
      title={title ?? t('Confirm')}
      onClose={() => done(false)}
      width={420}
      footer={
        <>
          {extra?.map((x) => (
            <Button key={x.value} onClick={() => done(x.value)}>
              {x.label}
            </Button>
          ))}
          <span className="pe-spacer" />
          <Button onClick={() => done(false)}>{cancel ?? t('Cancel')}</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={() => done('ok')}>
            {ok ?? t('OK')}
          </Button>
        </>
      }
    >
      <p className="pe-confirm-text">{message}</p>
    </Dialog>
  );
}

export function PromptDialog({ title, value, label, ok, resolve, onClose }: Closeable & { title: string; value?: string; label?: string; ok?: string; resolve?(v: string | null): void }) {
  useT();
  const [v, setV] = useState(value ?? '');
  const done = (r: string | null) => {
    resolve?.(r);
    onClose();
  };
  return (
    <Dialog
      title={title}
      onClose={() => done(null)}
      width={400}
      footer={
        <>
          <span className="pe-spacer" />
          <Button onClick={() => done(null)}>{t('Cancel')}</Button>
          <Button variant="primary" disabled={!v.trim()} onClick={() => done(v.trim())}>
            {ok ?? t('OK')}
          </Button>
        </>
      }
    >
      {label && <div className="pe-label">{label}</div>}
      <Input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && v.trim() && done(v.trim())} autoFocus aria-label={label ?? title} />
    </Dialog>
  );
}

export function AboutDialog({ onClose }: Closeable) {
  useT();
  return (
    <Dialog title={t('About Prototyle')} onClose={onClose} width={420}>
      <div className="pe-about">
        <svg viewBox="0 0 24 24" width="48" height="48" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" fill="var(--pe-accent)" />
          <path d="M8 16V8h5a3 3 0 0 1 0 6H8" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <h2>Prototyle</h2>
        <p>{t('Interactive prototyping for product teams: wireframes, flows, dynamic panels, repeaters, conditional logic and adaptive views.')}</p>
        <p className="pe-muted">{t('Version {v}', { v: '0.1.0' })}</p>
      </div>
    </Dialog>
  );
}

export function ShortcutsDialog({ onClose }: Closeable) {
  useT();
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const out = new Map<string, typeof SHORTCUTS>();
    for (const s of SHORTCUTS) {
      if (q && !t(s.label).toLowerCase().includes(q.toLowerCase()) && !s.label.toLowerCase().includes(q.toLowerCase())) continue;
      out.set(s.group, [...(out.get(s.group) ?? []), s]);
    }
    return out;
  }, [q]);
  return (
    <Dialog title={t('Keyboard Shortcuts')} onClose={onClose} width={640} tall>
      <Input placeholder={t('Search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Search')} />
      <div className="pe-shortcuts">
        {[...groups].map(([g, list]) => (
          <section key={g}>
            <h4>{t(g)}</h4>
            <table>
              <tbody>
                {list.map((s) => (
                  <tr key={s.id}>
                    <td>{t(s.label)}</td>
                    <td className="pe-keys">
                      {s.keys.map((k) => (
                        <kbd key={k}>{keyLabel(k)}</kbd>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

export function MasterUsageDialog({ masterId, onClose }: Closeable & { masterId: Id }) {
  useT();
  const project = useDocStore((s) => s.project);
  if (!project) return null;
  const m = project.masters[masterId];
  const usage = masterUsage(project, masterId);
  return (
    <Dialog title={t('Master Usage: {name}', { name: m?.name ?? '' })} onClose={onClose} width={440}>
      {!usage.length ? (
        <p className="pe-muted">{t('This master is not used on any page.')}</p>
      ) : (
        <ul className="pe-list">
          {usage.map((u) => (
            <li key={`${u.kind}:${u.id}`}>
              <button
                type="button"
                className="pe-link"
                onClick={() => {
                  if (u.kind === 'page') openPage(u.id);
                  else openMaster(u.id);
                  onClose();
                }}
              >
                {u.kind === 'page' ? project.pages[u.id]?.name : project.masters[u.id]?.name}
              </button>
              <span className="pe-muted"> · {u.kind === 'page' ? t('Page') : t('Master')} · ×{u.count}</span>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

export function LibraryItemDialog({ onClose }: Closeable) {
  useT();
  const project = useDocStore((s) => s.project);
  const [name, setName] = useState(t('New Item'));
  const libs = project?.libraries.filter((l) => l.source === 'project') ?? [];
  const [lib, setLib] = useState(libs[0]?.id ?? '');
  const ok = () => {
    saveSelectionAsLibraryItem(name.trim() || t('New Item'), lib || undefined);
    onClose();
  };
  return (
    <Dialog
      title={t('Save as Library Item')}
      onClose={onClose}
      width={400}
      footer={
        <>
          <span className="pe-spacer" />
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button variant="primary" onClick={ok}>
            {t('Save')}
          </Button>
        </>
      }
    >
      <div className="pe-label">{t('Name')}</div>
      <Input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ok()} aria-label={t('Name')} />
      {libs.length > 0 && (
        <>
          <div className="pe-label">{t('Library')}</div>
          <Select value={lib} options={libs.map((l) => ({ value: l.id, label: l.name }))} onChange={setLib} aria-label={t('Library')} />
        </>
      )}
    </Dialog>
  );
}

export function CsvDialog({ widgetId, onClose }: Closeable & { widgetId: Id }) {
  useT();
  const [text, setText] = useState('');
  const ds = useMemo(() => datasetFromCsv(text), [text]);
  return (
    <Dialog
      title={t('Paste CSV Data')}
      onClose={onClose}
      width={560}
      footer={
        <>
          <span className="pe-muted">{t('{rows} rows, {cols} columns', { rows: ds.rows.length, cols: ds.columns.length })}</span>
          <span className="pe-spacer" />
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button
            variant="primary"
            disabled={!ds.columns.length}
            onClick={() => {
              applyToDiagram(t('Import CSV'), (d) => {
                const w = d.widgets[widgetId];
                if (w) w.props.dataset = ds;
              });
              onClose();
            }}
          >
            {t('Import')}
          </Button>
        </>
      }
    >
      <p className="pe-hint">{t('The first row is used as column names.')}</p>
      <TextArea rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Name,Price\nApple,3\nPear,4'} aria-label={t('CSV data')} />
    </Dialog>
  );
}
