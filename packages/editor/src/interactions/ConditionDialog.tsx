/** Condition builder: match all/any, clause rows (left source, operator, right source), live description. */
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { createClause, describeCondition, OPERATOR_LABELS, UNARY_OPERATORS, type Condition, type ConditionClause, type ConditionOperator, type Diagram, type Project, type ValueSource } from '@prototyle/core';
import { Button, Dialog, Select, Segmented } from '../components';
import { t, useT } from '../i18n';
import { widgetLabel } from '../store';
import { FxInput, VariablePicker, WidgetPicker } from './pickers';

export const SOURCE_KINDS: Array<{ kind: ValueSource['kind']; label: string; widget?: boolean }> = [
  { kind: 'value', label: 'value' },
  { kind: 'variable', label: 'value of variable' },
  { kind: 'widgetText', label: 'text on widget', widget: true },
  { kind: 'selectedOption', label: 'selected option of', widget: true },
  { kind: 'isSelected', label: 'is selected of', widget: true },
  { kind: 'isVisible', label: 'visibility of widget', widget: true },
  { kind: 'isEnabled', label: 'is enabled of', widget: true },
  { kind: 'panelState', label: 'state of panel', widget: true },
  { kind: 'widgetValue', label: 'widget value', widget: true },
  { kind: 'adaptiveView', label: 'selected adaptive view' },
  { kind: 'keyPressed', label: 'key pressed' },
  { kind: 'cursorOver', label: 'cursor is over area of widget', widget: true },
  { kind: 'areaOf', label: 'area of widget', widget: true },
  { kind: 'expression', label: 'expression' },
];

const WIDGET_PROPS = ['x', 'y', 'width', 'height', 'opacity', 'rotation', 'scrollX', 'scrollY'] as const;

export function defaultSource(kind: ValueSource['kind'], keep?: ValueSource): ValueSource {
  const wid = keep && 'widgetId' in keep ? keep.widgetId : '';
  switch (kind) {
    case 'value':
      return { kind, value: '' };
    case 'variable':
      return { kind, name: '' };
    case 'widgetValue':
      return { kind, widgetId: wid, property: 'x' };
    case 'adaptiveView':
    case 'keyPressed':
      return { kind };
    case 'areaOf':
      return { kind, widgetId: wid, targetId: '' };
    case 'expression':
      return { kind, expression: '' };
    default:
      return { kind, widgetId: wid } as ValueSource;
  }
}

export function SourceEditor({ project, diagram, value, onChange, thisId, kinds }: { project: Project; diagram: Diagram; value: ValueSource; onChange(v: ValueSource): void; thisId?: string | null; kinds?: Array<ValueSource['kind']> }) {
  const options = SOURCE_KINDS.filter((k) => !kinds || kinds.includes(k.kind)).map((k) => ({ value: k.kind, label: t(k.label) }));
  return (
    <div className="pe-source">
      <Select value={value.kind} options={options} onChange={(k) => onChange(defaultSource(k as ValueSource['kind'], value))} aria-label={t('Source')} />
      {value.kind === 'value' && <FxInput value={value.value} onChange={(v) => onChange({ ...value, value: v })} context={{ thisId }} />}
      {value.kind === 'expression' && <FxInput value={value.expression} onChange={(v) => onChange({ ...value, expression: v })} context={{ thisId }} />}
      {value.kind === 'variable' && <VariablePicker project={project} value={value.name} onChange={(n) => onChange({ ...value, name: n })} />}
      {'widgetId' in value && <WidgetPicker diagram={diagram} value={value.widgetId} thisId={thisId} onChange={(id) => onChange({ ...value, widgetId: id } as ValueSource)} types={value.kind === 'panelState' ? ['dynamicPanel'] : undefined} />}
      {value.kind === 'widgetValue' && <Select value={value.property} options={WIDGET_PROPS.map((p) => ({ value: p, label: p }))} onChange={(p) => onChange({ ...value, property: p })} aria-label={t('Property')} />}
      {value.kind === 'areaOf' && <WidgetPicker diagram={diagram} value={value.targetId} thisId={thisId} placeholder={t('Target widget')} onChange={(id) => onChange({ ...value, targetId: id })} />}
    </div>
  );
}

export function ConditionDialog({ project, diagram, condition, thisId, onSave, onClose }: { project: Project; diagram: Diagram; condition?: Condition; thisId?: string | null; onSave(c: Condition | undefined): void; onClose(): void }) {
  useT();
  const [draft, setDraft] = useState<Condition>(() => (condition ? structuredCloneSafe(condition) : { match: 'all', clauses: [createClause()] }));
  const setClause = (i: number, patch: Partial<ConditionClause>) => setDraft((d) => ({ ...d, clauses: d.clauses.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));
  const nameOf = (id: string) => (id === thisId ? t('This widget') : widgetLabel(diagram.widgets[id]) ?? id);
  return (
    <Dialog
      title={t('Condition Builder')}
      onClose={onClose}
      width={760}
      footer={
        <>
          {condition && (
            <Button
              variant="danger"
              onClick={() => {
                onSave(undefined);
                onClose();
              }}
            >
              {t('Remove condition')}
            </Button>
          )}
          <span className="pe-spacer" />
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button
            variant="primary"
            onClick={() => {
              onSave(draft.clauses.length ? draft : undefined);
              onClose();
            }}
          >
            {t('OK')}
          </Button>
        </>
      }
    >
      <div className="pe-cond">
        <div className="pe-row pe-gap">
          <span>{t('Match')}</span>
          <Segmented value={draft.match} options={[{ value: 'all', label: t('All') }, { value: 'any', label: t('Any') }]} onChange={(m) => setDraft({ ...draft, match: m })} />
          <span className="pe-muted">{t('of the following:')}</span>
        </div>
        <div className="pe-cond-rows">
          {draft.clauses.map((c, i) => (
            <div key={c.id} className="pe-cond-row">
              <SourceEditor project={project} diagram={diagram} value={c.left} thisId={thisId} onChange={(left) => setClause(i, { left })} />
              <Select value={c.operator} options={(Object.keys(OPERATOR_LABELS) as ConditionOperator[]).map((o) => ({ value: o, label: t(OPERATOR_LABELS[o]) }))} onChange={(operator) => setClause(i, { operator })} aria-label={t('Operator')} />
              {!UNARY_OPERATORS.includes(c.operator) && <SourceEditor project={project} diagram={diagram} value={c.right} thisId={thisId} onChange={(right) => setClause(i, { right })} />}
              <button type="button" className="pe-icon-btn" title={t('Add row')} onClick={() => setDraft((d) => ({ ...d, clauses: [...d.clauses.slice(0, i + 1), createClause(), ...d.clauses.slice(i + 1)] }))}>
                <Plus size={14} />
              </button>
              <button type="button" className="pe-icon-btn" title={t('Delete row')} onClick={() => setDraft((d) => ({ ...d, clauses: d.clauses.filter((_, j) => j !== i) }))}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {!draft.clauses.length && (
            <Button icon={Plus} onClick={() => setDraft({ ...draft, clauses: [createClause()] })}>
              {t('Add row')}
            </Button>
          )}
        </div>
        <div className="pe-cond-desc">
          <div className="pe-label">{t('Description')}</div>
          <div>{draft.clauses.length ? describeCondition(draft, nameOf) : t('Always')}</div>
        </div>
      </div>
    </Dialog>
  );
}

function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
