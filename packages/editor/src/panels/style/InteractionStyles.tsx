/** Interaction styles: overrides applied on mouse over / down, selected, disabled, focused, error, hint. */
import { useState } from 'react';
import type { InteractionStyleKind, StyleOverride, Widget } from '@prototyle/core';
import { Checkbox, ColorPicker, NumberInput, Select } from '../../components';
import { t, useT } from '../../i18n';
import { patchSelection } from '../../commands';
import { Row, Section } from './common';

export const INTERACTION_STYLE_LABELS: Record<InteractionStyleKind, string> = {
  mouseOver: 'Mouse Over',
  mouseDown: 'Mouse Down',
  selected: 'Selected',
  disabled: 'Disabled',
  focused: 'Focused',
  error: 'Error',
  hint: 'Hint',
};

export function InteractionStylesSection({ widget }: { widget: Widget }) {
  useT();
  const all = widget.props.interactionStyles ?? {};
  const [kind, setKind] = useState<InteractionStyleKind>('mouseOver');
  const cur: StyleOverride | undefined = all[kind];
  const write = (next: StyleOverride | undefined, mk?: string) => {
    const map = { ...all };
    if (next) map[kind] = next;
    else delete map[kind];
    patchSelection(t('Interaction Style'), { props: { interactionStyles: map } }, mk);
  };
  const set = (patch: StyleOverride, mk?: string) => {
    const base = cur ?? {};
    write(merge(base, patch), mk);
  };
  const used = (Object.keys(INTERACTION_STYLE_LABELS) as InteractionStyleKind[]).filter((k) => all[k]);
  return (
    <Section title={t('Interaction Styles')} id="istyles" defaultOpen={false} right={used.length ? <span className="pe-badge">{used.length}</span> : undefined}>
      <Row>
        <Select value={kind} options={(Object.keys(INTERACTION_STYLE_LABELS) as InteractionStyleKind[]).map((k) => ({ value: k, label: `${t(INTERACTION_STYLE_LABELS[k])}${all[k] ? ' •' : ''}` }))} onChange={(k) => setKind(k as InteractionStyleKind)} aria-label={t('Interaction style')} />
        <Checkbox checked={!!cur} label={t('Enabled')} onChange={(on) => write(on ? { fill: { type: 'solid', color: '#e8f0ff' } } : undefined)} />
      </Row>
      {cur && (
        <div className="pe-istyle">
          <Row>
            <span className="pe-muted pe-w60">{t('Fill')}</span>
            <Checkbox checked={!!cur.fill?.color} onChange={(on) => set({ fill: on ? { type: 'solid', color: '#e8f0ff' } : (undefined as never) })} />
            {cur.fill?.color && <ColorPicker value={cur.fill.color} onChange={(c) => set({ fill: { type: 'solid', color: c } }, 'isfill')} />}
          </Row>
          <Row>
            <span className="pe-muted pe-w60">{t('Text')}</span>
            <Checkbox checked={!!cur.text?.color} onChange={(on) => set({ text: on ? { color: '#3370ff' } : { color: undefined } })} />
            {cur.text?.color && <ColorPicker value={cur.text.color} onChange={(c) => set({ text: { color: c } }, 'istext')} />}
            <Select value={String(cur.text?.fontWeight ?? '')} placeholder={t('Weight')} options={[{ value: '400', label: t('Regular') }, { value: '600', label: t('Semibold') }, { value: '700', label: t('Bold') }]} onChange={(v) => set({ text: { fontWeight: Number(v) } })} aria-label={t('Font weight')} />
            <Checkbox checked={!!cur.text?.underline} label="U" onChange={(underline) => set({ text: { underline } })} />
          </Row>
          <Row>
            <span className="pe-muted pe-w60">{t('Border')}</span>
            <Checkbox checked={!!cur.border} onChange={(on) => set({ border: on ? { width: 1, color: '#3370ff', style: 'solid' } : (undefined as never) })} />
            {cur.border && (
              <>
                <NumberInput value={cur.border.width ?? 1} min={0} width={44} onChange={(width) => set({ border: { width } }, 'isbw')} />
                <ColorPicker value={cur.border.color ?? '#3370ff'} onChange={(color) => set({ border: { color } }, 'isbc')} />
              </>
            )}
          </Row>
          <Row>
            <NumberInput label={t('Opacity')} value={cur.opacity !== undefined ? Math.round(cur.opacity * 100) : 100} min={0} max={100} suffix="%" onChange={(v) => set({ opacity: v / 100 }, 'isop')} />
          </Row>
        </div>
      )}
    </Section>
  );
}

function merge(base: StyleOverride, patch: StyleOverride): StyleOverride {
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete out[k];
    else if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object') {
      const m = merge(out[k] as StyleOverride, v as StyleOverride) as Record<string, unknown>;
      if (Object.keys(m).length) out[k] = m;
      else delete out[k];
    } else out[k] = v;
  }
  return out as StyleOverride;
}
