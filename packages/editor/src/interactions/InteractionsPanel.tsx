/** Interactions tab: events → cases → actions, edited inline like Axure RP 11. */
import clsx from 'clsx';
import { ChevronDown, ChevronRight, ClipboardPaste, Copy, Filter, GripVertical, MoreHorizontal, Plus, Trash2, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { describeAction, describeCondition, getDiagram, type Action, type ActionType, type Diagram, type EventName, type Id, type Interaction, type Project, type Widget } from '@prototyle/core';
import { Button, Dropdown, MenuList, Popover, type Anchor, type MenuEntry } from '../components';
import { t, useT } from '../i18n';
import { openDialog, useDocStore, useSelection, useUi, useViewport, widgetLabel } from '../store';
import { actionsByGroup, addAction, addCase, addInteraction, changeEvent, eventLabel, eventOptions, editInteractions, moveAction, moveCase, removeAction, removeCase, removeInteraction, renameCase, setCondition, toggleElseIf, updateAction, type InteractionOwner } from './helpers';
import { ActionEditor } from './ActionEditor';
import { copyInteractions, hasCopiedInteractions, pasteInteractions } from './clipboard';

const GROUP_LABELS: Record<string, string> = { mouse: 'Mouse', keyboard: 'Keyboard', form: 'Form', widget: 'Widget', drag: 'Drag', swipe: 'Swipe', scroll: 'Scroll', page: 'Page', repeater: 'Repeater', panel: 'Dynamic Panel', master: 'Master Events' };

function eventMenu(options: ReturnType<typeof eventOptions>, existing: EventName[], onPick: (e: EventName) => void): MenuEntry[] {
  const out: MenuEntry[] = [];
  let group = '';
  for (const o of options) {
    if (o.group !== group) {
      group = o.group;
      out.push({ header: t(GROUP_LABELS[group] ?? group) });
    }
    out.push({ label: o.event.startsWith('custom:') ? o.label : t(o.label), checked: existing.includes(o.event), onSelect: () => onPick(o.event) });
  }
  return out;
}

function actionMenu(onPick: (a: ActionType) => void): MenuEntry[] {
  const out: MenuEntry[] = [];
  for (const g of actionsByGroup()) {
    out.push({ header: t(g.label) });
    for (const a of g.actions) out.push({ label: t(a.label), onSelect: () => onPick(a.type) });
  }
  return out;
}

export function InteractionsPanel() {
  useT();
  const project = useDocStore((s) => s.project);
  const dref = useViewport((s) => s.diagram);
  const ids = useSelection((s) => s.ids);
  const readOnly = useDocStore((s) => s.readOnly);
  const focus = useUi((s) => s.focusInteractions);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [picker, setPicker] = useState<{ anchor: Anchor; stage: 'event' | 'action'; event?: EventName; caseId?: Id } | null>(null);
  const d = project && dref ? getDiagram(project, dref) : undefined;
  const widget = d && ids.length === 1 ? d.widgets[ids[0]!] : undefined;
  useEffect(() => setExpanded(null), [widget?.id]);
  useEffect(() => {
    if (focus && !widget?.interactions.length) {
      const btn = document.querySelector<HTMLButtonElement>('.pe-new-interaction');
      if (btn) {
        const r = btn.getBoundingClientRect();
        setPicker({ anchor: { x: r.left, y: r.top, width: r.width, height: r.height }, stage: 'event' });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);
  if (!project || !d) return null;
  if (ids.length > 1)
    return (
      <div className="pe-panel-empty">
        <p>{t('Select a single widget to edit its interactions.')}</p>
        {hasCopiedInteractions() && !readOnly && (
          <Button icon={ClipboardPaste} onClick={() => pasteInteractions(ids)}>
            {t('Paste Interactions')}
          </Button>
        )}
      </div>
    );
  const owner: InteractionOwner = widget ? widget.id : 'page';
  const list: Interaction[] = widget ? widget.interactions : d.interactions;
  const options = eventOptions(project, widget ?? null);
  const ownerLabel = widget ? widgetLabel(widget) : dref?.kind === 'master' ? t('Master') : t('Page');

  const pickEvent = (event: EventName, anchor: Anchor) => setPicker({ anchor, stage: 'action', event });
  const pickAction = (type: ActionType) => {
    if (!picker) return;
    let key: string | null = null;
    if (picker.stage === 'action' && picker.event) {
      editInteractions(owner, t('Add Interaction'), (l) => {
        const r = addInteraction(l, picker.event!, type);
        const kase = l.find((i) => i.id === r.interactionId)!.cases.find((c) => c.id === r.caseId)!;
        key = `${r.caseId}:${kase.actions.length - 1}`;
      });
    } else if (picker.caseId) {
      editInteractions(owner, t('Add Action'), (l) => {
        const i = addAction(l, picker.caseId!, type);
        key = `${picker.caseId}:${i}`;
      });
    }
    setPicker(null);
    if (key) setExpanded(key);
  };

  return (
    <div className="pe-interactions">
      <div className="pe-int-head">
        <Zap size={14} />
        <span className="pe-int-owner">{ownerLabel}</span>
        <Dropdown
          className="pe-icon-btn"
          title={t('More')}
          trigger={<MoreHorizontal size={15} />}
          items={() => [
            { label: t('Copy Interactions'), icon: Copy, disabled: !list.length, onSelect: () => copyInteractions(list) },
            { label: t('Paste Interactions'), icon: ClipboardPaste, disabled: !hasCopiedInteractions() || readOnly, onSelect: () => pasteInteractions([owner]) },
            'separator',
            { label: t('Delete All Interactions'), icon: Trash2, danger: true, disabled: !list.length || readOnly, onSelect: () => editInteractions(owner, t('Delete Interactions'), (l) => l.splice(0, l.length)) },
          ]}
        />
      </div>
      {!list.length && <div className="pe-empty pe-int-empty">{widget ? t('No interactions yet. Add one to make this widget respond to users.') : t('Page interactions run when the page loads, scrolls or resizes.')}</div>}
      {list.map((it) => (
        <EventBlock
          key={it.id}
          project={project}
          d={d}
          owner={owner}
          widget={widget ?? null}
          interaction={it}
          options={options}
          existing={list.map((x) => x.event)}
          readOnly={readOnly}
          expanded={expanded}
          setExpanded={setExpanded}
          onAddAction={(caseId, anchor) => setPicker({ anchor, stage: 'action', caseId })}
        />
      ))}
      {!readOnly && (
        <Button
          className="pe-new-interaction"
          variant="primary"
          icon={Plus}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setPicker({ anchor: { x: r.left, y: r.top, width: r.width, height: r.height }, stage: 'event' });
          }}
        >
          {t('New Interaction')}
        </Button>
      )}
      {picker && (
        <Popover anchor={picker.anchor} onClose={() => setPicker(null)} className="pe-picker-pop">
          {picker.stage === 'event' ? (
            <MenuList items={eventMenu(options, list.map((x) => x.event), (ev) => pickEvent(ev, picker.anchor))} onClose={() => undefined} />
          ) : (
            <MenuList items={actionMenu(pickAction)} onClose={() => undefined} />
          )}
        </Popover>
      )}
    </div>
  );
}

function EventBlock({ project, d, owner, widget, interaction, options, existing, readOnly, expanded, setExpanded, onAddAction }: { project: Project; d: Diagram; owner: InteractionOwner; widget: Widget | null; interaction: Interaction; options: ReturnType<typeof eventOptions>; existing: EventName[]; readOnly: boolean; expanded: string | null; setExpanded(k: string | null): void; onAddAction(caseId: Id, anchor: Anchor): void }) {
  const [collapsed, setCollapsed] = useState(false);
  const [renaming, setRenaming] = useState<Id | null>(null);
  const [dragCase, setDragCase] = useState<Id | null>(null);
  const [dragAction, setDragAction] = useState<{ caseId: Id; index: number } | null>(null);
  const nameOf = (id: string) => (id === widget?.id ? t('This widget') : widgetLabel(d.widgets[id]) ?? id);
  const pageName = (id: string) => project.pages[id]?.name ?? id;
  const showCases = interaction.cases.length > 1 || interaction.cases.some((c) => c.condition);
  return (
    <div className="pe-event">
      <div className="pe-event-head">
        <button type="button" className="pe-icon-btn" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? t('Expand') : t('Collapse')}>
          {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
        </button>
        {readOnly ? (
          <span className="pe-event-name">{eventLabel(interaction.event, options) === interaction.event ? interaction.event : t(eventLabel(interaction.event, options))}</span>
        ) : (
          <Dropdown className="pe-event-name" trigger={<>{interaction.event.startsWith('custom:') ? interaction.event.slice(7) : t(eventLabel(interaction.event, options))}</>} items={() => eventMenu(options, existing, (ev) => editInteractions(owner, t('Change Event'), (l) => changeEvent(l, interaction.id, ev)))} />
        )}
        <span className="pe-spacer" />
        {!readOnly && (
          <>
            <button type="button" className="pe-icon-btn" title={t('Add case')} onClick={() => {
              let cid: Id | null = null;
              editInteractions(owner, t('Add Case'), (l) => {
                cid = addCase(l, interaction.id);
              });
              if (cid) openDialog('condition', { condition: undefined, thisId: widget?.id ?? null, onSave: (c: unknown) => editInteractions(owner, t('Edit Condition'), (l) => setCondition(l, cid!, c as never)) });
            }}>
              <Filter size={13} />
            </button>
            <button type="button" className="pe-icon-btn" title={t('Delete interaction')} onClick={() => editInteractions(owner, t('Delete Interaction'), (l) => removeInteraction(l, interaction.id))}>
              <Trash2 size={13} />
            </button>
          </>
        )}
      </div>
      {!collapsed &&
        interaction.cases.map((c, ci) => (
          <div
            key={c.id}
            className={clsx('pe-case', dragCase && dragCase !== c.id && 'pe-drop-target')}
            onDragOver={(e) => {
              if (dragCase || dragAction) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragCase && dragCase !== c.id) editInteractions(owner, t('Reorder Cases'), (l) => moveCase(l, dragCase, ci));
              else if (dragAction) editInteractions(owner, t('Move Action'), (l) => moveAction(l, dragAction.caseId, dragAction.index, c.actions.length, c.id));
              setDragCase(null);
              setDragAction(null);
            }}
          >
            {showCases && (
              <div className="pe-case-head" draggable={!readOnly} onDragStart={(e) => { setDragCase(c.id); e.dataTransfer.setData('text/plain', c.id); }} onDragEnd={() => setDragCase(null)}>
                <GripVertical size={12} className="pe-grip" />
                {!readOnly && ci > 0 ? (
                  <button type="button" className="pe-case-if" title={t('Toggle If / Else If')} onClick={() => editInteractions(owner, t('Toggle Else If'), (l) => toggleElseIf(l, c.id))}>
                    {c.elseIf ? t('Else If') : t('If')}
                  </button>
                ) : (
                  <span className="pe-case-if">{t('If')}</span>
                )}
                {renaming === c.id ? (
                  <input
                    className="pe-input pe-case-rename"
                    autoFocus
                    defaultValue={c.name}
                    onBlur={(e) => {
                      editInteractions(owner, t('Rename Case'), (l) => renameCase(l, c.id, e.target.value || c.name));
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setRenaming(null);
                    }}
                  />
                ) : (
                  <span className="pe-case-name" onDoubleClick={() => !readOnly && setRenaming(c.id)}>
                    {c.name}
                  </span>
                )}
                <button
                  type="button"
                  className="pe-case-cond"
                  disabled={readOnly}
                  title={t('Edit condition')}
                  onClick={() => openDialog('condition', { condition: c.condition, thisId: widget?.id ?? null, onSave: (cond: unknown) => editInteractions(owner, t('Edit Condition'), (l) => setCondition(l, c.id, cond as never)) })}
                >
                  {c.condition ? describeCondition(c.condition, nameOf) : t('Add condition')}
                </button>
                {!readOnly && (
                  <button type="button" className="pe-icon-btn" title={t('Delete case')} onClick={() => editInteractions(owner, t('Delete Case'), (l) => removeCase(l, c.id))}>
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            )}
            {c.actions.map((a, ai) => {
              const key = `${c.id}:${ai}`;
              const open = expanded === key;
              return (
                <div
                  key={ai}
                  className={clsx('pe-action', open && 'pe-open')}
                  draggable={!readOnly && !open}
                  onDragStart={(e) => {
                    e.stopPropagation();
                    setDragAction({ caseId: c.id, index: ai });
                    e.dataTransfer.setData('text/plain', key);
                  }}
                  onDragEnd={() => setDragAction(null)}
                  onDragOver={(e) => dragAction && e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (dragAction) editInteractions(owner, t('Move Action'), (l) => moveAction(l, dragAction.caseId, dragAction.index, ai, c.id));
                    setDragAction(null);
                  }}
                >
                  <div className="pe-action-head" onClick={() => setExpanded(open ? null : key)}>
                    <span className="pe-action-dot" />
                    <span className="pe-action-summary">{describeAction(a, nameOf, pageName)}</span>
                    {!readOnly && (
                      <button
                        type="button"
                        className="pe-icon-btn pe-action-del"
                        title={t('Delete action')}
                        onClick={(e) => {
                          e.stopPropagation();
                          editInteractions(owner, t('Delete Action'), (l) => removeAction(l, c.id, ai));
                          setExpanded(null);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                  {open && !readOnly && (
                    <div className="pe-action-body">
                      <ActionEditor action={a} project={project} diagram={d} thisId={widget?.id ?? null} onChange={(next: Action) => editInteractions(owner, t('Edit Action'), (l) => updateAction(l, c.id, ai, next), `action:${key}`)} />
                    </div>
                  )}
                </div>
              );
            })}
            {!readOnly && (
              <button
                type="button"
                className="pe-link pe-add-action"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  onAddAction(c.id, { x: r.left, y: r.top, width: r.width, height: r.height });
                }}
              >
                <Plus size={12} /> {t('Add action')}
              </button>
            )}
          </div>
        ))}
    </div>
  );
}
