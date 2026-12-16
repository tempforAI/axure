import clsx from 'clsx';
import type { ReactNode } from 'react';

export interface TabDef<T extends string> {
  id: T;
  label: ReactNode;
  badge?: ReactNode;
}

export function Tabs<T extends string>({ tabs, value, onChange, right, className }: { tabs: TabDef<T>[]; value: T; onChange(v: T): void; right?: ReactNode; className?: string }) {
  return (
    <div className={clsx('pe-tabs', className)} role="tablist">
      {tabs.map((tab) => (
        <button key={tab.id} type="button" role="tab" aria-selected={tab.id === value} className={clsx('pe-tab', tab.id === value && 'pe-active')} onClick={() => onChange(tab.id)}>
          {tab.label}
          {tab.badge !== undefined && tab.badge !== null && <span className="pe-tab-badge">{tab.badge}</span>}
        </button>
      ))}
      <div className="pe-tabs-spacer" />
      {right}
    </div>
  );
}
