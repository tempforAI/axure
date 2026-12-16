import { useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import clsx from 'clsx';
import { useT } from '../i18n';
import { useAuth } from '../store/auth';
import { LanguageSwitcher, ThemeToggle } from './Controls';
import { Logo } from './Logo';

export function MarketingNav() {
  const t = useT();
  const status = useAuth((s) => s.status);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const goSection = (id: string) => {
    setOpen(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
    else navigate('/', { state: { section: id } });
  };
  const links = (
    <>
      <a href="#/" onClick={(e) => { e.preventDefault(); goSection('features'); }}>
        {t('Features')}
      </a>
      <NavLink to="/pricing" onClick={() => setOpen(false)}>
        {t('Pricing')}
      </NavLink>
      <a href="#/" onClick={(e) => { e.preventDefault(); goSection('download'); }}>
        {t('Download')}
      </a>
    </>
  );
  return (
    <header className={clsx('pw-mnav', open && 'pw-mnav-open')}>
      <div className="pw-container pw-mnav-inner">
        <Logo />
        <nav className="pw-mnav-links">{links}</nav>
        <div className="pw-mnav-actions">
          <LanguageSwitcher compact />
          <ThemeToggle />
          {status === 'signedIn' ? (
            <Link to="/app" className="pw-btn pw-btn-primary">
              {t('Open app')}
            </Link>
          ) : status === 'offline' ? (
            <Link to="/app" className="pw-btn pw-btn-primary">
              {t('Start prototyping')}
            </Link>
          ) : (
            <>
              <Link to="/login" className="pw-btn pw-btn-ghost pw-hide-sm">
                {t('Sign in')}
              </Link>
              <Link to="/register" className="pw-btn pw-btn-primary">
                {t('Get started free')}
              </Link>
            </>
          )}
          <button type="button" className="pw-icon-btn pw-mnav-burger" aria-label={t('Menu')} onClick={() => setOpen((v) => !v)}>
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>
      {open && (
        <nav className="pw-mnav-mobile">
          {links}
          {status === 'signedOut' && (
            <Link to="/login" onClick={() => setOpen(false)}>
              {t('Sign in')}
            </Link>
          )}
        </nav>
      )}
    </header>
  );
}

export function Footer() {
  const t = useT();
  const year = new Date().getFullYear();
  return (
    <footer className="pw-footer">
      <div className="pw-container pw-footer-grid">
        <div className="pw-footer-brand">
          <Logo />
          <p>{t('Interactive prototypes for product teams — online, offline and on every desktop.')}</p>
        </div>
        <div>
          <h4>{t('Product')}</h4>
          <Link to="/">{t('Features')}</Link>
          <Link to="/pricing">{t('Pricing')}</Link>
          <Link to="/app">{t('Web app')}</Link>
        </div>
        <div>
          <h4>{t('Resources')}</h4>
          <Link to="/pricing#faq">{t('FAQ')}</Link>
          <Link to="/pricing#contact">{t('Contact sales')}</Link>
        </div>
        <div>
          <h4>{t('Account')}</h4>
          <Link to="/login">{t('Sign in')}</Link>
          <Link to="/register">{t('Create account')}</Link>
          <Link to="/settings/profile">{t('Settings')}</Link>
        </div>
      </div>
      <div className="pw-container pw-footer-bottom">
        <span>© {year} Prototyle</span>
        <span className="pw-row">
          <LanguageSwitcher />
          <ThemeToggle />
        </span>
      </div>
    </footer>
  );
}

export function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="pw-marketing">
      <MarketingNav />
      <main>{children}</main>
      <Footer />
    </div>
  );
}
