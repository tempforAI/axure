import { describe, expect, it } from 'vitest';
import { isProjectPath, PathGrants, projectPathsFromArgv, sanitizeFileName, withExtension } from '../src/main/grants';
import { parsePreviewPayload, parseSaveRequest, toExportBytes, isNativeEdit, cleanTitle } from '../src/main/validate';

describe('PathGrants', () => {
  it('only allows paths that were granted', () => {
    const g = new PathGrants('linux');
    expect(g.has('/home/a/demo.prototyle')).toBe(false);
    g.grant('/home/a/demo.prototyle');
    expect(g.has('/home/a/demo.prototyle')).toBe(true);
    expect(g.has('/home/a/other.prototyle')).toBe(false);
  });

  it('normalises traversal so a granted path cannot be reused to reach another file', () => {
    const g = new PathGrants('linux');
    g.grant('/home/a/demo.prototyle');
    expect(g.has('/home/a/x/../demo.prototyle')).toBe(true);
    expect(g.has('/home/a/demo.prototyle/../../etc/passwd')).toBe(false);
    expect(g.has('/etc/../home/b/demo.prototyle')).toBe(false);
  });

  it('rejects relative paths, other extensions and junk', () => {
    const g = new PathGrants('linux');
    g.grant('/home/a/demo.prototyle');
    for (const bad of ['demo.prototyle', './demo.prototyle', '/home/a/demo.txt', '', 42, null, undefined, '/home/a/de\0mo.prototyle']) {
      expect(g.has(bad as unknown)).toBe(false);
    }
  });

  it('compares case-insensitively on Windows and macOS', () => {
    const w = new PathGrants('win32');
    w.grant('C:\\Users\\A\\Demo.prototyle');
    expect(w.has('c:\\users\\a\\demo.PROTOTYLE')).toBe(true);
    const l = new PathGrants('linux');
    l.grant('/home/a/Demo.prototyle');
    expect(l.has('/home/a/demo.prototyle')).toBe(false);
  });

  it('revokes', () => {
    const g = new PathGrants('linux');
    g.grant('/a/b.prototyle');
    g.revoke('/a/b.prototyle');
    expect(g.has('/a/b.prototyle')).toBe(false);
  });
});

describe('path helpers', () => {
  it('isProjectPath', () => {
    expect(isProjectPath('/x/y.prototyle', 'linux')).toBe(true);
    expect(isProjectPath('C:\\x\\y.prototyle', 'win32')).toBe(true);
    expect(isProjectPath('C:\\x\\y.prototyle', 'linux')).toBe(false);
  });

  it('picks project files from argv and skips flags and deep links', () => {
    const argv = ['--inspect', '/tmp/a.prototyle', 'prototyle://auth/callback?code=abc', '/tmp/b.txt', '-x'];
    expect(projectPathsFromArgv(argv, 'linux')).toEqual(['/tmp/a.prototyle']);
  });

  it('sanitises suggested names', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFileName('a:b*c?.html')).toBe('a_b_c_.html');
    expect(sanitizeFileName('CON')).toBe('_CON');
    expect(sanitizeFileName('...')).toBe('Untitled');
    expect(sanitizeFileName(undefined, 'export')).toBe('export');
    expect(withExtension('My App', '.prototyle')).toBe('My App.prototyle');
    expect(withExtension('My App.PROTOTYLE', '.prototyle')).toBe('My App.PROTOTYLE');
  });
});

describe('IPC payload validation', () => {
  it('save requests', () => {
    expect(parseSaveRequest({ content: '{}', suggestedName: 'A' })).toEqual({ content: '{}', path: undefined, suggestedName: 'A', saveAs: false });
    expect(parseSaveRequest({ content: 1, suggestedName: 'A' })).toBeNull();
    expect(parseSaveRequest({ content: '{}', suggestedName: 'A', path: 5 })).toBeNull();
    expect(parseSaveRequest(null)).toBeNull();
  });

  it('export bytes', () => {
    expect(toExportBytes(new ArrayBuffer(3))?.byteLength).toBe(3);
    expect(toExportBytes(new Uint8Array([1, 2]))?.byteLength).toBe(2);
    expect(toExportBytes('nope')).toBeNull();
  });

  it('preview payloads', () => {
    expect(parsePreviewPayload({ project: { pages: {} }, pageId: 'p1' })).toEqual({ project: { pages: {} }, pageId: 'p1' });
    expect(parsePreviewPayload({ project: { pages: {} } })?.pageId).toBeNull();
    expect(parsePreviewPayload({ project: [] })).toBeNull();
    expect(parsePreviewPayload({ project: { name: 'x' } })).toBeNull();
    expect(parsePreviewPayload({ project: { pages: {} }, pageId: 3 })).toBeNull();
  });

  it('native edit actions and titles', () => {
    expect(isNativeEdit('paste')).toBe(true);
    expect(isNativeEdit('reload')).toBe(false);
    expect(cleanTitle('a\nb')).toBe('a b');
    expect(cleanTitle(5)).toBeNull();
  });
});
