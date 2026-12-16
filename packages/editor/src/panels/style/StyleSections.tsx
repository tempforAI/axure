/** Text, fill, border, corners, shadow, opacity and padding sections. */
import clsx from 'clsx';
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, Bold, ImagePlus, Italic, List, Strikethrough, Trash2, Underline } from 'lucide-react';
import { useState } from 'react';
import type { Fill, Project, Shadow, Style, StyleOverride } from '@prototyle/core';
import { Checkbox, ColorPicker, IconButton, NumberInput, Select } from '../../components';
import { t, useT } from '../../i18n';
import { apply, readFileAsDataUrl } from '../../store';
import { newId } from '@prototyle/core';
import { pickFile } from '../../canvas/Canvas';
import { FONT_FAMILIES, FONT_WEIGHTS, Row, Section } from './common';

export type StyleSetter = (label: string, patch: StyleOverride, mergeKey?: string) => void;

export function TextSection({ style, set }: { style: Style; set: StyleSetter }) {
  useT();
  const tx = style.text;
  const fam = FONT_FAMILIES.some((f) => f.value === tx.fontFamily) ? tx.fontFamily : '';
  return (
    <Section title={t('Typography')} id="text">
      <Row>
        <Select
          className="pe-grow"
          value={fam}
          placeholder={tx.fontFamily.split(',')[0]!.replace(/"/g, '')}
          options={FONT_FAMILIES}
          onChange={(v) => set(t('Font'), { text: { fontFamily: v } })}
          aria-label={t('Font family')}
        />
      </Row>
      <Row>
        <Select value={String(tx.fontWeight)} options={FONT_WEIGHTS.map((w) => ({ value: w.value, label: t(w.label) }))} onChange={(v) => set(t('Font Weight'), { text: { fontWeight: Number(v) } })} aria-label={t('Font weight')} />
        <NumberInput value={tx.fontSize} min={1} max={999} onChange={(v) => set(t('Font Size'), { text: { fontSize: v } }, 'fontSize')} title={t('Font size')} width={56} />
        <ColorPicker value={tx.color} onChange={(v) => set(t('Text Color'), { text: { color: v } }, 'textColor')} title={t('Text color')} />
      </Row>
      <Row>
        <IconButton icon={Bold} size={14} title={t('Bold')} active={tx.fontWeight >= 600} onClick={() => set(t('Bold'), { text: { fontWeight: tx.fontWeight >= 600 ? 400 : 700 } })} />
        <IconButton icon={Italic} size={14} title={t('Italic')} active={tx.italic} onClick={() => set(t('Italic'), { text: { italic: !tx.italic } })} />
        <IconButton icon={Underline} size={14} title={t('Underline')} active={tx.underline} onClick={() => set(t('Underline'), { text: { underline: !tx.underline } })} />
        <IconButton icon={Strikethrough} size={14} title={t('Strikethrough')} active={tx.strikethrough} onClick={() => set(t('Strikethrough'), { text: { strikethrough: !tx.strikethrough } })} />
        <IconButton icon={List} size={14} title={t('Bullets')} active={!!tx.bulleted} onClick={() => set(t('Bullets'), { text: { bulleted: !tx.bulleted } })} />
      </Row>
      <Row>
        {(
          [
            ['left', AlignLeft, 'Align left'],
            ['center', AlignCenter, 'Align center'],
            ['right', AlignRight, 'Align right'],
            ['justify', AlignJustify, 'Justify'],
          ] as const
        ).map(([v, Icon, label]) => (
          <IconButton key={v} icon={Icon} size={14} title={t(label)} active={tx.align === v} onClick={() => set(t('Text Alignment'), { text: { align: v } })} />
        ))}
        <span className="pe-divider-v" />
        {(
          [
            ['top', AlignVerticalJustifyStart, 'Align top'],
            ['middle', AlignVerticalJustifyCenter, 'Align middle'],
            ['bottom', AlignVerticalJustifyEnd, 'Align bottom'],
          ] as const
        ).map(([v, Icon, label]) => (
          <IconButton key={v} icon={Icon} size={14} title={t(label)} active={tx.verticalAlign === v} onClick={() => set(t('Vertical Alignment'), { text: { verticalAlign: v } })} />
        ))}
      </Row>
      <Row>
        <NumberInput label={t('Line')} value={tx.lineHeight ?? null} placeholder={t('Auto')} min={0} onChange={(v) => set(t('Line Height'), { text: { lineHeight: v || undefined } }, 'lineHeight')} title={t('Line height')} />
        <NumberInput label={t('Spacing')} value={tx.letterSpacing ?? 0} precision={1} step={0.5} onChange={(v) => set(t('Letter Spacing'), { text: { letterSpacing: v } }, 'letterSpacing')} title={t('Letter spacing')} />
      </Row>
      <ShadowRow label={t('Text shadow')} value={tx.textShadow} onChange={(s) => set(t('Text Shadow'), { text: { textShadow: s } as never }, 'textShadow')} noSpread />
    </Section>
  );
}

export function FillEditor({ fill, onChange, project, allowImage = true }: { fill: Fill; onChange(f: Fill, mergeKey?: string): void; project: Project; allowImage?: boolean }) {
  useT();
  const stops = fill.stops?.length ? fill.stops : [{ offset: 0, color: fill.color ?? '#ffffff' }, { offset: 1, color: '#000000' }];
  return (
    <div className="pe-fill">
      <Row>
        <Select
          value={fill.type}
          options={[
            { value: 'solid', label: t('Solid') },
            { value: 'linear', label: t('Linear gradient') },
            { value: 'radial', label: t('Radial gradient') },
            { value: 'none', label: t('None') },
          ]}
          onChange={(type) => onChange({ ...fill, type, stops: type === 'linear' || type === 'radial' ? stops : fill.stops, color: fill.color ?? '#ffffff' })}
          aria-label={t('Fill type')}
        />
        {fill.type === 'solid' && <ColorPicker value={fill.color ?? '#ffffff'} onChange={(c) => onChange({ ...fill, color: c }, 'fillColor')} title={t('Fill color')} showHex />}
        {fill.type === 'linear' && <NumberInput value={fill.angle ?? 180} suffix="°" min={0} max={360} onChange={(a) => onChange({ ...fill, angle: a }, 'fillAngle')} title={t('Angle')} width={64} />}
      </Row>
      {(fill.type === 'linear' || fill.type === 'radial') && (
        <div className="pe-stops">
          <div className="pe-gradient-preview" style={{ background: `linear-gradient(90deg, ${stops.map((s) => `${s.color} ${Math.round(s.offset * 100)}%`).join(', ')})` }} />
          {stops.map((s, i) => (
            <Row key={i}>
              <ColorPicker value={s.color} onChange={(c) => onChange({ ...fill, stops: stops.map((x, j) => (j === i ? { ...x, color: c } : x)) }, `stop${i}`)} />
              <NumberInput value={Math.round(s.offset * 100)} suffix="%" min={0} max={100} onChange={(v) => onChange({ ...fill, stops: stops.map((x, j) => (j === i ? { ...x, offset: v / 100 } : x)).sort((a, b) => a.offset - b.offset) }, `stopo${i}`)} width={64} />
              {stops.length > 2 && <IconButton icon={Trash2} size={13} title={t('Remove stop')} onClick={() => onChange({ ...fill, stops: stops.filter((_, j) => j !== i) })} />}
            </Row>
          ))}
          <button type="button" className="pe-link" onClick={() => onChange({ ...fill, stops: [...stops, { offset: 0.5, color: '#888888' }].sort((a, b) => a.offset - b.offset) })}>
            + {t('Add stop')}
          </button>
        </div>
      )}
      {allowImage && (
        <Row>
          {fill.image ? (
            <>
              <span className="pe-fill-image" style={{ backgroundImage: `url(${imageUrl(project, fill.image)})` }} />
              <Select
                value={fill.imageFit ?? 'fill'}
                options={[
                  { value: 'fill', label: t('Fill') },
                  { value: 'fit', label: t('Fit') },
                  { value: 'stretch', label: t('Stretch') },
                  { value: 'tile', label: t('Tile') },
                  { value: 'none', label: t('Original size') },
                ]}
                onChange={(imageFit) => onChange({ ...fill, imageFit })}
                aria-label={t('Image fit')}
              />
              <IconButton icon={Trash2} size={13} title={t('Remove image')} onClick={() => onChange({ ...fill, image: undefined })} />
            </>
          ) : (
            <button
              type="button"
              className="pe-link"
              onClick={async () => {
                const f = await pickFile('image/*');
                if (!f) return;
                const url = await readFileAsDataUrl(f);
                const id = newId();
                apply(t('Add Image'), (p) => {
                  p.assets[id] = { id, name: f.name, mime: f.type, dataUrl: url, size: f.size };
                });
                onChange({ ...fill, image: `asset:${id}`, imageFit: 'fill' });
              }}
            >
              <ImagePlus size={13} /> {t('Background image…')}
            </button>
          )}
        </Row>
      )}
    </div>
  );
}

function imageUrl(project: Project, src: string): string {
  if (src.startsWith('asset:')) return project.assets[src.slice(6)]?.dataUrl ?? '';
  return src;
}

export function FillSection({ style, set, project }: { style: Style; set: StyleSetter; project: Project }) {
  useT();
  return (
    <Section title={t('Fill')} id="fill">
      <FillEditor fill={style.fill} project={project} onChange={(f, mk) => set(t('Fill'), { fill: f }, mk)} />
    </Section>
  );
}

export function BorderSection({ style, set }: { style: Style; set: StyleSetter }) {
  useT();
  const b = style.border;
  const sides = b.sides ?? { top: true, right: true, bottom: true, left: true };
  const [perCorner, setPerCorner] = useState(!!style.corners);
  const corners = style.corners ?? [style.cornerRadius, style.cornerRadius, style.cornerRadius, style.cornerRadius];
  return (
    <Section title={t('Border')} id="border">
      <Row>
        <NumberInput value={b.width} min={0} max={100} onChange={(v) => set(t('Border Width'), { border: { width: v } }, 'borderWidth')} title={t('Border width')} width={56} suffix="px" />
        <ColorPicker value={b.color} onChange={(c) => set(t('Border Color'), { border: { color: c } }, 'borderColor')} title={t('Border color')} />
        <Select
          value={b.style}
          options={[
            { value: 'solid', label: t('Solid') },
            { value: 'dashed', label: t('Dashed') },
            { value: 'dotted', label: t('Dotted') },
            { value: 'none', label: t('None') },
          ]}
          onChange={(v) => set(t('Border Style'), { border: { style: v } })}
          aria-label={t('Border style')}
        />
      </Row>
      <Row className="pe-sides">
        <span className="pe-muted">{t('Sides')}</span>
        {(['top', 'right', 'bottom', 'left'] as const).map((s) => (
          <button key={s} type="button" className={clsx('pe-side-btn', `pe-side-${s}`, sides[s] && 'pe-active')} title={t(s === 'top' ? 'Top' : s === 'right' ? 'Right' : s === 'bottom' ? 'Bottom' : 'Left')} onClick={() => set(t('Border Sides'), { border: { sides: { ...sides, [s]: !sides[s] } } })} />
        ))}
      </Row>
      <Row>
        <NumberInput label={t('Radius')} value={perCorner ? null : style.cornerRadius} placeholder="—" min={0} onChange={(v) => set(t('Corner Radius'), { cornerRadius: v, corners: undefined }, 'radius')} title={t('Corner radius')} />
        <Checkbox
          checked={perCorner}
          label={t('Per corner')}
          onChange={(v) => {
            setPerCorner(v);
            set(t('Corner Radius'), v ? { corners: corners } : { corners: undefined as never });
          }}
        />
      </Row>
      {perCorner && (
        <Row className="pe-corners">
          {corners.map((c, i) => (
            <NumberInput key={i} value={c} min={0} width={48} title={t(['Top left', 'Top right', 'Bottom right', 'Bottom left'][i]!)} onChange={(v) => set(t('Corner Radius'), { corners: corners.map((x, j) => (j === i ? v : x)) as [number, number, number, number] }, `corner${i}`)} />
          ))}
        </Row>
      )}
    </Section>
  );
}

function ShadowRow({ label, value, onChange, noSpread }: { label: string; value: Shadow | undefined; onChange(s: Shadow | undefined): void; noSpread?: boolean }) {
  const s = value ?? { x: 0, y: 2, blur: 6, spread: 0, color: 'rgba(0,0,0,0.25)' };
  return (
    <div className="pe-shadow">
      <Checkbox checked={!!value} label={label} onChange={(on) => onChange(on ? s : undefined)} />
      {value && (
        <Row>
          <NumberInput label="X" value={s.x} onChange={(v) => onChange({ ...s, x: v })} width={44} />
          <NumberInput label="Y" value={s.y} onChange={(v) => onChange({ ...s, y: v })} width={44} />
          <NumberInput label={t('Blur')} value={s.blur} min={0} onChange={(v) => onChange({ ...s, blur: v })} width={44} />
          {!noSpread && <NumberInput label={t('Spread')} value={s.spread} onChange={(v) => onChange({ ...s, spread: v })} width={44} />}
          <ColorPicker value={s.color} onChange={(c) => onChange({ ...s, color: c })} />
        </Row>
      )}
    </div>
  );
}

export function EffectsSection({ style, set }: { style: Style; set: StyleSetter }) {
  useT();
  return (
    <Section title={t('Shadow & Opacity')} id="effects">
      <Row>
        <NumberInput label={t('Opacity')} value={Math.round(style.opacity * 100)} min={0} max={100} suffix="%" onChange={(v) => set(t('Opacity'), { opacity: v / 100 }, 'opacity')} title={t('Opacity')} />
      </Row>
      <ShadowRow label={t('Outer shadow')} value={style.shadow} onChange={(s) => set(t('Shadow'), { shadow: s } as StyleOverride, 'shadow')} />
      <ShadowRow label={t('Inner shadow')} value={style.innerShadow} onChange={(s) => set(t('Inner Shadow'), { innerShadow: s } as StyleOverride, 'innerShadow')} />
    </Section>
  );
}

export function PaddingSection({ style, set }: { style: Style; set: StyleSetter }) {
  useT();
  const p = style.padding;
  return (
    <Section title={t('Padding')} id="padding" defaultOpen={false}>
      <Row className="pe-padding">
        {(['left', 'top', 'right', 'bottom'] as const).map((k) => (
          <NumberInput key={k} label={t(k === 'left' ? 'L' : k === 'top' ? 'T' : k === 'right' ? 'R' : 'B')} title={t(k === 'left' ? 'Left' : k === 'top' ? 'Top' : k === 'right' ? 'Right' : 'Bottom')} value={p[k]} min={0} width={44} onChange={(v) => set(t('Padding'), { padding: { [k]: v } }, `pad-${k}`)} />
        ))}
      </Row>
    </Section>
  );
}
