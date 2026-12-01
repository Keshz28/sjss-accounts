import type { Project } from '@/lib/domain/types';
export function ProjectFilter({
  projects,
  value,
  all = true,
}: {
  projects: Project[];
  value?: string;
  all?: boolean;
}) {
  return (
    <label>
      Project
      <select name="project" defaultValue={value ?? ''}>
        {all && <option value="">All projects</option>}
        <option value="general">General / business-wide</option>
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
            {project.status === 'archived' ? ' (archived)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}
