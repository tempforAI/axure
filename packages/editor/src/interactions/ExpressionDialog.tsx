/** "fx" editor: text with [[expressions]], insert variables / widgets / functions, live validation. */
import { useMemo, useRef, useState } from 'react';
import { EXPRESSION_REFERENCE, splitTemplate, validateExpression, type Project } from '@prototyle/core';
import { Button, Dialog, Select } from '../components';
import { t, useT } from '../i18n';
import { namedWidgets, widgetLabel } from '../store';
import type { Diagram } from '@prototyle/core';

const REF_LABELS: Record<keyof typeof EXPRESSION_REFERENCE, string> = {
  widget: 'Widget',
  page: 'Page',
  window: 'Window',
  cursor: 'Cursor',
  repeater: 'Repeater / Data Set',
  number: 'Number',
  string: 'String',
  math: 'Math',
  date: 'Date',
  boolean: 'Boolean',
};

export function templateErrors(text: string): string[] {
  const out: string[] = [];
  let open = 0;
  for (let i = 0; i < text.length - 1; i++) {
    if (text[i] === '[' && text[i + 1] === '[') open++, i++;
    else if (text[i] === ']' && text[i + 1] === ']') open--, i++;
  }
  if (open !== 0) out.push(t('Unbalanced [[ ]] brackets'));
  for (const part of splitTemplate(text)) {
    if (part.kind !== 'expr') continue;
    const err = validateExpression(part.value);
    if (err) out.push(`[[${part.value}]]: ${err}`);
  }
  return out;
}

export function ExpressionDialog({ project, diagram, value, onSave, onClose }: { project: Project; diagram?: Diagram; value: string; onSave(v: string): void; onClose(): void }) {
  useT();
  const [text, setText] = useState(value ?? '');
  const ref = useRef<HTMLTextAreaElement>(null);
  const errors = useMemo(() => templateErrors(text), [text]);
  const insert = (snippet: string, wrap = true) => {
    const el = ref.current;
    const ins = wrap ? `[[${snippet}]]` : snippet;
    if (!el) return setText(text + ins);
    const s = el.selectionStart ?? text.length;
    const e = el.selectionEnd ?? text.length;
    // inside an existing [[...]] don't wrap again
    const before = text.slice(0, s);
    const inside = before.lastIndexOf('[[') > before.lastIndexOf(']]');
    const piece = inside ? snippet : ins;
    const next = text.slice(0, s) + piece + text.slice(e);
    setText(next);
    requestAnimationFrame(() => {
      el.focus();
      el.selectionStart = el.selectionEnd = s + piece.length;
    });
  };
  const widgets = diagram ? namedWidgets(diagram).filter((w) => w.name) : [];
  return (
    <Dialog
      title={t('Edit Text')}
      onClose={onClose}
      width={640}
      footer={
        <>
          <span className="pe-spacer" />
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button
            variant="primary"
            onClick={() => {
              onSave(text);
              onClose();
            }}
          >
            {t('OK')}
          </Button>
        </>
      }
    >
      <div className="pe-expr">
        <p className="pe-muted">{t('Enter text. Wrap expressions in [[ ]], e.g. [[OnLoadVariable]] or [[This.width + 10]].')}</p>
        <div className="pe-row pe-gap pe-wrap">
          <Select value="" placeholder={t('Insert variable')} options={[{ value: 'LVAR1', label: t('Local variable') }, ...project.variables.map((v) => ({ value: v.name, label: v.name }))]} onChange={(v) => insert(v)} aria-label={t('Insert variable')} />
          {widgets.length > 0 && <Select value="" placeholder={t('Insert widget')} options={widgets.filter((w) => w.name).map((w) => ({ value: w.name!, label: widgetLabel(w) }))} onChange={(v) => insert(`${v}.text`)} aria-label={t('Insert widget')} />}
          <Select
            value=""
            placeholder={t('Insert function')}
            options={(Object.keys(EXPRESSION_REFERENCE) as Array<keyof typeof EXPRESSION_REFERENCE>).map((g) => ({ group: t(REF_LABELS[g]), options: EXPRESSION_REFERENCE[g].map((f) => ({ value: `${g}:${f}`, label: f })) }))}
            onChange={(v) => {
              const [g, f] = [v.slice(0, v.indexOf(':')), v.slice(v.indexOf(':') + 1)];
              if (g === 'boolean') insert(` ${f} `, false);
              else if (g === 'number' || g === 'string' || (g === 'date' && !f.includes('.') && f !== 'Now' && f !== 'GenDate')) insert(f === 'length' ? '.length' : `.${f}()`, false);
              else if (g === 'math' && !f.endsWith('PI') && !f.endsWith('.E')) insert(`${f}()`);
              else insert(f);
            }}
            aria-label={t('Insert function')}
          />
        </div>
        <textarea ref={ref} className="pe-input pe-expr-text" value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.stopPropagation()} rows={8} autoFocus />
        <div className={errors.length ? 'pe-expr-status pe-error' : 'pe-expr-status pe-ok'}>{errors.length ? errors.map((e, i) => <div key={i}>{e}</div>) : t('Expression is valid')}</div>
      </div>
    </Dialog>
  );
}
