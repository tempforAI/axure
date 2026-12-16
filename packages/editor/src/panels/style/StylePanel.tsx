/** Right "Style" tab: geometry, style library, widget properties and visual style. */
import { Link2, Link2Off, Plus, RefreshCw, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { getDiagram, getWidgetDefinition, newId, type StyleOverride, type Widget } from '@prototyle/core';
import { Checkbox, CommitInput, IconButton, NumberInput, Select } from '../../components';
import { t, useT } from '../../i18n';
import { apply, hasViewOverride, openDialog, promptDialog, useDocStore, useSelection, useViewport, viewRect, viewWidget } from '../../store';
import { patchSelection } from '../../commands';
import { common, effectiveStyle, Row, Section, setStyle } from './common';
import { BorderSection, EffectsSection, FillSection, PaddingSection, TextSection } from './StyleSections';
import { WidgetPropsSections } from './WidgetProps';
import { InteractionStylesSection } from './InteractionStyles';
import { PageStylePanel } from './PageStyle';

const NO_TEXT = new Set(['group', 'image', 'horizontalLine', 'verticalLine', 'connector', 'repeater', 'masterInstance', 'inlineFrame', 'video', 'map', 'hotspot', 'dynamicPanel', 'svg']);
const NO_FILL = new Set(['group', 'hotspot', 'masterInstance', 'connector', 'icon']);

export function StylePanel() {
  useT();
  const project = useDocStore((s) => s.project);
  const readOnly = useDocStore((s) => s.readOnly);
  const dref = useViewport((s) => s.diagram);
  const viewId = useViewport((s) => s.viewId);
  const ids = useSelection((s) => s.ids);
  const [keepRatio, setKeepRatio] = useState(false);
  if (!project || !dref) return null;
  const d = getDiagram(project, dref);
  if (!d) return null;
  const widgets = ids.map((id) => d.widgets[id]).filter((w): w is Widget => !!w);
  if (!widgets.length) return <PageStylePanel project={project} />;
  const first = widgets[0]!;
  const multi = widgets.length > 1;
  const resolved = widgets.map((w) => viewWidget(project, w, viewId));
  const rects = widgets.map((w) => viewRect(project, d, w.id, viewId));
  const style = effectiveStyle(project, first, viewId);
  const sameType = widgets.every((w) => w.type === first.type);
  const set = (label: string, patch: StyleOverride, mk?: string) => setStyle(project, label, patch, mk);
  const geom = (key: 'x' | 'y' | 'width' | 'height', v: number) =>
    patchSelection(
      t('Move / Resize'),
      (w) => {
        const i = widgets.findIndex((x) => x.id === w.id);
        const r = rects[i]!;
        const rw = resolved[i]!;
        if (key === 'x') return { x: rw.x + (v - r.x) };
        if (key === 'y') return { y: rw.y + (v - r.y) };
        if (keepRatio && r.width && r.height) {
          return key === 'width' ? { width: v, height: Math.round((v * r.height) / r.width) } : { height: v, width: Math.round((v * r.width) / r.height) };
        }
        return { [key]: Math.max(1, v) };
      },
      `geom-${key}`,
    );
  const styleRef = common(widgets, (w) => w.styleRef ?? '') as string | null;
  const def = styleRef ? project.styles.find((s) => s.id === styleRef) : undefined;
  const overridden = viewId && widgets.some((w) => hasViewOverride(w, viewId));
  const view = viewId ? project.adaptiveViews.find((v) => v.id === viewId) : undefined;
  const hasText = widgets.every((w) => !NO_TEXT.has(w.type) || w.type === 'dynamicPanel');
  return (
    <div className={readOnly ? 'pe-style-panel pe-readonly' : 'pe-style-panel'}>
      <div className="pe-style-head">
        {multi ? (
          <span className="pe-style-title">{t('{n} widgets selected', { n: widgets.length })}</span>
        ) : (
          <CommitInput className="pe-name-input" value={first.name} placeholder={t(getWidgetDefinition(first.type).label)} aria-label={t('Widget name')} onCommit={(name) => patchSelection(t('Rename'), { name })} />
        )}
        <span className="pe-muted pe-type">{sameType ? t(getWidgetDefinition(first.type).label) : t('Mixed')}</span>
      </div>
      {view && (
        <div className={overridden ? 'pe-view-note pe-overridden' : 'pe-view-note'}>
          {overridden ? t('Edits apply to the "{view}" view (overridden).', { view: view.name }) : t('Edits apply to the "{view}" view.', { view: view.name })}
          {overridden && (
            <button
              type="button"
              className="pe-link"
              onClick={() =>
                apply(t('Clear View Overrides'), (p) => {
                  const dd = getDiagram(p as never, dref)!;
                  for (const w of widgets) delete dd.widgets[w.id]?.viewOverrides?.[viewId!];
                })
              }
            >
              {t('Reset to base')}
            </button>
          )}
        </div>
      )}
      <Section title={t('Position & Size')} id="geom">
        <Row>
          <NumberInput label="X" value={common(rects, (r) => Math.round(r.x)) as number | null} onChange={(v) => geom('x', v)} />
          <NumberInput label="Y" value={common(rects, (r) => Math.round(r.y)) as number | null} onChange={(v) => geom('y', v)} />
          <NumberInput label="∠" title={t('Rotation')} value={common(resolved, (w) => w.rotation) as number | null} suffix="°" onChange={(rotation) => patchSelection(t('Rotate'), { rotation }, 'rot')} />
        </Row>
        <Row>
          <NumberInput label="W" value={common(rects, (r) => Math.round(r.width)) as number | null} min={1} onChange={(v) => geom('width', v)} />
          <NumberInput label="H" value={common(rects, (r) => Math.round(r.height)) as number | null} min={1} onChange={(v) => geom('height', v)} />
          <IconButton icon={keepRatio ? Link2 : Link2Off} size={13} active={keepRatio} title={t('Keep aspect ratio')} onClick={() => setKeepRatio(!keepRatio)} />
        </Row>
        <Row>
          <Checkbox checked={resolved.every((w) => w.hidden)} label={t('Hidden')} onChange={(hidden) => patchSelection(hidden ? t('Hide') : t('Show'), { hidden })} />
          <Checkbox checked={widgets.every((w) => w.disabled)} label={t('Disabled')} onChange={(disabled) => patchSelection(t('Disabled'), { disabled })} />
          <Checkbox checked={widgets.every((w) => w.selected)} label={t('Selected')} onChange={(selected) => patchSelection(t('Selected'), { selected } as never)} />
        </Row>
      </Section>
      {!NO_FILL.has(first.type) && (
        <Section title={t('Style')} id="style-lib">
          <Row>
            <Select
              value={styleRef ?? ''}
              placeholder={t('Mixed')}
              options={[{ value: '', label: t('Default (no style)') }, ...project.styles.map((s) => ({ value: s.id, label: s.name }))]}
              onChange={(v) => patchSelection(t('Apply Style'), { styleRef: v || undefined })}
              aria-label={t('Widget style')}
            />
            <IconButton
              icon={Plus}
              size={13}
              title={t('Create style from widget')}
              onClick={async () => {
                const name = await promptDialog(t('New Style'), t('Style {n}', { n: project.styles.length + 1 }));
                if (!name) return;
                const id = newId();
                apply(t('Create Style'), (p) => void p.styles.push({ id, name, style: JSON.parse(JSON.stringify(style)) }));
                patchSelection(t('Apply Style'), { styleRef: id });
              }}
            />
            <IconButton
              icon={RefreshCw}
              size={13}
              title={t('Update style from widget')}
              disabled={!def || multi}
              onClick={() =>
                apply(t('Update Style'), (p) => {
                  const s = p.styles.find((x) => x.id === def!.id);
                  if (s) s.style = JSON.parse(JSON.stringify(style));
                })
              }
            />
            <IconButton icon={Settings2} size={13} title={t('Manage styles')} onClick={() => openDialog('styles')} />
          </Row>
        </Section>
      )}
      {sameType && <WidgetPropsSections widget={first} project={project} multi={multi} />}
      {hasText && <TextSection style={style} set={set} />}
      {!NO_FILL.has(first.type) && <FillSection style={style} set={set} project={project} />}
      {!NO_FILL.has(first.type) && <BorderSection style={style} set={set} />}
      {first.type !== 'group' && <EffectsSection style={style} set={set} />}
      {hasText && <PaddingSection style={style} set={set} />}
      {!multi && !NO_FILL.has(first.type) && <InteractionStylesSection widget={first} />}
      <Section title={t('Tooltip')} id="tooltip" defaultOpen={false}>
        <CommitInput value={(common(widgets, (w) => w.props.tooltip ?? '') as string | null) ?? ''} placeholder={t('Shown when hovering in the prototype')} onCommit={(tooltip) => patchSelection(t('Tooltip'), { props: { tooltip: tooltip || undefined } })} />
      </Section>
      {widgets.some((w: Widget) => w.locked) && <p className="pe-hint">{t('Locked widgets cannot be moved on the canvas.')}</p>}
    </div>
  );
}
