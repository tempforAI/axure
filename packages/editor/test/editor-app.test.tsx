// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createProject, getDiagram, type Project } from '@prototyle/core';
import { EditorApp, setLocale, type PlatformBridge } from '../src';
import { createMemoryStorageAdapter } from '../src/storage/memory';
import { useDocStore, useViewport } from '../src/store';

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  if (!g.ResizeObserver) {
    g.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (!window.matchMedia) {
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
  }
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});

afterEach(() => {
  cleanup();
});

function platform(overrides: Partial<PlatformBridge> = {}): PlatformBridge {
  return { kind: 'web', exportFile: vi.fn(async () => undefined), openExternal: vi.fn(), setTitle: vi.fn(), setDirty: vi.fn(), ...overrides };
}

function widgetCount(p: Project): number {
  const ref = useViewport.getState().diagram!;
  return Object.keys(getDiagram(p, ref)!.widgets).length;
}

describe('<EditorApp>', () => {
  it('renders menu bar, toolbar, pages panel and canvas for a stored project', async () => {
    setLocale('en');
    const project = createProject('Smoke Test');
    const storage = createMemoryStorageAdapter([project]);
    const plat = platform();
    render(<EditorApp storage={storage} platform={plat} projectId={project.id} locale="en" />);
    await waitFor(() => expect(screen.getByTestId('canvas')).toBeTruthy());
    expect(screen.getByTestId('menubar')).toBeTruthy();
    expect(screen.getByTestId('toolbar')).toBeTruthy();
    expect(screen.getByTestId('left-sidebar')).toBeTruthy();
    expect(screen.getByTestId('right-sidebar')).toBeTruthy();
    // Pages panel lists the default pages.
    expect(screen.getAllByText('Home').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Page 1').length).toBeGreaterThan(0);
    expect(plat.setTitle).toHaveBeenCalledWith(expect.stringContaining('Smoke Test — Prototyle'));
  });

  it('clicking a library item inserts a widget and marks the project dirty', async () => {
    const project = createProject('Insert');
    const storage = createMemoryStorageAdapter([project]);
    const plat = platform();
    render(<EditorApp storage={storage} platform={plat} projectId={project.id} locale="en" />);
    await waitFor(() => expect(screen.getByTestId('canvas')).toBeTruthy());
    const before = widgetCount(useDocStore.getState().project!);
    await act(async () => {
      fireEvent.click(screen.getByTestId('lib-box'));
    });
    const after = widgetCount(useDocStore.getState().project!);
    expect(after).toBe(before + 1);
    expect(useDocStore.getState().dirty).toBe(true);
    await waitFor(() => expect(plat.setTitle).toHaveBeenLastCalledWith(expect.stringMatching(/^• Insert — Prototyle/)));
  });

  it('hides the menu bar on desktop but keeps the toolbar', async () => {
    const project = createProject('Desktop');
    render(<EditorApp storage={createMemoryStorageAdapter()} platform={platform({ kind: 'desktop' })} initialProject={{ project, role: 'owner' }} locale="en" />);
    await waitFor(() => expect(screen.getByTestId('canvas')).toBeTruthy());
    expect(screen.queryByTestId('menubar')).toBeNull();
    expect(screen.getByTestId('toolbar')).toBeTruthy();
  });

  it('renders in Chinese when the locale is zh-CN', async () => {
    const project = createProject('中文');
    render(<EditorApp storage={createMemoryStorageAdapter([project])} platform={platform()} projectId={project.id} locale="zh-CN" />);
    await waitFor(() => expect(screen.getByTestId('canvas')).toBeTruthy());
    expect(screen.getAllByText('页面').length).toBeGreaterThan(0);
    setLocale('en');
  });
});

describe('<EditorApp> performance', () => {
  it('renders a page with 1000 widgets', async () => {
    const { createWidget, firstPage } = await import('@prototyle/core');
    const project = createProject('Big');
    const page = firstPage(project)!;
    for (let i = 0; i < 1000; i++) {
      const w = createWidget('box', { x: (i % 40) * 30, y: Math.floor(i / 40) * 30, width: 24, height: 24 });
      page.widgets[w.id] = w;
      page.rootIds.push(w.id);
    }
    const started = performance.now();
    const { container } = render(<EditorApp storage={createMemoryStorageAdapter([project])} platform={platform()} projectId={project.id} locale="en" />);
    await waitFor(() => expect(container.querySelectorAll('.pe-widget').length).toBe(1000));
    expect(performance.now() - started).toBeLessThan(15000);
  });
});
