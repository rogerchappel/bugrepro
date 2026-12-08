import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { capture, defaultCaptureOptions } from '../dist/index.js';

const fixtureRoot = path.resolve('tests/fixtures/project');

test('capture writes redacted manifest and fixture copy', async () => {
  const out = await mkdtemp(path.join(os.tmpdir(), 'bugrepro-capture-'));
  const manifest = await capture(defaultCaptureOptions(['node', 'fail.mjs'], {
    cwd: fixtureRoot,
    outputDir: out,
    fixtures: ['input.txt'],
    maxBytes: 4096
  }));
  assert.equal(manifest.command.exitCode, 7);
  assert.match(manifest.command.stdout, /\[REDACTED:SECRET\]/);
  assert.equal(manifest.fixtures[0].bundledPath, 'fixtures/input.txt');
  assert.match(await readFile(path.join(out, 'REPRO.md'), 'utf8'), /boom from fixture/);
  assert.match(await readFile(path.join(out, 'fixtures/input.txt'), 'utf8'), /hello fixture/);
});

test('capture excludes fixture paths matched by a directory .bugreproignore file', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bugrepro-ignore-'));
  const fixtures = path.join(root, 'fixtures');
  await mkdir(path.join(fixtures, 'large'), { recursive: true });
  await writeFile(path.join(fixtures, '.bugreproignore'), '# large generated artifacts\nlarge/\n*.tmp\n');
  await writeFile(path.join(fixtures, 'keep.txt'), 'keep');
  await writeFile(path.join(fixtures, 'large', 'generated.bin'), 'omit');
  await writeFile(path.join(fixtures, 'scratch.tmp'), 'omit');
  const outputDir = path.join(root, 'bundle');

  const manifest = await capture(defaultCaptureOptions([process.execPath, '-e', 'process.exit(1)'], {
    cwd: root, outputDir, fixtures: ['fixtures']
  }));

  assert.deepEqual(manifest.fixtures.map(({ source }) => source), ['fixtures/keep.txt']);
  assert.match(await readFile(path.join(outputDir, 'fixtures/fixtures/keep.txt'), 'utf8'), /keep/);
  await assert.rejects(access(path.join(outputDir, 'fixtures/fixtures/large/generated.bin')));
  await assert.rejects(access(path.join(outputDir, 'fixtures/fixtures/scratch.tmp')));
});

test('capture excludes explicitly supplied files matched by .bugreproignore', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bugrepro-ignore-explicit-'));
  await writeFile(path.join(root, '.bugreproignore'), 'secret.txt\n');
  await writeFile(path.join(root, 'secret.txt'), 'must not be bundled');
  await writeFile(path.join(root, 'keep.txt'), 'keep');
  const outputDir = path.join(root, 'bundle');

  const manifest = await capture(defaultCaptureOptions([process.execPath, '-e', 'process.exit(1)'], {
    cwd: root, outputDir, fixtures: ['secret.txt', 'keep.txt']
  }));

  assert.deepEqual(manifest.fixtures.map(({ source }) => source), ['keep.txt']);
  await assert.rejects(access(path.join(outputDir, 'fixtures/secret.txt')));
  assert.match(await readFile(path.join(outputDir, 'fixtures/keep.txt'), 'utf8'), /keep/);
});

test('capture replaces an existing bundle without retaining stale fixtures', async () => {
  const out = await mkdtemp(path.join(os.tmpdir(), 'bugrepro-replace-'));
  await capture(defaultCaptureOptions(['node', 'fail.mjs'], {
    cwd: fixtureRoot, outputDir: out, fixtures: ['input.txt']
  }));

  const manifest = await capture(defaultCaptureOptions(['node', 'fail.mjs'], {
    cwd: fixtureRoot, outputDir: out, fixtures: []
  }));

  assert.deepEqual(manifest.fixtures, []);
  await assert.rejects(access(path.join(out, 'fixtures/input.txt')));
  assert.deepEqual(JSON.parse(await readFile(path.join(out, 'repro.json'), 'utf8')).fixtures, []);
});

test('capture preserves an existing bundle when fixture preflight fails', async () => {
  const out = await mkdtemp(path.join(os.tmpdir(), 'bugrepro-preflight-'));
  await capture(defaultCaptureOptions(['node', 'fail.mjs'], {
    cwd: fixtureRoot, outputDir: out, fixtures: ['input.txt']
  }));
  const originalManifest = await readFile(path.join(out, 'repro.json'), 'utf8');

  await assert.rejects(capture(defaultCaptureOptions(['node', 'fail.mjs'], {
    cwd: fixtureRoot, outputDir: out, fixtures: ['missing.txt']
  })), /Requested fixture does not exist: missing\.txt/);

  assert.equal(await readFile(path.join(out, 'repro.json'), 'utf8'), originalManifest);
  assert.match(await readFile(path.join(out, 'fixtures/input.txt'), 'utf8'), /hello fixture/);
});

test('capture retains independent UTF-8 tails within the byte limit', async () => {
  const out = await mkdtemp(path.join(os.tmpdir(), 'bugrepro-capture-'));
  const script = "process.stdout.write('start-😀界'); process.stderr.write('error-界😀')";
  const manifest = await capture(defaultCaptureOptions([process.execPath, '-e', script], {
    outputDir: out,
    maxBytes: 7
  }));

  assert.equal(manifest.command.stdout, '😀界');
  assert.equal(manifest.command.stderr, '界😀');
  assert.ok(Buffer.byteLength(manifest.command.stdout, 'utf8') <= 7);
  assert.ok(Buffer.byteLength(manifest.command.stderr, 'utf8') <= 7);
  assert.doesNotMatch(manifest.command.stdout + manifest.command.stderr, /\uFFFD/);

  const saved = JSON.parse(await readFile(path.join(out, 'repro.json'), 'utf8'));
  assert.equal(saved.command.stdout, '😀界');
  assert.equal(saved.command.stderr, '界😀');
  const markdown = await readFile(path.join(out, 'REPRO.md'), 'utf8');
  assert.match(markdown, /Captured stdout\n\n```text\n😀界\n```/);
  assert.match(markdown, /Captured stderr\n\n```text\n界😀\n```/);
});

test('capture preserves ASCII tail-retention behavior', async () => {
  const out = await mkdtemp(path.join(os.tmpdir(), 'bugrepro-capture-'));
  const manifest = await capture(defaultCaptureOptions([
    process.execPath,
    '-e',
    "process.stdout.write('123456'); process.stderr.write('abcdef')"
  ], {
    outputDir: out,
    maxBytes: 4
  }));

  assert.equal(manifest.command.stdout, '3456');
  assert.equal(manifest.command.stderr, 'cdef');
});

test('capture rejects external fixtures that map to the same bundled path', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bugrepro-collision-'));
  const cwd = path.join(root, 'project');
  const first = path.join(root, 'a', 'input.txt');
  const second = path.join(root, 'b', 'input.txt');
  await mkdir(cwd);
  await mkdir(path.dirname(first));
  await mkdir(path.dirname(second));
  await writeFile(first, 'first');
  await writeFile(second, 'second');

  await assert.rejects(
    capture(defaultCaptureOptions([process.execPath, '-e', 'process.exit(1)'], {
      cwd,
      outputDir: path.join(root, 'bundle'),
      fixtures: [first, second]
    })),
    /Requested fixtures collide at fixtures\/input\.txt:.*a.*input\.txt.*b.*input\.txt/
  );
});

test('capture reports a missing requested fixture before writing a bundle', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bugrepro-missing-'));
  const outputDir = path.join(root, 'bundle');
  await assert.rejects(
    capture(defaultCaptureOptions([process.execPath, '-e', 'process.exit(1)'], {
      cwd: root,
      outputDir,
      fixtures: ['missing.txt']
    })),
    /Requested fixture does not exist: missing\.txt \(.*missing\.txt\)/
  );
  await assert.rejects(readFile(path.join(outputDir, 'repro.json')), /ENOENT/);
});
