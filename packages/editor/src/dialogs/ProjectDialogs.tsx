/** Project-level managers: adaptive views, global variables, widget styles, note fields, settings. */
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ADAPTIVE_VIEW_PRESETS, newId, type AdaptiveView, type NoteField, type Project, type Style, type StyleOverride, type WidgetStyleDef } from '@prototyle/core';
import { Button, Checkbox, CommitInput, Dialog, Dropdown, Field, IconButton, NumberInput, Select } from '../components';
import { t, useT } from '../i18n';
import { apply, mergePatch, useDocStore, useViewport } from '../store';
import { BorderSection, EffectsSection, FillSection, PaddingSection, TextSection } from '../panels/style/StyleSections';
import { mergeDeep, defaultStyle } from '@prototyle/core';
import type { Closeable } from './Simple';

function move<T>(arr: T[], i: number, j: number): void {
  if (j < 0 || j >= arr.length) return;
  const [x] = arr.splice(i, 1);
  arr.splice(j, 0, x!);
}

export function AdaptiveViewsDialog({ onClose }: Closeable) {
  useT();
  const project = useDocStore((s) => s.project);
  const readOnly = useDocStore((s) => s.readOnly);
  const [sel, setSel] = useState<string | null>(project?.adaptiveViews[0]?.id ?? null);
  if (!project) return null;
  const views = project.adaptiveViews;
  const view = views.find((v) => v.id === sel);
  const edit = (fn: (v: AdaptiveView, all: AdaptiveView[]) => void, mk?: string) =>
    apply(
      t('Edit Adaptive Views'),
      (p) => {
        const v = p.adaptiveViews.find((x) => x.id === sel);
        if (v) fn(v, p.adaptiveViews);
      },
      { mergeKey: mk },
    );
  const add = (preset?: (typeof ADAPTIVE_VIEW_PRESETS)[number]) => {
    const id = newId();
    apply(t('Add Adaptive View'), (p) => {
      p.adaptiveViews.push({ id, name: preset?.name ?? t('New View'), condition: preset?.condition ?? 'width<=', width: preset?.width ?? 768, inheritsFrom: null });
    });
    setSel(id);
  };
  return (
    <Dialog title={t('Adaptive Views')} onClose={onClose} width={640} tall footer={<><span className="pe-spacer" /><Button variant="primary" onClick={onClose}>{t('Done')}</Button></>}>
      <div className="pe-manager">
        <div className="pe-manager-list">
          <div className="pe-manager-tools">
            <IconButton icon={Plus} size={14} title={t('Add view')} disabled={readOnly} onClick={() => add()} />
            <Dropdown className="pe-btn pe-btn-sm" trigger={t('Presets')} items={ADAPTIVE_VIEW_PRESETS.map((p) => ({ label: p.name, onSelect: () => add(p) }))} />
            <span className="pe-spacer" />
            {view && (
              <>
                <IconButton icon={ArrowUp} size={14} title={t('Move up')} disabled={readOnly} onClick={() => apply(t('Reorder Views'), (p) => move(p.adaptiveViews, p.adaptiveViews.findIndex((x) => x.id === sel), p.adaptiveViews.findIndex((x) => x.id === sel) - 1))} />
                <IconButton icon={ArrowDown} size={14} title={t('Move down')} disabled={readOnly} onClick={() => apply(t('Reorder Views'), (p) => move(p.adaptiveViews, p.adaptiveViews.findIndex((x) => x.id === sel), p.adaptiveViews.findIndex((x) => x.id === sel) + 1))} />
                <IconButton
                  icon={Trash2}
                  size={14}
                  title={t('Delete view')}
                  disabled={readOnly}
                  onClick={() => {
                    apply(t('Delete Adaptive View'), (p) => {
                      p.adaptiveViews = p.adaptiveViews.filter((x) => x.id !== sel);
                      for (const v of p.adaptiveViews) if (v.inheritsFrom === sel) v.inheritsFrom = null;
                      for (const d of [...Object.values(p.pages), ...Object.values(p.masters)]) for (const w of Object.values(d.widgets)) if (w.viewOverrides && sel) delete w.viewOverrides[sel];
                    });
                    if (useViewport.getState().viewId === sel) useViewport.setState({ viewId: null });
                    setSel(views.find((v) => v.id !== sel)?.id ?? null);
                  }}
                />
              </>
            )}
          </div>
          <ul className="pe-list pe-selectable">
            <li className="pe-muted">{t('Base')}</li>
            {views.map((v) => (
              <li key={v.id} className={v.id === sel ? 'pe-active' : undefined} onClick={() => setSel(v.id)}>
                {v.name} <span className="pe-muted">({v.condition === 'width<=' ? '≤' : '≥'} {v.width})</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="pe-manager-detail">
          {view ? (
            <>
              <Field label={t('Name')}>
                <CommitInput value={view.name} disabled={readOnly} onCommit={(name) => edit((v) => void (v.name = name || v.name))} />
              </Field>
              <Field label={t('Condition')}>
                <Select value={view.condition} options={[{ value: 'width<=', label: t('Width ≤') }, { value: 'width>=', label: t('Width ≥') }]} onChange={(c) => edit((v) => void (v.condition = c))} disabled={readOnly} />
              </Field>
              <Field label={t('Width')}>
                <NumberInput value={view.width} min={1} onChange={(w) => edit((v) => void (v.width = w), 'vw')} disabled={readOnly} />
              </Field>
              <Field label={t('Height')}>
                <NumberInput value={view.height ?? null} placeholder={t('Any')} min={0} onChange={(h) => edit((v) => void (v.height = h || undefined), 'vh')} disabled={readOnly} />
              </Field>
              <Field label={t('Inherit from')}>
                <Select
                  value={view.inheritsFrom ?? ''}
                  options={[{ value: '', label: t('Base') }, ...views.filter((v) => v.id !== view.id).map((v) => ({ value: v.id, label: v.name }))]}
                  onChange={(id) => edit((v) => void (v.inheritsFrom = id || null))}
                  disabled={readOnly}
                />
              </Field>
              <p className="pe-hint">{t('Select a view in the tabs above the canvas to edit widgets for that view. Changes in a view override the view it inherits from.')}</p>
            </>
          ) : (
            <p className="pe-muted">{t('Add views to design for different screen sizes.')}</p>
          )}
        </div>
      </div>
    </Dialog>
  );
}

export function VariablesDialog({ onClose }: Closeable) {
  useT();
  const project = useDocStore((s) => s.project);
  const readOnly = useDocStore((s) => s.readOnly);
  if (!project) return null;
  const vars = project.variables;
  const valid = (n: string) => /^[A-Za-z_一-龥][\w一-龥]*$/.test(n);
  return (
    <Dialog title={t('Global Variables')} onClose={onClose} width={520} footer={<><span className="pe-spacer" /><Button variant="primary" onClick={onClose}>{t('Done')}</Button></>}>
      <p className="pe-hint">{t('Variables keep their values while the prototype is open, across pages. Use them in expressions as [[Name]].')}</p>
      <table className="pe-table">
        <thead>
          <tr>
            <th>{t('Name')}</th>
            <th>{t('Default value')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {vars.map((v, i) => (
            <tr key={i}>
              <td>
                <CommitInput
                  value={v.name}
                  disabled={readOnly}
                  aria-label={t('Variable name')}
                  onCommit={(name) => {
                    if (!valid(name) || vars.some((x, j) => j !== i && x.name === name)) return;
                    apply(t('Rename Variable'), (p) => void (p.variables[i]!.name = name));
                  }}
                />
              </td>
              <td>
                <CommitInput value={v.defaultValue} disabled={readOnly} aria-label={t('Default value')} onCommit={(defaultValue) => apply(t('Edit Variable'), (p) => void (p.variables[i]!.defaultValue = defaultValue))} />
              </td>
              <td>
                <IconButton icon={Trash2} size={13} title={t('Delete')} disabled={readOnly} onClick={() => apply(t('Delete Variable'), (p) => void p.variables.splice(i, 1))} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Button
        icon={Plus}
        disabled={readOnly}
        onClick={() =>
          apply(t('Add Variable'), (p) => {
            const names = new Set(p.variables.map((x) => x.name));
            let n = 'Variable1';
            for (let k = 2; names.has(n); k++) n = `Variable${k}`;
            p.variables.push({ name: n, defaultValue: '' });
          })
        }
      >
        {t('Add variable')}
      </Button>
    </Dialog>
  );
}

export function StylesDialog({ onClose }: Closeable) {
  useT();
  const project = useDocStore((s) => s.project);
  const readOnly = useDocStore((s) => s.readOnly);
  const [sel, setSel] = useState<string | null>(project?.styles[0]?.id ?? null);
  if (!project) return null;
  const def = project.styles.find((s) => s.id === sel);
  const used = (id: string) => [...Object.values(project.pages), ...Object.values(project.masters)].reduce((n, d) => n + Object.values(d.widgets).filter((w) => w.styleRef === id).length, 0);
  const set = (_label: string, patch: StyleOverride, mk?: string) =>
    apply(
      t('Edit Style'),
      (p) => {
        const s = p.styles.find((x) => x.id === sel);
        if (s) s.style = mergePatch(s.style, patch) as StyleOverride;
      },
      { mergeKey: mk },
    );
  const full: Style | null = def ? mergeDeep(defaultStyle(), def.style) : null;
  return (
    <Dialog title={t('Widget Style Manager')} onClose={onClose} width={720} tall footer={<><span className="pe-spacer" /><Button variant="primary" onClick={onClose}>{t('Done')}</Button></>}>
      <div className="pe-manager">
        <div className="pe-manager-list">
          <div className="pe-manager-tools">
            <IconButton
              icon={Plus}
              size={14}
              title={t('Add style')}
              disabled={readOnly}
              onClick={() => {
                const id = newId();
                apply(t('Create Style'), (p) => void p.styles.push({ id, name: t('Style {n}', { n: p.styles.length + 1 }), style: {} }));
                setSel(id);
              }}
            />
            {def && (
              <>
                <IconButton
                  icon={Plus}
                  size={14}
                  title={t('Duplicate')}
                  disabled={readOnly}
                  onClick={() => {
                    const id = newId();
                    apply(t('Duplicate Style'), (p) => void p.styles.push({ id, name: `${def.name} ${t('Copy')}`, style: JSON.parse(JSON.stringify(def.style)) as StyleOverride }));
                    setSel(id);
                  }}
                />
                <span className="pe-spacer" />
                <IconButton
                  icon={Trash2}
                  size={14}
                  title={t('Delete style')}
                  disabled={readOnly}
                  onClick={() => {
                    apply(t('Delete Style'), (p) => {
                      const s = p.styles.find((x) => x.id === sel);
                      p.styles = p.styles.filter((x) => x.id !== sel);
                      // Keep the look of widgets that used it.
                      for (const d of [...Object.values(p.pages), ...Object.values(p.masters)])
                        for (const w of Object.values(d.widgets))
                          if (w.styleRef === sel) {
                            if (s) w.style = mergeDeep(w.style, s.style);
                            delete w.styleRef;
                          }
                    });
                    setSel(project.styles.find((x) => x.id !== sel)?.id ?? null);
                  }}
                />
              </>
            )}
          </div>
          <ul className="pe-list pe-selectable">
            {project.styles.map((s: WidgetStyleDef) => (
              <li key={s.id} className={s.id === sel ? 'pe-active' : undefined} onClick={() => setSel(s.id)}>
                {s.name} <span className="pe-muted">({used(s.id)})</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="pe-manager-detail pe-style-panel">
          {def && full ? (
            <>
              <Field label={t('Name')}>
                <CommitInput value={def.name} disabled={readOnly} onCommit={(name) => name && apply(t('Rename Style'), (p) => void (p.styles.find((x) => x.id === sel)!.name = name))} />
              </Field>
              <div className="pe-style-preview" style={previewCss(full)}>
                {t('Sample text')}
              </div>
              <TextSection style={full} set={set} />
              <FillSection style={full} set={set} project={project} />
              <BorderSection style={full} set={set} />
              <EffectsSection style={full} set={set} />
              <PaddingSection style={full} set={set} />
              <Button onClick={() => apply(t('Reset Style'), (p) => void (p.styles.find((x) => x.id === sel)!.style = {}))} disabled={readOnly}>
                {t('Reset to default')}
              </Button>
            </>
          ) : (
            <p className="pe-muted">{t('Styles let you reuse fonts, fills and borders across widgets.')}</p>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function previewCss(s: Style): React.CSSProperties {
  return {
    background: s.fill.type === 'solid' ? s.fill.color : s.fill.type === 'none' ? 'transparent' : `linear-gradient(${s.fill.angle ?? 180}deg, ${(s.fill.stops ?? []).map((x) => `${x.color} ${x.offset * 100}%`).join(',')})`,
    border: s.border.style === 'none' ? 'none' : `${s.border.width}px ${s.border.style} ${s.border.color}`,
    borderRadius: s.cornerRadius,
    color: s.text.color,
    fontFamily: s.text.fontFamily,
    fontSize: s.text.fontSize,
    fontWeight: s.text.fontWeight,
    fontStyle: s.text.italic ? 'italic' : undefined,
    textDecoration: [s.text.underline && 'underline', s.text.strikethrough && 'line-through'].filter(Boolean).join(' ') || undefined,
    opacity: s.opacity,
    padding: `${s.padding.top}px ${s.padding.right}px ${s.padding.bottom}px ${s.padding.left}px`,
    boxShadow: s.shadow ? `${s.shadow.x}px ${s.shadow.y}px ${s.shadow.blur}px ${s.shadow.spread}px ${s.shadow.color}` : undefined,
    textAlign: s.text.align,
  };
}

export function NoteFieldsDialog({ onClose }: Closeable) {
  useT();
  const project = useDocStore((s) => s.project);
  const readOnly = useDocStore((s) => s.readOnly);
  if (!project) return null;
  const fields = project.noteFields;
  const edit = (i: number, patch: Partial<NoteField>) => apply(t('Edit Note Field'), (p) => void Object.assign(p.noteFields[i]!, patch));
  return (
    <Dialog title={t('Customize Note Fields')} onClose={onClose} width={600} footer={<><span className="pe-spacer" /><Button variant="primary" onClick={onClose}>{t('Done')}</Button></>}>
      <table className="pe-table">
        <thead>
          <tr>
            <th>{t('Name')}</th>
            <th>{t('Type')}</th>
            <th>{t('Options (one per line)')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {fields.map((f, i) => (
            <tr key={f.id}>
              <td>
                <CommitInput value={f.name} disabled={readOnly} onCommit={(name) => name && edit(i, { name })} aria-label={t('Field name')} />
              </td>
              <td>
                <Select
                  value={f.type}
                  options={[
                    { value: 'text', label: t('Text') },
                    { value: 'select', label: t('Select list') },
                    { value: 'number', label: t('Number') },
                    { value: 'date', label: t('Date') },
                  ]}
                  onChange={(type) => edit(i, { type, options: type === 'select' ? f.options ?? [] : f.options })}
                  disabled={readOnly}
                  aria-label={t('Field type')}
                />
              </td>
              <td>{f.type === 'select' && <CommitInput multiline rows={2} value={(f.options ?? []).join('\n')} disabled={readOnly} onCommit={(v) => edit(i, { options: v.split('\n').map((x) => x.trim()).filter(Boolean) })} />}</td>
              <td className="pe-nowrap">
                <IconButton icon={ArrowUp} size={13} title={t('Move up')} disabled={readOnly || i === 0} onClick={() => apply(t('Reorder Fields'), (p) => move(p.noteFields, i, i - 1))} />
                <IconButton icon={ArrowDown} size={13} title={t('Move down')} disabled={readOnly || i === fields.length - 1} onClick={() => apply(t('Reorder Fields'), (p) => move(p.noteFields, i, i + 1))} />
                <IconButton icon={Trash2} size={13} title={t('Delete')} disabled={readOnly} onClick={() => apply(t('Delete Note Field'), (p) => void p.noteFields.splice(i, 1))} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Button icon={Plus} disabled={readOnly} onClick={() => apply(t('Add Note Field'), (p) => void p.noteFields.push({ id: newId(), name: t('Field {n}', { n: p.noteFields.length + 1 }), type: 'text' }))}>
        {t('Add field')}
      </Button>
    </Dialog>
  );
}

export function SettingsDialog({ onClose }: Closeable) {
  useT();
  const project = useDocStore((s) => s.project);
  const readOnly = useDocStore((s) => s.readOnly);
  if (!project) return null;
  const s = project.settings;
  const set = <K extends keyof Project['settings']>(k: K, v: Project['settings'][K], mk?: string) => apply(t('Project Settings'), (p) => void (p.settings[k] = v), { mergeKey: mk });
  return (
    <Dialog title={t('Project Settings')} onClose={onClose} width={520} footer={<><span className="pe-spacer" /><Button variant="primary" onClick={onClose}>{t('Done')}</Button></>}>
      <Field label={t('Project name')}>
        <CommitInput value={project.name} disabled={readOnly} onCommit={(name) => name.trim() && apply(t('Rename Project'), (p) => void (p.name = name.trim()))} />
      </Field>
      <Field label={t('Description')}>
        <CommitInput multiline rows={3} value={project.description} disabled={readOnly} onCommit={(description) => apply(t('Project Description'), (p) => void (p.description = description))} />
      </Field>
      <Field label={t('Default page size')}>
        <div className="pe-row pe-gap">
          <NumberInput label="W" value={s.defaultPageWidth} min={100} onChange={(v) => set('defaultPageWidth', v, 'dpw')} disabled={readOnly} />
          <NumberInput label="H" value={s.defaultPageHeight} min={100} onChange={(v) => set('defaultPageHeight', v, 'dph')} disabled={readOnly} />
        </div>
      </Field>
      <Field label={t('Grid size')}>
        <NumberInput value={s.gridSize} min={2} max={200} onChange={(v) => set('gridSize', v, 'grid')} disabled={readOnly} suffix="px" />
      </Field>
      <Field label={t('Grid & snapping')}>
        <div className="pe-col">
          <Checkbox checked={s.showGrid} label={t('Show grid by default')} disabled={readOnly} onChange={(v) => set('showGrid', v)} />
          <Checkbox checked={s.snapToGrid} label={t('Snap to grid')} disabled={readOnly} onChange={(v) => set('snapToGrid', v)} />
          <Checkbox checked={s.snapToGuides} label={t('Snap to guides')} disabled={readOnly} onChange={(v) => set('snapToGuides', v)} />
          <Checkbox checked={s.snapToWidgets} label={t('Snap to widgets')} disabled={readOnly} onChange={(v) => set('snapToWidgets', v)} />
        </div>
      </Field>
      <Field label={t('Prototype language')}>
        <Select value={s.language} options={[{ value: 'zh-CN', label: '简体中文' }, { value: 'en', label: 'English' }]} onChange={(v) => set('language', v)} disabled={readOnly} />
      </Field>
      <Field label={t('Global guides')}>
        <span className="pe-muted">{t('{n} guides', { n: s.globalGuides.length })}</span>
        {s.globalGuides.length > 0 && (
          <button type="button" className="pe-link" disabled={readOnly} onClick={() => set('globalGuides', [])}>
            {t('Delete all')}
          </button>
        )}
      </Field>
    </Dialog>
  );
}
