import { FILE_MIME, parseProject, serializeProject, type Project } from '@prototyle/core';

/** A `.prototyle` file of the project. */
export function exportProjectFile(project: Project): Blob {
  return new Blob([serializeProject(project)], { type: FILE_MIME });
}

/** Read a `.prototyle` (or bare project JSON) file. */
export async function importProjectFile(file: File | Blob): Promise<Project> {
  const text = typeof (file as Blob).text === 'function' ? await (file as Blob).text() : await new Response(file).text();
  return parseProject(text);
}
