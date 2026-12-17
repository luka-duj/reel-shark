import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { atomicWriteFile } from '../session/store.js';
import { createRevisionedStore } from '../storage/revisioned-store.js';
import { resolveInWorkspace } from '../workspace.js';
import { type Project, ProjectId, ProjectSchema } from './schema.js';

function projectPath(id: string) {
  return resolveInWorkspace(join('production', `${ProjectId.parse(id)}.json`));
}

export async function readProject(id: string) {
  const path = projectPath(id);
  try {
    return ProjectSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      throw new Error(`No production project "${id}".`);
    throw error;
  }
}

export async function listProjects() {
  const dir = resolveInWorkspace('production');
  try {
    const files = await readdir(dir, { withFileTypes: true });
    return files
      .filter((file) => file.isFile() && file.name.endsWith('.json'))
      .map((file) => ProjectId.safeParse(file.name.slice(0, -5)))
      .flatMap((parsed) => (parsed.success ? [parsed.data] : []))
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

export async function createProject(id: string, title: string, brief: Project['brief']) {
  const path = projectPath(id);
  const project = ProjectSchema.parse({ version: 1, rev: 1, id, title, brief });
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(project, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  return project;
}

const stores = new Map<string, ReturnType<typeof createProjectStore>>();
function createProjectStore(id: string, path: string) {
  return createRevisionedStore({
    read: () => readProject(id),
    write: (state: Project) =>
      atomicWriteFile(path, `${JSON.stringify(ProjectSchema.parse(state), null, 2)}\n`),
    getRev: (state: Project) => state.rev,
    withRev: (state: Project, rev) => ({ ...state, rev }),
  });
}

export function projectStore(id: string) {
  const path = projectPath(id);
  let store = stores.get(path);
  if (!store) {
    store = createProjectStore(id, path);
    stores.set(path, store);
  }
  return store;
}
