import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { OFFLINE, runTaigent } from './support/harness.ts';

// Headless wrapper: tools/taiga/run-skill.ps1 and run-skill.sh build one `omp -p` / `claude -p` / `codex exec` command
// from the shared allowlist (tools/taiga/allowlist.txt). Tests only use `--dry-run`, which prints the command (a JSON
// array of arguments) instead of launching an agent. Codex's shell parity lives in .codex/rules/taigent.rules
// (execpolicy) and .codex/hooks/taigent-shell-guard.mjs (PreToolUse hook), OMP's in the extension
// tools/taiga/omp-guard.mjs, all checked here against the allowlist.

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const ALLOWLIST = join(REPO_ROOT, 'tools/taiga/allowlist.txt');
const CODEX_RULES = join(REPO_ROOT, '.codex/rules/taigent.rules');
const SHELL_GUARD = '.codex/hooks/taigent-shell-guard.mjs';
const GUARD_HOOK = `hooks.PreToolUse=[{matcher='^Bash$',hooks=[{type='command',command='node ${SHELL_GUARD}',timeout=30}]}]`;
const OMP_GUARD = 'tools/taiga/omp-guard.mjs';

/** Taiga MCP tools that only read (taiga-mcp-server@1.9.20). */
const MCP_READ_TOOLS = [
  'listProjects', 'getProject', 'listEpics', 'getEpic', 'listUserStories', 'getUserStory', 'listIssues', 'getIssue',
  'listMilestones', 'getMilestone', 'getMilestoneStats', 'getIssuesByMilestone', 'listComments', 'listAttachments',
  'listWikiPages', 'getWikiPage', 'advancedSearch', 'queryHelp', 'validateQuery',
];

/** Every other tool of taiga-mcp-server@1.9.20: it writes, logs in, or is banned (conventions §10). */
const MCP_WRITE_TOOLS = [
  'addComment', 'addIssueToSprint', 'assignIssue', 'assignUserStoryToSprint', 'authenticate', 'batchCreateIssues',
  'batchCreateTasks', 'batchCreateUserStories', 'createEpic', 'createIssue', 'createMilestone', 'createTask',
  'createUserStory', 'createWikiPage', 'deleteAttachment', 'deleteComment', 'deleteWikiPage', 'downloadAttachment',
  'editComment', 'linkStoryToEpic', 'unlinkStoryFromEpic', 'updateEpic', 'updateIssueStatus', 'updateUserStoryStatus',
  'updateWikiPage', 'uploadAttachment', 'watchWikiPage',
];

/**
 * The taigent commands headless runs allow. `review resolve` lets taiga-plan-backlog answer review comments
 * unattended; the other review subcommands (verdicts, new comments) are the reviewer's and never allowed.
 */
const TAIGENT_COMMANDS = ['validate', 'plan', 'apply', 'bootstrap', 'upload', 'tickets', 'status', 'comment', 'due', 'show', 'preview', 'projects', 'report', 'snapshot', 'adopt', 'pull', 'metrics', 'trace', 'review resolve'];
const REVIEWER_COMMANDS = ['npx taigent review approve --project vigo-auth AUTH', 'npx taigent review request-changes --project vigo-auth AUTH -- why', 'npx taigent review comment --project vigo-auth AUTH -- why'];

function parseAllowlist(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

async function readAllowlist(): Promise<string[]> {
  return parseAllowlist(await readFile(ALLOWLIST, 'utf8'));
}

/** Tool names in the first column of the banned-tools table, section 10 of docs/taiga/conventions.md. */
async function bannedTools(): Promise<string[]> {
  const doc = await readFile(join(REPO_ROOT, 'docs/taiga/conventions.md'), 'utf8');
  const section = /^## 10\..*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(doc)?.[1] ?? '';
  const rows = section.split(/\r?\n/).filter((line) => line.startsWith('| `'));
  return rows.flatMap((row) => [...row.split('|')[1]!.matchAll(/`([A-Za-z]+)`/g)].map((match) => match[1]!));
}

test('the headless allowlist pre-approves Taiga MCP read tools and taigent commands only', async () => {
  const rules = await readAllowlist();
  const banned = await bannedTools();
  assert.ok(banned.includes('linkStoryToEpic') && banned.includes('batchCreateTasks') && banned.includes('deleteAttachment'), banned.join(', '));

  const mcp = rules.filter((rule) => rule.startsWith('mcp__'));
  assert.deepEqual(new Set(mcp), new Set(MCP_READ_TOOLS.map((tool) => `mcp__taiga__${tool}`)));
  for (const tool of [...MCP_WRITE_TOOLS, ...banned]) assert.ok(!mcp.includes(`mcp__taiga__${tool}`), `allowlist has ${tool}`);

  const shell = rules.filter((rule) => !rule.startsWith('mcp__'));
  assert.deepEqual(shell, [
    ...TAIGENT_COMMANDS.map((command) => `Bash(npx taigent ${command} *)`),
    ...TAIGENT_COMMANDS.map((command) => `PowerShell(npx taigent ${command} *)`),
  ]);
  // A verdict or a new comment is the reviewer's: an unattended run never records one.
  for (const rule of shell) assert.doesNotMatch(rule, /npx taigent review (approve|request-changes|comment)\b/, rule);
});

test('the Codex execpolicy rule allows exactly the taigent commands of the allowlist', async () => {
  const rules = await readFile(CODEX_RULES, 'utf8');
  const patterns = [...rules.matchAll(/^\s*pattern = (.+),$/gm)].map((match) => JSON.parse(match[1]!) as unknown);
  const commands = (await readAllowlist()).flatMap((rule) => /^(?:Bash|PowerShell)\(npx taigent ([\w ]+?) \*\)$/.exec(rule)?.[1] ?? []);
  const single = [...new Set(commands.filter((command) => !command.includes(' ')))];
  const multi = [...new Set(commands.filter((command) => command.includes(' ')))];

  // One rule for the one-word commands, one per subcommand (execpolicy patterns match word by word).
  assert.deepEqual(patterns, [['npx', 'taigent', single], ...multi.map((command) => ['npx', 'taigent', ...command.split(' ')])]);
  assert.deepEqual(multi, ['review resolve']);
  assert.equal([...rules.matchAll(/prefix_rule\(/g)].length, patterns.length, 'one prefix_rule per pattern');
  for (const command of REVIEWER_COMMANDS) assert.ok(rules.includes(`"${command.split(' -- ')[0]}`), `${command}: a not_match example`);
  assert.match(rules, /decision = "allow"/);
});

async function runGuard(stdin: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const child = spawn(process.execPath, [join(REPO_ROOT, SHELL_GUARD)], { cwd: REPO_ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
  child.stdin.end(stdin);
  const [code] = (await once(child, 'close')) as [number | null];
  return { code, stdout, stderr };
}

const hookInput = (command: unknown): string =>
  JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: REPO_ROOT });

test('the Codex shell guard lets through the allowlist taigent commands, run on their own', async () => {
  for (const command of [
    ...TAIGENT_COMMANDS.map((name) => `npx taigent ${name} --project vigo-auth`),
    'npx taigent apply --project vigo-auth --yes',
    'npx taigent adopt --project vigo-auth --ref 84 --key AUTH-LOGIN --json',
    '  npx  taigent plan --project "vigo auth" --json ',
    'npx taigent validate',
  ]) {
    const result = await runGuard(hookInput(command));
    assert.deepEqual(result, { code: 0, stdout: '', stderr: '' }, command);
  }
});

test('the Codex shell guard blocks every other command (exit 2 with the reason on stderr)', async () => {
  for (const command of [
    'npm test',
    'npx taigent skills check',
    'npx -y taigent plan --project vigo-auth',
    'npx taigentx plan',
    'echo npx taigent plan',
    'npx taigent plan --project vigo-auth && rm -rf ~',
    'npx taigent plan --project vigo-auth; Remove-Item -Recurse .',
    'npx taigent plan --project vigo-auth | tee out.txt',
    'npx taigent plan --project vigo-auth > out.txt',
    'npx taigent plan --project $(whoami)',
    'npx taigent plan --project `whoami`',
    'npx taigent plan --project $env:TAIGA_PASSWORD',
    'npx taigent plan --project vigo-auth\nrm -rf ~',
    'npx taigent upload --project vigo-auth docs/*',
    ...REVIEWER_COMMANDS,
    '',
  ]) {
    const result = await runGuard(hookInput(command));
    assert.equal(result.code, 2, JSON.stringify(command));
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^Blocked: headless runs allow only these commands, each run on its own: `npx taigent validate \.\.\.`, `npx taigent plan \.\.\.`/);
  }
  for (const stdin of [hookInput(['npx', 'taigent', 'plan']), JSON.stringify({ tool_input: {} }), 'not json']) {
    const result = await runGuard(stdin);
    assert.equal(result.code, 2, stdin);
    assert.match(result.stderr, /^Blocked: /);
  }
});

type ToolCallHandler = (event: { toolName: string; input: Record<string, unknown> }) => Promise<{ block: true; reason: string } | undefined>;

/** The `tool_call` handler the OMP guard extension registers, loaded the way OMP loads it: by path, untyped JS. */
async function ompGuard(): Promise<ToolCallHandler> {
  const module = (await import(new URL(`../${OMP_GUARD}`, import.meta.url).href)) as { default: (pi: unknown) => void };
  let handler: ToolCallHandler | undefined;
  module.default({ on: (event: string, fn: ToolCallHandler) => event === 'tool_call' && (handler = fn) });
  assert.ok(handler, 'the extension registers a tool_call handler');
  return handler;
}

// OMP registers MCP tools lowercased under `mcp__<server>_<tool>`, and may mount them as `xd://` devices written to.
test('the OMP guard allows workspace file tools, the allowlist taigent commands and the Taiga MCP read tools only', async () => {
  const guard = await ompGuard();
  const banned = await bannedTools();
  const allowed = [
    { toolName: 'read', input: { path: 'taiga/vigo-auth/backlog.yaml' } },
    { toolName: 'edit', input: { path: 'taiga/vigo-auth/backlog.yaml' } },
    { toolName: 'write', input: { path: 'taiga/vigo-auth/review.yaml', content: '' } },
    { toolName: 'bash', input: { command: 'npx taigent plan --project vigo-auth' } },
    { toolName: 'bash', input: { command: 'npx taigent review resolve --project vigo-auth AUTH c1 -- Đã sửa' } },
    ...MCP_READ_TOOLS.map((tool) => ({ toolName: `mcp__taiga_${tool.toLowerCase()}`, input: {} })),
    { toolName: 'write', input: { path: 'xd://mcp__taiga_listprojects', content: '{}' } },
  ];
  const blocked = [
    { toolName: 'bash', input: { command: 'npm test' } },
    ...REVIEWER_COMMANDS.map((command) => ({ toolName: 'bash', input: { command } })),
    { toolName: 'bash', input: { command: 'npx taigent plan --project vigo-auth && rm -rf ~' } },
    { toolName: 'bash', input: { command: 'npx taigent plan --project vigo-auth', name: 'svc' } },
    { toolName: 'bash', input: {} },
    ...['eval', 'task', 'browser', 'web_search', 'computer'].map((toolName) => ({ toolName, input: {} })),
    ...[...MCP_WRITE_TOOLS, ...banned].map((tool) => ({ toolName: `mcp__taiga_${tool.toLowerCase()}`, input: {} })),
    { toolName: 'write', input: { path: 'xd://mcp__taiga_createissue', content: '{}' } },
    { toolName: 'write', input: { path: 'xd://retain', content: '{}' } },
  ];
  for (const call of allowed) assert.equal(await guard(call), undefined, JSON.stringify(call));
  for (const call of blocked) {
    const result = await guard(call);
    assert.equal(result?.block, true, JSON.stringify(call));
    assert.match(result.reason, /^Blocked: /);
  }
});

interface Shell {
  name: string;
  command: string;
  args: string[];
}

const SHELLS: Shell[] = [
  {
    name: 'PowerShell',
    command: process.platform === 'win32' ? 'powershell.exe' : 'pwsh',
    args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(REPO_ROOT, 'tools/taiga/run-skill.ps1')],
  },
  { name: 'sh', command: 'sh', args: [join(REPO_ROOT, 'tools/taiga/run-skill.sh')] },
];

function available(shell: Shell): boolean {
  return !spawnSync(shell.command, shell.name === 'sh' ? ['-c', 'exit 0'] : ['-NoProfile', '-Command', 'exit 0']).error;
}

interface ScriptResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

async function runScript(shell: Shell, args: string[], cwd = REPO_ROOT): Promise<ScriptResult> {
  const child = spawn(shell.command, [...shell.args, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
  const [code] = (await once(child, 'close')) as [number | null];
  return { code, stdout, stderr };
}

/** The command a `--dry-run` prints: a JSON array of arguments. */
async function dryRun(shell: Shell, args: string[]): Promise<string[]> {
  const result = await runScript(shell, ['--dry-run', ...args]);
  assert.equal(result.code, 0, `${result.stdout}${result.stderr}`);
  return JSON.parse(result.stdout) as string[];
}

for (const shell of SHELLS) {
  const skip = available(shell) ? false : `${shell.command} is not installed`;

  // Print mode answers no approval prompt: every call is approved, and the guard extension is what limits the tools.
  test(`${shell.name}: omp runs the skill as a /skill: command under the guard extension`, { skip }, async () => {
    const command = await dryRun(shell, ['omp', 'taiga-plan-backlog', 'docs/specs/auth.md', 'for vigo-auth']);

    assert.deepEqual(command, [
      'omp', '-p', '--mode', 'json', '--approval-mode', 'yolo', '-e', OMP_GUARD, '/skill:taiga-plan-backlog docs/specs/auth.md for vigo-auth',
    ]);
  });

  // acceptEdits: workspace edits pass, every other tool needs the allowlist (else denied in -p), whatever the
  // user's default mode (e.g. `auto`, which would let unlisted commands run) says.
  test(`${shell.name}: claude runs the skill as a slash command, edits allowed, other tools only from the allowlist`, { skip }, async () => {
    const command = await dryRun(shell, ['claude', 'taiga-plan-backlog', 'docs/specs/auth.md', 'for vigo-auth']);

    assert.deepEqual(command, [
      'claude', '-p', '/taiga-plan-backlog docs/specs/auth.md for vigo-auth',
      '--output-format', 'json',
      '--permission-mode', 'acceptEdits',
      '--allowedTools', ...(await readAllowlist()),
    ]);
  });

  // codex exec runs with approval policy `never`: the hook blocks non-allowlist shell commands, the execpolicy rule
  // runs the taigent ones outside the sandbox, and approvals_reviewer/features.hooks are pinned against personal config.
  test(`${shell.name}: codex exec mentions the skill, limits the shell to taigent and exposes only the MCP read tools`, { skip }, async () => {
    const command = await dryRun(shell, ['codex', 'taiga-plan-backlog', 'docs/specs/auth.md']);
    const readTools = (await readAllowlist()).filter((rule) => rule.startsWith('mcp__taiga__')).map((rule) => `'${rule.slice('mcp__taiga__'.length)}'`);

    assert.deepEqual(command, [
      'codex', 'exec', '--sandbox', 'workspace-write', '--dangerously-bypass-hook-trust', '--json',
      '-c', `approvals_reviewer='user'`,
      '-c', 'features.hooks=true',
      '-c', GUARD_HOOK,
      '-c', `mcp_servers.taiga.enabled_tools=[${readTools.join(',')}]`,
      '-c', `mcp_servers.taiga.default_tools_approval_mode='approve'`,
      '$taiga-plan-backlog docs/specs/auth.md',
    ]);
  });

  test(`${shell.name}: --output-format text drops the JSON output flags`, { skip }, async () => {
    const omp = await dryRun(shell, ['--output-format', 'text', 'omp', 'taiga-plan-backlog']);
    const claude = await dryRun(shell, ['--output-format', 'text', 'claude', 'taiga-plan-backlog']);
    const codex = await dryRun(shell, ['--output-format', 'text', 'codex', 'taiga-plan-backlog']);

    assert.deepEqual(omp.slice(0, 4), ['omp', '-p', '--mode', 'text']);
    assert.deepEqual(claude.slice(0, 5), ['claude', '-p', '/taiga-plan-backlog', '--output-format', 'text']);
    assert.ok(!codex.includes('--json'), codex.join(' '));
    assert.equal(codex.at(-1), '$taiga-plan-backlog');
  });

  test(`${shell.name}: an unknown agent is a usage error (exit 2) naming the valid agents`, { skip }, async () => {
    const result = await runScript(shell, ['--dry-run', 'gemini', 'taiga-plan-backlog']);

    assert.equal(result.code, 2, `${result.stdout}${result.stderr}`);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /unknown agent 'gemini'.*omp.*claude.*codex/);
  });

  test(`${shell.name}: a skill missing from .agents/skills is a usage error (exit 2)`, { skip }, async () => {
    for (const skill of ['taiga-nope', '../docs', 'Taiga-Plan-Backlog']) {
      const result = await runScript(shell, ['--dry-run', 'claude', skill]);

      assert.equal(result.code, 2, `${skill}: ${result.stdout}${result.stderr}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, new RegExp(`unknown skill '${skill.replaceAll('.', '\\.')}'.*\\.agents/skills`));
    }
  });

  test(`${shell.name}: missing arguments, an unknown option or output format is a usage error (exit 2)`, { skip }, async () => {
    for (const args of [[], ['claude'], ['--verbose', 'claude', 'taiga-plan-backlog'], ['--output-format', 'xml', 'claude', 'taiga-plan-backlog'], ['--output-format']]) {
      const result = await runScript(shell, ['--dry-run', ...args]);

      assert.equal(result.code, 2, `${args.join(' ')}: ${result.stdout}${result.stderr}`);
      assert.match(result.stderr, /usage: run-skill/);
    }
  });

  // Another repository runs the wrapper in node_modules/taigent: the repository is the current directory, not the
  // folder the script sits in.
  test(`${shell.name}: a copy of the wrapper run in a repository set up by taigent setup --project uses that repository's skills and allowlist`, { skip }, async (t) => {
    const work = await mkdtemp(join(tmpdir(), 'taigent-run-skill-'));
    t.after(() => rm(work, { recursive: true, force: true }));
    const repo = join(work, 'repo');
    await mkdir(repo);
    // Its own config directory: setup looks for a stored login, never the developer's.
    const setup = await runTaigent(['setup', '--project'], { env: { ...OFFLINE, TAIGENT_CONFIG_DIR: join(work, 'config'), TAIGENT_CREDENTIAL_STORE: 'file' }, cwd: repo });
    assert.equal(setup.code, 0, setup.stderr);
    // The repository's own allowlist, distinguishable from taigent's: one rule fewer.
    const repoAllowlist = join(repo, 'tools/taiga/allowlist.txt');
    const rules = parseAllowlist(await readFile(repoAllowlist, 'utf8')).slice(0, -1);
    await writeFile(repoAllowlist, `${rules.join('\n')}\n`);
    // The bundle holds the scripts only, so a skill or rule read from beside them would fail the run.
    const script = shell.args.at(-1)!;
    const copy = join(work, 'bundle', 'tools', 'taiga', script.replace(/^.*[\\/]/, ''));
    await mkdir(dirname(copy), { recursive: true });
    await cp(script, copy);
    const copied: Shell = { ...shell, args: [...shell.args.slice(0, -1), copy] };

    const result = await runScript(copied, ['--dry-run', 'claude', 'taiga-plan-backlog', 'docs/spec.md'], repo);

    assert.equal(result.code, 0, `${result.stdout}${result.stderr}`);
    assert.deepEqual(JSON.parse(result.stdout), [
      'claude', '-p', '/taiga-plan-backlog docs/spec.md', '--output-format', 'json', '--permission-mode', 'acceptEdits', '--allowedTools', ...rules,
    ]);
  });

  test(`${shell.name}: a repository without the allowlist is a usage error (exit 2) naming taigent setup --project`, { skip }, async (t) => {
    const repo = await mkdtemp(join(tmpdir(), 'taigent-run-skill-'));
    t.after(() => rm(repo, { recursive: true, force: true }));
    await mkdir(join(repo, '.agents/skills/taiga-plan-backlog'), { recursive: true });
    await writeFile(join(repo, '.agents/skills/taiga-plan-backlog/SKILL.md'), '---\nname: taiga-plan-backlog\n---\n');

    const result = await runScript(shell, ['--dry-run', 'claude', 'taiga-plan-backlog'], repo);

    assert.equal(result.code, 2, `${result.stdout}${result.stderr}`);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /allowlist\.txt.*taigent setup --project/);
  });

  test(`${shell.name}: omp in a repository without the OMP guard is a usage error (exit 2) naming taigent setup --project`, { skip }, async (t) => {
    const repo = await mkdtemp(join(tmpdir(), 'taigent-run-skill-'));
    t.after(() => rm(repo, { recursive: true, force: true }));
    await mkdir(join(repo, '.agents/skills/taiga-plan-backlog'), { recursive: true });
    await writeFile(join(repo, '.agents/skills/taiga-plan-backlog/SKILL.md'), '---\nname: taiga-plan-backlog\n---\n');
    await mkdir(join(repo, 'tools/taiga'), { recursive: true });
    await cp(ALLOWLIST, join(repo, 'tools/taiga/allowlist.txt'));

    const result = await runScript(shell, ['--dry-run', 'omp', 'taiga-plan-backlog'], repo);

    assert.equal(result.code, 2, `${result.stdout}${result.stderr}`);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /omp-guard\.mjs.*taigent setup --project/);
  });
}

test('the PowerShell and sh wrappers build the same command from the same arguments', async (t) => {
  if (!SHELLS.every(available)) return t.skip('needs both PowerShell and sh');
  for (const args of [['omp', 'taiga-plan-backlog', 'spec.md', 'for vigo-auth'], ['claude', 'taiga-apply-backlog', 'vigo-auth'], ['--output-format', 'text', 'codex', 'taiga-plan-backlog', 'spec.md']]) {
    const [powershell, sh] = await Promise.all(SHELLS.map((shell) => dryRun(shell, args)));
    assert.deepEqual(powershell, sh);
  }
});
