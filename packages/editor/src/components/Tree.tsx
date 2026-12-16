import clsx from 'clsx';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react';

export interface TreeNode<D = unknown> {
  id: string;
  label: string;
  icon?: ReactNode;
  children?: TreeNode<D>[];
  /** Show the expand arrow even without children (folders). */
  expandable?: boolean;
  muted?: boolean;
  /** Right-aligned content (eye/lock buttons, badges). */
  trailing?: ReactNode;
  data?: D;
  draggable?: boolean;
  /** Accept drops "inside" this node. */
  container?: boolean;
  className?: string;
}

export type DropPosition = 'before' | 'after' | 'inside';

export interface TreeProps<D> {
  nodes: TreeNode<D>[];
  selected: ReadonlySet<string> | string[];
  expanded: ReadonlySet<string>;
  onToggle(id: string): void;
  onSelect?(id: string, e: MouseEvent): void;
  onOpen?(id: string): void;
  onRename?(id: string, name: string): void;
  renamingId?: string | null;
  onRenameEnd?(): void;
  onContextMenu?(id: string, e: MouseEvent): void;
  onDrop?(dragId: string, targetId: string, position: DropPosition): void;
  /** Extra data for the HTML drag (e.g. to drop masters on the canvas). */
  onDragStart?(id: string, e: DragEvent): void;
  dragType?: string;
  className?: string;
  emptyText?: ReactNode;
}

function RenameInput({ value, onDone }: { value: string; onDone(v: string | null): void }) {
  const [v, setV] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <input
      ref={ref}
      className="pe-input pe-tree-rename"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={() => onDone(v)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') onDone(v);
        if (e.key === 'Escape') onDone(null);
      }}
    />
  );
}

export function Tree<D>({ nodes, selected, expanded, onToggle, onSelect, onOpen, onRename, renamingId, onRenameEnd, onContextMenu, onDrop, onDragStart, dragType = 'application/x-pe-tree', className, emptyText }: TreeProps<D>) {
  const sel = Array.isArray(selected) ? new Set(selected) : (selected as ReadonlySet<string>);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; pos: DropPosition } | null>(null);
  const rows: Array<{ node: TreeNode<D>; depth: number }> = [];
  const walk = (list: TreeNode<D>[], depth: number) => {
    for (const n of list) {
      rows.push({ node: n, depth });
      if (n.children?.length && expanded.has(n.id)) walk(n.children, depth + 1);
    }
  };
  walk(nodes, 0);
  if (!rows.length && emptyText) return <div className="pe-empty">{emptyText}</div>;
  return (
    <div className={clsx('pe-tree', className)} role="tree">
      {rows.map(({ node, depth }) => {
        const hasKids = !!node.children?.length || node.expandable;
        const isOpen = expanded.has(node.id);
        return (
          <div
            key={node.id}
            role="treeitem"
            aria-selected={sel.has(node.id)}
            aria-expanded={hasKids ? isOpen : undefined}
            data-id={node.id}
            className={clsx('pe-tree-row', sel.has(node.id) && 'pe-selected', node.muted && 'pe-muted', over?.id === node.id && `pe-drop-${over.pos}`, node.className)}
            style={{ paddingLeft: 6 + depth * 14 }}
            draggable={!!onDrop && node.draggable !== false && renamingId !== node.id}
            onDragStart={(e) => {
              setDrag(node.id);
              e.dataTransfer.effectAllowed = 'copyMove';
              e.dataTransfer.setData(dragType, node.id);
              e.dataTransfer.setData('text/plain', node.label);
              onDragStart?.(node.id, e);
            }}
            onDragEnd={() => {
              setDrag(null);
              setOver(null);
            }}
            onDragOver={(e) => {
              if (!drag || drag === node.id) return;
              e.preventDefault();
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              const f = (e.clientY - r.top) / Math.max(1, r.height);
              const pos: DropPosition = node.container ? (f < 0.25 ? 'before' : f > 0.75 ? 'after' : 'inside') : f < 0.5 ? 'before' : 'after';
              if (over?.id !== node.id || over.pos !== pos) setOver({ id: node.id, pos });
            }}
            onDragLeave={() => setOver((o) => (o?.id === node.id ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              if (drag && over && onDrop) onDrop(drag, node.id, over.pos);
              setDrag(null);
              setOver(null);
            }}
            onClick={(e) => onSelect?.(node.id, e)}
            onDoubleClick={() => onOpen?.(node.id)}
            onContextMenu={(e) => {
              if (!onContextMenu) return;
              e.preventDefault();
              onContextMenu(node.id, e);
            }}
          >
            <span
              className="pe-tree-arrow"
              onClick={(e) => {
                e.stopPropagation();
                if (hasKids) onToggle(node.id);
              }}
            >
              {hasKids ? isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} /> : null}
            </span>
            {node.icon && <span className="pe-tree-icon">{node.icon}</span>}
            {renamingId === node.id && onRename ? (
              <RenameInput
                value={node.label}
                onDone={(v) => {
                  if (v !== null && v.trim() && v !== node.label) onRename(node.id, v.trim());
                  onRenameEnd?.();
                }}
              />
            ) : (
              <span className="pe-tree-label">{node.label}</span>
            )}
            {node.trailing && <span className="pe-tree-trailing" onClick={(e) => e.stopPropagation()}>{node.trailing}</span>}
          </div>
        );
      })}
    </div>
  );
}
