/** Main toolbar: tools, undo/redo, zoom, arrange, geometry, collaborators, save status, preview, share, account. */
import clsx from 'clsx';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronDown,
  Circle,
  CloudOff,
  Group,
  Hand,
  Image,
  Loader2,
  MessageSquare,
  Minus,
  MousePointer2,
  Play,
  Redo2,
  Share2,
  Spline,
  Square,
  SquareDashedMousePointer,
  Type,
  Undo2,
  Ungroup,
  AlertTriangle,
  Check,
  Eye,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { getDiagram, type Widget } from '@prototyle/core';
import { Button, Dropdown, IconButton, NumberInput } from '../components';
import { getEnv } from '../context';
import { t, useT } from '../i18n';
import { openDialog, setTool, setZoom, useDocStore, useSelection, useUi, useViewport, viewRect, viewWidget, ZOOM_STEPS, type Tool } from '../store';
import { alignSelection, distributeSelection, groupSelection, openPreview, patchSelection, reorderSelection, runCommand, ungroupSelection, zoomToFit, zoomToSelection } from '../commands';
import { saveNow } from '../persistence';
import { PeerAvatars } from '../collab/Peers';
import { Avatar } from '../collab/CommentThread';
import { useCollab } from '../collab/store';
import { keyLabel } from './keys';
import { shortcutFor } from './shortcuts';

const TOOLS: Array<{ tool: Tool; icon: LucideIcon; label: string; id: string; edit?: boolean }> = [
  { tool: 'select', icon: MousePointer2, label: 'Select', id: 'tool.select' },
  { tool: 'connect', icon: Spline, label: 'Connector', id: 'tool.connect', edit: true },
  { tool: 'box', icon: Square, label: 'Rectangle', id: 'tool.box', edit: true },
  { tool: 'ellipse', icon: Circle, label: 'Ellipse', id: 'tool.ellipse', edit: true },
  { tool: 'label', icon: Type, label: 'Text', id: 'tool.label', edit: true },
  { tool: 'line', icon: Minus, label: 'Line', id: 'tool.line', edit: true },
  { tool: 'image', icon: Image, label: 'Image', id: 'tool.image', edit: true },
  { tool: 'hotspot', icon: SquareDashedMousePointer, label: 'Hotspot', id: 'tool.hotspot', edit: true },
  { tool: 'pan', icon: Hand, label: 'Hand', id: 'tool.pan' },
];

function tip(label: string, id: string): string {
  const k = shortcutFor(id);
  return k ? `${t(label)} (${keyLabel(k)})` : t(label);
}

export function SaveStatus() {
  useT();
  const status = useDocStore((s) => s.saveStatus);
  const dirty = useDocStore((s) => s.dirty);
  const map = {
    saved: { icon: Check, text: t('Saved'), cls: 'pe-ok' },
    saving: { icon: Loader2, text: t('Saving…'), cls: 'pe-busy' },
    unsaved: { icon: null, text: t('Unsaved changes'), cls: 'pe-warn' },
    offline: { icon: CloudOff, text: t('Offline'), cls: 'pe-warn' },
    error: { icon: AlertTriangle, text: t('Save failed'), cls: 'pe-err' },
    conflict: { icon: AlertTriangle, text: t('Conflict'), cls: 'pe-err' },
    readonly: { icon: Eye, text: t('Read only'), cls: 'pe-muted' },
  } as const;
  const m = map[status === 'saved' && dirty ? 'unsaved' : status];
  const Icon = m.icon;
  return (
    <button type="button" className={clsx('pe-save-status', m.cls)} data-testid="save-status" title={status === 'error' || status === 'unsaved' ? t('Click to save now') : m.text} onClick={() => (status === 'conflict' ? openDialog('conflict') : void saveNow({}))}>
      {Icon && <Icon size={13} className={status === 'saving' ? 'pe-spin' : undefined} />}
      <span>{m.text}</span>
    </button>
  );
}

function GeometryFields() {
  const project = useDocStore((s) => s.project);
  const dref = useViewport((s) => s.diagram);
  const viewId = useViewport((s) => s.viewId);
  const ids = useSelection((s) => s.ids);
  const readOnly = useDocStore((s) => s.readOnly);
  if (!project || !dref || !ids.length) return <div className="pe-geom pe-geom-empty" />;
  const d = getDiagram(project, dref);
  if (!d) return null;
  const ws = ids.map((id) => d.widgets[id]).filter((w): w is Widget => !!w);
  if (!ws.length) return null;
  const rs = ws.map((w) => viewRect(project, d, w.id, viewId));
  const one = <T,>(arr: T[], f: (x: T) => number) => (arr.every((x) => Math.round(f(x)) === Math.round(f(arr[0]!))) ? Math.round(f(arr[0]!)) : null);
  const set = (k: 'x' | 'y' | 'width' | 'height', v: number) =>
    patchSelection(
      t('Move / Resize'),
      (w) => {
        const i = ws.findIndex((x) => x.id === w.id);
        const r = rs[i]!;
        const rw = viewWidget(project, w, viewId);
        if (k === 'x') return { x: rw.x + (v - r.x) };
        if (k === 'y') return { y: rw.y + (v - r.y) };
        return { [k]: Math.max(1, v) };
      },
      `tb-${k}`,
    );
  return (
    <div className="pe-geom" aria-label={t('Position and size')}>
      <NumberInput label="X" value={one(rs, (r) => r.x)} onChange={(v) => set('x', v)} disabled={readOnly} width={54} />
      <NumberInput label="Y" value={one(rs, (r) => r.y)} onChange={(v) => set('y', v)} disabled={readOnly} width={54} />
      <NumberInput label="W" value={one(rs, (r) => r.width)} min={1} onChange={(v) => set('width', v)} disabled={readOnly} width={54} />
      <NumberInput label="H" value={one(rs, (r) => r.height)} min={1} onChange={(v) => set('height', v)} disabled={readOnly} width={54} />
      <NumberInput label="∠" title={t('Rotation')} value={one(ws, (w) => viewWidget(project, w, viewId).rotation)} suffix="°" onChange={(rotation) => patchSelection(t('Rotate'), { rotation }, 'tb-rot')} disabled={readOnly} width={50} />
    </div>
  );
}

export function Toolbar() {
  useT();
  const tool = useUi((s) => s.tool);
  const zoom = useViewport((s) => s.zoom);
  const canUndo = useDocStore((s) => s.canUndo);
  const canRedo = useDocStore((s) => s.canRedo);
  const readOnly = useDocStore((s) => s.readOnly);
  const hasDoc = useDocStore((s) => !!s.project);
  const n = useSelection((s) => s.ids.length);
  const commentsEnabled = useCollab((s) => s.enabled);
  const env = getEnv();
  const cloud = env.cloud;
  return (
    <div className="pe-toolbar" role="toolbar" data-testid="toolbar">
      <div className="pe-tb-group">
        {TOOLS.filter((x) => !x.edit || !readOnly).map((x) => (
          <IconButton key={x.tool} icon={x.icon} title={tip(x.label, x.id)} active={tool === x.tool} onClick={() => setTool(x.tool)} disabled={!hasDoc} />
        ))}
        {commentsEnabled && <IconButton icon={MessageSquare} title={tip('Comment', 'tool.comment')} active={tool === 'comment'} onClick={() => setTool('comment')} />}
      </div>
      <span className="pe-tb-sep" />
      <div className="pe-tb-group">
        <IconButton icon={Undo2} title={tip('Undo', 'edit.undo')} disabled={!canUndo || readOnly} onClick={() => runCommand('edit.undo')} />
        <IconButton icon={Redo2} title={tip('Redo', 'edit.redo')} disabled={!canRedo || readOnly} onClick={() => runCommand('edit.redo')} />
      </div>
      <span className="pe-tb-sep" />
      <Dropdown
        className="pe-zoom-btn"
        title={t('Zoom')}
        trigger={
          <>
            <span data-testid="zoom-label">{Math.round(zoom * 100)}%</span>
            <ChevronDown size={12} />
          </>
        }
        items={() => [
          ...[...ZOOM_STEPS].reverse().map((z) => ({ label: `${Math.round(z * 100)}%`, checked: Math.abs(z - zoom) < 0.001, onSelect: () => setZoom(z) })),
          'separator' as const,
          { label: t('Zoom to Fit'), shortcut: keyLabel('Mod+0'), onSelect: zoomToFit },
          { label: t('Zoom to Selection'), disabled: !n, onSelect: zoomToSelection },
        ]}
      />
      <span className="pe-tb-sep" />
      {!readOnly && (
        <div className="pe-tb-group">
          <Dropdown
            className="pe-icon-btn pe-has-caret"
            title={t('Align')}
            trigger={
              <>
                <AlignStartVertical size={16} />
                <ChevronDown size={10} />
              </>
            }
            items={() => [
              { label: t('Align Left'), icon: AlignStartVertical, disabled: !n, onSelect: () => alignSelection('left') },
              { label: t('Align Center'), icon: AlignCenterVertical, disabled: !n, onSelect: () => alignSelection('center') },
              { label: t('Align Right'), icon: AlignEndVertical, disabled: !n, onSelect: () => alignSelection('right') },
              'separator',
              { label: t('Align Top'), icon: AlignStartHorizontal, disabled: !n, onSelect: () => alignSelection('top') },
              { label: t('Align Middle'), icon: AlignCenterHorizontal, disabled: !n, onSelect: () => alignSelection('middle') },
              { label: t('Align Bottom'), icon: AlignEndHorizontal, disabled: !n, onSelect: () => alignSelection('bottom') },
              'separator',
              { label: t('Distribute Horizontally'), icon: AlignHorizontalDistributeCenter, disabled: n < 3, onSelect: () => distributeSelection('horizontal') },
              { label: t('Distribute Vertically'), icon: AlignVerticalDistributeCenter, disabled: n < 3, onSelect: () => distributeSelection('vertical') },
            ]}
          />
          <IconButton icon={Group} title={tip('Group', 'arrange.group')} disabled={!n} onClick={groupSelection} />
          <IconButton icon={Ungroup} title={tip('Ungroup', 'arrange.ungroup')} disabled={!n} onClick={ungroupSelection} />
          <IconButton icon={ArrowUpToLine} title={tip('Bring to Front', 'arrange.bringToFront')} disabled={!n} onClick={() => reorderSelection('front')} />
          <IconButton icon={ArrowDownToLine} title={tip('Send to Back', 'arrange.sendToBack')} disabled={!n} onClick={() => reorderSelection('back')} />
        </div>
      )}
      <GeometryFields />
      <span className="pe-spacer" />
      <PeerAvatars />
      {hasDoc && <SaveStatus />}
      <Button icon={Play} onClick={() => openPreview()} disabled={!hasDoc} title={tip('Preview', 'publish.preview')}>
        {t('Preview')}
      </Button>
      <Button variant="primary" icon={Share2} onClick={() => runCommand('publish.share')} disabled={!hasDoc}>
        {t('Share')}
      </Button>
      {cloud ? (
        <button type="button" className="pe-user" title={`${cloud.user.name} · ${cloud.workspace.name}`} onClick={() => cloud.navigate('settings')}>
          <Avatar name={cloud.user.name} url={cloud.user.avatarUrl} size={26} />
        </button>
      ) : (
        <Button variant="ghost" onClick={() => runCommand('publish.share')}>
          {t('Sign in')}
        </Button>
      )}
    </div>
  );
}
