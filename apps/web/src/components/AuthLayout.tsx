import type { ReactNode } from 'react';
import { LanguageSwitcher, ThemeToggle } from './Controls';
import { Logo } from './Logo';

export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="pw-auth">
      <div className="pw-auth-top">
        <Logo />
        <div className="pw-row">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </div>
      <div className="pw-auth-card">
        <h1>{title}</h1>
        {subtitle && <p className="pw-auth-sub">{subtitle}</p>}
        {children}
      </div>
      {footer && <div className="pw-auth-footer">{footer}</div>}
    </div>
  );
}
