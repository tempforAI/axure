/** Renders every open dialog from the UI store (stacked; the last one is on top). */
import { Fragment } from 'react';
import type { Condition, Id } from '@prototyle/core';
import { closeDialog, currentDiagram, useDocStore, useUi, type DialogState } from '../store';
import { ConditionDialog } from '../interactions/ConditionDialog';
import { ExpressionDialog } from '../interactions/ExpressionDialog';
import { AdaptiveViewsDialog, NoteFieldsDialog, SettingsDialog, StylesDialog, VariablesDialog } from './ProjectDialogs';
import { AboutDialog, ConfirmDialog, CsvDialog, LibraryItemDialog, MasterUsageDialog, PromptDialog, ShortcutsDialog } from './Simple';
import { ConflictDialog } from './ConflictDialog';
import { ExportDialog, type ExportFormat } from './ExportDialog';
import { FindDialog } from './FindDialog';
import { OpenDialog } from './OpenDialog';
import { ShareDialog } from './ShareDialog';
import { VersionsDialog } from './VersionsDialog';

/* eslint-disable @typescript-eslint/no-explicit-any */
function renderDialog(d: DialogState, onClose: () => void) {
  const p = (d.props ?? {}) as Record<string, any>;
  const project = useDocStore.getState().project;
  switch (d.kind) {
    case 'open':
      return <OpenDialog tab={p.tab} onClose={onClose} />;
    case 'adaptiveViews':
      return project && <AdaptiveViewsDialog onClose={onClose} />;
    case 'variables':
      return project && <VariablesDialog onClose={onClose} />;
    case 'styles':
      return project && <StylesDialog onClose={onClose} />;
    case 'noteFields':
      return project && <NoteFieldsDialog onClose={onClose} />;
    case 'settings':
      return project && <SettingsDialog onClose={onClose} />;
    case 'shortcuts':
      return <ShortcutsDialog onClose={onClose} />;
    case 'about':
      return <AboutDialog onClose={onClose} />;
    case 'export':
      return project && <ExportDialog format={p.format as ExportFormat | undefined} onClose={onClose} />;
    case 'find':
      return project && <FindDialog onClose={onClose} />;
    case 'versions':
      return project && <VersionsDialog onClose={onClose} />;
    case 'share':
      return project && <ShareDialog onClose={onClose} />;
    case 'conflict':
      return <ConflictDialog onClose={onClose} />;
    case 'condition': {
      const diagram = currentDiagram();
      if (!project || !diagram) return null;
      return <ConditionDialog project={project} diagram={diagram} condition={p.condition as Condition | undefined} thisId={p.thisId as Id | null} onSave={(c) => p.onSave?.(c)} onClose={onClose} />;
    }
    case 'expression':
      if (!project) return null;
      return <ExpressionDialog project={project} diagram={currentDiagram()} value={String(p.value ?? '')} onSave={(v) => p.onSave?.(v)} onClose={onClose} />;
    case 'masterUsage':
      return project && <MasterUsageDialog masterId={p.masterId as Id} onClose={onClose} />;
    case 'libraryItem':
      return project && <LibraryItemDialog onClose={onClose} />;
    case 'csv':
      return project && <CsvDialog widgetId={p.widgetId as Id} onClose={onClose} />;
    case 'confirm':
      return <ConfirmDialog message={String(p.message ?? '')} title={p.title} ok={p.ok} cancel={p.cancel} danger={p.danger} extra={p.extra} resolve={p.resolve} onClose={onClose} />;
    case 'prompt':
      return <PromptDialog title={String(p.title ?? '')} value={p.value} label={p.label} ok={p.ok} resolve={p.resolve} onClose={onClose} />;
    default:
      return null;
  }
}

export function DialogHost() {
  const dialogs = useUi((s) => s.dialogs);
  useDocStore((s) => s.project);
  return (
    <>
      {dialogs.map((d, i) => (
        <Fragment key={`${d.kind}-${i}`}>{renderDialog(d, () => closeDialogAt(i, d))}</Fragment>
      ))}
    </>
  );
}

function closeDialogAt(index: number, d: DialogState): void {
  const list = useUi.getState().dialogs;
  if (list[index] === d) useUi.setState({ dialogs: list.filter((_, i) => i !== index) });
  else closeDialog(d.kind);
}
