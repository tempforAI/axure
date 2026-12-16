import type { Project } from '@prototyle/core';

/** Resolve `asset:<id>` references (and plain asset ids) through a project's asset table. */
export function makeAssetResolver(project: Project, outer?: (src: string) => string): (src: string) => string {
  return (src: string) => {
    let s = outer ? outer(src) : src;
    if (s.startsWith('asset:')) {
      const asset = project.assets?.[s.slice(6)];
      s = asset?.dataUrl ?? '';
    } else if (project.assets && Object.prototype.hasOwnProperty.call(project.assets, s)) {
      s = project.assets[s]!.dataUrl;
    }
    return s;
  };
}
