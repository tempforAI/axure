/** Inline editors for each action type (Axure 11 style: configure directly under the action). */
import { Plus, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { NO_ANIMATION, PAGE_EVENTS, WIDGET_EVENTS, type Action, type Diagram, type EventName, type Id, type Project, type Widget } from '@prototyle/core';
import { Checkbox, CommitInput, NumberInput, Segmented, Select } from '../components';
import { t } from '../i18n';
import { AnimationPicker, FxInput, PagePicker, VariablePicker, WidgetPicker } from './pickers';

interface EditorProps<A extends Action> {
  action: A;
  onChange(a: Action): void;
  project: Project;
  diagram: Diagram;
  thisId: Id | null;
}

type Target<A> = A extends { targets: Array<infer T> } ? T : never;

function Row({ label, children }: { label?: ReactNode; children: ReactNode }) {
  return (
    <div className="pe-ae-row">
      {label !== undefined && <span className="pe-ae-label">{label}</span>}
      <div className="pe-ae-body">{children}</div>
    </div>
  );
}

/** Edits `action.targets` with a per-target editor and an "Add target" button. */
function Targets<A extends Action & { targets: unknown[] }>({ action, onChange, render, create, addLabel }: { action: A; onChange(a: Action): void; render(target: Target<A>, set: (patch: Partial<Target<A>>) => void, index: number): ReactNode; create(): Target<A>; addLabel?: string }) {
  const targets = action.targets as Array<Target<A>>;
  const setAt = (i: number, patch: Partial<Target<A>>) => onChange({ ...action, targets: targets.map((x, j) => (j === i ? { ...(x as object), ...(patch as object) } : x)) } as Action);
  return (
    <div className="pe-targets">
      {targets.map((tg, i) => (
        <div key={i} className="pe-target">
          <div className="pe-target-body">{render(tg, (p) => setAt(i, p), i)}</div>
          <button type="button" className="pe-icon-btn pe-target-del" title={t('Remove target')} onClick={() => onChange({ ...action, targets: targets.filter((_, j) => j !== i) } as Action)}>
            <Trash2 size={13} />
          </button>
        </div>
      ))}
      <button type="button" className="pe-link pe-add-target" onClick={() => onChange({ ...action, targets: [...targets, create()] } as Action)}>
        <Plus size={12} /> {addLabel ?? t('Add target')}
      </button>
    </div>
  );
}

const tri = (v: 'true' | 'false' | 'toggle', on: (v: 'true' | 'false' | 'toggle') => void, labels: [string, string, string]) => (
  <Segmented
    value={v}
    onChange={on}
    options={[
      { value: 'true', label: labels[0] },
      { value: 'false', label: labels[1] },
      { value: 'toggle', label: labels[2] },
    ]}
  />
);

function repeaters(d: Diagram): Widget[] {
  return Object.values(d.widgets).filter((w) => w.type === 'repeater');
}

function RepeaterPicker({ d, value, onChange }: { d: Diagram; value: Id; onChange(id: Id): void }) {
  return <WidgetPicker diagram={d} value={value} onChange={onChange} types={['repeater']} placeholder={t('Select repeater')} />;
}

function columnsOf(d: Diagram, id: Id): string[] {
  return d.widgets[id]?.props.dataset?.columns.map((c) => c.name) ?? [];
}

export function ActionEditor(props: EditorProps<Action>) {
  const { action: a, onChange, project, diagram: d, thisId } = props;
  const wp = (value: Id, on: (id: Id) => void, types?: Widget['type'][]) => <WidgetPicker diagram={d} value={value} onChange={on} thisId={thisId} types={types} />;
  switch (a.type) {
    case 'openLink': {
      const dest = a.destination;
      return (
        <div className="pe-ae">
          <Row label={t('Link to')}>
            <Select
              value={dest.kind}
              options={[
                { value: 'page', label: t('Page in this project') },
                { value: 'url', label: t('Link to URL or file') },
                { value: 'back', label: t('Back') },
                { value: 'reload', label: t('Reload page') },
              ]}
              onChange={(kind) => onChange({ ...a, destination: kind === 'page' ? { kind, pageId: '' } : kind === 'url' ? { kind, url: '' } : { kind } })}
            />
          </Row>
          {dest.kind === 'page' && (
            <Row label={t('Page')}>
              <PagePicker project={project} value={dest.pageId} onChange={(pageId) => onChange({ ...a, destination: { kind: 'page', pageId } })} />
            </Row>
          )}
          {dest.kind === 'url' && (
            <Row label="URL">
              <FxInput value={dest.url} placeholder="https://" onChange={(url) => onChange({ ...a, destination: { kind: 'url', url } })} />
            </Row>
          )}
          <Row label={t('Open in')}>
            <Select
              value={a.target}
              options={[
                { value: 'currentWindow', label: t('Current window') },
                { value: 'newWindow', label: t('New window/tab') },
                { value: 'popup', label: t('Popup window') },
                { value: 'parentFrame', label: t('Parent frame') },
                { value: 'frame', label: t('Inline frame') },
              ]}
              onChange={(target) => onChange({ ...a, target, popup: target === 'popup' ? a.popup ?? { width: 800, height: 600 } : a.popup })}
            />
          </Row>
          {a.target === 'popup' && (
            <Row label={t('Size')}>
              <div className="pe-row pe-gap">
                <NumberInput label="W" value={a.popup?.width ?? 800} min={50} onChange={(width, f) => f && onChange({ ...a, popup: { width, height: a.popup?.height ?? 600 } })} />
                <NumberInput label="H" value={a.popup?.height ?? 600} min={50} onChange={(height, f) => f && onChange({ ...a, popup: { width: a.popup?.width ?? 800, height } })} />
              </div>
            </Row>
          )}
          {a.target === 'frame' && <Row label={t('Frame')}>{wp(a.frameId ?? '', (frameId) => onChange({ ...a, frameId }), ['inlineFrame'])}</Row>}
        </div>
      );
    }
    case 'closeWindow':
      return <div className="pe-ae pe-muted-text">{t('Closes the current browser window.')}</div>;
    case 'scrollTo':
      return (
        <div className="pe-ae">
          <Row label={t('Target')}>{wp(a.widgetId, (widgetId) => onChange({ ...a, widgetId }))}</Row>
          <Row label={t('Scroll')}>
            <Segmented
              value={a.axis}
              onChange={(axis) => onChange({ ...a, axis })}
              options={[
                { value: 'both', label: t('Both') },
                { value: 'horizontal', label: t('Horizontal') },
                { value: 'vertical', label: t('Vertical') },
              ]}
            />
          </Row>
          <Row label={t('Animate')}>
            <AnimationPicker value={a.animation} onChange={(animation) => onChange({ ...a, animation })} />
          </Row>
        </div>
      );
    case 'setAdaptiveView':
      return (
        <div className="pe-ae">
          <Row label={t('View')}>
            <Select value={a.viewId} options={[{ value: 'auto', label: t('Auto') }, ...project.adaptiveViews.map((v) => ({ value: v.id, label: v.name }))]} onChange={(viewId) => onChange({ ...a, viewId })} />
          </Row>
        </div>
      );
    case 'showHide':
      return (
        <Targets
          action={a}
          onChange={onChange}
          create={() => ({ widgetId: '', visibility: 'toggle' as const, animation: { ...NO_ANIMATION } })}
          render={(tg, set) => (
            <>
              <Row label={t('Target')}>{wp(tg.widgetId, (widgetId) => set({ widgetId }))}</Row>
              <Row>
                <Segmented
                  value={tg.visibility}
                  onChange={(visibility) => set({ visibility })}
                  options={[
                    { value: 'show', label: t('Show') },
                    { value: 'hide', label: t('Hide') },
                    { value: 'toggle', label: t('Toggle') },
                  ]}
                />
              </Row>
              <Row label={t('Animate')}>
                <AnimationPicker value={tg.animation} onChange={(animation) => set({ animation })} />
              </Row>
              {tg.visibility !== 'hide' && (
                <Row>
                  <div className="pe-checks">
                    <Checkbox checked={!!tg.bringToFront} onChange={(bringToFront) => set({ bringToFront })} label={t('Bring to front')} />
                    <Checkbox checked={!!tg.treatAsLightbox} onChange={(treatAsLightbox) => set({ treatAsLightbox, lightboxColor: tg.lightboxColor ?? 'rgba(0,0,0,0.5)' })} label={t('Treat as lightbox')} />
                    <Checkbox checked={!!tg.flyout} onChange={(flyout) => set({ flyout })} label={t('Treat as flyout')} />
                  </div>
                </Row>
              )}
              <Row>
                <Checkbox checked={!!tg.pushWidgets} onChange={(pushWidgets) => set({ pushWidgets })} label={t('Push/pull widgets')} />
              </Row>
            </>
          )}
        />
      );
    case 'setPanelState':
      return (
        <Targets
          action={a}
          onChange={onChange}
          create={() => ({ widgetId: '', state: { kind: 'next' as const }, wrap: true, animationIn: { ...NO_ANIMATION }, animationOut: { ...NO_ANIMATION }, showIfHidden: true })}
          render={(tg, set) => {
            const panel = d.widgets[tg.widgetId];
            const states = panel?.props.states ?? [];
            const sv = tg.state.kind === 'state' ? `s:${tg.state.stateId}` : tg.state.kind;
            return (
              <>
                <Row label={t('Panel')}>{wp(tg.widgetId, (widgetId) => set({ widgetId }), ['dynamicPanel'])}</Row>
                <Row label={t('State')}>
                  <Select
                    value={sv}
                    options={[...states.map((s) => ({ value: `s:${s.id}`, label: s.name })), { value: 'next', label: t('Next') }, { value: 'previous', label: t('Previous') }, { value: 'value', label: t('Value') }]}
                    onChange={(v) => set({ state: v.startsWith('s:') ? { kind: 'state', stateId: v.slice(2) } : v === 'value' ? { kind: 'value', expression: '' } : { kind: v as 'next' | 'previous' } })}
                  />
                </Row>
                {tg.state.kind === 'value' && (
                  <Row label={t('Value')}>
                    <FxInput value={tg.state.expression} onChange={(expression) => set({ state: { kind: 'value', expression } })} />
                  </Row>
                )}
                {(tg.state.kind === 'next' || tg.state.kind === 'previous') && (
                  <Row>
                    <div className="pe-checks">
                      <Checkbox checked={tg.wrap} onChange={(wrap) => set({ wrap })} label={t('Wrap from last to first')} />
                      <Checkbox checked={!!tg.repeatEvery} onChange={(on) => set({ repeatEvery: on ? 1000 : undefined })} label={t('Repeat every')} />
                      {!!tg.repeatEvery && <NumberInput value={tg.repeatEvery} min={50} step={100} suffix="ms" onChange={(repeatEvery, f) => f && set({ repeatEvery })} width={90} />}
                    </div>
                  </Row>
                )}
                <Row label={t('Animate in')}>
                  <AnimationPicker value={tg.animationIn} onChange={(animationIn) => set({ animationIn })} />
                </Row>
                <Row label={t('Animate out')}>
                  <AnimationPicker value={tg.animationOut} onChange={(animationOut) => set({ animationOut })} />
                </Row>
                <Row>
                  <div className="pe-checks">
                    <Checkbox checked={tg.showIfHidden} onChange={(showIfHidden) => set({ showIfHidden })} label={t('Show if hidden')} />
                    <Checkbox checked={!!tg.pushWidgets} onChange={(pushWidgets) => set({ pushWidgets })} label={t('Push/pull widgets')} />
                  </div>
                </Row>
              </>
            );
          }}
        />
      );
    case 'setText':
      return (
        <Targets
          action={a}
          onChange={onChange}
          create={() => ({ widgetId: '', value: '' })}
          render={(tg, set) => (
            <>
              <Row label={t('Target')}>{wp(tg.widgetId, (widgetId) => set({ widgetId }))}</Row>
              <Row label={t('Value')}>
                <FxInput value={tg.value} onChange={(value) => set({ value })} context={{ thisId }} />
              </Row>
            </>
          )}
        />
      );
    case 'setImage':
      return (
        <Targets
          action={a}
          onChange={onChange}
          create={() => ({ widgetId: '', src: '' })}
          render={(tg, set) => (
            <>
              <Row label={t('Target')}>{wp(tg.widgetId, (widgetId) => set({ widgetId }), ['image'])}</Row>
              <Row label={t('Image')}>
                <Select value={tg.src.startsWith('asset:') ? tg.src : ''} placeholder={t('Project image')} options={Object.values(project.assets).map((as) => ({ value: `asset:${as.id}`, label: as.name }))} onChange={(src) => set({ src })} />
              </Row>
              <Row label="URL">
                <FxInput value={tg.src.startsWith('asset:') ? '' : tg.src} placeholder="https://" onChange={(src) => set({ src })} />
              </Row>
            </>
          )}
        />
      );
    case 'setSelected':
    case 'setEnabled':
    case 'setError': {
      const labels: [string, string, string] = a.type === 'setEnabled' ? [t('Enabled'), t('Disabled'), t('Toggle')] : a.type === 'setError' ? [t('Error'), t('No error'), t('Toggle')] : [t('Selected'), t('Unselected'), t('Toggle')];
      return (
        <Targets
          action={a}
          onChange={onChange}
          create={() => ({ widgetId: '', value: 'true' as const })}
          render={(tg, set) => (
            <>
              <Row label={t('Target')}>{wp(tg.widgetId, (widgetId) => set({ widgetId }))}</Row>
              <Row>{tri(tg.value, (value) => set({ value }), labels)}</Row>
            </>
          )}
        />
      );
    }
    case 'setSelectedOption':
      return (
        <Targets
          action={a}
          onChange={onChange}
          create={() => ({ widgetId: '', value: '' })}
          render={(tg, set) => {
            const opts = d.widgets[tg.widgetId]?.props.options ?? [];
            return (
              <>
                <Row label={t('Target')}>{wp(tg.widgetId, (widgetId) => set({ widgetId }), ['droplist', 'listBox'])}</Row>
                <Row label={t('Option')}>
                  {opts.length ? <Select value={opts.includes(tg.value) ? tg.value : ''} placeholder={t('Value')} options={opts.map((o) => ({ value: o, label: o }))} onChange={(value) => set({ value })} /> : null}
                  <FxInput value={tg.value} onChange={(value) => set({ value })} />
                </Row>
              </>
            );
          }}
        />
      );
    case 'setOpacity':
      return (
        <Targets
          action={a}
          onChange={onChange}
          create={() => ({ widgetId: '', opacity: 100, animation: { ...NO_ANIMATION } })}
          render={(tg, set) => (
            <>
              <Row label={t('Target')}>{wp(tg.widgetId, (widgetId) => set({ widgetId }))}</Row>
              <Row label={t('Opacity')}>
                <NumberInput value={tg.opacity} min={0} max={100} suffix="%" onChange={(opacity, f) => f && set({ opacity })} width={90} />
              </Row>
              <Row label={t('Animate')}>
                <AnimationPicker value={tg.animation} onChange={(animation) => set({ animation })} />
              </Row>
            </>
          )}
        />
      );
    case 'move':
      return (
        <Targets
          action={a}
          onChange={onChange}
          create={() => ({ widgetId: '', mode: 'by' as const, x: '0', y: '0', animation: { ...NO_ANIMATION } })}
          render={(tg, set) => (
            <>
              <Row label={t('Target')}>{wp(tg.widgetId, (widgetId) => set({ widgetId }))}</Row>
              <Row>
                <Segmented
                  value={tg.mode}
                  onChange={(mode) => set({ mode })}
                  options={[
                    { value: 'to', label: t('To') },
                    { value: 'by', label: t('By') },
                  ]}
                />
              </Row>
              <Row label="X">
                <FxInput value={tg.x} onChange={(x) => set({ x })} />
              </Row>
              <Row label="Y">
                <FxInput value={tg.y} onChange={(y) => set({ y })} />
              </Row>
              <Row label={t('Animate')}>
                <AnimationPicker value={tg.animation} onChange={(animation) => set({ animation })} />
              </Row>
              <Row label={t('Bounds')}>
                <div className="pe-row pe-gap pe-wrap">
                  {(['top', 'left', 'bottom', 'right'] as const).map((k) => (
                    <NumberInput key={k} label={t(k[0]!.toUpperCase() + k.slice(1))} value={tg.bounds?.[k] ?? null} placeholder="—" onChange={(v, f) => f && set({ bounds: { ...(tg.bounds ?? {}), [k]: v } })} width={88} />
                  ))}
                </div>
              </Row>
            </>
          )}
        />
      );
    case 'rotate':
      return (
        <Targets
          action={a}
          onChange={onChange}
          create={() => ({ widgetId: '', mode: 'by' as const, degrees: '90', animation: { ...NO_ANIMATION }, anchor: 'center' as const })}
          render={(tg, set) => (
            <>
              <Row label={t('Target')}>{wp(tg.widgetId, (widgetId) => set({ widgetId }))}</Row>
              <Row>
                <Segmented
                  value={tg.mode}
                  onChange={(mode) => set({ mode })}
                  options={[
                    { value: 'to', label: t('To') },
                    { value: 'by', label: t('By') },
                  ]}
                />
              </Row>
              <Row label={t('Degrees')}>
                <FxInput value={tg.degrees} onChange={(degrees) => set({ degrees })} />
              </Row>
              <Row label={t('Anchor')}>
                <Select
                  value={tg.anchor ?? 'center'}
                  options={[
                    { value: 'center', label: t('Center') },
                    { value: 'topLeft', label: t('Top left') },
                  ]}
                  onChange={(anchor) => set({ anchor })}
                />
              </Row>
              <Row label={t('Animate')}>
                <AnimationPicker value={tg.animation} onChange={(animation) => set({ animation })} />
              </Row>
            </>
          )}
        />
      );
    case 'resize':
      return (
        <Targets
          action={a}
          onChange={onChange}
          create={() => ({ widgetId: '', width: '100', height: '100', anchor: 'topLeft' as const, animation: { ...NO_ANIMATION } })}
          render={(tg, set) => (
            <>
              <Row label={t('Target')}>{wp(tg.widgetId, (widgetId) => set({ widgetId }))}</Row>
              <Row label={t('Width')}>
                <FxInput value={tg.width} onChange={(width) => set({ width })} />
              </Row>
              <Row label={t('Height')}>
                <FxInput value={tg.height} onChange={(height) => set({ height })} />
              </Row>
              <Row label={t('Anchor')}>
                <Select
                  value={tg.anchor}
                  options={[
                    { value: 'topLeft', label: t('Top left') },
                    { value: 'top', label: t('Top') },
                    { value: 'left', label: t('Left') },
                    { value: 'center', label: t('Center') },
                  ]}
                  onChange={(anchor) => set({ anchor })}
                />
              </Row>
              <Row label={t('Animate')}>
                <AnimationPicker value={tg.animation} onChange={(animation) => set({ animation })} />
              </Row>
            </>
          )}
        />
      );
    case 'bringToFront':
    case 'sendToBack':
      return <Targets action={a} onChange={onChange} create={() => ({ widgetId: '' })} render={(tg, set) => <Row label={t('Target')}>{wp(tg.widgetId, (widgetId) => set({ widgetId }))}</Row>} />;
    case 'focus':
      return (
        <div className="pe-ae">
          <Row label={t('Target')}>{wp(a.widgetId, (widgetId) => onChange({ ...a, widgetId }))}</Row>
          <Row>
            <Checkbox checked={!!a.selectText} onChange={(selectText) => onChange({ ...a, selectText })} label={t('Select text on focus')} />
          </Row>
        </div>
      );
    case 'expandCollapse':
      return (
        <Targets
          action={a}
          onChange={onChange}
          create={() => ({ widgetId: '', mode: 'toggle' as const })}
          render={(tg, set) => (
            <>
              <Row label={t('Tree')}>{wp(tg.widgetId, (widgetId) => set({ widgetId }), ['treeMenu'])}</Row>
              <Row>
                <Segmented
                  value={tg.mode}
                  onChange={(mode) => set({ mode })}
                  options={[
                    { value: 'expand', label: t('Expand') },
                    { value: 'collapse', label: t('Collapse') },
                    { value: 'toggle', label: t('Toggle') },
                  ]}
                />
              </Row>
            </>
          )}
        />
      );
    case 'setListOptions':
      return (
        <div className="pe-ae">
          <Row label={t('Target')}>{wp(a.widgetId, (widgetId) => onChange({ ...a, widgetId }), ['droplist', 'listBox'])}</Row>
          <Row label={t('Options')}>
            <FxInput value={a.options} multiline placeholder={t('One option per line')} onChange={(options) => onChange({ ...a, options })} />
          </Row>
        </div>
      );
    case 'setVariable':
      return (
        <Targets
          action={a}
          onChange={onChange}
          addLabel={t('Add variable')}
          create={() => ({ name: project.variables[0]?.name ?? '', value: '' })}
          render={(tg, set) => (
            <>
              <Row label={t('Variable')}>
                <VariablePicker project={project} value={tg.name} onChange={(name) => set({ name })} />
              </Row>
              <Row label={t('Value')}>
                <FxInput value={tg.value} onChange={(value) => set({ value })} />
              </Row>
            </>
          )}
        />
      );
    case 'wait':
      return (
        <div className="pe-ae">
          <Row label={t('Wait')}>
            <NumberInput value={a.duration} min={0} step={100} suffix="ms" onChange={(duration, f) => f && onChange({ ...a, duration })} width={110} />
          </Row>
        </div>
      );
    case 'fireEvent':
      return (
        <Targets
          action={a}
          onChange={onChange}
          create={() => ({ widgetId: thisId ?? 'page', event: (thisId ? 'onClick' : 'onPageLoad') as EventName })}
          render={(tg, set) => (
            <>
              <Row label={t('Target')}>
                <Select value={tg.widgetId} options={[{ value: 'page', label: t('Page') }, ...Object.values(d.widgets).map((w) => ({ value: w.id, label: w.id === thisId ? t('This widget') : w.name || w.type }))]} onChange={(widgetId) => set({ widgetId, event: widgetId === 'page' ? 'onPageLoad' : 'onClick' })} />
              </Row>
              <Row label={t('Event')}>
                <Select value={tg.event} options={(tg.widgetId === 'page' ? PAGE_EVENTS : WIDGET_EVENTS).map((e) => ({ value: e.event, label: t(e.label) }))} onChange={(event) => set({ event })} />
              </Row>
            </>
          )}
        />
      );
    case 'raiseEvent':
      return (
        <div className="pe-ae">
          <Row label={t('Event name')}>
            <CommitInput value={a.name} placeholder="OnSomethingHappened" onCommit={(name) => onChange({ ...a, name })} />
          </Row>
          <div className="pe-hint">{t('Instances of this master can handle the event in their interactions.')}</div>
        </div>
      );
    case 'addRows': {
      const cols = columnsOf(d, a.widgetId);
      return (
        <div className="pe-ae">
          <Row label={t('Repeater')}>
            <RepeaterPicker d={d} value={a.widgetId} onChange={(widgetId) => onChange({ ...a, widgetId })} />
          </Row>
          {cols.length > 0 && (
            <div className="pe-mini-grid">
              <div className="pe-mini-grid-row pe-mini-grid-head">
                {cols.map((c) => (
                  <span key={c}>{c}</span>
                ))}
                <span />
              </div>
              {a.rows.map((row, ri) => (
                <div key={ri} className="pe-mini-grid-row">
                  {cols.map((c) => (
                    <CommitInput key={c} value={row[c] ?? ''} onCommit={(v) => onChange({ ...a, rows: a.rows.map((r, j) => (j === ri ? { ...r, [c]: v } : r)) })} />
                  ))}
                  <button type="button" className="pe-icon-btn" title={t('Remove row')} onClick={() => onChange({ ...a, rows: a.rows.filter((_, j) => j !== ri) })}>
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
              <button type="button" className="pe-link" onClick={() => onChange({ ...a, rows: [...a.rows, Object.fromEntries(cols.map((c) => [c, '']))] })}>
                <Plus size={12} /> {t('Add row')}
              </button>
            </div>
          )}
        </div>
      );
    }
    case 'markRows':
    case 'deleteRows':
    case 'updateRows': {
      const modes = a.type === 'markRows' ? (['this', 'all', 'rule'] as const) : (['this', 'marked', 'rule'] as const);
      const cols = columnsOf(d, a.widgetId);
      return (
        <div className="pe-ae">
          <Row label={t('Repeater')}>
            <RepeaterPicker d={d} value={a.widgetId} onChange={(widgetId) => onChange({ ...a, widgetId } as Action)} />
          </Row>
          <Row label={t('Rows')}>
            <Segmented value={a.mode} onChange={(mode) => onChange({ ...a, mode } as Action)} options={modes.map((m) => ({ value: m, label: t(m === 'this' ? 'This' : m === 'all' ? 'All' : m === 'marked' ? 'Marked' : 'Rule') }))} />
          </Row>
          {a.mode === 'rule' && (
            <Row label={t('Rule')}>
              <FxInput value={a.rule ?? ''} placeholder="[[Item.Column0 == 'x']]" onChange={(rule) => onChange({ ...a, rule } as Action)} context={{ repeater: true }} />
            </Row>
          )}
          {a.type === 'markRows' && (
            <Row>
              <Checkbox checked={!!a.unmark} onChange={(unmark) => onChange({ ...a, unmark })} label={t('Unmark')} />
            </Row>
          )}
          {a.type === 'updateRows' &&
            cols.map((c) => (
              <Row key={c} label={c}>
                <FxInput value={a.values[c] ?? ''} onChange={(v) => onChange({ ...a, values: { ...a.values, [c]: v } })} context={{ repeater: true }} />
              </Row>
            ))}
        </div>
      );
    }
    case 'addFilter':
      return (
        <div className="pe-ae">
          <Row label={t('Repeater')}>
            <RepeaterPicker d={d} value={a.widgetId} onChange={(widgetId) => onChange({ ...a, widgetId })} />
          </Row>
          <Row label={t('Name')}>
            <CommitInput value={a.name} onCommit={(name) => onChange({ ...a, name })} />
          </Row>
          <Row label={t('Rule')}>
            <FxInput value={a.rule} placeholder="[[Item.Column0 > 10]]" onChange={(rule) => onChange({ ...a, rule })} context={{ repeater: true }} />
          </Row>
          <Row>
            <Checkbox checked={a.removeOthers} onChange={(removeOthers) => onChange({ ...a, removeOthers })} label={t('Remove other filters')} />
          </Row>
        </div>
      );
    case 'removeFilter':
    case 'removeSort':
      return (
        <div className="pe-ae">
          <Row label={t('Repeater')}>
            <RepeaterPicker d={d} value={a.widgetId} onChange={(widgetId) => onChange({ ...a, widgetId })} />
          </Row>
          <Row label={t('Name')}>
            <CommitInput value={a.name ?? ''} placeholder={t('All')} onCommit={(name) => onChange({ ...a, name: name || undefined })} />
          </Row>
        </div>
      );
    case 'addSort': {
      const cols = columnsOf(d, a.widgetId);
      return (
        <div className="pe-ae">
          <Row label={t('Repeater')}>
            <RepeaterPicker d={d} value={a.widgetId} onChange={(widgetId) => onChange({ ...a, widgetId })} />
          </Row>
          <Row label={t('Name')}>
            <CommitInput value={a.name} onCommit={(name) => onChange({ ...a, name })} />
          </Row>
          <Row label={t('Column')}>
            <Select value={cols.includes(a.column) ? a.column : ''} placeholder={t('Column')} options={cols.map((c) => ({ value: c, label: c }))} onChange={(column) => onChange({ ...a, column })} />
          </Row>
          <Row label={t('Sort as')}>
            <Select
              value={a.sortAs}
              options={[
                { value: 'text', label: t('Text') },
                { value: 'textCaseSensitive', label: t('Text (case sensitive)') },
                { value: 'number', label: t('Number') },
                { value: 'date', label: t('Date') },
              ]}
              onChange={(sortAs) => onChange({ ...a, sortAs })}
            />
          </Row>
          <Row label={t('Order')}>
            <Segmented
              value={a.order}
              onChange={(order) => onChange({ ...a, order })}
              options={[
                { value: 'ascending', label: t('Ascending') },
                { value: 'descending', label: t('Descending') },
                { value: 'toggle', label: t('Toggle') },
              ]}
            />
          </Row>
        </div>
      );
    }
    case 'setItemsPerPage':
      return (
        <div className="pe-ae">
          <Row label={t('Repeater')}>
            <RepeaterPicker d={d} value={a.widgetId} onChange={(widgetId) => onChange({ ...a, widgetId })} />
          </Row>
          <Row label={t('Items per page')}>
            <NumberInput value={a.count} min={0} onChange={(count, f) => f && onChange({ ...a, count })} width={90} />
          </Row>
        </div>
      );
    case 'setCurrentPage':
      return (
        <div className="pe-ae">
          <Row label={t('Repeater')}>
            <RepeaterPicker d={d} value={a.widgetId} onChange={(widgetId) => onChange({ ...a, widgetId })} />
          </Row>
          <Row label={t('Page')}>
            <FxInput value={a.page} onChange={(page) => onChange({ ...a, page })} />
          </Row>
        </div>
      );
    case 'comment':
      return (
        <div className="pe-ae">
          <CommitInput multiline value={a.text} placeholder={t('Comment')} onCommit={(text) => onChange({ ...a, text })} />
        </div>
      );
  }
}

export { repeaters };
