import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expandFixtureInputs } from '../dist/fixtures.js';

test('directory expansion applies nested ignore files while explicit files follow their parent policy', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bugrepro-nested-ignore-'));
  try {
    await mkdir(path.join(root, 'nested', 'deeper'), { recursive: true });
    await writeFile(path.join(root, 'root.txt'), 'root');
    await writeFile(path.join(root, 'nested', '.bugreproignore'), 'private.txt\n');
    await writeFile(path.join(root, 'nested', 'public.txt'), 'public');
    await writeFile(path.join(root, 'nested', 'private.txt'), 'private');
    await writeFile(path.join(root, 'nested', 'deeper', 'keep.txt'), 'keep');
    assert.deepEqual(await expandFixtureInputs(root, ['.']), [
      path.join(root, 'nested', 'deeper', 'keep.txt'),
      path.join(root, 'nested', 'public.txt'),
      path.join(root, 'root.txt')
    ]);
    assert.deepEqual(await expandFixtureInputs(root, ['nested/public.txt']), [path.join(root, 'nested', 'public.txt')]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
