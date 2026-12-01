import { z } from 'zod';
import type { Project } from './types';
import { projectFilterSchema } from './validation';
export function matchesProject(projectId: string | null | undefined, selection?: string) {
  return !selection || (selection === 'general' ? projectId == null : projectId === selection);
}
export function projectName(projects: Project[], id: string | null | undefined) {
  return id
    ? (projects.find((project) => project.id === id)?.name ?? 'Unavailable project')
    : 'General / business-wide';
}
export function selectedProject(value: string | undefined, projects: Project[]) {
  const selection = projectFilterSchema.parse(value || undefined);
  if (selection && selection !== 'general' && !projects.some((project) => project.id === selection))
    throw new Error('Choose a project in this business.');
  return selection;
}
export function projectParameter(value: unknown) {
  return z.union([z.uuid(), z.literal('general')]).safeParse(value);
}
