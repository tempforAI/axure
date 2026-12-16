/** Small pickers used by the action and condition editors. */
import { Plus } from 'lucide-react';
import { ANIMATION_TYPES, pageTree, type Animation, type Diagram, type Id, type Project, type Widget, type WidgetType } from '@prototyle/core';
import { CommitInput, NumberInput, Select } from '../components';
import { t } from '../i18n';
import { apply, openDialog, widgetLabel } from '../store';

export const ANIMATION_LABELS: Record<Animation['type'], string> = {
  none: 'None',
  fade: 'Fade',
  slideLeft: 'Slide Left',
  slideRight: 'Slide Right',
  slideUp: 'Slide Up',
  slideDown: 'Slide Down',
  flipLeft: 'Flip Left',
  flipRight: 'Flip Right',
  flipUp: 'Flip Up',
  flipDown: 'Flip Down',
  grow: 'Grow',
  shrink: 'Shrink',
  swing: 'Swing',
  linear: 'Linear',
  easeIn: 'Ease In',
  easeOut: 'Ease Out',
  easeInOut: 'Ease In Out',
  bounce: 'Bounce',
  elastic: 'Elastic',
};

export function WidgetPicker({ diagram, value, onChange, thisId, types, placeholder }: { diagram: Diagram; value: Id; onChange(id: Id): void; thisId?: Id | null; types?: WidgetType[]; placeholder?: string }) {
  const list = Object.values(diagram.widgets)
    .filter((w) => w.type !== 'group' || !types)
    .filter((w) => !types || types.includes(w.type))
    .sort((a, b) => widgetLabel(a).localeCompare(widgetLabel(b)));
  const opts = list.map((w: Widget) => ({ value: w.id, label: w.id === thisId ? `${t('This widget')} (${widgetLabel(w)})` : `${widgetLabel(w)}${w.name ? '' : ` · ${w.id.slice(0, 4)}`}` }));
  if (thisId && !list.some((w) => w.id === thisId) && diagram.widgets[thisId]) opts.unshift({ value: thisId, label: t('This widget') });
  return <Select value={value && diagram.widgets[value] ? value : ''} placeholder={placeholder ?? t('Select target')} options={opts} onChange={onChange} aria-label={t('Target widget')} />;
}

export function PagePicker({ project, value, onChange }: { project: Project; value: Id; onChange(id: Id): void }) {
  const opts = pageTree(project.pages)
    .filter((e) => e.item.kind === 'page')
    .map((e) => ({ value: e.item.id, label: `${' '.repeat(e.depth)}${e.item.name}` }));
  return <Select value={project.pages[value] ? value : ''} placeholder={t('Select page')} options={opts} onChange={onChange} aria-label={t('Page')} />;
}

export function AnimationPicker({ value, onChange, label }: { value: Animation; onChange(a: Animation): void; label?: string }) {
  return (
    <div className="pe-row pe-gap">
      {label && <span className="pe-mini-label">{label}</span>}
      <Select value={value.type} options={ANIMATION_TYPES.map((a) => ({ value: a, label: t(ANIMATION_LABELS[a]) }))} onChange={(type) => onChange({ ...value, type })} aria-label={t('Animation')} />
      {value.type !== 'none' && <NumberInput value={value.duration} min={0} max={60000} step={50} suffix="ms" onChange={(duration, final) => final && onChange({ ...value, duration })} width={92} title={t('Duration')} />}
    </div>
  );
}

/** Text value that may contain [[expressions]]; the fx button opens the expression editor. */
export function FxInput({ value, onChange, placeholder, multiline, context }: { value: string; onChange(v: string): void; placeholder?: string; multiline?: boolean; context?: { thisId?: Id | null; repeater?: boolean } }) {
  return (
    <div className="pe-fx">
      <CommitInput value={value} onCommit={onChange} placeholder={placeholder} multiline={multiline} />
      <button type="button" className="pe-fx-btn" title={t('Edit expression')} onClick={() => openDialog('expression', { value, onSave: onChange, context })}>
        fx
      </button>
    </div>
  );
}

export function VariablePicker({ project, value, onChange }: { project: Project; value: string; onChange(v: string): void }) {
  return (
    <div className="pe-row pe-gap">
      <Select value={project.variables.some((v) => v.name === value) ? value : ''} placeholder={t('Select variable')} options={project.variables.map((v) => ({ value: v.name, label: v.name }))} onChange={onChange} aria-label={t('Variable')} />
      <button
        type="button"
        className="pe-icon-btn"
        title={t('Add variable')}
        onClick={() => {
          const names = new Set(project.variables.map((v) => v.name));
          let name = 'Variable1';
          for (let i = 2; names.has(name); i++) name = `Variable${i}`;
          apply(t('Add Variable'), (p) => {
            p.variables.push({ name, defaultValue: '' });
          });
          onChange(name);
        }}
      >
        <Plus size={14} />
      </button>
    </div>
  );
}
