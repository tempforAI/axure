import { describeAction, describeCondition, pageTree, PAGE_EVENTS, WIDGET_EVENTS, getWidgetDefinition, type Diagram, type Interaction, type Project, type Widget } from '@prototyle/core';
import { renderDiagramStatic, diagramBounds } from '../render/diagram';
import { escapeHtml } from '../sanitize';

export interface SpecOptions {
  title?: string;
  /** Embed a static wireframe of each page and master (needs a DOM). Default: true when a DOM exists. */
  includeScreenshots?: boolean;
  /** Maximum screenshot width in CSS pixels. */
  screenshotWidth?: number;
  includeMasters?: boolean;
  /** Only widgets with notes or interactions are listed when false (default). */
  listAllWidgets?: boolean;
}

const EVENT_LABELS: Record<string, string> = Object.fromEntries([...WIDGET_EVENTS, ...PAGE_EVENTS].map((e) => [e.event, e.label]));

function eventLabel(event: string): string {
  if (event.startsWith('custom:')) return `Master event “${event.slice(7)}”`;
  return EVENT_LABELS[event] ?? event;
}

function nameLookup(project: Project, d: Diagram) {
  return (id: string): string => {
    if (id === 'page') return 'page';
    const w = d.widgets[id];
    if (w) return w.name || getWidgetDefinition(w.type).label;
    for (const m of Object.values(project.masters)) {
      const mw = m.widgets[id];
      if (mw) return mw.name || getWidgetDefinition(mw.type).label;
    }
    return '(missing widget)';
  };
}

function interactionsHtml(project: Project, d: Diagram, interactions: Interaction[]): string {
  if (!interactions?.length) return '';
  const nameOf = nameLookup(project, d);
  const pageName = (id: string) => project.pages[id]?.name ?? '(missing page)';
  const items = interactions
    .map((inter) => {
      const cases = inter.cases
        .map((c, i) => {
          const cond = describeCondition(c.condition, nameOf);
          const head = cond ? `${i > 0 && c.elseIf ? 'Else if' : 'If'} ${cond}` : i > 0 && c.elseIf && inter.cases.slice(0, i).some((p) => p.condition) ? 'Else' : '';
          const actions = c.actions.map((a) => `<li>${escapeHtml(describeAction(a, nameOf, pageName))}</li>`).join('');
          const label = [c.name, head].filter(Boolean).map(escapeHtml).join(' — ');
          return `<li class="case"><span class="case-name">${label}</span>${actions ? `<ul class="actions">${actions}</ul>` : ''}</li>`;
        })
        .join('');
      return `<li><span class="event">${escapeHtml(eventLabel(inter.event))}</span><ol class="cases">${cases}</ol></li>`;
    })
    .join('');
  return `<ul class="interactions">${items}</ul>`;
}

function notesHtml(project: Project, notes: Record<string, string> | undefined): string {
  if (!notes) return '';
  const fields = project.noteFields ?? [];
  const rows: string[] = [];
  for (const f of fields) if (notes[f.id]?.trim()) rows.push(`<div class="note"><span class="note-name">${escapeHtml(f.name)}</span><div class="note-text">${escapeHtml(notes[f.id]!)}</div></div>`);
  for (const [k, v] of Object.entries(notes)) if (!fields.some((f) => f.id === k) && v?.trim()) rows.push(`<div class="note"><span class="note-name">${escapeHtml(k)}</span><div class="note-text">${escapeHtml(v)}</div></div>`);
  return rows.join('');
}

function screenshotHtml(project: Project, d: Diagram, maxWidth: number): string {
  if (typeof document === 'undefined') return '';
  try {
    const node = renderDiagramStatic(project, d, { mode: 'export' });
    const b = diagramBounds(project, d);
    const width = Math.max(1, b.x + b.width);
    const height = Math.max(1, b.y + b.height);
    const s = Math.min(1, maxWidth / width);
    node.style.transform = `scale(${s})`;
    node.style.transformOrigin = '0 0';
    return `<div class="shot" style="width:${Math.ceil(width * s)}px;height:${Math.ceil(height * s)}px">${node.outerHTML}</div>`;
  } catch {
    return '';
  }
}

function widgetRows(project: Project, d: Diagram, all: boolean): string {
  const fields = project.noteFields ?? [];
  const widgets = Object.values(d.widgets).filter((w) => all || w.interactions?.length || Object.values(w.notes ?? {}).some((v) => v?.trim()));
  if (!widgets.length) return '';
  const order = new Map<string, number>();
  let i = 0;
  const visit = (ids: string[]) => {
    for (const id of ids) {
      const w = d.widgets[id];
      if (!w) continue;
      order.set(id, i++);
      visit(w.childIds ?? []);
      for (const s of w.props.states ?? []) visit(s.childIds);
      visit(w.props.itemChildIds ?? []);
    }
  };
  visit(d.rootIds);
  widgets.sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
  const head = `<tr><th>#</th><th>Widget</th><th>Type</th>${fields.map((f) => `<th>${escapeHtml(f.name)}</th>`).join('')}<th>Interactions</th></tr>`;
  const rows = widgets
    .map((w: Widget, n) => {
      const notes = fields.map((f) => `<td>${escapeHtml(w.notes?.[f.id] ?? '')}</td>`).join('');
      return `<tr><td>${n + 1}</td><td><b>${escapeHtml(w.name || '—')}</b></td><td>${escapeHtml(getWidgetDefinition(w.type).label)}</td>${notes}<td>${interactionsHtml(project, d, w.interactions)}</td></tr>`;
    })
    .join('');
  return `<table class="widgets"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
}

function diagramSection(project: Project, d: Diagram, kind: 'page' | 'master', anchor: string, opts: Required<Pick<SpecOptions, 'includeScreenshots' | 'screenshotWidth' | 'listAllWidgets'>>): string {
  const parts: string[] = [`<section class="diagram" id="${anchor}"><h2>${escapeHtml(d.name)}</h2>`];
  if (opts.includeScreenshots) parts.push(screenshotHtml(project, d, opts.screenshotWidth));
  const notes = notesHtml(project, d.notes);
  if (notes) parts.push(`<h3>${kind === 'page' ? 'Page' : 'Master'} notes</h3>${notes}`);
  const inter = interactionsHtml(project, d, d.interactions);
  if (inter) parts.push(`<h3>${kind === 'page' ? 'Page' : 'Master'} interactions</h3>${inter}`);
  const rows = widgetRows(project, d, opts.listAllWidgets);
  if (rows) parts.push(`<h3>Widgets</h3>${rows}`);
  if (!notes && !inter && !rows) parts.push('<p class="muted">No notes or interactions.</p>');
  parts.push('</section>');
  return parts.join('\n');
}

const SPEC_CSS = `
body{margin:0;font:14px/1.55 Inter,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:#1f2329;background:#fff}
main{max-width:1100px;margin:0 auto;padding:40px 32px 80px}
h1{font-size:30px;margin:0 0 6px}h2{font-size:22px;margin:0 0 14px;padding-top:10px;border-top:1px solid #e6e8eb}h3{font-size:15px;margin:22px 0 8px;color:#3b4049}
.muted{color:#8f959e}.toc{columns:2;padding-left:18px}.toc a{color:#2f5fe0;text-decoration:none}
.diagram{margin-top:42px;page-break-before:always}
.shot{position:relative;overflow:hidden;border:1px solid #e6e8eb;border-radius:8px;margin:8px 0 12px;background:#fff}.shot>.pty-static{position:absolute;left:0;top:0}
table{border-collapse:collapse;width:100%;font-size:13px}th,td{border:1px solid #e6e8eb;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f7f8fa;font-weight:600}
.note{margin:6px 0}.note-name{font-weight:600;color:#646a73;font-size:12px}.note-text{white-space:pre-wrap}
.interactions{margin:0;padding-left:16px}.event{font-weight:600}.cases{margin:2px 0 6px;padding-left:18px}.case-name{color:#646a73}.actions{margin:2px 0;padding-left:16px}
@media print{main{padding:0}.diagram{page-break-before:always}}
`;

/** HTML specification document: pages, notes and interactions in plain language. */
export function generateSpecification(project: Project, opts: SpecOptions = {}): string {
  const o = {
    includeScreenshots: opts.includeScreenshots ?? typeof document !== 'undefined',
    screenshotWidth: opts.screenshotWidth ?? 1000,
    listAllWidgets: !!opts.listAllWidgets,
  };
  const title = opts.title ?? `${project.name} — Specification`;
  const pages = pageTree(project.pages);
  const toc = pages
    .map(({ item, depth }) => (item.kind === 'folder' ? `<li style="margin-left:${depth * 14}px" class="muted">${escapeHtml(item.name)}</li>` : `<li style="margin-left:${depth * 14}px"><a href="#page-${escapeHtml(item.id)}">${escapeHtml(item.name)}</a></li>`))
    .join('');
  const sections = pages
    .filter(({ item }) => item.kind === 'page')
    .map(({ item }) => diagramSection(project, item, 'page', `page-${escapeHtml(item.id)}`, o))
    .join('\n');
  const masters =
    opts.includeMasters !== false
      ? pageTree(project.masters)
          .filter(({ item }) => item.kind === 'master')
          .map(({ item }) => diagramSection(project, item, 'master', `master-${escapeHtml(item.id)}`, o))
          .join('\n')
      : '';
  const vars = (project.variables ?? []).length
    ? `<h3>Global variables</h3><table><thead><tr><th>Name</th><th>Default value</th></tr></thead><tbody>${project.variables.map((v) => `<tr><td>${escapeHtml(v.name)}</td><td>${escapeHtml(v.defaultValue)}</td></tr>`).join('')}</tbody></table>`
    : '';
  const views = (project.adaptiveViews ?? []).length
    ? `<h3>Adaptive views</h3><table><thead><tr><th>Name</th><th>Condition</th></tr></thead><tbody>${project.adaptiveViews.map((v) => `<tr><td>${escapeHtml(v.name)}</td><td>${escapeHtml(`${v.condition} ${v.width}`)}</td></tr>`).join('')}</tbody></table>`
    : '';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="generator" content="Prototyle"><title>${escapeHtml(title)}</title><style>${SPEC_CSS}</style></head>
<body><main>
<h1>${escapeHtml(title)}</h1>
<p class="muted">Generated ${escapeHtml(new Date().toLocaleString())}${project.description ? ` · ${escapeHtml(project.description)}` : ''}</p>
<h3>Pages</h3><ul class="toc">${toc}</ul>
${vars}
${views}
${sections}
${masters ? `<h1 style="margin-top:60px">Masters</h1>${masters}` : ''}
</main></body></html>
`;
}

/** The specification as an HTML blob, ready to download. */
export function exportSpecHtml(project: Project, opts: SpecOptions = {}): Blob {
  return new Blob([generateSpecification(project, opts)], { type: 'text/html;charset=utf-8' });
}
