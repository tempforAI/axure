/** Find & Replace across widget text and names (current page or whole project). */
import { useMemo, useState } from 'react';
import { getDiagram, type DiagramRef, type Id, type Project } from '@prototyle/core';
import { Button, Checkbox, Dialog, Input, Select } from '../components';
import { t, useT } from '../i18n';
import { apply, select, useDocStore, useViewport, widgetLabel, zoomToRect } from '../store';
import { openDiagramRef } from '../store';
import { absoluteRect } from '@prototyle/core';
import type { Closeable } from './Simple';

export interface FindHit {
  ref: DiagramRef;
  widgetId: Id;
  field: 'text' | 'name';
  value: string;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildMatcher(query: string, opts: { caseSensitive: boolean; wholeWord: boolean }): RegExp | null {
  if (!query) return null;
  const body = opts.wholeWord ? `\\b${escapeRe(query)}\\b` : escapeRe(query);
  return new RegExp(body, opts.caseSensitive ? 'g' : 'gi');
}

export function findInProject(project: Project, re: RegExp, scope: 'page' | 'all', current: DiagramRef | null, names: boolean): FindHit[] {
  const refs: DiagramRef[] =
    scope === 'page' && current
      ? [current]
      : [...Object.values(project.pages).filter((p) => p.kind === 'page').map((p) => ({ kind: 'page' as const, id: p.id })), ...Object.values(project.masters).filter((m) => m.kind === 'master').map((m) => ({ kind: 'master' as const, id: m.id }))];
  const hits: FindHit[] = [];
  for (const ref of refs) {
    const d = getDiagram(project, ref);
    if (!d) continue;
    for (const w of Object.values(d.widgets)) {
      re.lastIndex = 0;
      if (w.text && re.test(w.text)) hits.push({ ref, widgetId: w.id, field: 'text', value: w.text });
      re.lastIndex = 0;
      if (names && w.name && re.test(w.name)) hits.push({ ref, widgetId: w.id, field: 'name', value: w.name });
    }
  }
  return hits;
}

export function FindDialog({ onClose }: Closeable) {
  useT();
  const project = useDocStore((s) => s.project);
  const readOnly = useDocStore((s) => s.readOnly);
  const dref = useViewport((s) => s.diagram);
  const [q, setQ] = useState('');
  const [rep, setRep] = useState('');
  const [scope, setScope] = useState<'page' | 'all'>('page');
  const [caseSensitive, setCase] = useState(false);
  const [wholeWord, setWhole] = useState(false);
  const [names, setNames] = useState(true);
  const re = useMemo(() => buildMatcher(q, { caseSensitive, wholeWord }), [q, caseSensitive, wholeWord]);
  const hits = useMemo(() => (project && re ? findInProject(project, re, scope, dref, names) : []), [project, re, scope, dref, names]);
  if (!project) return null;
  const go = (h: FindHit) => {
    openDiagramRef(h.ref);
    select([h.widgetId]);
    const d = getDiagram(project, h.ref);
    if (d?.widgets[h.widgetId]) zoomToRect(absoluteRect(d, h.widgetId), Math.max(1, useViewport.getState().zoom));
  };
  const replace = (list: FindHit[]) => {
    if (!re) return;
    apply(t('Replace'), (p) => {
      for (const h of list) {
        const d = getDiagram(p as Project, h.ref);
        const w = d?.widgets[h.widgetId];
        if (!w) continue;
        re.lastIndex = 0;
        if (h.field === 'text') w.text = w.text.replace(re, rep);
        else w.name = w.name.replace(re, rep);
      }
    });
  };
  const diagramName = (ref: DiagramRef) => getDiagram(project, ref)?.name ?? '';
  return (
    <Dialog title={t('Find & Replace')} onClose={onClose} width={560} tall>
      <div className="pe-find">
        <Input autoFocus placeholder={t('Find')} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && hits[0] && go(hits[0])} aria-label={t('Find')} />
        {!readOnly && <Input placeholder={t('Replace with')} value={rep} onChange={(e) => setRep(e.target.value)} aria-label={t('Replace with')} />}
        <div className="pe-row pe-gap pe-wrap">
          <Select value={scope} options={[{ value: 'page', label: t('Current page') }, { value: 'all', label: t('All pages and masters') }]} onChange={(v) => setScope(v as 'page' | 'all')} aria-label={t('Scope')} />
          <Checkbox checked={caseSensitive} label={t('Match case')} onChange={setCase} />
          <Checkbox checked={wholeWord} label={t('Whole word')} onChange={setWhole} />
          <Checkbox checked={names} label={t('Widget names')} onChange={setNames} />
        </div>
        <div className="pe-row pe-gap">
          <span className="pe-muted">{q ? t('{n} results', { n: hits.length }) : ''}</span>
          <span className="pe-spacer" />
          {!readOnly && (
            <Button disabled={!hits.length} onClick={() => replace(hits)}>
              {t('Replace All')}
            </Button>
          )}
        </div>
        <ul className="pe-list pe-find-results">
          {hits.map((h, i) => {
            const d = getDiagram(project, h.ref);
            const w = d?.widgets[h.widgetId];
            return (
              <li key={`${h.ref.id}:${h.widgetId}:${h.field}:${i}`}>
                <button type="button" className="pe-find-hit" onClick={() => go(h)}>
                  <span className="pe-find-where">
                    {scope === 'all' && <span className="pe-muted">{diagramName(h.ref)} › </span>}
                    {w ? widgetLabel(w) : h.widgetId}
                    {h.field === 'name' && <span className="pe-muted"> ({t('name')})</span>}
                  </span>
                  <span className="pe-find-text">{h.value.slice(0, 120)}</span>
                </button>
                {!readOnly && (
                  <button type="button" className="pe-link" onClick={() => replace([h])}>
                    {t('Replace')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </Dialog>
  );
}
