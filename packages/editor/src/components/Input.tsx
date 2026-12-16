import clsx from 'clsx';
import { forwardRef, useEffect, useRef, useState, type InputHTMLAttributes, type KeyboardEvent, type TextareaHTMLAttributes } from 'react';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={clsx('pe-input', className)} spellCheck={false} {...rest} />;
});

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function TextArea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={clsx('pe-input pe-textarea', className)} {...rest} />;
});

export interface CommitInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string;
  onCommit(value: string): void;
  /** Commit on every keystroke instead of on blur/Enter. */
  live?: boolean;
  multiline?: boolean;
  rows?: number;
}

/** Text field that keeps local state while typing and commits on blur or Enter (Escape reverts). */
export function CommitInput({ value, onCommit, live, multiline, rows = 3, className, ...rest }: CommitInputProps) {
  const [local, setLocal] = useState(value);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setLocal(value);
  }, [value]);
  const commit = () => {
    editing.current = false;
    if (local !== value) onCommit(local);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    e.stopPropagation();
    if (e.key === 'Enter' && (!multiline || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      commit();
      (e.target as HTMLElement).blur();
    } else if (e.key === 'Escape') {
      editing.current = false;
      setLocal(value);
      (e.target as HTMLElement).blur();
    }
  };
  const common = {
    className: clsx('pe-input', multiline && 'pe-textarea', className),
    value: local,
    onFocus: () => (editing.current = true),
    onBlur: commit,
    onKeyDown,
    spellCheck: false,
  };
  if (multiline)
    return (
      <textarea
        {...common}
        rows={rows}
        placeholder={rest.placeholder}
        disabled={rest.disabled}
        aria-label={rest['aria-label']}
        onChange={(e) => {
          setLocal(e.target.value);
          if (live) onCommit(e.target.value);
        }}
      />
    );
  return (
    <input
      {...rest}
      {...common}
      onChange={(e) => {
        editing.current = true;
        setLocal(e.target.value);
        if (live) onCommit(e.target.value);
      }}
    />
  );
}
