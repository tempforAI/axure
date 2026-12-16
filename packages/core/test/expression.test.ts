import { describe, expect, it } from 'vitest';
import { evaluate, evaluateTemplate, evaluateTemplateText, exprObject, type ExprContext } from '../src';

const ctx = (vars: Record<string, unknown> = {}): ExprContext => ({ resolve: (n) => vars[n] as never });

describe('expressions', () => {
  it('does arithmetic with numeric strings like Axure', () => {
    expect(evaluate('a + b', ctx({ a: '1', b: '2' }))).toBe(3);
    expect(evaluate('a + b', ctx({ a: 'x', b: '2' }))).toBe('x2');
    expect(evaluate('2 + 3 * 4', ctx())).toBe(14);
    expect(evaluate('(2 + 3) * 4', ctx())).toBe(20);
    expect(evaluate('-a + 1', ctx({ a: '5' }))).toBe(-4);
    expect(evaluate('10 % 3', ctx())).toBe(1);
  });
  it('compares and handles logic', () => {
    expect(evaluate('a == 3', ctx({ a: '3' }))).toBe(true);
    expect(evaluate('a > 10 || b', ctx({ a: 2, b: true }))).toBe(true);
    expect(evaluate('a > 1 && a < 3', ctx({ a: 2 }))).toBe(true);
    expect(evaluate('!a', ctx({ a: '' }))).toBe(true);
    expect(evaluate('a > 1 ? "big" : "small"', ctx({ a: 5 }))).toBe('big');
  });
  it('supports string functions', () => {
    expect(evaluate('s.length', ctx({ s: 'hello' }))).toBe(5);
    expect(evaluate('s.toUpperCase().substr(1, 2)', ctx({ s: 'hello' }))).toBe('EL');
    expect(evaluate('s.replace("l", "L")', ctx({ s: 'hello' }))).toBe('heLLo');
    expect(evaluate('s.split(",")[1]', ctx({ s: 'a,b,c' }))).toBe('b');
  });
  it('supports Math and numbers', () => {
    expect(evaluate('Math.max(1, 5, 3)', ctx())).toBe(5);
    expect(evaluate('(1/3).toFixed(2)', ctx())).toBe('0.33');
    expect(evaluate('Math.PI > 3', ctx())).toBe(true);
  });
  it('reads widget objects but not prototypes', () => {
    const This = exprObject({ text: 'Hi', x: 10 });
    expect(evaluate('This.text', ctx({ This }))).toBe('Hi');
    expect(evaluate('This.x + 5', ctx({ This }))).toBe(15);
    expect(() => evaluate('This.constructor', ctx({ This }))).toThrow();
    expect(() => evaluate('s.constructor', ctx({ s: 'x' }))).toThrow();
  });
  it('supports dates', () => {
    const Now = new Date(2024, 0, 31, 10, 5, 0);
    expect(evaluate('Now.getFullYear()', ctx({ Now }))).toBe(2024);
    expect(evaluate('Now.addDays(1).getMonth()', ctx({ Now }))).toBe(1);
    expect(evaluate('Now.format("yyyy-MM-dd HH:mm")', ctx({ Now }))).toBe('2024-01-31 10:05');
  });
  it('evaluates templates', () => {
    expect(evaluateTemplateText('Hello [[name]]!', ctx({ name: 'Ada' }))).toBe('Hello Ada!');
    expect(evaluateTemplate('[[a + 1]]', ctx({ a: 1 }))).toBe(2);
    expect(evaluateTemplateText('plain', ctx())).toBe('plain');
    const errors: string[] = [];
    expect(evaluateTemplateText('x[[ missing ]]y', ctx(), (e) => errors.push(e.message))).toBe('xy');
    expect(errors.length).toBe(1);
  });
});
