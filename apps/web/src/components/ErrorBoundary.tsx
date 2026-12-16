import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { t } from '../i18n';

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: unknown }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Prototyle UI error', error, info.componentStack);
  }

  override componentDidUpdate(prev: { resetKey?: unknown }): void {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="pw-fatal">
        <AlertTriangle size={36} />
        <h1>{t('Something went wrong')}</h1>
        <p>{t('An unexpected error occurred. Your local projects are safe.')}</p>
        <pre>{this.state.error.message}</pre>
        <div className="pw-row">
          <button type="button" className="pw-btn pw-btn-primary" onClick={() => window.location.reload()}>
            {t('Reload')}
          </button>
          <a className="pw-btn" href="#/app" onClick={() => this.setState({ error: null })}>
            {t('Back to dashboard')}
          </a>
        </div>
      </div>
    );
  }
}
