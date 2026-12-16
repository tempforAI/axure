/** Notes tab: widget notes (single selection) or page/master notes, with customizable fields. */
import { Settings2 } from 'lucide-react';
import { getDiagram, type NoteField } from '@prototyle/core';
import { CommitInput, IconButton, NumberInput, Select } from '../components';
import { t, useT } from '../i18n';
import { apply, openDialog, useDocStore, useSelection, useViewport, widgetLabel } from '../store';
import { patchSelection } from '../commands';

function FieldInput({ field, value, onChange, disabled }: { field: NoteField; value: string; onChange(v: string): void; disabled?: boolean }) {
  switch (field.type) {
    case 'select':
      return <Select value={value} placeholder={t('Select…')} disabled={disabled} options={[{ value: '', label: '—' }, ...(field.options ?? []).map((o) => ({ value: o, label: o }))]} onChange={onChange} aria-label={field.name} />;
    case 'number':
      return <NumberInput value={value === '' ? null : Number(value)} placeholder="" disabled={disabled} precision={2} onChange={(v, final) => final && onChange(String(v))} />;
    case 'date':
      return <input type="date" className="pe-input" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label={field.name} onKeyDown={(e) => e.stopPropagation()} />;
    default:
      return <CommitInput multiline rows={4} value={value} disabled={disabled} onCommit={onChange} aria-label={field.name} placeholder={t('Add a note…')} />;
  }
}

export function NotesPanel() {
  useT();
  const project = useDocStore((s) => s.project);
  const readOnly = useDocStore((s) => s.readOnly);
  const dref = useViewport((s) => s.diagram);
  const ids = useSelection((s) => s.ids);
  if (!project || !dref) return null;
  const d = getDiagram(project, dref);
  if (!d) return null;
  const widget = ids.length === 1 ? d.widgets[ids[0]!] : undefined;
  const fields = project.noteFields.length ? project.noteFields : [{ id: 'default', name: t('Description'), type: 'text' as const }];
  const notes = widget ? widget.notes : d.notes;
  const owner = widget ? widgetLabel(widget) : dref.kind === 'page' ? t('Page: {name}', { name: d.name }) : t('Master: {name}', { name: d.name });
  return (
    <div className="pe-notes">
      <div className="pe-int-head">
        <span className="pe-int-owner">{ids.length > 1 ? t('Select a single widget to edit its notes.') : owner}</span>
        <IconButton icon={Settings2} size={14} title={t('Customize fields')} onClick={() => openDialog('noteFields')} />
      </div>
      {ids.length <= 1 &&
        fields.map((f) => (
          <div key={f.id} className="pe-note-field">
            <div className="pe-label">{f.name}</div>
            <FieldInput
              field={f}
              disabled={readOnly}
              value={notes[f.id] ?? ''}
              onChange={(v) => {
                if (widget) patchSelection(t('Edit Note'), { notes: { [f.id]: v } }, `note-${f.id}`);
                else
                  apply(
                    t('Edit Note'),
                    (p) => {
                      const dd = getDiagram(p as never, dref);
                      if (dd) dd.notes[f.id] = v;
                    },
                    { mergeKey: `pnote-${f.id}` },
                  );
              }}
            />
          </div>
        ))}
    </div>
  );
}
