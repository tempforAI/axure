// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { NO_ANIMATION, type Condition } from '@prototyle/core';
import { Player } from '../src';
import { action, add, click, emptyProject, flush, onEvent, pages } from './helpers';

let players: Player[] = [];
function mount(project: ReturnType<typeof emptyProject>, extra: Partial<ConstructorParameters<typeof Player>[0]> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const p = new Player({ project, container, ...extra });
  players.push(p);
  return { player: p, container };
}

afterEach(() => {
  for (const p of players) p.destroy();
  players = [];
  document.body.innerHTML = '';
});

const textOf = (player: Player, id: string) => player.widgetElement(id)!.textContent;

describe('Player', () => {
  it('shows a hidden widget on click', async () => {
    const project = emptyProject();
    const { home } = pages(project);
    const btn = add(home, 'button', { text: 'Open' });
    const box = add(home, 'box', { hidden: true, text: 'Panel' });
    onEvent(btn, 'onClick', [action('showHide', { targets: [{ widgetId: box.id, visibility: 'show', animation: NO_ANIMATION }] })]);
    const toggle = add(home, 'button');
    onEvent(toggle, 'onClick', [action('showHide', { targets: [{ widgetId: box.id, visibility: 'toggle', animation: { type: 'fade', duration: 100 } }] })]);
    const { player } = mount(project);
    expect(player.widgetElement(box.id)!.style.display).toBe('none');
    click(player.widgetElement(btn.id)!);
    await flush();
    expect(player.widgetElement(box.id)!.style.display).toBe('');
    expect(player.widgetState(box.id)!.hidden).toBe(false);
    // toggle hides again
    click(player.widgetElement(toggle.id)!);
    await flush();
    expect(player.widgetElement(box.id)!.style.display).toBe('none');
  });

  it('sets panel state next with wrap', async () => {
    const project = emptyProject();
    const { home } = pages(project);
    const panel = add(home, 'dynamicPanel');
    panel.props.states!.push({ id: 's2', name: 'Two', childIds: [] }, { id: 's3', name: 'Three', childIds: [] });
    const btn = add(home, 'button');
    const label = add(home, 'label');
    onEvent(btn, 'onClick', [action('setPanelState', { targets: [{ widgetId: panel.id, state: { kind: 'next' }, wrap: true, animationIn: NO_ANIMATION, animationOut: NO_ANIMATION, showIfHidden: false }] })]);
    onEvent(panel, 'onPanelStateChange', [action('setText', { targets: [{ widgetId: label.id, value: 'state: [[This.text]]' }] })]);
    const { player } = mount(project);
    const states = () => Array.from(player.widgetElement(panel.id)!.querySelectorAll<HTMLElement>('.pty-panel-state')).map((s) => s.style.display);
    expect(states()).toEqual(['', 'none', 'none']);
    click(player.widgetElement(btn.id)!);
    await flush();
    expect(states()).toEqual(['none', '', 'none']);
    expect(textOf(player, label.id)).toBe('state: Two');
    click(player.widgetElement(btn.id)!);
    await flush();
    click(player.widgetElement(btn.id)!);
    await flush();
    expect(states()).toEqual(['', 'none', 'none']);
    expect(textOf(player, label.id)).toBe('state: State 1');
  });

  it('does not advance past the last state without wrap', async () => {
    const project = emptyProject();
    const { home } = pages(project);
    const panel = add(home, 'dynamicPanel');
    panel.props.states!.push({ id: 's2', name: 'Two', childIds: [] });
    const btn = add(home, 'button');
    onEvent(btn, 'onClick', [action('setPanelState', { targets: [{ widgetId: panel.id, state: { kind: 'next' }, wrap: false, animationIn: NO_ANIMATION, animationOut: NO_ANIMATION, showIfHidden: false }] })]);
    const { player } = mount(project);
    for (let i = 0; i < 3; i++) {
      click(player.widgetElement(btn.id)!);
      await flush();
    }
    expect(player.widgetState(panel.id)!.props.activeStateId).toBe('s2');
  });

  it('sets text with expressions, variables and widget references', async () => {
    const project = emptyProject();
    project.variables = [{ name: 'Count', defaultValue: '1' }];
    const { home } = pages(project);
    const field = add(home, 'textField', { name: 'NameField', text: 'Ada' });
    const label = add(home, 'label', { x: 15, width: 80 });
    const btn = add(home, 'button');
    onEvent(btn, 'onClick', [
      action('setVariable', { targets: [{ name: 'Count', value: '[[Count + 1]]' }] }),
      action('setText', { targets: [{ widgetId: label.id, value: 'Hi [[NameField.text]] #[[Count]] w=[[Target.width * 2]] page=[[PageName]] [[Math.max(3, 7)]]' }] }),
    ]);
    const { player } = mount(project);
    click(player.widgetElement(btn.id)!);
    await flush();
    expect(textOf(player, label.id)).toBe('Hi Ada #2 w=160 page=Home 7');
    expect(player.getVariables().Count).toBe('2');
    // live typing updates the widget text
    const input = player.widgetElement(field.id)!.querySelector('input')!;
    input.value = 'Grace';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    click(player.widgetElement(btn.id)!);
    await flush();
    expect(textOf(player, label.id)).toBe('Hi Grace #3 w=160 page=Home 7');
  });

  it('evaluates conditions with else-if chains', async () => {
    const project = emptyProject();
    project.variables = [{ name: 'Level', defaultValue: '5' }];
    const { home } = pages(project);
    const label = add(home, 'label');
    const btn = add(home, 'button');
    const cond = (op: Condition['clauses'][0]['operator'], value: string): Condition => ({ match: 'all', clauses: [{ id: 'x', left: { kind: 'variable', name: 'Level' }, operator: op, right: { kind: 'value', value } }] });
    const set = (v: string) => action('setText', { targets: [{ widgetId: label.id, value: v }] });
    btn.interactions.push({
      id: 'i',
      event: 'onClick',
      cases: [
        { id: 'a', name: 'high', elseIf: true, condition: cond('greaterThan', '10'), actions: [set('high')] },
        { id: 'b', name: 'mid', elseIf: true, condition: cond('greaterThan', '3'), actions: [set('mid')] },
        { id: 'c', name: 'else', elseIf: true, actions: [set('low')] },
        // a new "if" chain runs independently
        { id: 'd', name: 'separate', elseIf: false, condition: cond('equals', '5'), actions: [action('setVariable', { targets: [{ name: 'Seen', value: 'yes' }] })] },
      ],
    });
    const { player } = mount(project);
    click(player.widgetElement(btn.id)!);
    await flush();
    expect(textOf(player, label.id)).toBe('mid');
    expect(player.getVariables().Seen).toBe('yes');
    player.setVariable('Level', '1');
    click(player.widgetElement(btn.id)!);
    await flush();
    expect(textOf(player, label.id)).toBe('low');
    player.setVariable('Level', '50');
    click(player.widgetElement(btn.id)!);
    await flush();
    expect(textOf(player, label.id)).toBe('high');
  });

  it('runs repeater addRows, filter and sort', async () => {
    const project = emptyProject();
    const { home } = pages(project);
    const rep = add(home, 'repeater');
    rep.props.dataset = { columns: [{ id: 'n', name: 'Name' }, { id: 'p', name: 'Price' }], rows: [{ Name: 'Pen', Price: '3' }, { Name: 'Book', Price: '12' }, { Name: 'Bag', Price: '40' }] };
    const cell = add(home, 'label', { x: 0, y: 0, width: 100, height: 20, parentId: rep.id, text: '[[Item.Name]]:[[Item.Price]]' });
    rep.props.itemChildIds = [cell.id];
    const btnAdd = add(home, 'button');
    const btnFilter = add(home, 'button');
    const btnSort = add(home, 'button');
    const btnDelete = add(home, 'button');
    onEvent(btnAdd, 'onClick', [action('addRows', { widgetId: rep.id, rows: [{ Name: 'Cup', Price: '[[2 + 5]]' }] })]);
    onEvent(btnFilter, 'onClick', [action('addFilter', { widgetId: rep.id, name: 'cheap', rule: '[[Item.Price > 10]]', removeOthers: true })]);
    onEvent(btnSort, 'onClick', [action('addSort', { widgetId: rep.id, name: 's', column: 'Price', sortAs: 'number', order: 'descending' })]);
    onEvent(btnDelete, 'onClick', [action('deleteRows', { widgetId: rep.id, mode: 'rule', rule: '[[Item.Name == "Bag"]]' })]);
    const { player } = mount(project);
    const items = () => Array.from(player.widgetElement(rep.id)!.querySelectorAll('.pty-repeater-item')).map((e) => e.textContent);
    expect(items()).toEqual(['Pen:3', 'Book:12', 'Bag:40']);
    click(player.widgetElement(btnAdd.id)!);
    await flush();
    expect(items()).toEqual(['Pen:3', 'Book:12', 'Bag:40', 'Cup:7']);
    expect(player.widgetState(rep.id)!.height).toBe(80);
    click(player.widgetElement(btnFilter.id)!);
    await flush();
    expect(items()).toEqual(['Book:12', 'Bag:40']);
    click(player.widgetElement(btnSort.id)!);
    await flush();
    expect(items()).toEqual(['Bag:40', 'Book:12']);
    click(player.widgetElement(btnDelete.id)!);
    await flush();
    expect(items()).toEqual(['Book:12']);
    expect(player.repeaterRows(rep.id).length).toBe(3);
  });

  it('updates and deletes "this" row from inside an item', async () => {
    const project = emptyProject();
    const { home } = pages(project);
    const rep = add(home, 'repeater');
    rep.props.dataset = { columns: [{ id: 'n', name: 'Name' }], rows: [{ Name: 'a' }, { Name: 'b' }] };
    const cell = add(home, 'button', { x: 0, y: 0, width: 100, height: 20, parentId: rep.id, text: '[[Item.Name]]' });
    rep.props.itemChildIds = [cell.id];
    onEvent(cell, 'onClick', [action('updateRows', { widgetId: rep.id, mode: 'this', values: { Name: '[[Item.Name]]!' } })]);
    const { player } = mount(project);
    const els = () => Array.from(player.widgetElement(rep.id)!.querySelectorAll('.pty-repeater-item')) as HTMLElement[];
    click(els()[1]!.querySelector('.pty-w')!);
    await flush();
    expect(els().map((e) => e.textContent)).toEqual(['a', 'b!']);
  });

  it('navigates between pages, keeps variables and goes back', async () => {
    const project = emptyProject();
    const { home, other } = pages(project);
    const btn = add(home, 'button');
    onEvent(btn, 'onClick', [action('setVariable', { targets: [{ name: 'From', value: '[[PageName]]' }] }), action('openLink', { target: 'currentWindow', destination: { kind: 'page', pageId: other.id } })]);
    const label = add(other, 'label', { text: 'x' });
    onEvent(other, 'onPageLoad', [action('setText', { targets: [{ widgetId: label.id, value: 'came from [[From]]' }] })]);
    const navigated: string[] = [];
    const { player } = mount(project, { onNavigate: (id) => navigated.push(id) });
    expect(player.currentPageId).toBe(home.id);
    click(player.widgetElement(btn.id)!);
    await flush();
    expect(player.currentPageId).toBe(other.id);
    expect(navigated).toEqual([other.id]);
    expect(textOf(player, label.id)).toBe('came from Home');
    player.back();
    expect(player.currentPageId).toBe(home.id);
  });

  it('picks the adaptive view by window width', async () => {
    const project = emptyProject();
    project.adaptiveViews = [{ id: 'phone', name: 'Phone', condition: 'width<=', width: 480, inheritsFrom: null }];
    const { home } = pages(project);
    const box = add(home, 'box', { x: 10, width: 300, viewOverrides: { phone: { x: 0, width: 200, text: 'mobile' } } });
    const views: Array<string | null> = [];
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
    const { player } = mount(project);
    player.on('viewChange', (v) => views.push(v as string | null));
    expect(player.currentViewId).toBeNull();
    expect(player.widgetElement(box.id)!.style.width).toBe('300px');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 400 });
    window.dispatchEvent(new Event('resize'));
    await flush();
    expect(player.currentViewId).toBe('phone');
    expect(player.widgetElement(box.id)!.style.width).toBe('200px');
    expect(textOf(player, box.id)).toBe('mobile');
    expect(views).toEqual(['phone']);
    player.setAdaptiveView(null);
    expect(player.widgetElement(box.id)!.style.width).toBe('300px');
  });

  it('toggles checkboxes and keeps radio groups exclusive', async () => {
    const project = emptyProject();
    const { home } = pages(project);
    const cb = add(home, 'checkbox');
    const r1 = add(home, 'radioButton', { props: { selectionGroup: 'g' } });
    const r2 = add(home, 'radioButton', { props: { selectionGroup: 'g' } });
    const label = add(home, 'label');
    onEvent(cb, 'onSelected', [action('setText', { targets: [{ widgetId: label.id, value: 'checked' }] })]);
    const { player } = mount(project);
    click(player.widgetElement(cb.id)!.querySelector('[role="checkbox"]')!);
    await flush();
    expect(player.widgetState(cb.id)!.selected).toBe(true);
    expect(textOf(player, label.id)).toBe('checked');
    click(player.widgetElement(r1.id)!.querySelector('[role="radio"]')!);
    await flush();
    click(player.widgetElement(r2.id)!.querySelector('[role="radio"]')!);
    await flush();
    expect(player.widgetState(r1.id)!.selected).toBe(false);
    expect(player.widgetState(r2.id)!.selected).toBe(true);
  });

  it('moves widgets with expressions and fires onMove', async () => {
    const project = emptyProject();
    const { home } = pages(project);
    const box = add(home, 'box', { x: 10, y: 20, width: 50, height: 50 });
    const btn = add(home, 'button', { x: 300 });
    onEvent(btn, 'onClick', [action('move', { targets: [{ widgetId: box.id, mode: 'by', x: '[[This.width]]', y: '5', animation: NO_ANIMATION, bounds: { right: 120 } }] })]);
    onEvent(box, 'onMove', [action('setVariable', { targets: [{ name: 'Pos', value: '[[This.x]],[[This.y]]' }] })]);
    const { player } = mount(project);
    click(player.widgetElement(btn.id)!);
    await flush();
    expect(player.getVariables().Pos).toBe('70,25');
    click(player.widgetElement(btn.id)!);
    await flush();
    expect(player.widgetState(box.id)!.x).toBe(70);
    expect(player.widgetElement(box.id)!.style.top).toBe('30px');
  });

  it('raises master events to the instance handlers', async () => {
    const project = emptyProject();
    const { home } = pages(project);
    project.masters.m = { id: 'm', name: 'M', kind: 'master', parentId: null, order: 0, behavior: 'anywhere', width: 100, height: 30, widgets: {}, rootIds: [], notes: {}, interactions: [] };
    const inner = add(project.masters.m, 'button', { text: 'Inner' });
    onEvent(inner, 'onClick', [action('raiseEvent', { name: 'Saved' })]);
    const inst = add(home, 'masterInstance', { x: 50, y: 50, width: 100, height: 30, props: { masterId: 'm', masterOverrides: { [inner.id]: { text: 'Override' } } } });
    const label = add(home, 'label');
    onEvent(inst, 'custom:Saved', [action('setText', { targets: [{ widgetId: label.id, value: 'saved by [[This.name]]' }] })]);
    const { player } = mount(project);
    const innerEl = player.widgetElement(inner.id)!;
    expect(innerEl.textContent).toBe('Override');
    click(innerEl);
    await flush();
    expect(textOf(player, label.id)).toBe(`saved by ${inst.name}`);
  });

  it('applies interaction styles and tooltips', async () => {
    const project = emptyProject();
    const { home } = pages(project);
    const box = add(home, 'box', { props: { tooltip: 'Tip', interactionStyles: { mouseOver: { fill: { type: 'solid', color: '#ff0000' } }, selected: { text: { color: '#00ff00' } } } } });
    const btn = add(home, 'button');
    onEvent(btn, 'onClick', [action('setSelected', { targets: [{ widgetId: box.id, value: 'true' }] })]);
    const { player } = mount(project);
    const el = player.widgetElement(box.id)!;
    expect(el.title).toBe('Tip');
    el.dispatchEvent(new MouseEvent('mouseenter'));
    expect((el.firstElementChild as HTMLElement).style.backgroundColor).toBe('rgb(255, 0, 0)');
    el.dispatchEvent(new MouseEvent('mouseleave'));
    expect((el.firstElementChild as HTMLElement).style.backgroundColor).toBe('rgb(255, 255, 255)');
    click(player.widgetElement(btn.id)!);
    await flush();
    expect((el.firstElementChild as HTMLElement).style.color).toBe('rgb(0, 255, 0)');
  });

  it('opens external links through onOpenUrl only when safe', async () => {
    const project = emptyProject();
    const { home } = pages(project);
    const a = add(home, 'button');
    const b = add(home, 'button');
    onEvent(a, 'onClick', [action('openLink', { target: 'newWindow', destination: { kind: 'url', url: 'https://example.com/?q=[[1+1]]' } })]);
    onEvent(b, 'onClick', [action('openLink', { target: 'newWindow', destination: { kind: 'url', url: 'javascript:alert(1)' } })]);
    const opened: string[] = [];
    const { player } = mount(project, { onOpenUrl: (u) => opened.push(u) });
    click(player.widgetElement(a.id)!);
    click(player.widgetElement(b.id)!);
    await flush();
    expect(opened).toEqual(['https://example.com/?q=2']);
  });
  it('pages repeaters, marks rows and runs onItemLoad per item', async () => {
    const project = emptyProject();
    const { home } = pages(project);
    const rep = add(home, 'repeater');
    rep.props.dataset = { columns: [{ id: 'n', name: 'N' }], rows: [1, 2, 3, 4, 5].map((i) => ({ N: String(i) })) };
    const cell = add(home, 'label', { x: 0, y: 0, width: 50, height: 20, parentId: rep.id, text: '' });
    rep.props.itemChildIds = [cell.id];
    onEvent(rep, 'onItemLoad', [action('setText', { targets: [{ widgetId: cell.id, value: '[[Item.N]][[Item.isMarked ? "*" : ""]]' }] })]);
    const pager = add(home, 'button');
    onEvent(pager, 'onClick', [action('setItemsPerPage', { widgetId: rep.id, count: 2 }), action('setCurrentPage', { widgetId: rep.id, page: 'next' })]);
    const marker = add(home, 'button');
    onEvent(marker, 'onClick', [action('markRows', { widgetId: rep.id, mode: 'rule', rule: '[[Item.N % 2 == 0]]' })]);
    const { player } = mount(project);
    await flush(10);
    const items = () => Array.from(player.widgetElement(rep.id)!.querySelectorAll('.pty-repeater-item')).map((e) => e.textContent);
    expect(items()).toEqual(['1', '2', '3', '4', '5']);
    click(player.widgetElement(pager.id)!);
    await flush(10);
    expect(items()).toEqual(['3', '4']);
    click(player.widgetElement(marker.id)!);
    await flush(10);
    expect(items()).toEqual(['3', '4*']);
  });

  it('treats a shown widget as a lightbox that closes on overlay click', async () => {
    const project = emptyProject();
    const { home } = pages(project);
    const dialog = add(home, 'box', { hidden: true });
    const btn = add(home, 'button');
    onEvent(btn, 'onClick', [action('showHide', { targets: [{ widgetId: dialog.id, visibility: 'show', animation: NO_ANIMATION, treatAsLightbox: true }] })]);
    const { player, container } = mount(project);
    click(player.widgetElement(btn.id)!);
    await flush();
    const overlay = container.querySelector('.pty-lightbox') as HTMLElement;
    expect(overlay).toBeTruthy();
    expect(player.widgetElement(dialog.id)!.style.zIndex).toBe('9999');
    click(overlay);
    await flush();
    expect(container.querySelector('.pty-lightbox')).toBeNull();
    expect(player.widgetState(dialog.id)!.hidden).toBe(true);
  });

  it('fires page load and widget load events in order and supports fireEvent', async () => {
    const project = emptyProject();
    const { home } = pages(project);
    const label = add(home, 'label', { text: '' });
    onEvent(home, 'onPageLoad', [action('setVariable', { targets: [{ name: 'Log', value: 'page' }] })]);
    onEvent(label, 'onLoad', [action('setVariable', { targets: [{ name: 'Log', value: '[[Log]],widget' }] }), action('fireEvent', { targets: [{ widgetId: label.id, event: 'onDoubleClick' }] })]);
    onEvent(label, 'onDoubleClick', [action('setText', { targets: [{ widgetId: label.id, value: '[[Log]]' }] })]);
    const { player } = mount(project);
    await flush(10);
    expect(player.getVariables().Log).toBe('page,widget');
    expect(textOf(player, label.id)).toBe('page,widget');
  });
});
