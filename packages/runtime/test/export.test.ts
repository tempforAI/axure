// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { NO_ANIMATION } from '@prototyle/core';
import { exportHtml, exportSingleHtml, generateSpecification, mountPrototypeViewer, pageFileNames, scriptJson, dataUrlToBlob } from '../src';
import '../src/standalone';
import { action, add, click, emptyProject, flush, onEvent, pages } from './helpers';

function readBlob(b: Blob, as: 'text' | 'buffer'): Promise<string | ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string | ArrayBuffer);
    r.onerror = () => reject(r.error);
    if (as === 'text') r.readAsText(b);
    else r.readAsArrayBuffer(b);
  });
}

function sampleProject() {
  const project = emptyProject();
  project.name = 'Shop </script><b>';
  const { home, other } = pages(project);
  home.notes = { description: 'The landing page' };
  const btn = add(home, 'button', { name: 'Buy', text: 'Buy now', notes: { description: 'Starts checkout' } });
  onEvent(btn, 'onClick', [action('openLink', { target: 'currentWindow', destination: { kind: 'page', pageId: other.id } })]);
  const box = add(home, 'box', { name: 'Promo', hidden: true });
  btn.interactions.push({
    id: 'i2',
    event: 'onMouseEnter',
    cases: [{ id: 'c', name: 'Hover', elseIf: true, condition: { match: 'all', clauses: [{ id: 'k', left: { kind: 'variable', name: 'Seen' }, operator: 'isEmpty', right: { kind: 'value', value: '' } }] }, actions: [action('showHide', { targets: [{ widgetId: box.id, visibility: 'show', animation: NO_ANIMATION }] })] }],
  });
  return project;
}

describe('HTML export', () => {
  it('exportSingleHtml inlines the project JSON and runtime safely', () => {
    const project = sampleProject();
    const html = exportSingleHtml(project, { runtimeScript: 'window.X = "</script>";', includeNotes: true });
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain(`"id":"${project.id}"`);
    expect(html).toContain(scriptJson(project));
    expect(html).toContain('window.PROTOTYLE_PROJECT=');
    expect(html).toContain('Prototyle.mount');
    // the only closing script tags are ours
    expect(html.match(/<\/script>/g)!.length).toBe(3);
    expect(html).toContain('<title>Shop &lt;/script&gt;&lt;b&gt;</title>');
    expect(html).toContain('"showNotes":true');
  });

  it('exportHtml builds a zip with index, pages, data and runtime', async () => {
    const project = sampleProject();
    const blob = await exportHtml(project, { runtimeScript: '/* runtime */' });
    const zip = await JSZip.loadAsync((await readBlob(blob, 'buffer')) as ArrayBuffer);
    const names = Object.keys(zip.files);
    expect(names).toContain('index.html');
    expect(names).toContain('data/project.js');
    expect(names).toContain('resources/prototyle-player.js');
    expect(names).toContain('home.html');
    expect(names).toContain('other.html');
    const data = await zip.file('data/project.js')!.async('string');
    expect(data).toContain(project.id);
    const other = await zip.file('other.html')!.async('string');
    expect(other).toContain(`"startPageId":"${pages(project).other.id}"`);
    expect(Object.values(pageFileNames(project))).toEqual(['home.html', 'other.html']);
  });

  it('decodes data URLs', async () => {
    const b = dataUrlToBlob('data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C%2Fsvg%3E');
    expect(b.type).toBe('image/svg+xml');
    expect(await readBlob(b, 'text')).toBe('<svg></svg>');
    const p = dataUrlToBlob('data:image/png;base64,AAEC');
    expect(p.size).toBe(3);
  });
});

describe('specification', () => {
  it('lists pages, notes and interactions in plain language', () => {
    const project = sampleProject();
    const html = generateSpecification(project);
    expect(html).toContain('The landing page');
    expect(html).toContain('Starts checkout');
    expect(html).toContain('Click or Tap');
    expect(html).toContain('Open Other');
    expect(html).toContain('If value of variable Seen is empty');
    expect(html).toContain('Show Promo');
    expect(html).toContain('class="shot"');
    expect(html).not.toContain('</script><b>');
  });
});

describe('viewer', () => {
  it('shows the sitemap, navigates and shows notes and a watermark', async () => {
    const project = sampleProject();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const changes: string[] = [];
    const slot = document.createElement('div');
    slot.textContent = 'comments here';
    const v = mountPrototypeViewer(container, project, { showNotes: true, watermark: true, onPageChange: (id) => changes.push(id), commentsSlot: () => slot });
    const nodes = container.querySelectorAll('.pty-node[data-page-id]');
    expect(nodes.length).toBe(2);
    expect(container.querySelector('.pty-notes')!.textContent).toContain('Starts checkout');
    expect(container.querySelector('.pty-notes')!.textContent).toContain('comments here');
    expect(container.querySelector('.pty-watermark')!.textContent).toContain('Prototyle');
    click(nodes[1]!);
    await flush();
    expect(v.player.currentPageId).toBe(pages(project).other.id);
    expect(changes).toEqual([pages(project).other.id]);
    expect(container.querySelector('.pty-node.pty-active')!.textContent).toBe('Other');
    const search = container.querySelector<HTMLInputElement>('.pty-search')!;
    search.value = 'oth';
    search.dispatchEvent(new Event('input'));
    expect(container.querySelectorAll('.pty-node[data-page-id]').length).toBe(1);
    v.destroy();
    expect(container.children.length).toBe(0);
  });

  it('standalone exposes window.Prototyle.mount and honours #page=', async () => {
    const project = sampleProject();
    const { other } = pages(project);
    window.location.hash = `#page=${other.id}`;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const handle = window.Prototyle!.mount(container, project, {});
    expect(handle.player.currentPageId).toBe(other.id);
    handle.player.back();
    handle.goToPage(pages(project).home.id);
    await flush();
    const buy = handle.player.widgetElement(Object.values(pages(project).home.widgets).find((w) => w.name === 'Buy')!.id)!;
    click(buy);
    await flush();
    expect(handle.player.currentPageId).toBe(other.id);
    expect(window.location.hash).toBe(`#page=${other.id}`);
    handle.destroy();
  });
});
