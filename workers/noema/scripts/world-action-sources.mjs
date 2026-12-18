import { readdir } from 'node:fs/promises';
import { join, sep } from 'node:path';

/** OBSERVED Receipt provenance includes admission, normalization and the action modules. */
export async function worldActionSources(root) {
  const files = [];
  for (const dir of ['src/actions', 'src/world-actions']) {
    files.push(dir + '.ts');
    const names = await readdir(join(root, dir), { recursive: true });
    // These relative paths are receipt keys. Keep them stable across host OSes.
    files.push(...names.filter(name => name.endsWith('.ts'))
      .map(name => dir + '/' + name.split(sep).join('/')).sort());
  }
  const top = await readdir(join(root, 'src'));
  files.push(...top.filter(name => /^world-action-.*\.ts$/.test(name)).sort().map(name => 'src/' + name));
  return files;
}
