/** Repeater dataset grid (columns, rows, cells), CSV import and layout options. */
import { ArrowDown, ArrowUp, FileUp, Plus, Trash2 } from 'lucide-react';
import { newId, type RepeaterDataset, type RepeaterLayout, type Widget } from '@prototyle/core';
import { Checkbox, CommitInput, IconButton, NumberInput, Segmented } from '../../components';
import { t, useT } from '../../i18n';
import { applyToDiagram, toast } from '../../store';
import { pickFile } from '../../canvas/Canvas';
import { Row, Section } from './common';
import { parseCsv } from './treeText';

function setDataset(id: string, label: string, fn: (ds: RepeaterDataset) => void, mergeKey?: string) {
  applyToDiagram(
    label,
    (d) => {
      const w = d.widgets[id];
      if (!w) return;
      if (!w.props.dataset) w.props.dataset = { columns: [], rows: [] };
      fn(w.props.dataset as RepeaterDataset);
    },
    { mergeKey },
  );
}

export function datasetFromCsv(text: string): RepeaterDataset {
  const rows = parseCsv(text);
  if (!rows.length) return { columns: [], rows: [] };
  const used = new Set<string>();
  const names = rows[0]!.map((h, i) => {
    let n = h.trim().replace(/[^\p{L}\p{N}_]/gu, '') || `Column${i}`;
    if (/^\d/.test(n)) n = `C${n}`;
    let u = n;
    for (let k = 2; used.has(u); k++) u = `${n}${k}`;
    used.add(u);
    return u;
  });
  return {
    columns: names.map((name) => ({ id: newId(), name })),
    rows: rows.slice(1).map((r) => Object.fromEntries(names.map((n, i) => [n, r[i] ?? '']))),
  };
}

export async function importCsvInto(widgetId: string): Promise<void> {
  const f = await pickFile('.csv,text/csv,.tsv,text/tab-separated-values,text/plain');
  if (!f) return;
  const ds = datasetFromCsv(await f.text());
  if (!ds.columns.length) {
    toast(t('The file has no data.'), 'error');
    return;
  }
  setDataset(widgetId, t('Import CSV'), (d) => {
    d.columns = ds.columns;
    d.rows = ds.rows;
  });
  toast(t('Imported {n} rows', { n: ds.rows.length }), 'success');
}

export function RepeaterDataSection({ widget }: { widget: Widget }) {
  useT();
  const ds = widget.props.dataset ?? { columns: [], rows: [] };
  const id = widget.id;
  return (
    <Section title={t('Repeater Data')} id="repeater-data">
      <div className="pe-ds-tools">
        <IconButton icon={Plus} size={13} label={t('Row')} title={t('Add row')} onClick={() => setDataset(id, t('Add Row'), (d) => void d.rows.push(Object.fromEntries(d.columns.map((c) => [c.name, '']))))} />
        <IconButton
          icon={Plus}
          size={13}
          label={t('Column')}
          title={t('Add column')}
          onClick={() =>
            setDataset(id, t('Add Column'), (d) => {
              const names = new Set(d.columns.map((c) => c.name));
              let n = `Column${d.columns.length}`;
              for (let i = d.columns.length + 1; names.has(n); i++) n = `Column${i}`;
              d.columns.push({ id: newId(), name: n });
              for (const r of d.rows) r[n] = '';
            })
          }
        />
        <IconButton icon={FileUp} size={13} label={t('Import CSV')} title={t('Import CSV')} onClick={() => void importCsvInto(id)} />
      </div>
      <div className="pe-ds-wrap">
        <table className="pe-ds">
          <thead>
            <tr>
              <th className="pe-ds-idx">#</th>
              {ds.columns.map((c, ci) => (
                <th key={c.id}>
                  <div className="pe-ds-col">
                    <CommitInput
                      value={c.name}
                      aria-label={t('Column name')}
                      onCommit={(v) => {
                        const name = v.trim().replace(/[^\p{L}\p{N}_]/gu, '');
                        if (!name || name === c.name || ds.columns.some((x) => x.name === name)) return;
                        setDataset(id, t('Rename Column'), (d) => {
                          d.columns[ci]!.name = name;
                          for (const r of d.rows) {
                            r[name] = r[c.name] ?? '';
                            delete r[c.name];
                          }
                        });
                      }}
                    />
                    <button type="button" className="pe-icon-btn" title={t('Delete column')} onClick={() => setDataset(id, t('Delete Column'), (d) => {
                      d.columns.splice(ci, 1);
                      for (const r of d.rows) delete r[c.name];
                    })}>
                      <Trash2 size={11} />
                    </button>
                  </div>
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {ds.rows.map((r, ri) => (
              <tr key={ri}>
                <td className="pe-ds-idx">{ri + 1}</td>
                {ds.columns.map((c) => (
                  <td key={c.id}>
                    <CommitInput value={r[c.name] ?? ''} aria-label={`${c.name} ${ri + 1}`} onCommit={(v) => setDataset(id, t('Edit Data'), (d) => void (d.rows[ri]![c.name] = v))} />
                  </td>
                ))}
                <td className="pe-ds-row-actions">
                  <button type="button" className="pe-icon-btn" title={t('Move up')} disabled={ri === 0} onClick={() => setDataset(id, t('Move Row'), (d) => void d.rows.splice(ri - 1, 0, d.rows.splice(ri, 1)[0]!))}>
                    <ArrowUp size={11} />
                  </button>
                  <button type="button" className="pe-icon-btn" title={t('Move down')} disabled={ri === ds.rows.length - 1} onClick={() => setDataset(id, t('Move Row'), (d) => void d.rows.splice(ri + 1, 0, d.rows.splice(ri, 1)[0]!))}>
                    <ArrowDown size={11} />
                  </button>
                  <button type="button" className="pe-icon-btn" title={t('Delete row')} onClick={() => setDataset(id, t('Delete Row'), (d) => void d.rows.splice(ri, 1))}>
                    <Trash2 size={11} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="pe-hint">{t('Use [[Item.Column]] in item text to show a column value.')}</p>
    </Section>
  );
}

export function RepeaterLayoutSection({ widget }: { widget: Widget }) {
  useT();
  const l: RepeaterLayout = widget.props.layout ?? { direction: 'vertical', wrap: 0, spacingX: 0, spacingY: 0, itemsPerPage: 0, fitToContent: true };
  const set = (patch: Partial<RepeaterLayout>, mk?: string) =>
    applyToDiagram(
      t('Repeater Layout'),
      (d) => {
        const w = d.widgets[widget.id];
        if (w) w.props.layout = { ...l, ...patch };
      },
      { mergeKey: mk },
    );
  return (
    <Section title={t('Repeater Layout')} id="repeater-layout">
      <Row>
        <Segmented value={l.direction} options={[{ value: 'vertical', label: t('Vertical') }, { value: 'horizontal', label: t('Horizontal') }]} onChange={(direction) => set({ direction })} />
      </Row>
      <Row>
        <Checkbox checked={l.wrap > 0} label={t('Wrap (grid)')} onChange={(v) => set({ wrap: v ? 3 : 0 })} />
        {l.wrap > 0 && <NumberInput label={t('Items per row')} value={l.wrap} min={1} onChange={(wrap) => set({ wrap }, 'wrap')} />}
      </Row>
      <Row>
        <NumberInput label={t('Spacing X')} value={l.spacingX} onChange={(spacingX) => set({ spacingX }, 'sx')} />
        <NumberInput label={t('Spacing Y')} value={l.spacingY} onChange={(spacingY) => set({ spacingY }, 'sy')} />
      </Row>
      <Row>
        <Checkbox checked={l.itemsPerPage > 0} label={t('Multiple pages')} onChange={(v) => set({ itemsPerPage: v ? 10 : 0 })} />
        {l.itemsPerPage > 0 && <NumberInput label={t('Items per page')} value={l.itemsPerPage} min={1} onChange={(itemsPerPage) => set({ itemsPerPage }, 'ipp')} />}
      </Row>
      <Row>
        <Checkbox checked={!!l.backgroundAlternate} label={t('Alternating background')} onChange={(v) => set({ backgroundAlternate: v ? '#f5f6f7' : undefined })} />
      </Row>
      <Row>
        <Checkbox checked={l.fitToContent} label={t('Fit to content')} onChange={(fitToContent) => set({ fitToContent })} />
      </Row>
    </Section>
  );
}
