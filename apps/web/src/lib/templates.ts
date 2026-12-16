import {
  createInteraction,
  createProject,
  insertNewWidget,
  mergeDeep,
  newId,
  type Page,
  type Project,
  type StyleOverride,
  type Widget,
  type WidgetType,
} from '@prototyle/core';
import { t } from '../i18n';

export type TemplateId = 'blank' | 'mobile' | 'website' | 'dashboard';

export interface TemplateInfo {
  id: TemplateId;
  name: string;
  description: string;
}

export function templates(): TemplateInfo[] {
  return [
    { id: 'blank', name: t('Blank project'), description: t('Three empty pages to start from scratch.') },
    { id: 'mobile', name: t('Mobile app'), description: t('Home, detail and profile screens with a tab bar.') },
    { id: 'website', name: t('Website'), description: t('Landing page with navigation, hero, features and contact page.') },
    { id: 'dashboard', name: t('Dashboard'), description: t('Admin layout with sidebar, KPI cards, chart area and a data table.') },
  ];
}

function add(page: Page, type: WidgetType, x: number, y: number, init: Omit<Partial<Widget>, 'style'> & { style?: StyleOverride } = {}): Widget {
  const { style, ...rest } = init;
  const w = insertNewWidget(page, type, x, y, { kind: 'root' }, rest);
  if (style) w.style = mergeDeep(w.style, style);
  return w;
}

function goTo(w: Widget, pageId: string): Widget {
  w.interactions = [createInteraction('onClick', [{ type: 'openLink', target: 'currentWindow', destination: { kind: 'page', pageId } }])];
  w.style.cursor = 'pointer';
  return w;
}

/** Rename the default pages and return them in order, adding more if needed. */
function pagesOf(project: Project, names: string[]): Page[] {
  const existing = Object.values(project.pages).sort((a, b) => a.order - b.order);
  return names.map((name, i) => {
    let p = existing[i];
    if (!p) {
      p = { ...existing[0]!, id: newId(), widgets: {}, rootIds: [], notes: {}, interactions: [], order: i };
      project.pages[p.id] = p;
    }
    p.name = name;
    return p;
  });
}

const BLUE = '#3370ff';
const card: StyleOverride = { fill: { type: 'solid', color: '#ffffff' }, border: { width: 1, color: '#e5e6eb', style: 'solid' }, cornerRadius: 12 };
const muted: StyleOverride = { fill: { type: 'none' }, border: { width: 0, color: '#000', style: 'none' }, text: { color: '#8f959e', fontSize: 13, align: 'left' } };

function mobile(project: Project): void {
  const [home, detail, profile] = pagesOf(project, [t('Home'), t('Detail'), t('Profile')]);
  for (const p of [home!, detail!, profile!]) {
    p.style = { ...p.style, background: { type: 'solid', color: '#f5f6f7' } };
    add(p, 'box', 0, 0, { name: 'Status bar', width: 375, height: 44, style: { fill: { type: 'solid', color: '#ffffff' }, border: { width: 0, color: '#000', style: 'none' } } });
    add(p, 'heading3', 16, 54, { text: p.name, width: 240 });
    const bar = add(p, 'box', 0, 750, { name: 'Tab bar', width: 375, height: 62, style: { fill: { type: 'solid', color: '#ffffff' }, border: { width: 1, color: '#e5e6eb', style: 'solid' } } });
    void bar;
    const tabs: Array<[string, Page]> = [
      [t('Home'), home!],
      [t('Detail'), detail!],
      [t('Profile'), profile!],
    ];
    tabs.forEach(([label, target], i) => {
      const b = add(p, 'linkButton', 12 + i * 120, 762, { text: label, width: 110, height: 36, style: { text: { color: target.id === p.id ? BLUE : '#646a73', fontWeight: target.id === p.id ? 600 : 400 } } });
      goTo(b, target.id);
    });
  }
  const banner = add(home!, 'box', 16, 96, { name: 'Banner', width: 343, height: 150, text: t('Featured'), style: { ...card, fill: { type: 'linear', angle: 135, stops: [{ offset: 0, color: '#5b8cff' }, { offset: 1, color: '#8f5bff' }] }, text: { color: '#ffffff', fontSize: 20, fontWeight: 700 } } });
  goTo(banner, detail!.id);
  for (let i = 0; i < 3; i++) {
    const c = add(home!, 'box', 16, 266 + i * 96, { name: `Item ${i + 1}`, width: 343, height: 80, text: `${t('List item')} ${i + 1}`, style: { ...card, text: { align: 'left', fontSize: 15 }, padding: { top: 0, right: 16, bottom: 0, left: 84 } } });
    add(home!, 'image', 28, 278 + i * 96, { width: 56, height: 56, style: { cornerRadius: 10 } });
    goTo(c, detail!.id);
  }
  add(detail!, 'image', 16, 96, { width: 343, height: 220, style: { cornerRadius: 12 } });
  add(detail!, 'heading2', 16, 332, { text: t('Item title'), width: 343 });
  add(detail!, 'paragraph', 16, 374, { width: 343, height: 90 });
  add(detail!, 'primaryButton', 16, 670, { text: t('Add to cart'), width: 343, height: 46, style: { cornerRadius: 23 } });
  add(profile!, 'ellipse', 147, 110, { width: 80, height: 80, style: { fill: { type: 'solid', color: '#dfe6ff' }, border: { width: 0, color: '#000', style: 'none' } } });
  add(profile!, 'heading3', 16, 204, { text: t('Your name'), width: 343, style: { text: { align: 'center' } } });
  [t('Orders'), t('Favorites'), t('Settings')].forEach((label, i) => add(profile!, 'box', 16, 260 + i * 60, { text: label, width: 343, height: 52, style: { ...card, cornerRadius: 10, text: { align: 'left' }, padding: { top: 0, right: 16, bottom: 0, left: 16 } } }));
  project.settings.defaultPageWidth = 375;
  project.settings.defaultPageHeight = 812;
}

function website(project: Project): void {
  const [home, features, contact] = pagesOf(project, [t('Home'), t('Features'), t('Contact')]);
  for (const p of [home!, features!, contact!]) {
    p.style = { ...p.style, align: 'center' };
    add(p, 'box', 0, 0, { name: 'Header', width: 1200, height: 72, style: { fill: { type: 'solid', color: '#ffffff' }, border: { width: 1, color: '#e5e6eb', style: 'solid', sides: { top: false, left: false, right: false, bottom: true } } } });
    const logo = add(p, 'heading3', 40, 22, { text: 'Brand', width: 120 });
    goTo(logo, home!.id);
    ([[t('Home'), home!], [t('Features'), features!], [t('Contact'), contact!]] as Array<[string, Page]>).forEach(([label, target], i) =>
      goTo(add(p, 'linkButton', 760 + i * 120, 20, { text: label, width: 110, style: { text: { color: target.id === p.id ? BLUE : '#1f2329' } } }), target.id),
    );
    add(p, 'box', 0, 820, { name: 'Footer', width: 1200, height: 80, text: '© Brand', style: { fill: { type: 'solid', color: '#1f2329' }, border: { width: 0, color: '#000', style: 'none' }, text: { color: '#c9cdd4' } } });
  }
  add(home!, 'heading1', 120, 160, { text: t('A headline that explains your product'), width: 620, height: 100, style: { text: { fontSize: 40 } } });
  add(home!, 'paragraph', 120, 280, { width: 520, height: 60, text: t('One or two sentences about the value you provide to customers.') });
  goTo(add(home!, 'primaryButton', 120, 360, { text: t('Get started'), width: 160, height: 44 }), contact!.id);
  goTo(add(home!, 'button', 296, 360, { text: t('Learn more'), width: 140, height: 44 }), features!.id);
  add(home!, 'image', 760, 140, { width: 360, height: 300, style: { cornerRadius: 16 } });
  for (let i = 0; i < 3; i++) {
    add(home!, 'box', 120 + i * 330, 520, { width: 300, height: 220, style: card });
    add(home!, 'heading3', 144 + i * 330, 548, { text: `${t('Feature')} ${i + 1}`, width: 250 });
    add(home!, 'paragraph', 144 + i * 330, 588, { width: 252, height: 90 });
  }
  const tabs = add(features!, 'tabs', 120, 140, { width: 480 });
  void tabs;
  add(features!, 'paragraph', 120, 210, { width: 600, height: 120 });
  add(contact!, 'heading2', 120, 140, { text: t('Contact us'), width: 400 });
  add(contact!, 'textField', 120, 200, { width: 400, props: { inputType: 'text', placeholderText: t('Name') } });
  add(contact!, 'textField', 120, 248, { width: 400, props: { inputType: 'email', placeholderText: t('Email') } });
  add(contact!, 'textArea', 120, 296, { width: 400, height: 120, props: { placeholderText: t('Message') } });
  add(contact!, 'primaryButton', 120, 432, { text: t('Send'), width: 120, height: 40 });
  project.settings.defaultPageWidth = 1200;
}

function dashboard(project: Project): void {
  const [overview, orders, settings] = pagesOf(project, [t('Overview'), t('Orders'), t('Settings')]);
  for (const p of [overview!, orders!, settings!]) {
    p.style = { ...p.style, background: { type: 'solid', color: '#f5f6f7' } };
    add(p, 'box', 0, 0, { name: 'Sidebar', width: 220, height: 900, style: { fill: { type: 'solid', color: '#1f2329' }, border: { width: 0, color: '#000', style: 'none' } } });
    add(p, 'heading3', 24, 24, { text: 'Admin', width: 160, style: { text: { color: '#ffffff' } } });
    ([[t('Overview'), overview!], [t('Orders'), orders!], [t('Settings'), settings!]] as Array<[string, Page]>).forEach(([label, target], i) =>
      goTo(
        add(p, 'box', 12, 80 + i * 44, {
          text: label,
          width: 196,
          height: 36,
          style: { cornerRadius: 8, fill: target.id === p.id ? { type: 'solid', color: '#3370ff' } : { type: 'none' }, border: { width: 0, color: '#000', style: 'none' }, text: { color: '#ffffff', align: 'left' }, padding: { top: 0, right: 12, bottom: 0, left: 14 } },
        }),
        target.id,
      ),
    );
    add(p, 'heading2', 252, 28, { text: p.name, width: 400 });
  }
  const kpis = [t('Revenue'), t('Orders'), t('Customers'), t('Conversion')];
  kpis.forEach((k, i) => {
    add(overview!, 'box', 252 + i * 290, 90, { width: 270, height: 110, style: card });
    add(overview!, 'label', 272 + i * 290, 110, { text: k, width: 200, style: muted });
    add(overview!, 'heading2', 272 + i * 290, 140, { text: ['¥128,400', '1,284', '9,312', '3.4%'][i], width: 220 });
  });
  add(overview!, 'box', 252, 220, { name: 'Chart', width: 750, height: 320, text: t('Chart area'), style: { ...card, text: { color: '#8f959e' } } });
  add(overview!, 'box', 1022, 220, { width: 390, height: 320, text: t('Recent activity'), style: { ...card, text: { color: '#8f959e' } } });
  add(orders!, 'textField', 252, 80, { width: 280, props: { inputType: 'search', placeholderText: t('Search orders') } });
  add(orders!, 'droplist', 548, 80, { width: 160, props: { options: [t('All'), t('Paid'), t('Pending'), t('Refunded')], selectedOption: t('All') } });
  const table = add(orders!, 'table', 252, 130, { width: 1000, height: 300, props: { rows: 8, cols: 5 } });
  table.props.cells = [
    [t('Order'), t('Customer'), t('Date'), t('Amount'), t('Status')],
    ...Array.from({ length: 7 }, (_, r) => [`#10${42 + r}`, ['Ava', 'Bo', 'Chen', 'Dee', 'Eli', 'Fan', 'Gus'][r]!, `2026-12-${String(10 + r).padStart(2, '0')}`, `¥${(r + 1) * 129}`, r % 3 ? t('Paid') : t('Pending')]),
  ].map((row) => row.map((text) => ({ text })));
  table.props.columnWidths = [200, 200, 200, 200, 200];
  table.props.rowHeights = Array.from({ length: 8 }, () => 37);
  add(settings!, 'label', 252, 90, { text: t('Company name'), width: 200 });
  add(settings!, 'textField', 252, 114, { width: 360 });
  add(settings!, 'checkbox', 252, 170, { text: t('Email me weekly reports'), width: 260 });
  add(settings!, 'toggle', 252, 206, {});
  add(settings!, 'primaryButton', 252, 260, { text: t('Save'), width: 100, height: 36 });
}

/** Build a new project from a built-in template. */
export function createFromTemplate(id: TemplateId, name: string): Project {
  const project = createProject(name);
  if (id === 'mobile') mobile(project);
  else if (id === 'website') website(project);
  else if (id === 'dashboard') dashboard(project);
  project.settings.language = getLang();
  return project;
}

function getLang(): string {
  return document.documentElement.lang === 'zh-CN' ? 'zh-CN' : 'en';
}
