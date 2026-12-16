import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  Boxes,
  Check,
  CloudOff,
  Component,
  GitBranch,
  Layers,
  LayoutTemplate,
  Monitor,
  MousePointerClick,
  Repeat,
  Share2,
  Smartphone,
  Users,
  Variable,
  Webhook,
} from 'lucide-react';
import { MarketingLayout } from '../components/MarketingLayout';
import { useT } from '../i18n';
import { useAuth } from '../store/auth';

function HeroIllustration() {
  return (
    <div className="pw-hero-art" aria-hidden>
      <div className="pw-art-window">
        <div className="pw-art-bar">
          <i />
          <i />
          <i />
          <span />
        </div>
        <div className="pw-art-body">
          <div className="pw-art-side">
            {Array.from({ length: 6 }).map((_, i) => (
              <b key={i} style={{ width: `${60 + ((i * 17) % 35)}%` }} />
            ))}
          </div>
          <div className="pw-art-canvas">
            <div className="pw-art-phone">
              <div className="pw-art-phone-head" />
              <div className="pw-art-card" />
              <div className="pw-art-row">
                <span />
                <span />
              </div>
              <div className="pw-art-list">
                <i />
                <i />
                <i />
              </div>
              <div className="pw-art-cta" />
            </div>
            <svg className="pw-art-flow" viewBox="0 0 200 120">
              <path d="M10 60 C 60 10, 120 110, 190 50" fill="none" strokeWidth="2.5" strokeDasharray="6 6" />
              <circle cx="190" cy="50" r="5" />
            </svg>
            <div className="pw-art-desktop">
              <div className="pw-art-desktop-nav" />
              <div className="pw-art-desktop-grid">
                <i />
                <i />
                <i />
                <i />
              </div>
            </div>
            <div className="pw-art-cursor">
              <MousePointerClick size={20} />
              <span>OnClick → Show panel</span>
            </div>
          </div>
          <div className="pw-art-props">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i}>
                <em />
                <b />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="pw-art-float pw-art-float-1">
        <span className="pw-dot pw-dot-green" /> 3 editing
      </div>
      <div className="pw-art-float pw-art-float-2">
        <span className="pw-pin">2</span> “Make this sticky?”
      </div>
    </div>
  );
}

function Feature({ icon, title, children, art }: { icon: ReactNode; title: string; children: ReactNode; art?: ReactNode }) {
  return (
    <div className="pw-feature">
      <div className="pw-feature-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{children}</p>
      {art}
    </div>
  );
}

function ConditionArt() {
  return (
    <div className="pw-mini-art pw-cond-art" aria-hidden>
      <div className="pw-cond">
        <b>If</b> <code>[[Cart.count]]</code> <b>&gt;</b> <code>0</code>
      </div>
      <div className="pw-cond pw-cond-act">→ Set panel “Checkout” to State 2</div>
      <div className="pw-cond">
        <b>Else</b> → Show “Empty cart”
      </div>
    </div>
  );
}

function RepeaterArt() {
  return (
    <div className="pw-mini-art pw-rep-art" aria-hidden>
      {['Alice', 'Bao', 'Chen', 'Dana'].map((n, i) => (
        <div key={n} className="pw-rep-row">
          <span className="pw-rep-av" style={{ background: `hsl(${200 + i * 40} 70% 60%)` }} />
          <b>{n}</b>
          <i style={{ width: `${30 + i * 12}%` }} />
        </div>
      ))}
    </div>
  );
}

function AdaptiveArt() {
  return (
    <div className="pw-mini-art pw-adapt-art" aria-hidden>
      <div className="pw-adapt-d" />
      <div className="pw-adapt-t" />
      <div className="pw-adapt-p" />
    </div>
  );
}

const CONNECTORS = [
  { name: 'Feishu', color: '#3370ff' },
  { name: 'Slack', color: '#611f69' },
  { name: 'DingTalk', color: '#1677ff' },
  { name: 'WeCom', color: '#07c160' },
  { name: 'Teams', color: '#5b5fc7' },
  { name: 'Webhook', color: '#646a73' },
];

export function Landing() {
  const t = useT();
  const status = useAuth((s) => s.status);
  const loc = useLocation();
  useEffect(() => {
    const section = (loc.state as { section?: string } | null)?.section ?? (loc.hash ? loc.hash.slice(1) : '');
    if (section) setTimeout(() => document.getElementById(section)?.scrollIntoView({ behavior: 'smooth' }), 50);
    else window.scrollTo(0, 0);
  }, [loc]);
  const primaryCta = status === 'signedOut' ? '/register' : '/app';
  return (
    <MarketingLayout>
      <section className="pw-hero">
        <div className="pw-container pw-hero-inner">
          <div className="pw-hero-copy">
            <span className="pw-eyebrow">{t('Prototyping for product teams')}</span>
            <h1>{t('Design prototypes that behave like the real product')}</h1>
            <p className="pw-lead">{t('Wireframes, flows and high-fidelity prototypes with conditions, variables, dynamic panels and repeaters — then publish, review and iterate together.')}</p>
            <div className="pw-row pw-hero-ctas">
              <Link to={primaryCta} className="pw-btn pw-btn-primary pw-btn-lg">
                {t('Start prototyping free')} <ArrowRight size={18} />
              </Link>
              <Link to="/pricing" className="pw-btn pw-btn-lg">
                {t('See pricing')}
              </Link>
            </div>
            <ul className="pw-hero-points">
              <li>
                <Check size={16} /> {t('Works offline in your browser')}
              </li>
              <li>
                <Check size={16} /> {t('No credit card required')}
              </li>
              <li>
                <Check size={16} /> {t('Windows, macOS and Linux apps')}
              </li>
            </ul>
          </div>
          <HeroIllustration />
        </div>
      </section>

      <section id="features" className="pw-section">
        <div className="pw-container">
          <div className="pw-section-head">
            <h2>{t('Everything you need to prototype with confidence')}</h2>
            <p>{t('A complete toolset from the first wireframe to a hand-off-ready specification.')}</p>
          </div>
          <div className="pw-feature-grid">
            <Feature icon={<LayoutTemplate size={22} />} title={t('Canvas & widgets')}>
              {t('Shapes, forms, tables, trees, menus, flowchart shapes and icons on an infinite canvas with snapping, guides, styles and alignment tools.')}
            </Feature>
            <Feature icon={<Variable size={22} />} title={t('Interactions, conditions & variables')} art={<ConditionArt />}>
              {t('Dozens of events and actions, if/else cases, expressions, global variables and animations — no code required.')}
            </Feature>
            <Feature icon={<Layers size={22} />} title={t('Dynamic panels & repeaters')} art={<RepeaterArt />}>
              {t('Build carousels, tabs and multi-state components, and data-driven lists with sorting, filtering and paging.')}
            </Feature>
            <Feature icon={<Smartphone size={22} />} title={t('Adaptive views')} art={<AdaptiveArt />}>
              {t('Design desktop, tablet and phone layouts in one page; the prototype switches automatically by screen width.')}
            </Feature>
            <Feature icon={<Component size={22} />} title={t('Masters')}>
              {t('Reuse headers, navigation and components across pages. Change once, update everywhere.')}
            </Feature>
            <Feature icon={<Share2 size={22} />} title={t('Cloud publishing & comments')}>
              {t('Publish with one click. Protect links with passwords or expiry dates and collect pinned comments from anyone.')}
            </Feature>
            <Feature icon={<Users size={22} />} title={t('Team collaboration')}>
              {t('Shared workspaces, roles and permissions, real-time co-editing with live cursors and version history.')}
            </Feature>
            <Feature icon={<GitBranch size={22} />} title={t('Versions & export')}>
              {t('Named versions, offline HTML export, images, PDF and auto-generated specifications.')}
            </Feature>
          </div>
        </div>
      </section>

      <section className="pw-section pw-section-alt">
        <div className="pw-container pw-split">
          <div>
            <span className="pw-eyebrow">
              <Webhook size={14} /> {t('Connectors')}
            </span>
            <h2>{t('Keep the conversation where your team already is')}</h2>
            <p className="pw-lead">{t('Send new comments, mentions and published versions to Feishu, Slack, DingTalk, WeCom, Microsoft Teams, email or any webhook.')}</p>
            <ul className="pw-checks">
              <li>
                <Check size={16} /> {t('Choose events per channel')}
              </li>
              <li>
                <Check size={16} /> {t('Signed requests and delivery logs')}
              </li>
              <li>
                <Check size={16} /> {t('In-app and email notifications with digests')}
              </li>
            </ul>
          </div>
          <div className="pw-connector-cloud" aria-hidden>
            <div className="pw-connector-hub">
              <Bell size={26} />
            </div>
            {CONNECTORS.map((c, i) => (
              <div key={c.name} className="pw-connector-chip" style={{ ['--i' as string]: i, ['--c' as string]: c.color }}>
                <span>{c.name[0]}</span>
                {c.name}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="download" className="pw-section">
        <div className="pw-container">
          <div className="pw-section-head">
            <h2>{t('On the web, on your desktop, offline')}</h2>
            <p>{t('The same editor everywhere. Your work is saved locally first and syncs when you are online.')}</p>
          </div>
          <div className="pw-platforms">
            <div className="pw-platform">
              <Monitor size={26} />
              <h3>Windows</h3>
              <p>{t('Installer and portable builds for Windows 10 and 11.')}</p>
            </div>
            <div className="pw-platform">
              <Monitor size={26} />
              <h3>macOS</h3>
              <p>{t('Universal app for Apple silicon and Intel Macs.')}</p>
            </div>
            <div className="pw-platform">
              <Monitor size={26} />
              <h3>Linux</h3>
              <p>{t('AppImage, .deb and .rpm packages.')}</p>
            </div>
            <div className="pw-platform">
              <CloudOff size={26} />
              <h3>{t('Offline-first web')}</h3>
              <p>{t('Install the web app and keep working without a connection. Projects stay in your browser until you move them to the cloud.')}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="pw-section pw-section-alt">
        <div className="pw-container pw-stats">
          <div>
            <Boxes size={22} />
            <b>60+</b>
            <span>{t('built-in widgets')}</span>
          </div>
          <div>
            <MousePointerClick size={22} />
            <b>40+</b>
            <span>{t('events and actions')}</span>
          </div>
          <div>
            <Repeat size={22} />
            <b>∞</b>
            <span>{t('pages and states')}</span>
          </div>
          <div>
            <Users size={22} />
            <b>{t('Live')}</b>
            <span>{t('co-editing')}</span>
          </div>
        </div>
      </section>

      <section className="pw-cta">
        <div className="pw-container pw-cta-inner">
          <h2>{t('Turn your next idea into a clickable prototype today')}</h2>
          <p>{t('Free forever for personal projects. Upgrade when your team grows.')}</p>
          <div className="pw-row pw-center">
            <Link to={primaryCta} className="pw-btn pw-btn-white pw-btn-lg">
              {t('Get started free')} <ArrowRight size={18} />
            </Link>
            <Link to="/pricing#contact" className="pw-btn pw-btn-outline-white pw-btn-lg">
              {t('Contact sales')}
            </Link>
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
