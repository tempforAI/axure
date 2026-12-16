/**
 * Expression language used in interactions (the text inside `[[ ]]`).
 *
 * Supports numbers, strings, identifiers (variables, This, Target, Item, Window, Cursor,
 * Math, Now, GenDate, PageName, LVAR...), member access, whitelisted method calls,
 * arithmetic, comparison and logical operators, and the ternary operator.
 *
 * The evaluator never touches JavaScript prototypes: member access on context objects
 * reads own properties only and every method call goes through an explicit whitelist.
 */

export type Value = string | number | boolean | null | undefined | Date | ExprObject | Value[];

/** An object exposed to expressions. Only own enumerable keys are readable. */
export interface ExprObject {
  readonly __exprObject: true;
  [key: string]: unknown;
}

export function exprObject(props: Record<string, unknown>): ExprObject {
  return Object.assign(Object.create(null), props, { __exprObject: true as const });
}

export interface ExprContext {
  /** Resolves a bare identifier (variable names, special objects). Returns undefined if unknown. */
  resolve(name: string): Value | undefined;
}

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

type TokenType = 'num' | 'str' | 'id' | 'op' | 'punc' | 'eof';
interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

export class ExpressionError extends Error {
  constructor(
    message: string,
    public pos = -1,
  ) {
    super(message);
    this.name = 'ExpressionError';
  }
}

const OPERATORS = ['===', '!==', '==', '!=', '<=', '>=', '&&', '||', '<', '>', '+', '-', '*', '/', '%', '!', '?', ':'];

export function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i))!;
      tokens.push({ type: 'num', value: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let out = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) {
          const n = src[j + 1]!;
          out += n === 'n' ? '\n' : n === 't' ? '\t' : n;
          j += 2;
        } else {
          out += src[j];
          j++;
        }
      }
      if (j >= src.length) throw new ExpressionError('Unterminated string', i);
      tokens.push({ type: 'str', value: out, pos: i });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_$一-鿿]/.test(c)) {
      const m = /^[A-Za-z_$一-鿿][A-Za-z0-9_$一-鿿]*/.exec(src.slice(i))!;
      tokens.push({ type: 'id', value: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    const op = OPERATORS.find((o) => src.startsWith(o, i));
    if (op) {
      tokens.push({ type: 'op', value: op, pos: i });
      i += op.length;
      continue;
    }
    if ('().,[]'.includes(c)) {
      tokens.push({ type: 'punc', value: c, pos: i });
      i++;
      continue;
    }
    throw new ExpressionError(`Unexpected character "${c}"`, i);
  }
  tokens.push({ type: 'eof', value: '', pos: src.length });
  return tokens;
}

// ---------------------------------------------------------------------------
// Parser (Pratt)
// ---------------------------------------------------------------------------

export type Node =
  | { t: 'lit'; v: string | number | boolean | null }
  | { t: 'id'; name: string }
  | { t: 'member'; obj: Node; prop: string }
  | { t: 'index'; obj: Node; index: Node }
  | { t: 'call'; callee: Node; args: Node[] }
  | { t: 'unary'; op: string; arg: Node }
  | { t: 'bin'; op: string; l: Node; r: Node }
  | { t: 'cond'; test: Node; yes: Node; no: Node }
  | { t: 'array'; items: Node[] };

const PRECEDENCE: Record<string, number> = {
  '?': 1,
  '||': 2,
  '&&': 3,
  '==': 4,
  '!=': 4,
  '===': 4,
  '!==': 4,
  '<': 5,
  '>': 5,
  '<=': 5,
  '>=': 5,
  '+': 6,
  '-': 6,
  '*': 7,
  '/': 7,
  '%': 7,
};

export function parse(src: string): Node {
  const tokens = tokenize(src);
  let p = 0;
  const peek = () => tokens[p]!;
  const next = () => tokens[p++]!;
  const expect = (type: TokenType, value?: string) => {
    const t = next();
    if (t.type !== type || (value !== undefined && t.value !== value)) {
      throw new ExpressionError(`Expected ${value ?? type} but found "${t.value || 'end'}"`, t.pos);
    }
    return t;
  };

  function primary(): Node {
    const t = next();
    let node: Node;
    if (t.type === 'num') node = { t: 'lit', v: Number(t.value) };
    else if (t.type === 'str') node = { t: 'lit', v: t.value };
    else if (t.type === 'id') {
      if (t.value === 'true') node = { t: 'lit', v: true };
      else if (t.value === 'false') node = { t: 'lit', v: false };
      else if (t.value === 'null') node = { t: 'lit', v: null };
      else node = { t: 'id', name: t.value };
    } else if (t.type === 'op' && (t.value === '-' || t.value === '!' || t.value === '+')) {
      node = { t: 'unary', op: t.value, arg: expr(8) };
      return node;
    } else if (t.type === 'punc' && t.value === '(') {
      node = expr(0);
      expect('punc', ')');
    } else if (t.type === 'punc' && t.value === '[') {
      const items: Node[] = [];
      if (!(peek().type === 'punc' && peek().value === ']')) {
        do items.push(expr(0));
        while (peek().value === ',' && next());
      }
      expect('punc', ']');
      node = { t: 'array', items };
    } else {
      throw new ExpressionError(`Unexpected "${t.value || 'end of expression'}"`, t.pos);
    }
    // postfix: member, call, index
    for (;;) {
      const n = peek();
      if (n.type === 'punc' && n.value === '.') {
        next();
        const prop = next();
        if (prop.type !== 'id') throw new ExpressionError('Expected property name', prop.pos);
        node = { t: 'member', obj: node, prop: prop.value };
      } else if (n.type === 'punc' && n.value === '(') {
        next();
        const args: Node[] = [];
        if (!(peek().type === 'punc' && peek().value === ')')) {
          do args.push(expr(0));
          while (peek().value === ',' && next());
        }
        expect('punc', ')');
        node = { t: 'call', callee: node, args };
      } else if (n.type === 'punc' && n.value === '[') {
        next();
        const index = expr(0);
        expect('punc', ']');
        node = { t: 'index', obj: node, index };
      } else break;
    }
    return node;
  }

  function expr(minPrec: number): Node {
    let left = primary();
    for (;;) {
      const t = peek();
      if (t.type !== 'op') break;
      const prec = PRECEDENCE[t.value];
      if (prec === undefined || prec < minPrec) break;
      next();
      if (t.value === '?') {
        const yes = expr(0);
        expect('op', ':');
        const no = expr(1);
        left = { t: 'cond', test: left, yes, no };
      } else {
        const right = expr(prec + 1);
        left = { t: 'bin', op: t.value, l: left, r: right };
      }
    }
    return left;
  }

  const node = expr(0);
  if (peek().type !== 'eof') throw new ExpressionError(`Unexpected "${peek().value}"`, peek().pos);
  return node;
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

export function isNumeric(v: unknown): boolean {
  if (typeof v === 'number') return !Number.isNaN(v);
  if (typeof v === 'string') return v.trim() !== '' && !Number.isNaN(Number(v));
  return false;
}

export function toNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'string' && v.trim() !== '') return Number(v);
  return NaN;
}

export function toText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(10)));
  if (v instanceof Date) return v.toLocaleString();
  if (Array.isArray(v)) return v.map(toText).join(',');
  if (typeof v === 'object') return '[object]';
  return String(v);
}

export function toBool(v: unknown): boolean {
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    return s !== '' && s !== 'false' && s !== '0';
  }
  return Boolean(v);
}

function looseEquals(a: unknown, b: unknown): boolean {
  if (isNumeric(a) && isNumeric(b)) return toNumber(a) === toNumber(b);
  if (typeof a === 'boolean' || typeof b === 'boolean') return toBool(a) === toBool(b);
  return toText(a) === toText(b);
}

function compare(a: unknown, b: unknown): number {
  if (isNumeric(a) && isNumeric(b)) return toNumber(a) - toNumber(b);
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  return toText(a).localeCompare(toText(b));
}

type Fn = (...args: Value[]) => Value;

const MATH: Record<string, Fn> = {
  abs: (x) => Math.abs(toNumber(x)),
  acos: (x) => Math.acos(toNumber(x)),
  asin: (x) => Math.asin(toNumber(x)),
  atan: (x) => Math.atan(toNumber(x)),
  atan2: (y, x) => Math.atan2(toNumber(y), toNumber(x)),
  ceil: (x) => Math.ceil(toNumber(x)),
  cos: (x) => Math.cos(toNumber(x)),
  exp: (x) => Math.exp(toNumber(x)),
  floor: (x) => Math.floor(toNumber(x)),
  log: (x) => Math.log(toNumber(x)),
  max: (...xs) => Math.max(...xs.map(toNumber)),
  min: (...xs) => Math.min(...xs.map(toNumber)),
  pow: (x, y) => Math.pow(toNumber(x), toNumber(y)),
  random: () => Math.random(),
  round: (x) => Math.round(toNumber(x)),
  sin: (x) => Math.sin(toNumber(x)),
  sqrt: (x) => Math.sqrt(toNumber(x)),
  tan: (x) => Math.tan(toNumber(x)),
};
const MATH_CONST: Record<string, number> = { PI: Math.PI, E: Math.E };

const STRING_METHODS: Record<string, (s: string, ...a: Value[]) => Value> = {
  charAt: (s, i) => s.charAt(toNumber(i)),
  charCodeAt: (s, i) => s.charCodeAt(toNumber(i)),
  concat: (s, ...a) => s + a.map(toText).join(''),
  indexOf: (s, v, from) => s.indexOf(toText(v), from === undefined ? 0 : toNumber(from)),
  lastIndexOf: (s, v) => s.lastIndexOf(toText(v)),
  includes: (s, v) => s.includes(toText(v)),
  startsWith: (s, v) => s.startsWith(toText(v)),
  endsWith: (s, v) => s.endsWith(toText(v)),
  replace: (s, a, b) => s.split(toText(a)).join(toText(b)),
  replaceAll: (s, a, b) => s.split(toText(a)).join(toText(b)),
  slice: (s, a, b) => s.slice(toNumber(a), b === undefined ? undefined : toNumber(b)),
  split: (s, sep, lim) => s.split(toText(sep), lim === undefined ? undefined : toNumber(lim)),
  substr: (s, a, len) => s.substr(toNumber(a), len === undefined ? undefined : toNumber(len)),
  substring: (s, a, b) => s.substring(toNumber(a), b === undefined ? undefined : toNumber(b)),
  toLowerCase: (s) => s.toLowerCase(),
  toUpperCase: (s) => s.toUpperCase(),
  trim: (s) => s.trim(),
  trimStart: (s) => s.trimStart(),
  trimEnd: (s) => s.trimEnd(),
  padStart: (s, n, f) => s.padStart(toNumber(n), f === undefined ? ' ' : toText(f)),
  padEnd: (s, n, f) => s.padEnd(toNumber(n), f === undefined ? ' ' : toText(f)),
  repeat: (s, n) => s.repeat(Math.max(0, Math.min(10000, toNumber(n)))),
  toString: (s: string) => s,
};

const NUMBER_METHODS: Record<string, (n: number, ...a: Value[]) => Value> = {
  toFixed: (n, d) => n.toFixed(Math.max(0, Math.min(20, toNumber(d ?? 0)))),
  toExponential: (n, d) => n.toExponential(d === undefined ? undefined : toNumber(d)),
  toPrecision: (n, d) => n.toPrecision(d === undefined ? undefined : toNumber(d)),
  toString: (n: number) => toText(n),
};

const DATE_GETTERS = [
  'getDate',
  'getDay',
  'getFullYear',
  'getHours',
  'getMilliseconds',
  'getMinutes',
  'getMonth',
  'getSeconds',
  'getTime',
  'getTimezoneOffset',
  'getUTCDate',
  'getUTCDay',
  'getUTCFullYear',
  'getUTCHours',
  'getUTCMilliseconds',
  'getUTCMinutes',
  'getUTCMonth',
  'getUTCSeconds',
  'valueOf',
] as const;

const DATE_METHODS: Record<string, (d: Date, ...a: Value[]) => Value> = {
  ...Object.fromEntries(DATE_GETTERS.map((g) => [g, (d: Date) => (d[g] as () => number).call(d)])),
  getYear: (d: Date) => d.getFullYear(),
  getDayOfWeek: (d: Date) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()]!,
  getMonthName: (d: Date) => d.toLocaleString('en', { month: 'long' }),
  toDateString: (d: Date) => d.toDateString(),
  toISOString: (d: Date) => d.toISOString(),
  toJSON: (d: Date) => d.toJSON(),
  toLocaleDateString: (d: Date) => d.toLocaleDateString(),
  toLocaleTimeString: (d: Date) => d.toLocaleTimeString(),
  toLocaleString: (d: Date) => d.toLocaleString(),
  toTimeString: (d: Date) => d.toTimeString(),
  toUTCString: (d: Date) => d.toUTCString(),
  toString: (d: Date) => d.toString(),
  addYears: (d: Date, n: Value) => shiftDate(d, (x) => x.setFullYear(x.getFullYear() + toNumber(n))),
  addMonths: (d: Date, n: Value) => shiftDate(d, (x) => x.setMonth(x.getMonth() + toNumber(n))),
  addDays: (d: Date, n: Value) => shiftDate(d, (x) => x.setDate(x.getDate() + toNumber(n))),
  addHours: (d: Date, n: Value) => shiftDate(d, (x) => x.setHours(x.getHours() + toNumber(n))),
  addMinutes: (d: Date, n: Value) => shiftDate(d, (x) => x.setMinutes(x.getMinutes() + toNumber(n))),
  addSeconds: (d: Date, n: Value) => shiftDate(d, (x) => x.setSeconds(x.getSeconds() + toNumber(n))),
  addMilliseconds: (d: Date, n: Value) => shiftDate(d, (x) => x.setMilliseconds(x.getMilliseconds() + toNumber(n))),
  format: (d: Date, f: Value) => formatDate(d, toText(f ?? 'yyyy-MM-dd')),
};

function shiftDate(d: Date, fn: (x: Date) => void): Date {
  const x = new Date(d.getTime());
  fn(x);
  return x;
}

export function formatDate(d: Date, fmt: string): string {
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return fmt.replace(/yyyy|yy|MM|M|dd|d|HH|H|mm|m|ss|s/g, (tok) => {
    switch (tok) {
      case 'yyyy':
        return String(d.getFullYear());
      case 'yy':
        return pad(d.getFullYear() % 100);
      case 'MM':
        return pad(d.getMonth() + 1);
      case 'M':
        return String(d.getMonth() + 1);
      case 'dd':
        return pad(d.getDate());
      case 'd':
        return String(d.getDate());
      case 'HH':
        return pad(d.getHours());
      case 'H':
        return String(d.getHours());
      case 'mm':
        return pad(d.getMinutes());
      case 'm':
        return String(d.getMinutes());
      case 'ss':
        return pad(d.getSeconds());
      default:
        return String(d.getSeconds());
    }
  });
}

const DATE_STATIC: Record<string, Fn> = {
  now: () => Date.now(),
  parse: (s) => Date.parse(toText(s)),
  UTC: (...a) => Date.UTC(...(a.map(toNumber) as [number, number])),
};

const GLOBAL_FUNCTIONS: Record<string, Fn> = {
  Number: (v) => toNumber(v),
  String: (v) => toText(v),
  Boolean: (v) => toBool(v),
  parseInt: (v, radix) => parseInt(toText(v), radix === undefined ? 10 : toNumber(radix)),
  parseFloat: (v) => parseFloat(toText(v)),
  isNaN: (v) => Number.isNaN(toNumber(v)),
};

const MATH_OBJ = exprObject({});
const DATE_OBJ = exprObject({});

const BUILTINS: Record<string, Value> = { Math: MATH_OBJ, Date: DATE_OBJ };

export interface EvalOptions {
  /** Maximum number of nodes evaluated, to stop runaway expressions. */
  maxSteps?: number;
}

export function evaluateNode(node: Node, ctx: ExprContext, opts: EvalOptions = {}): Value {
  let steps = 0;
  const max = opts.maxSteps ?? 100_000;

  const ev = (n: Node): Value => {
    if (++steps > max) throw new ExpressionError('Expression too complex');
    switch (n.t) {
      case 'lit':
        return n.v;
      case 'array':
        return n.items.map(ev);
      case 'id': {
        const v = ctx.resolve(n.name);
        if (v !== undefined) return v;
        if (Object.prototype.hasOwnProperty.call(BUILTINS, n.name)) return BUILTINS[n.name];
        if (Object.prototype.hasOwnProperty.call(GLOBAL_FUNCTIONS, n.name)) return exprObject({ __fn: n.name });
        throw new ExpressionError(`Unknown name "${n.name}"`);
      }
      case 'member': {
        const obj = ev(n.obj);
        return getMember(obj, n.prop);
      }
      case 'index': {
        const obj = ev(n.obj);
        const idx = ev(n.index);
        if (Array.isArray(obj)) return obj[toNumber(idx)];
        if (typeof obj === 'string') return obj.charAt(toNumber(idx));
        return getMember(obj, toText(idx));
      }
      case 'call':
        return call(n);
      case 'unary': {
        const v = ev(n.arg);
        if (n.op === '-') return -toNumber(v);
        if (n.op === '+') return toNumber(v);
        return !toBool(v);
      }
      case 'cond':
        return toBool(ev(n.test)) ? ev(n.yes) : ev(n.no);
      case 'bin': {
        if (n.op === '&&') {
          const l = ev(n.l);
          return toBool(l) ? ev(n.r) : l;
        }
        if (n.op === '||') {
          const l = ev(n.l);
          return toBool(l) ? l : ev(n.r);
        }
        const l = ev(n.l);
        const r = ev(n.r);
        switch (n.op) {
          case '+':
            if (isNumeric(l) && isNumeric(r)) return toNumber(l) + toNumber(r);
            if (l instanceof Date && isNumeric(r)) return new Date(l.getTime() + toNumber(r));
            return toText(l) + toText(r);
          case '-':
            return toNumber(l) - toNumber(r);
          case '*':
            return toNumber(l) * toNumber(r);
          case '/':
            return toNumber(l) / toNumber(r);
          case '%':
            return toNumber(l) % toNumber(r);
          case '==':
          case '===':
            return looseEquals(l, r);
          case '!=':
          case '!==':
            return !looseEquals(l, r);
          case '<':
            return compare(l, r) < 0;
          case '>':
            return compare(l, r) > 0;
          case '<=':
            return compare(l, r) <= 0;
          case '>=':
            return compare(l, r) >= 0;
        }
        throw new ExpressionError(`Unknown operator ${n.op}`);
      }
    }
  };

  const call = (n: Extract<Node, { t: 'call' }>): Value => {
    const args = () => n.args.map(ev);
    if (n.callee.t === 'member') {
      const obj = ev(n.callee.obj);
      const name = n.callee.prop;
      if (obj === MATH_OBJ) {
        const f = own(MATH, name);
        if (!f) throw new ExpressionError(`Math.${name} is not a function`);
        return f(...args());
      }
      if (obj === DATE_OBJ) {
        const f = own(DATE_STATIC, name);
        if (!f) throw new ExpressionError(`Date.${name} is not a function`);
        return f(...args());
      }
      if (typeof obj === 'string') {
        const f = own(STRING_METHODS, name);
        if (!f) throw new ExpressionError(`"${name}" is not a text function`);
        return f(obj, ...args());
      }
      if (typeof obj === 'number') {
        const f = own(NUMBER_METHODS, name);
        if (!f) throw new ExpressionError(`"${name}" is not a number function`);
        return f(obj, ...args());
      }
      if (obj instanceof Date) {
        const f = own(DATE_METHODS, name);
        if (!f) throw new ExpressionError(`"${name}" is not a date function`);
        return f(obj, ...args());
      }
      if (Array.isArray(obj)) {
        if (name === 'join') return obj.map(toText).join(toText(args()[0] ?? ','));
        if (name === 'indexOf') return obj.map(toText).indexOf(toText(args()[0]));
        if (name === 'includes') return obj.map(toText).includes(toText(args()[0]));
        throw new ExpressionError(`"${name}" is not a list function`);
      }
      if (isExprObject(obj)) {
        const f = Object.prototype.hasOwnProperty.call(obj, name) ? obj[name] : undefined;
        if (typeof f === 'function') return (f as Fn)(...args());
      }
      throw new ExpressionError(`"${name}" is not a function`);
    }
    if (n.callee.t === 'id') {
      const local = ctx.resolve(n.callee.name);
      if (isExprObject(local) && typeof (local as Record<string, unknown>).__call === 'function') {
        return ((local as Record<string, unknown>).__call as Fn)(...args());
      }
      const f = own(GLOBAL_FUNCTIONS, n.callee.name);
      if (f) return f(...args());
    }
    throw new ExpressionError('Not a function');
  };

  return ev(node);
}

function own<T>(rec: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(rec, key) ? rec[key] : undefined;
}

function isExprObject(v: unknown): v is ExprObject {
  return typeof v === 'object' && v !== null && (v as ExprObject).__exprObject === true;
}

function getMember(obj: Value, prop: string): Value {
  if (typeof obj === 'string') {
    if (prop === 'length') return obj.length;
    if (Object.prototype.hasOwnProperty.call(STRING_METHODS, prop)) return undefined;
    throw new ExpressionError(`Text has no property "${prop}"`);
  }
  if (Array.isArray(obj)) {
    if (prop === 'length') return obj.length;
    throw new ExpressionError(`List has no property "${prop}"`);
  }
  if (obj === MATH_OBJ) {
    if (Object.prototype.hasOwnProperty.call(MATH_CONST, prop)) return MATH_CONST[prop];
    throw new ExpressionError(`Math has no property "${prop}"`);
  }
  if (isExprObject(obj)) {
    if (prop === '__exprObject' || prop === '__proto__' || prop === 'constructor') throw new ExpressionError(`Invalid property "${prop}"`);
    if (!Object.prototype.hasOwnProperty.call(obj, prop)) return undefined;
    const v = obj[prop];
    return typeof v === 'function' ? undefined : (v as Value);
  }
  if (obj === null || obj === undefined) throw new ExpressionError(`Cannot read "${prop}" of nothing`);
  throw new ExpressionError(`Value has no property "${prop}"`);
}

const parseCache = new Map<string, Node>();

export function evaluate(expression: string, ctx: ExprContext, opts?: EvalOptions): Value {
  let node = parseCache.get(expression);
  if (!node) {
    node = parse(expression);
    if (parseCache.size > 2000) parseCache.clear();
    parseCache.set(expression, node);
  }
  return evaluateNode(node, ctx, opts);
}

/** Validate an expression; returns an error message or null. */
export function validateExpression(expression: string): string | null {
  try {
    parse(expression);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/** Split a template into literal text and `[[expression]]` parts. */
export function splitTemplate(text: string): Array<{ kind: 'text' | 'expr'; value: string }> {
  const parts: Array<{ kind: 'text' | 'expr'; value: string }> = [];
  let i = 0;
  while (i < text.length) {
    const start = text.indexOf('[[', i);
    if (start === -1) {
      parts.push({ kind: 'text', value: text.slice(i) });
      break;
    }
    const end = text.indexOf(']]', start + 2);
    if (end === -1) {
      parts.push({ kind: 'text', value: text.slice(i) });
      break;
    }
    if (start > i) parts.push({ kind: 'text', value: text.slice(i, start) });
    parts.push({ kind: 'expr', value: text.slice(start + 2, end) });
    i = end + 2;
  }
  return parts;
}

/**
 * Evaluate a template string. Text outside `[[ ]]` is literal. A template made of a
 * single expression returns the raw value (number, boolean...) so numeric fields work.
 */
export function evaluateTemplate(text: string, ctx: ExprContext, onError?: (e: Error, expr: string) => void): Value {
  const parts = splitTemplate(text);
  const evalPart = (expr: string): Value => {
    try {
      return evaluate(expr, ctx);
    } catch (e) {
      onError?.(e as Error, expr);
      return '';
    }
  };
  if (parts.length === 1 && parts[0]!.kind === 'expr') return evalPart(parts[0]!.value);
  return parts.map((p) => (p.kind === 'text' ? p.value : toText(evalPart(p.value)))).join('');
}

export function evaluateTemplateText(text: string, ctx: ExprContext, onError?: (e: Error, expr: string) => void): string {
  return toText(evaluateTemplate(text, ctx, onError));
}

/** Function and property names shown in the expression editor's insert menu. */
export const EXPRESSION_REFERENCE = {
  widget: ['This', 'Target', 'x', 'y', 'width', 'height', 'scrollX', 'scrollY', 'text', 'name', 'top', 'left', 'right', 'bottom', 'opacity', 'rotation'],
  page: ['PageName'],
  window: ['Window.width', 'Window.height', 'Window.scrollX', 'Window.scrollY'],
  cursor: ['Cursor.x', 'Cursor.y', 'DragX', 'DragY', 'TotalDragX', 'TotalDragY', 'DragTime'],
  repeater: ['Item', 'TargetItem', 'Item.index', 'Item.isFirst', 'Item.isLast', 'Item.isEven', 'Item.isOdd', 'Item.isMarked', 'Item.isVisible', 'Repeater', 'Repeater.visibleItemCount', 'Repeater.itemCount', 'Repeater.dataCount', 'Repeater.pageCount', 'Repeater.pageIndex'],
  number: Object.keys(NUMBER_METHODS),
  string: ['length', ...Object.keys(STRING_METHODS)],
  math: [...Object.keys(MATH).map((m) => `Math.${m}`), 'Math.PI', 'Math.E'],
  date: ['Now', 'GenDate', ...Object.keys(DATE_METHODS), ...Object.keys(DATE_STATIC).map((m) => `Date.${m}`)],
  boolean: ['==', '!=', '<', '<=', '>', '>=', '&&', '||', '!'],
};
