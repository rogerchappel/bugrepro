import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { commandNeedsConfirmation, replay } from '../dist/index.js';

test('flags dangerous replay commands', () => {
  assert.equal(commandNeedsConfirmation(['rm', '-rf', 'tmp']), true);
  assert.equal(commandNeedsConfirmation(['bash', '-c', 'touch /tmp/example']), true);
  assert.equal(commandNeedsConfirmation(['sh', '-c', 'touch /tmp/example']), true);
  assert.equal(commandNeedsConfirmation(['python', '-c', 'open("/tmp/example", "w")']), true);
  assert.equal(commandNeedsConfirmation(['python3', '-c', 'open("/tmp/example", "w")']), true);
  for (const syntax of ['(touch example)', 'echo safe\ntouch example', '$(touch example)', '${HOME}']) {
    assert.equal(commandNeedsConfirmation(['cat', syntax]), true, syntax);
  }
  assert.equal(commandNeedsConfirmation(['grep', 'needle', 'file.txt']), false);
  assert.equal(commandNeedsConfirmation(['cat', 'file.txt']), false);
});

test('replays non-code-executing commands without confirmation', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'bugrepro-replay-'));
  await mkdir(path.join(dir, 'fixtures'));
  await writeFile(path.join(dir, 'fixtures', 'empty.txt'), '');
  await writeFile(path.join(dir, 'repro.json'), JSON.stringify({
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    command: { command: ['cat', 'empty.txt'], cwd: '.', exitCode: 0, signal: null, stdout: '', stderr: '', startedAt: '2026-08-27T00:00:00.000Z', finishedAt: '2026-08-27T00:00:01.000Z', durationMs: 0 },
    environment: { platform: process.platform, arch: process.arch, node: process.version },
    git: {},
    fixtures: [{ source: 'empty.txt', bundledPath: 'fixtures/empty.txt', bytes: 0 }],
    redactions: []
  }));
  assert.equal(await replay(dir, false), 0);
});

test('replays code-executing commands when confirmation is explicitly bypassed', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'bugrepro-replay-'));
  await mkdir(path.join(dir, 'fixtures'));
  await writeFile(path.join(dir, 'fixtures', 'ok.mjs'), 'process.exit(3);\n');
  await writeFile(path.join(dir, 'repro.json'), JSON.stringify({
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    command: { command: [process.execPath, 'ok.mjs'], cwd: '.', exitCode: 3, signal: null, stdout: '', stderr: '', startedAt: '2026-08-27T00:00:00.000Z', finishedAt: '2026-08-27T00:00:01.000Z', durationMs: 0 },
    environment: { platform: process.platform, arch: process.arch, node: process.version },
    git: {},
    fixtures: [{ source: 'ok.mjs', bundledPath: 'fixtures/ok.mjs', bytes: 17 }],
    redactions: []
  }));
  assert.equal(await replay(dir, true), 3);
});

test('replays zero-fixture bundles from the existing bundle directory', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'bugrepro-replay-'));
  await writeFile(path.join(dir, 'repro.json'), JSON.stringify({
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    command: { command: [process.execPath, '-e', 'process.exit(process.cwd() === process.argv[1] ? 0 : 1)', dir], cwd: '.', exitCode: 0, signal: null, stdout: '', stderr: '', startedAt: '2026-08-27T00:00:00.000Z', finishedAt: '2026-08-27T00:00:01.000Z', durationMs: 0 },
    environment: { platform: process.platform, arch: process.arch, node: process.version },
    git: {},
    fixtures: [],
    redactions: []
  }));

  assert.equal(await replay(dir, true), 0);
});

test('rejects malformed fixture entries before replay starts', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'bugrepro-replay-invalid-'));
  await writeFile(path.join(dir, 'repro.json'), JSON.stringify({
    schemaVersion: 1, createdAt: new Date().toISOString(),
    command: { command: ['cat', 'missing.txt'], cwd: '.', exitCode: 0, signal: null, stdout: '', stderr: '', startedAt: '2026-08-27T00:00:00.000Z', finishedAt: '2026-08-27T00:00:01.000Z', durationMs: 0 },
    environment: { platform: process.platform, arch: process.arch, node: process.version },
    git: {}, fixtures: [{}], redactions: []
  }));
  await assert.rejects(replay(dir, false), /Invalid repro\.json: Manifest fixtures\[0\]\.source must be a string/);
});
