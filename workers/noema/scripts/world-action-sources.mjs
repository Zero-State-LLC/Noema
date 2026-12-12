import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

/** OBSERVED Receipt provenance includes admission, normalization and the action modules. */
export async function worldActionSources(root) {
  const files = [];
  for (const dir of ['src/actions', 'src/world-actions']) {
    files.push(dir + '.ts');
    const names = await readdir(join(root, dir), { recursive: true });
    files.push(...names.filter(name => name.endsWith('.ts')).sort().map(name => join(dir, name)));
  }
  const top = await readdir(join(root, 'src'));
  files.push(...top.filter(name => /^world-action-.*\.ts$/.test(name)).sort().map(name => join('src', name)));
  return files;
}
