// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createWidget, defaultStyle, mergeDeep, type Style } from '@prototyle/core';
import { renderDiagramStatic, renderWidgetContent, styleToCss, diagramBounds, sanitizeSvg, safeLinkUrl, safeImageUrl, iconSvg } from '../src';
import { add, emptyProject, pages } from './helpers';

describe('styleToCss', () => {
  it('maps fill, border, radius, shadow and text', () => {
    const w = createWidget('box');
    const style: Style = mergeDeep(defaultStyle(), {
      fill: { type: 'solid', color: '#ff0000' },
      border: { width: 2, color: '#00ff00', style: 'dashed', sides: { top: true, right: false, bottom: true, left: false } },
      corners: [1, 2, 3, 4],
      shadow: { x: 1, y: 2, blur: 3, spread: 0, color: 'rgba(0,0,0,.5)' },
      innerShadow: { x: 0, y: 1, blur: 2, spread: 0, color: '#000' },
      opacity: 0.5,
      text: { fontSize: 20, fontWeight: 700, italic: true, underline: true, strikethrough: true, color: '#123456', align: 'right', verticalAlign: 'bottom', lineHeight: 24, letterSpacing: 1 },
      cursor: 'pointer',
    });
    const css = styleToCss(style, w);
    expect(css.backgroundColor).toBe('#ff0000');
    expect(css.borderTop).toBe('2px dashed #00ff00');
    expect(css.borderRight).toBe('none');
    expect(css.borderRadius).toBe('1px 2px 3px 4px');
    expect(css.boxShadow).toContain('inset 0px 1px 2px');
    expect(css.boxShadow).toContain('1px 2px 3px 0px rgba(0,0,0,.5)');
    expect(css.opacity).toBe('0.5');
    expect(css.fontSize).toBe('20px');
    expect(css.fontWeight).toBe('700');
    expect(css.fontStyle).toBe('italic');
    expect(css.textDecoration).toBe('underline line-through');
    expect(css.justifyContent).toBe('flex-end');
    expect(css.textAlign).toBe('right');
    expect(css.lineHeight).toBe('24px');
    expect(css.cursor).toBe('pointer');
  });

  it('renders gradients, ellipses and image fills', () => {
    const e = createWidget('ellipse');
    const lin = styleToCss(mergeDeep(defaultStyle(), { fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#000' }, { offset: 1, color: '#fff' }] } }), e);
    expect(lin.backgroundImage).toBe('linear-gradient(90deg, #000 0%, #fff 100%)');
    expect(lin.borderRadius).toBe('50%');
    const rad = styleToCss(mergeDeep(defaultStyle(), { fill: { type: 'radial', stops: [{ offset: 0, color: 'red' }, { offset: 1, color: 'blue' }] } }), createWidget('box'));
    expect(rad.backgroundImage).toContain('radial-gradient');
    const img = styleToCss(mergeDeep(defaultStyle(), { fill: { type: 'none', image: 'https://x.test/a.png', imageFit: 'fit' } }), createWidget('box'));
    expect(img.backgroundImage).toBe('url("https://x.test/a.png")');
    expect(img.backgroundSize).toBe('contain');
    const bad = styleToCss(mergeDeep(defaultStyle(), { fill: { type: 'none', image: 'javascript:alert(1)' } }), createWidget('box'));
    expect(bad.backgroundImage).toBe('none');
  });
});

describe('renderWidgetContent', () => {
  const project = emptyProject();
  const { home } = pages(project);
  const ctx = { project, diagram: home, mode: 'editor' as const };

  it('renders text widgets with their text', () => {
    const el = renderWidgetContent(createWidget('button', { text: 'Go' }), ctx);
    expect(el.textContent).toBe('Go');
    expect(el.style.width).toBe('100px');
  });

  it('renders SVG shapes with text on top', () => {
    for (const shape of ['triangle', 'diamond', 'hexagon', 'star', 'heart', 'parallelogram', 'trapezoid', 'arrowRight', 'arrowLeft', 'cross', 'speechBubble', 'document', 'database', 'actor'] as const) {
      const el = renderWidgetContent(createWidget('shape', { text: 'S', props: { shape } }), ctx);
      expect(el.querySelector('svg path, svg circle'), shape).toBeTruthy();
      expect(el.textContent).toBe('S');
    }
  });

  it('renders form widgets as real controls, read-only in the editor', () => {
    const tf = renderWidgetContent(createWidget('textField', { text: 'abc' }), ctx);
    const input = tf.querySelector('input')!;
    expect(input.value).toBe('abc');
    expect(input.readOnly).toBe(true);
    expect(input.style.pointerEvents).toBe('none');
    const cb = renderWidgetContent(createWidget('checkbox', { text: 'Agree', selected: true }), ctx);
    expect(cb.querySelector('[role="checkbox"]')!.getAttribute('aria-checked')).toBe('true');
    const dl = renderWidgetContent(createWidget('droplist'), { ...ctx, mode: 'player' });
    expect(dl.querySelectorAll('option').length).toBe(3);
  });

  it('renders images, placeholders, icons, tables, trees, menus and tabs', () => {
    const img = renderWidgetContent(createWidget('image', { props: { imageSrc: 'https://example.com/a.png' } }), ctx);
    expect(img.querySelector('img')!.getAttribute('src')).toBe('https://example.com/a.png');
    const noImg = renderWidgetContent(createWidget('image'), ctx);
    expect(noImg.querySelector('svg')).toBeTruthy();
    const ph = renderWidgetContent(createWidget('placeholder'), ctx);
    expect(ph.querySelector('svg path')).toBeTruthy();
    const icon = renderWidgetContent(createWidget('icon', { props: { icon: 'Home' } }), ctx);
    expect(icon.querySelector('svg')).toBeTruthy();
    const table = renderWidgetContent(createWidget('table'), ctx);
    expect(table.textContent).toContain('Column 1');
    const tree = renderWidgetContent(createWidget('treeMenu'), ctx);
    expect(tree.textContent).toContain('Item 1.1');
    expect(tree.textContent).not.toContain('Item 2.1');
    const menu = renderWidgetContent(createWidget('classicMenu'), ctx);
    expect(menu.textContent).toContain('File');
    const tabs = renderWidgetContent(createWidget('tabs'), ctx);
    expect(tabs.querySelectorAll('[role="tab"]').length).toBe(3);
    const hot = renderWidgetContent(createWidget('hotspot'), ctx);
    expect(hot.style.background).toContain('rgba');
  });

  it('resolves asset images and blocks unsafe iframes', () => {
    project.assets.a1 = { id: 'a1', name: 'a', mime: 'image/png', dataUrl: 'data:image/png;base64,AAAA', size: 4 };
    const img = renderWidgetContent(createWidget('image', { props: { imageSrc: 'asset:a1' } }), ctx);
    expect(img.querySelector('img')!.getAttribute('src')).toBe('data:image/png;base64,AAAA');
    const frame = renderWidgetContent(createWidget('inlineFrame', { props: { src: 'javascript:alert(1)' } }), { ...ctx, mode: 'player' });
    expect(frame.querySelector('iframe')).toBeNull();
    const ok = renderWidgetContent(createWidget('inlineFrame', { props: { src: 'https://example.com' } }), { ...ctx, mode: 'player' });
    expect(ok.querySelector('iframe')!.getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-popups');
  });

  it('renders connectors attached to widgets', () => {
    const p = emptyProject();
    const { home: page } = pages(p);
    const a = add(page, 'box', { x: 0, y: 0, width: 100, height: 50 });
    const b = add(page, 'box', { x: 300, y: 0, width: 100, height: 50 });
    const c = add(page, 'connector', { x: 0, y: 0, width: 400, height: 50, props: { lineStyle: 'straight', from: { widgetId: a.id, anchor: { x: 1, y: 0.5 }, arrow: 'none' }, to: { widgetId: b.id, anchor: { x: 0, y: 0.5 }, arrow: 'triangle' } } });
    const el = renderWidgetContent(c, { project: p, diagram: page, mode: 'export' });
    expect(el.querySelector('path')!.getAttribute('d')).toBe('M100,25 L300,25');
    expect(el.querySelectorAll('path').length).toBe(2);
  });
});

describe('renderDiagramStatic', () => {
  it('flattens groups, shows the active panel state, expands repeaters and masters', () => {
    const p = emptyProject();
    const { home } = pages(p);
    const g = add(home, 'group', { x: 10, y: 10, width: 100, height: 40 });
    const child = add(home, 'box', { x: 10, y: 10, width: 100, height: 40, text: 'in group', parentId: g.id });
    g.childIds = [child.id];
    const panel = add(home, 'dynamicPanel', { x: 0, y: 100, width: 200, height: 100 });
    const s2 = { id: 's2', name: 'State 2', childIds: [] as string[] };
    panel.props.states!.push(s2);
    const a = add(home, 'label', { text: 'StateAlpha', parentId: `${panel.id}:${panel.props.states![0]!.id}` });
    panel.props.states![0]!.childIds.push(a.id);
    const b = add(home, 'label', { text: 'StateBeta', parentId: `${panel.id}:s2` });
    s2.childIds.push(b.id);
    const rep = add(home, 'repeater', { x: 0, y: 300 });
    rep.props.dataset = { columns: [{ id: 'c', name: 'Name' }], rows: [{ Name: 'Ann' }, { Name: 'Bob' }] };
    const cell = add(home, 'label', { x: 0, y: 0, width: 80, height: 20, text: 'Hi [[Item.Name]] #[[Item.index]]', parentId: rep.id });
    rep.props.itemChildIds = [cell.id];
    const master = { id: 'm1', name: 'Header', kind: 'master' as const, parentId: null, order: 0, behavior: 'anywhere' as const, width: 50, height: 20, widgets: {} as Record<string, ReturnType<typeof createWidget>>, rootIds: [] as string[], notes: {}, interactions: [] };
    const mw = createWidget('label', { text: 'From master' });
    master.widgets[mw.id] = mw;
    master.rootIds.push(mw.id);
    p.masters.m1 = master;
    add(home, 'masterInstance', { x: 400, y: 0, width: 50, height: 20, props: { masterId: 'm1' } });

    const el = renderDiagramStatic(p, home);
    const text = el.textContent!;
    expect(text).toContain('in group');
    expect(text).toContain('StateAlpha');
    expect(text).not.toContain('StateBeta');
    expect(text).toContain('Hi Ann #1');
    expect(text).toContain('Hi Bob #2');
    expect(text).toContain('From master');
    const other = renderDiagramStatic(p, home, { panelStates: { [panel.id]: 's2' } });
    expect(other.textContent).toContain('StateBeta');
    const bounds = diagramBounds(p, home);
    expect(bounds.x).toBe(0);
    expect(bounds.width).toBeGreaterThanOrEqual(450);
  });
});

describe('sanitizing', () => {
  it('strips scripts and handlers from SVG', () => {
    const out = sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script><a href="javascript:alert(1)"><rect width="10" height="10" onclick="x()"/></a><image href="https://evil/x.png"/></svg>');
    expect(out).not.toContain('script');
    expect(out).not.toContain('onload');
    expect(out).not.toContain('onclick');
    expect(out).not.toContain('javascript');
    expect(out).not.toContain('evil');
    expect(out).toContain('rect');
  });
  it('allows only safe URLs', () => {
    expect(safeLinkUrl('https://a.b')).toBe('https://a.b');
    expect(safeLinkUrl('mailto:x@y.z')).toBe('mailto:x@y.z');
    expect(safeLinkUrl('javascript:alert(1)')).toBeNull();
    expect(safeLinkUrl(' JaVaScRiPt:alert(1)')).toBeNull();
    expect(safeImageUrl('data:image/png;base64,AA')).toBeTruthy();
    expect(safeImageUrl('data:text/html,<b>')).toBeNull();
    expect(iconSvg('Close')).toContain('<path');
  });
});
