import { Link } from 'react-router-dom';
import { useT } from '../i18n';
import { LogoMark } from '../components/Logo';

export function NotFound() {
  const t = useT();
  return (
    <div className="pw-notfound">
      <LogoMark size={44} />
      <h1>404</h1>
      <p>{t('This page does not exist or has moved.')}</p>
      <div className="pw-row pw-center">
        <Link to="/" className="pw-btn">
          {t('Home')}
        </Link>
        <Link to="/app" className="pw-btn pw-btn-primary">
          {t('Go to dashboard')}
        </Link>
      </div>
    </div>
  );
}
