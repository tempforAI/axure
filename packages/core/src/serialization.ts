import { SCHEMA_VERSION, type Project } from './model';
import { createProject } from './defaults';

export const FILE_EXTENSION = '.prototyle';
export const FILE_MIME = 'application/x-prototyle+json';

export interface ProjectFile {
  format: 'prototyle';
  schemaVersion: number;
  savedAt: string;
  app: string;
  project: Project;
}

export function serializeProject(project: Project, app = 'Prototyle'): string {
  const file: ProjectFile = { format: 'prototyle', schemaVersion: SCHEMA_VERSION, savedAt: new Date().toISOString(), app, project };
  return JSON.stringify(file);
}

export class ProjectFormatError extends Error {}

/** Parse a project file (or a bare project JSON) and migrate it to the current schema. */
export function parseProject(text: string): Project {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ProjectFormatError('The file is not valid JSON.');
  }
  const obj = data as Partial<ProjectFile> & Partial<Project>;
  const project = (obj.format === 'prototyle' ? obj.project : obj) as Project | undefined;
  if (!project || typeof project !== 'object' || typeof project.pages !== 'object') throw new ProjectFormatError('The file is not a Prototyle project.');
  return migrateProject(project);
}

/** Fill in fields added in later schema versions so old files keep opening. */
export function migrateProject(p: Project): Project {
  const base = createProject(p.name || 'Untitled');
  const out: Project = {
    ...base,
    ...p,
    pages: p.pages ?? {},
    masters: p.masters ?? {},
    adaptiveViews: p.adaptiveViews ?? [],
    variables: p.variables ?? [],
    styles: p.styles ?? [],
    noteFields: p.noteFields ?? base.noteFields,
    libraries: p.libraries ?? [],
    assets: p.assets ?? {},
    settings: { ...base.settings, ...(p.settings ?? {}) },
    pageGuides: p.pageGuides ?? {},
    schemaVersion: SCHEMA_VERSION,
  };
  if (p.schemaVersion > SCHEMA_VERSION) {
    // Newer file: keep data, the app may not understand every field.
    out.schemaVersion = p.schemaVersion;
  }
  for (const page of Object.values(out.pages)) {
    page.widgets ??= {};
    page.rootIds ??= [];
    page.notes ??= {};
    page.interactions ??= [];
    page.style ??= { background: { type: 'solid', color: '#ffffff' }, align: 'left' };
    page.diagramType ??= 'wireframe';
    page.kind ??= 'page';
    for (const w of Object.values(page.widgets)) {
      w.interactions ??= [];
      w.notes ??= {};
      w.props ??= {};
    }
  }
  for (const m of Object.values(out.masters)) {
    m.widgets ??= {};
    m.rootIds ??= [];
    m.notes ??= {};
    m.interactions ??= [];
    m.kind ??= 'master';
  }
  return out;
}

/** Structural validation; returns a list of problems (empty if fine). */
export function validateProject(p: Project): string[] {
  const problems: string[] = [];
  const check = (label: string, d: { widgets: Record<string, { id: string; parentId?: string | null; childIds?: string[] }>; rootIds: string[] }) => {
    for (const id of d.rootIds) if (!d.widgets[id]) problems.push(`${label}: root ${id} missing`);
    for (const w of Object.values(d.widgets)) for (const c of w.childIds ?? []) if (!d.widgets[c]) problems.push(`${label}: child ${c} of ${w.id} missing`);
  };
  for (const page of Object.values(p.pages)) check(`page ${page.name}`, page);
  for (const m of Object.values(p.masters)) check(`master ${m.name}`, m);
  return problems;
}
