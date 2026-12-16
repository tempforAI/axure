/** Type-specific widget properties shown in the Style panel. */
import { ArrowDown, ArrowUp, Copy, ExternalLink, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { deletePanelState, reorderPanelState, type ConnectorEnd, type Diagram, type MasterBehavior, type Project, type ShapeKind, type TableCell, type Widget, type WidgetProps as WProps } from '@prototyle/core';
import { ICON_NAMES } from '@prototyle/runtime';
import { Button, Checkbox, CommitInput, IconButton, NumberInput, Popover, RuntimeIcon, Select, type Anchor } from '../../components';
import { t, useT } from '../../i18n';
import { apply, applyToDiagram, useViewport } from '../../store';
import { addState, breakAwaySelection, editPanelState, openMaster, patchSelection, replaceImage } from '../../commands';
import { pickFile } from '../../canvas/Canvas';
import { BEHAVIOR_LABELS } from '../MastersPanel';
import { Row, Section } from './common';
import { RepeaterDataSection, RepeaterLayoutSection } from './RepeaterData';
import { nestedToText, textToNested, type Nested } from './treeText';

const SHAPES: ShapeKind[] = ['rectangle', 'ellipse', 'triangle', 'diamond', 'hexagon', 'star', 'heart', 'parallelogram', 'trapezoid', 'arrowRight', 'arrowLeft', 'cross', 'speechBubble', 'document', 'database', 'actor'];
const SHAPE_LABELS: Record<ShapeKind, string> = {
  rectangle: 'Rectangle',
  ellipse: 'Ellipse',
  triangle: 'Triangle',
  diamond: 'Diamond',
  hexagon: 'Hexagon',
  star: 'Star',
  heart: 'Heart',
  parallelogram: 'Parallelogram',
  trapezoid: 'Trapezoid',
  arrowRight: 'Arrow right',
  arrowLeft: 'Arrow left',
  cross: 'Cross',
  speechBubble: 'Speech bubble',
  document: 'Document',
  database: 'Database',
  actor: 'Actor',
};
const SHAPED = new Set(['box', 'shape', 'ellipse', 'placeholder', 'flowRect', 'flowRounded', 'flowDiamond', 'flowEllipse', 'flowDocument', 'flowParallelogram', 'flowDatabase', 'flowActor']);
const ARROWS: ConnectorEnd['arrow'][] = ['none', 'arrow', 'triangle', 'circle', 'diamond'];

function setProps(label: string, props: Partial<WProps>, mergeKey?: string, ids?: string[]) {
  patchSelection(label, { props }, mergeKey, ids);
}

function IconPickerButton({ value, onChange }: { value: string | undefined; onChange(v: string): void }) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [q, setQ] = useState('');
  const list = ICON_NAMES.filter((n) => !q || n.includes(q.toLowerCase())).slice(0, 240);
  return (
    <>
      <Button
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAnchor({ x: r.left, y: r.top, width: r.width, height: r.height });
        }}
      >
        {value && <RuntimeIcon name={value} size={14} />} {value ?? t('Choose icon')}
      </Button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} className="pe-icon-pop">
          <input className="pe-input" autoFocus placeholder={t('Search icons')} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
          <div className="pe-lib-icons">
            {list.map((n) => (
              <button key={n} type="button" className="pe-lib-icon" title={n} onClick={() => (onChange(n), setAnchor(null))}>
                <RuntimeIcon name={n} size={18} />
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}

function NestedEditor({ value, onChange, rows = 6 }: { value: Nested[]; onChange(v: Nested[]): void; rows?: number }) {
  return (
    <>
      <CommitInput multiline rows={rows} value={nestedToText(value)} onCommit={(text) => onChange(textToNested(text, value))} />
      <p className="pe-hint">{t('One item per line. Indent with two spaces to nest.')}</p>
    </>
  );
}

function PanelStates({ widget }: { widget: Widget }) {
  useT();
  const states = widget.props.states ?? [];
  const container = useViewport((s) => s.container);
  const editing = container?.kind === 'state' && container.panelId === widget.id ? container.stateId : null;
  return (
    <Section title={t('Panel States')} id="panel-states" right={<IconButton icon={Plus} size={13} title={t('Add state')} onClick={() => addState(widget.id)} />}>
      <ul className="pe-states">
        {states.map((s, i) => (
          <li key={s.id} className={editing === s.id ? 'pe-active' : undefined}>
            <button type="button" className="pe-icon-btn" title={s.id === widget.props.activeStateId ? t('Default state') : t('Set as default state')} onClick={() => setProps(t('Default State'), { activeStateId: s.id }, undefined, [widget.id])}>
              <Star size={12} fill={s.id === widget.props.activeStateId ? 'currentColor' : 'none'} />
            </button>
            <CommitInput
              value={s.name}
              aria-label={t('State name')}
              onCommit={(name) =>
                applyToDiagram(t('Rename State'), (d) => {
                  const st = d.widgets[widget.id]?.props.states?.find((x) => x.id === s.id);
                  if (st && name.trim()) st.name = name.trim();
                })
              }
            />
            <IconButton icon={Pencil} size={12} title={t('Edit state')} onClick={() => editPanelState(widget.id, s.id)} />
            <IconButton icon={Copy} size={12} title={t('Duplicate state')} onClick={() => addState(widget.id, s.id)} />
            <IconButton icon={ArrowUp} size={12} title={t('Move up')} disabled={i === 0} onClick={() => applyToDiagram(t('Reorder States'), (d) => reorderPanelState(d as Diagram, widget.id, s.id, i - 1))} />
            <IconButton icon={ArrowDown} size={12} title={t('Move down')} disabled={i === states.length - 1} onClick={() => applyToDiagram(t('Reorder States'), (d) => reorderPanelState(d as Diagram, widget.id, s.id, i + 1))} />
            <IconButton
              icon={Trash2}
              size={12}
              title={t('Delete state')}
              disabled={states.length <= 1}
              onClick={() => {
                if (editing === s.id) editPanelState(widget.id, states[i === 0 ? 1 : 0]!.id);
                applyToDiagram(t('Delete State'), (d) => deletePanelState(d as Diagram, widget.id, s.id));
              }}
            />
          </li>
        ))}
      </ul>
      <Row>
        <Checkbox checked={!!widget.props.fitToContent} label={t('Fit to content')} onChange={(fitToContent) => setProps(t('Fit to Content'), { fitToContent })} />
      </Row>
      <Row>
        <span className="pe-muted">{t('Scrollbars')}</span>
        <Select
          value={widget.props.scrollbars ?? 'never'}
          options={[
            { value: 'never', label: t('Never show') },
            { value: 'auto', label: t('Show as needed') },
            { value: 'vertical', label: t('Vertical as needed') },
            { value: 'horizontal', label: t('Horizontal as needed') },
            { value: 'always', label: t('Always show') },
          ]}
          onChange={(scrollbars) => setProps(t('Scrollbars'), { scrollbars })}
          aria-label={t('Scrollbars')}
        />
      </Row>
      <Row>
        <Checkbox checked={!!widget.props.pinToBrowser} label={t('Pin to browser')} onChange={(v) => setProps(t('Pin to Browser'), { pinToBrowser: v ? { horizontal: 'center', vertical: 'middle' } : null })} />
      </Row>
      {widget.props.pinToBrowser && (
        <Row>
          <Select value={widget.props.pinToBrowser.horizontal} options={[{ value: 'left', label: t('Left') }, { value: 'center', label: t('Center') }, { value: 'right', label: t('Right') }]} onChange={(horizontal) => setProps(t('Pin to Browser'), { pinToBrowser: { ...widget.props.pinToBrowser!, horizontal } })} aria-label={t('Horizontal')} />
          <Select value={widget.props.pinToBrowser.vertical} options={[{ value: 'top', label: t('Top') }, { value: 'middle', label: t('Middle') }, { value: 'bottom', label: t('Bottom') }]} onChange={(vertical) => setProps(t('Pin to Browser'), { pinToBrowser: { ...widget.props.pinToBrowser!, vertical } })} aria-label={t('Vertical')} />
        </Row>
      )}
    </Section>
  );
}

function MasterSection({ widget, project }: { widget: Widget; project: Project }) {
  useT();
  const m = widget.props.masterId ? project.masters[widget.props.masterId] : undefined;
  const overrides = widget.props.masterOverrides ?? {};
  const texts = m ? Object.values(m.widgets).filter((w) => w.text && w.type !== 'group') : [];
  return (
    <Section title={t('Master')} id="master">
      {!m ? (
        <p className="pe-hint pe-error">{t('The master of this instance was deleted.')}</p>
      ) : (
        <>
          <Row>
            <strong className="pe-grow">{m.name}</strong>
            <IconButton icon={ExternalLink} size={13} label={t('Open')} title={t('Open master')} onClick={() => openMaster(m.id)} />
          </Row>
          <Row>
            <span className="pe-muted">{t('Behavior')}</span>
            <Select value={m.behavior} options={(Object.keys(BEHAVIOR_LABELS) as MasterBehavior[]).map((b) => ({ value: b, label: t(BEHAVIOR_LABELS[b]) }))} onChange={(b) => apply(t('Change Master Behavior'), (p) => void (p.masters[m.id]!.behavior = b))} aria-label={t('Behavior')} />
          </Row>
          {texts.length > 0 && (
            <div className="pe-overrides">
              <div className="pe-label">{t('Text overrides')}</div>
              {texts.map((w) => (
                <Row key={w.id}>
                  <span className="pe-muted pe-ellipsis" title={w.name || w.text}>
                    {w.name || w.text.slice(0, 16)}
                  </span>
                  <CommitInput
                    value={overrides[w.id]?.text ?? ''}
                    placeholder={w.text}
                    onCommit={(v) => {
                      const next = { ...overrides };
                      if (v) next[w.id] = { text: v };
                      else delete next[w.id];
                      setProps(t('Override Text'), { masterOverrides: next }, undefined, [widget.id]);
                    }}
                  />
                </Row>
              ))}
            </div>
          )}
          <Button onClick={() => breakAwaySelection()}>{t('Break Away from Master')}</Button>
        </>
      )}
    </Section>
  );
}

function TableSection({ widget }: { widget: Widget }) {
  useT();
  const cells = widget.props.cells ?? [];
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  const resize = (r: number, c: number) =>
    applyToDiagram(t('Resize Table'), (d) => {
      const w = d.widgets[widget.id];
      if (!w) return;
      const old = (w.props.cells ?? []) as TableCell[][];
      const next: TableCell[][] = Array.from({ length: r }, (_, ri) => Array.from({ length: c }, (_, ci) => old[ri]?.[ci] ?? { text: '' }));
      w.props.cells = next;
      w.props.rows = r;
      w.props.cols = c;
      const cw = (w.props.columnWidths as number[] | undefined) ?? [];
      const rh = (w.props.rowHeights as number[] | undefined) ?? [];
      const avgW = cw.length ? cw.reduce((a, b) => a + b, 0) / cw.length : w.width / Math.max(1, c);
      const avgH = rh.length ? rh.reduce((a, b) => a + b, 0) / rh.length : w.height / Math.max(1, r);
      w.props.columnWidths = Array.from({ length: c }, (_, i) => cw[i] ?? Math.round(avgW));
      w.props.rowHeights = Array.from({ length: r }, (_, i) => rh[i] ?? Math.round(avgH));
      w.width = (w.props.columnWidths as number[]).reduce((a, b) => a + b, 0);
      w.height = (w.props.rowHeights as number[]).reduce((a, b) => a + b, 0);
    });
  return (
    <Section title={t('Table')} id="table">
      <Row>
        <NumberInput label={t('Rows')} value={rows} min={1} max={100} onChange={(v, final) => final && resize(v, cols)} />
        <NumberInput label={t('Columns')} value={cols} min={1} max={30} onChange={(v, final) => final && resize(rows, v)} />
      </Row>
      <div className="pe-ds-wrap">
        <table className="pe-ds">
          <tbody>
            {cells.map((r, ri) => (
              <tr key={ri}>
                {r.map((c, ci) => (
                  <td key={ci}>
                    <CommitInput
                      value={c.text}
                      aria-label={`${ri + 1},${ci + 1}`}
                      onCommit={(v) =>
                        applyToDiagram(t('Edit Cell'), (d) => {
                          const cell = (d.widgets[widget.id]?.props.cells as TableCell[][] | undefined)?.[ri]?.[ci];
                          if (cell) cell.text = v;
                        })
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function ConnectorSection({ widget }: { widget: Widget }) {
  useT();
  const from = widget.props.from ?? { arrow: 'none' as const };
  const to = widget.props.to ?? { arrow: 'arrow' as const };
  const arrowOpts = ARROWS.map((a) => ({ value: a, label: t(a === 'none' ? 'None' : a === 'arrow' ? 'Arrow' : a === 'triangle' ? 'Triangle' : a === 'circle' ? 'Circle' : 'Diamond') }));
  return (
    <Section title={t('Connector')} id="connector">
      <Row>
        <span className="pe-muted">{t('Line')}</span>
        <Select value={widget.props.lineStyle ?? 'straight'} options={[{ value: 'straight', label: t('Straight') }, { value: 'elbow', label: t('Elbow') }, { value: 'curved', label: t('Curved') }]} onChange={(lineStyle) => setProps(t('Connector Style'), { lineStyle })} aria-label={t('Line style')} />
      </Row>
      <Row>
        <span className="pe-muted">{t('Start')}</span>
        <Select value={from.arrow} options={arrowOpts} onChange={(arrow) => setProps(t('Arrow Style'), { from: { ...from, arrow } as ConnectorEnd })} aria-label={t('Start arrow')} />
        <span className="pe-muted">{t('End')}</span>
        <Select value={to.arrow} options={arrowOpts} onChange={(arrow) => setProps(t('Arrow Style'), { to: { ...to, arrow } as ConnectorEnd })} aria-label={t('End arrow')} />
      </Row>
    </Section>
  );
}

export function WidgetPropsSections({ widget, project, multi }: { widget: Widget; project: Project; multi: boolean }) {
  useT();
  const p = widget.props;
  const ty = widget.type;
  const out: React.ReactNode[] = [];
  const general: React.ReactNode[] = [];
  if (SHAPED.has(ty))
    general.push(
      <Row key="shape">
        <span className="pe-muted">{t('Shape')}</span>
        <Select value={p.shape ?? (ty === 'ellipse' || ty === 'flowEllipse' ? 'ellipse' : 'rectangle')} options={SHAPES.map((s) => ({ value: s, label: t(SHAPE_LABELS[s]) }))} onChange={(shape) => setProps(t('Change Shape'), { shape })} aria-label={t('Shape')} />
      </Row>,
    );
  if (ty === 'image')
    general.push(
      <Row key="img">
        <Button
          onClick={async () => {
            const f = await pickFile('image/*');
            if (f) await replaceImage(widget.id, f);
          }}
        >
          {p.imageSrc ? t('Replace image…') : t('Import image…')}
        </Button>
        {p.imageSrc && <IconButton icon={Trash2} size={13} title={t('Clear image')} onClick={() => setProps(t('Clear Image'), { imageSrc: undefined })} />}
      </Row>,
      <Row key="alt">
        <span className="pe-muted">{t('Alt text')}</span>
        <CommitInput value={p.imageAlt ?? ''} onCommit={(imageAlt) => setProps(t('Alt Text'), { imageAlt })} />
      </Row>,
    );
  if (ty === 'icon')
    general.push(
      <Row key="icon">
        <IconPickerButton value={p.icon} onChange={(icon) => setProps(t('Change Icon'), { icon })} />
      </Row>,
    );
  if (ty === 'link' || ty === 'linkButton')
    general.push(
      <Row key="href">
        <span className="pe-muted">{t('URL')}</span>
        <CommitInput value={p.href ?? ''} placeholder="https://" onCommit={(href) => setProps(t('Link'), { href })} />
      </Row>,
    );
  if (ty === 'textField' || ty === 'textArea') {
    if (ty === 'textField')
      general.push(
        <Row key="itype">
          <span className="pe-muted">{t('Type')}</span>
          <Select
            value={p.inputType ?? 'text'}
            options={(['text', 'password', 'email', 'number', 'tel', 'url', 'date', 'time', 'search', 'color'] as const).map((v) => ({ value: v, label: t(v === 'tel' ? 'Phone number' : v === 'url' ? 'URL' : v.charAt(0).toUpperCase() + v.slice(1)) }))}
            onChange={(inputType) => setProps(t('Input Type'), { inputType })}
            aria-label={t('Input type')}
          />
        </Row>,
      );
    general.push(
      <Row key="hint">
        <span className="pe-muted">{t('Hint text')}</span>
        <CommitInput value={p.placeholderText ?? ''} onCommit={(placeholderText) => setProps(t('Hint Text'), { placeholderText })} />
      </Row>,
      <Row key="max">
        <NumberInput label={t('Max length')} value={p.maxLength ?? null} placeholder="∞" min={0} onChange={(v) => setProps(t('Max Length'), { maxLength: v || undefined }, 'maxlen')} />
        <Checkbox checked={!!p.readOnly} label={t('Read only')} onChange={(readOnly) => setProps(t('Read Only'), { readOnly })} />
      </Row>,
    );
  }
  if (ty === 'droplist' || ty === 'listBox') {
    general.push(
      <div key="opts">
        <div className="pe-label">{t('Options')}</div>
        <CommitInput multiline rows={5} value={(p.options ?? []).join('\n')} onCommit={(v) => setProps(t('Edit Options'), { options: v.split('\n').map((x) => x.trim()).filter(Boolean) })} />
      </div>,
      <Row key="sel">
        <span className="pe-muted">{t('Selected')}</span>
        <Select value={p.selectedOption ?? ''} placeholder={t('None')} options={(p.options ?? []).map((o) => ({ value: o, label: o }))} onChange={(selectedOption) => setProps(t('Selected Option'), { selectedOption })} aria-label={t('Selected option')} />
      </Row>,
    );
    if (ty === 'listBox') general.push(<Checkbox key="multi" checked={!!p.multiple} label={t('Allow multiple selection')} onChange={(multiple) => setProps(t('Multiple Selection'), { multiple })} />);
  }
  if (ty === 'checkbox' || ty === 'radioButton' || ty === 'toggle')
    general.push(
      <Row key="checked">
        <Checkbox checked={!!p.checked} label={t('Checked')} onChange={(checked) => setProps(t('Checked'), { checked })} />
      </Row>,
    );
  if (ty === 'radioButton' || ty === 'checkbox' || ty === 'box' || ty === 'button')
    general.push(
      <Row key="group">
        <span className="pe-muted">{t('Selection group')}</span>
        <CommitInput value={p.selectionGroup ?? ''} onCommit={(selectionGroup) => setProps(t('Selection Group'), { selectionGroup: selectionGroup || undefined })} />
      </Row>,
    );
  if (ty === 'slider')
    general.push(
      <Row key="slider">
        <NumberInput label={t('Min')} value={p.min ?? 0} onChange={(min) => setProps(t('Slider'), { min }, 'smin')} width={48} />
        <NumberInput label={t('Max')} value={p.max ?? 100} onChange={(max) => setProps(t('Slider'), { max }, 'smax')} width={48} />
        <NumberInput label={t('Value')} value={p.value ?? 50} onChange={(value) => setProps(t('Slider'), { value }, 'sval')} width={48} />
        <NumberInput label={t('Step')} value={p.step ?? 1} min={0} precision={2} onChange={(step) => setProps(t('Slider'), { step }, 'sstep')} width={48} />
      </Row>,
    );
  if (ty === 'inlineFrame' || ty === 'video' || ty === 'map')
    general.push(
      <Row key="src">
        <span className="pe-muted">{ty === 'map' ? t('Address') : t('URL')}</span>
        <CommitInput value={p.src ?? ''} placeholder={ty === 'map' ? t('City or address') : 'https://'} onCommit={(src) => setProps(t('Source'), { src })} />
      </Row>,
    );
  if (ty === 'video') general.push(<Checkbox key="auto" checked={!!p.autoplay} label={t('Autoplay')} onChange={(autoplay) => setProps(t('Autoplay'), { autoplay })} />);
  if (ty === 'tabs')
    general.push(
      <div key="tabs">
        <div className="pe-label">{t('Tabs')}</div>
        <CommitInput multiline rows={4} value={(p.tabs ?? []).join('\n')} onCommit={(v) => setProps(t('Edit Tabs'), { tabs: v.split('\n').map((x) => x.trim()).filter(Boolean) })} />
        <NumberInput label={t('Active tab')} value={(p.activeTab ?? 0) + 1} min={1} max={(p.tabs ?? []).length || 1} onChange={(v) => setProps(t('Active Tab'), { activeTab: v - 1 })} />
      </div>,
    );
  if (ty === 'treeMenu') general.push(<NestedEditor key="tree" value={(p.treeNodes ?? []) as Nested[]} onChange={(v) => setProps(t('Edit Tree'), { treeNodes: v as never })} />);
  if (ty === 'classicMenu')
    general.push(
      <NestedEditor key="menu" value={(p.menuItems ?? []) as Nested[]} onChange={(v) => setProps(t('Edit Menu'), { menuItems: v as never })} />,
      <Row key="orient">
        <span className="pe-muted">{t('Orientation')}</span>
        <Select value={p.menuOrientation ?? 'horizontal'} options={[{ value: 'horizontal', label: t('Horizontal') }, { value: 'vertical', label: t('Vertical') }]} onChange={(menuOrientation) => setProps(t('Menu Orientation'), { menuOrientation })} aria-label={t('Orientation')} />
      </Row>,
    );
  if (general.length) out.push(<Section key="general" title={t('Properties')} id="props">{general}</Section>);
  if (!multi) {
    if (ty === 'dynamicPanel') out.push(<PanelStates key="states" widget={widget} />);
    if (ty === 'repeater') out.push(<RepeaterDataSection key="rd" widget={widget} />, <RepeaterLayoutSection key="rl" widget={widget} />);
    if (ty === 'masterInstance') out.push(<MasterSection key="master" widget={widget} project={project} />);
    if (ty === 'table') out.push(<TableSection key="table" widget={widget} />);
  }
  if (ty === 'connector') out.push(<ConnectorSection key="conn" widget={widget} />);
  return <>{out}</>;
}
