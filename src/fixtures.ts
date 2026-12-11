import path from 'node:path';
import { promises as fs } from 'node:fs';
import { copyFilePreservingPath, listFiles, pathExists, safeRelativePath } from './fs-utils.js';

const IGNORE_FILE = '.bugreproignore';

async function readIgnoreRules(directory: string): Promise<string[]> {
  try {
    return (await fs.readFile(path.join(directory, IGNORE_FILE), 'utf8'))
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

function matchesIgnoreRule(relativePath: string, rule: string): boolean {
  const normalized = relativePath.split(path.sep).join('/');
  const pattern = rule.replace(/\\/g, '/').replace(/^\//, '').replace(/\/$/, '');
  const escaped = pattern.split('').map((character) => {
    if (character === '*') return '[^/]*';
    if (character === '?') return '[^/]';
    return '.\\^$+{}()|[]'.includes(character) ? `\\${character}` : character;
  }).join('');
  const regex = new RegExp(`(^|/)${escaped}($|/)`);
  return regex.test(normalized);
}

export async function expandFixtureInputs(cwd: string, inputs: string[]): Promise<string[]> {
  const files = new Set<string>();
  for (const input of inputs) {
    const resolved = path.resolve(cwd, input);
    if (!await pathExists(resolved)) {
      throw new Error(`Requested fixture does not exist: ${input} (${resolved})`);
    }
    const stat = await fs.stat(resolved);
    if (stat.isDirectory()) {
      const ignoreRules = await readIgnoreRules(resolved);
      const candidates = await listFiles(resolved);
      const nestedRules = new Map<string, string[]>();
      for (const file of candidates) {
        if (path.basename(file) === IGNORE_FILE) {
          const directory = path.dirname(file);
          if (directory !== resolved) nestedRules.set(directory, await readIgnoreRules(directory));
        }
      }
      for (const file of candidates) {
        const relative = path.relative(resolved, file);
        const excludedByNestedPolicy = [...nestedRules].some(([directory, rules]) =>
          (file === directory || file.startsWith(`${directory}${path.sep}`)) &&
          (file === directory || rules.some((rule) => matchesIgnoreRule(path.relative(directory, file), rule)))
        );
        if (path.basename(file) === IGNORE_FILE || ignoreRules.some((rule) => matchesIgnoreRule(relative, rule)) || excludedByNestedPolicy) continue;
        files.add(file);
      }
    } else if (stat.isFile()) {
      const directory = path.dirname(resolved);
      const relative = path.relative(directory, resolved);
      const ignoreRules = await readIgnoreRules(directory);
      if (path.basename(resolved) !== IGNORE_FILE && !ignoreRules.some((rule) => matchesIgnoreRule(relative, rule))) {
        files.add(resolved);
      }
    }
  }
  const expanded = [...files].sort();
  const destinations = new Map<string, string>();
  for (const file of expanded) {
    const bundledPath = path.join('fixtures', safeRelativePath(cwd, file));
    const previous = destinations.get(bundledPath);
    if (previous && previous !== file) {
      throw new Error(`Requested fixtures collide at ${bundledPath}: ${previous} and ${file}`);
    }
    destinations.set(bundledPath, file);
  }
  return expanded;
}

export async function copyFixtures(cwd: string, outputDir: string, inputs: string[]): Promise<Array<{ source: string; bundledPath: string; bytes: number }>> {
  const files = await expandFixtureInputs(cwd, inputs);
  const copied = [] as Array<{ source: string; bundledPath: string; bytes: number }>;
  for (const file of files) {
    const result = await copyFilePreservingPath(cwd, file, outputDir);
    copied.push({ source: path.relative(cwd, file), bundledPath: result.bundledPath, bytes: result.bytes });
  }
  return copied;
}
