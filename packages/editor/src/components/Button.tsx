import clsx from 'clsx';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'primary' | 'ghost' | 'danger' | 'link';
  size?: 'sm' | 'md';
  icon?: LucideIcon;
  children?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = 'default', size = 'md', icon: Icon, className, children, type = 'button', ...rest }, ref) {
  return (
    <button ref={ref} type={type} className={clsx('pe-btn', `pe-btn-${variant}`, size === 'sm' && 'pe-btn-sm', className)} {...rest}>
      {Icon && <Icon size={size === 'sm' ? 13 : 15} />}
      {children}
    </button>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  title: string;
  active?: boolean;
  size?: number;
  label?: ReactNode;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton({ icon: Icon, title, active, size = 16, label, className, type = 'button', ...rest }, ref) {
  return (
    <button ref={ref} type={type} title={title} aria-label={title} aria-pressed={active} className={clsx('pe-icon-btn', active && 'pe-active', label !== undefined && 'pe-icon-btn-label', className)} {...rest}>
      <Icon size={size} />
      {label}
    </button>
  );
});
