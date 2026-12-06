// The package: what `npm install -D github:sondoquang/taigent` (or, once published, `npm i -g taigent`) installs must hold
// the CLI build, everything `taigent setup --project` copies and every doc the shipped skills and headless kit cite.
// Checked on the real `npm pack` file list.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { OFFLINE, runTaigent } from './support/harness.ts';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const PACKAGE = JSON.parse(await readFile(join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
/** Files `setup --project` writes that it generates rather than copies from the package. */
const GENERATED = ['.mcp.json', '.codex/config.toml', 'package.json', '.gitignore'];
/** The vendored engineering skills `setup --project` installs: the skills-lock.json entries from mattpocock/skills. */
const LOCK = JSON.parse(await readFile(join(REPO_ROOT, 'skills-lock.json'), 'utf8')) as { skills: Record<string, { source: string }> };
const VENDORED = Object.keys(LOCK.skills).filter((name) => LOCK.skills[name]!.source === 'mattpocock/skills').sort();

/** `npm pack --dry-run` of the repository (runs `prepare`): the paths the package holds. */
async function packedFiles(): Promise<string[]> {
  const npm = process.env.npm_execpath;
  const args = ['pack', '--dry-run', '--json'];
  const { stdout } = npm
    ? await promisify(execFile)(process.execPath, [npm, ...args], { cwd: REPO_ROOT, maxBuffer: 16 * 1024 * 1024 })
    : await promisify(execFile)('npm', args, { cwd: REPO_ROOT, shell: true, maxBuffer: 16 * 1024 * 1024 });
  const [pack] = JSON.parse(stdout.slice(stdout.indexOf('['))) as [{ files: { path: string }[] }];
  return pack.files.map(({ path }) => path.replaceAll('\\', '/'));
}

test('npm builds the CLI when it installs taigent from GitHub or packs it, and runs no other install script', () => {
  for (const script of ['preinstall', 'install', 'postinstall']) assert.equal(PACKAGE.scripts[script], undefined, script);
  assert.equal(PACKAGE.scripts.prepare, 'npm run build');
});

test('the package holds the CLI build, everything setup --project copies and every doc the shipped skills and kit cite', async (t) => {
  const files = new Set(await packedFiles());
  assert.ok(files.has('bin/taigent.js'));
  assert.ok(files.has('dist/cli.js'), 'dist/cli.js');

  const empty = await mkdtemp(join(tmpdir(), 'taigent-package-'));
  t.after(() => rm(empty, { recursive: true, force: true }));
  // Its own config directory: setup looks for a stored login, never the developer's.
  const setup = await runTaigent(['setup', '--project', '--dry-run', '--json'], { env: { ...OFFLINE, TAIGENT_CONFIG_DIR: join(empty, '.config') }, cwd: empty });
  const report = setup.json<{ files: { path: string }[]; vendoredSkills: string[] }>();
  assert.deepEqual(report.vendoredSkills, VENDORED);
  // setup reads the vendored list from skills-lock.json at run time.
  assert.ok(files.has('skills-lock.json'), 'skills-lock.json is not in the package');
  const copied = report.files.map(({ path }) => path).filter((path) => !GENERATED.includes(path));
  assert.ok(copied.some((path) => path.startsWith('.agents/skills/')), setup.stdout);
  for (const name of VENDORED) assert.ok(copied.includes(`.claude/skills/${name}/SKILL.md`), `${name} (vendored) is not installed by setup --project`);
  for (const path of copied) {
    // The vendored skills' notice is written into each skills directory from the package root.
    const source = path.endsWith('/THIRD_PARTY_NOTICES.md') ? 'THIRD_PARTY_NOTICES.md' : path.replace(/^\.claude\/skills\//, '.agents/skills/');
    assert.ok(files.has(source), `${source} (copied by setup --project) is not in the package`);
  }

  const cited = new Set<string>();
  for (const file of files) {
    if (!/^(\.agents|tools|\.codex)\//.test(file)) continue;
    // A vendored skill's docs/ paths are the project's own docs (e.g. setup-matt-pocock-skills writes docs/agents/).
    if (VENDORED.some((name) => file.startsWith(`.agents/skills/${name}/`))) continue;
    for (const [doc] of (await readFile(join(REPO_ROOT, file), 'utf8')).matchAll(/docs\/[\w./-]*\w\.md/g)) cited.add(doc);
  }
  assert.ok(cited.has('docs/cli.md'), [...cited].join(', '));
  for (const doc of cited) {
    const exists = await access(join(REPO_ROOT, doc)).then(() => true, () => false);
    // Example paths (e.g. a project's own docs/specs/auth.md) are not taigent docs.
    if (exists) assert.ok(files.has(doc), `${doc} (cited by a shipped skill or the kit) is not in the package`);
  }
});
