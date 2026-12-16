/** Page (or master) properties shown when nothing is selected. */
import type { Page, Project } from '@prototyle/core';
import { CommitInput, NumberInput, Segmented, Select } from '../../components';
import { t, useT } from '../../i18n';
import { apply, isPageDiagram, useDiagram, useDocStore, useViewport } from '../../store';
import { refreshMasterBounds, renameMaster, renamePage } from '../../commands';
import { Row, Section } from './common';
import { FillEditor } from './StyleSections';

export function PageStylePanel({ project }: { project: Project }) {
  useT();
  const d = useDiagram();
  const dref = useViewport((s) => s.diagram);
  const readOnly = useDocStore((s) => s.readOnly);
  if (!d || !dref) return null;
  if (!isPageDiagram(d)) {
    const m = project.masters[dref.id];
    return (
      <div className="pe-style-panel">
        <Section title={t('Master')} id="master-props">
          <Row>
            <span className="pe-muted pe-w60">{t('Name')}</span>
            <CommitInput value={d.name} disabled={readOnly} onCommit={(v) => v.trim() && renameMaster(d.id, v.trim())} />
          </Row>
          {m && (
            <Row>
              <span className="pe-muted">
                {t('Size')}: {m.width} × {m.height}
              </span>
              <button type="button" className="pe-link" onClick={() => refreshMasterBounds(m.id)}>
                {t('Refresh')}
              </button>
            </Row>
          )}
        </Section>
      </div>
    );
  }
  const page = d as Page;
  const setStyle = (patch: Partial<Page['style']>, mk?: string) =>
    apply(
      t('Page Style'),
      (p) => {
        const pg = p.pages[page.id];
        if (pg) pg.style = { ...pg.style, ...patch };
      },
      { mergeKey: mk },
    );
  const views = project.adaptiveViews;
  return (
    <div className="pe-style-panel">
      <Section title={t('Page')} id="page-props">
        <Row>
          <span className="pe-muted pe-w60">{t('Name')}</span>
          <CommitInput value={page.name} disabled={readOnly} onCommit={(v) => v.trim() && renamePage(page.id, v.trim())} />
        </Row>
        <Row>
          <span className="pe-muted pe-w60">{t('Type')}</span>
          <Segmented value={page.diagramType} options={[{ value: 'wireframe', label: t('Wireframe') }, { value: 'flowchart', label: t('Flowchart') }]} onChange={(v) => apply(t('Change Diagram Type'), (p) => void (p.pages[page.id]!.diagramType = v))} />
        </Row>
      </Section>
      <Section title={t('Page Dimensions')} id="page-dim">
        <Row>
          <Select
            value={page.style.width ? 'fixed' : 'auto'}
            options={[
              { value: 'auto', label: t('Auto (fit content)') },
              { value: 'fixed', label: t('Fixed size') },
            ]}
            onChange={(v) => setStyle(v === 'fixed' ? { width: project.settings.defaultPageWidth || 1200, height: project.settings.defaultPageHeight || 800 } : { width: undefined, height: undefined })}
            aria-label={t('Page size')}
          />
        </Row>
        {page.style.width ? (
          <Row>
            <NumberInput label="W" value={page.style.width} min={50} onChange={(width) => setStyle({ width }, 'pw')} />
            <NumberInput label="H" value={page.style.height ?? null} placeholder={t('Auto')} min={0} onChange={(height) => setStyle({ height: height || undefined }, 'ph')} />
          </Row>
        ) : null}
        <Row>
          <span className="pe-muted pe-w60">{t('Align')}</span>
          <Segmented value={page.style.align} options={[{ value: 'left', label: t('Left') }, { value: 'center', label: t('Center') }]} onChange={(align) => setStyle({ align })} />
        </Row>
      </Section>
      <Section title={t('Page Fill')} id="page-fill">
        <FillEditor fill={page.style.background} project={project} onChange={(background, mk) => setStyle({ background }, mk)} />
      </Section>
      <Section title={t('Adaptive Views')} id="page-views" defaultOpen={false}>
        {views.length ? (
          views.map((v) => (
            <label key={v.id} className="pe-check">
              <input
                type="checkbox"
                checked={!page.adaptiveViewIds?.length || page.adaptiveViewIds.includes(v.id)}
                onChange={(e) =>
                  apply(t('Page Adaptive Views'), (p) => {
                    const pg = p.pages[page.id]!;
                    const cur = pg.adaptiveViewIds?.length ? pg.adaptiveViewIds : views.map((x) => x.id);
                    pg.adaptiveViewIds = e.target.checked ? [...new Set([...cur, v.id])] : cur.filter((x) => x !== v.id);
                  })
                }
              />
              <span>
                {v.name} ({v.condition === 'width<=' ? '≤' : '≥'} {v.width})
              </span>
            </label>
          ))
        ) : (
          <p className="pe-hint">{t('No adaptive views. Add them in Project › Adaptive Views.')}</p>
        )}
      </Section>
    </div>
  );
}
