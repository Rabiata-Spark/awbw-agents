// Refuses commits that contain passwords, API keys or secrets files.
//
//   node scripts/check-secrets.mjs         checks the files staged for commit (the pre-commit hook)
//   node scripts/check-secrets.mjs --all   checks every tracked file (CI)
//
// This repository is public and the harness handles AWBW account passwords and model API keys,
// which must only ever live on the user's own machine.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';

const all = process.argv.includes('--all');
const list = cmd => execSync(cmd, { encoding: 'utf8' }).split('\n').map(s => s.trim()).filter(Boolean);
const files = all ? list('git ls-files') : list('git diff --cached --name-only --diff-filter=ACMR');

const FORBIDDEN_NAMES = [
  [/(^|\/)\.env(\.(?!example$)[^/]*)?$/, 'environment file'],
  [/(^|\/)secrets\//, 'secrets folder'],
  [/\.local\.(json|ya?ml)$/, 'local config file'],
  [/(^|\/)accounts\.json$/, 'accounts file'],
  [/\.(pem|key|p12|pfx)$/, 'key file'],
];

const FORBIDDEN_CONTENT = [
  [/sk-ant-[A-Za-z0-9_-]{20,}/, 'Anthropic API key'],
  [/sk-(proj-)?[A-Za-z0-9_-]{32,}/, 'OpenAI API key'],
  [/AIza[0-9A-Za-z_-]{35}/, 'Google API key'],
  [/gh[pousr]_[A-Za-z0-9]{36,}/, 'GitHub token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/\b(password|passwd|pwd|api[_-]?key|secret|token)\b["']?\s*[:=]\s*["'][^"'\s<>{}$]{6,}["']/i, 'hard-coded credential'],
  [/PHPSESSID=[A-Za-z0-9]{16,}/, 'AWBW session cookie'],
];

// Lines may opt out with this marker when they hold an obviously fake example value.
const ALLOW = 'secret-check: allow';
const SELF = 'scripts/check-secrets.mjs';
const problems = [];

for (const file of files) {
  if (file === SELF) continue;
  for (const [re, what] of FORBIDDEN_NAMES) if (re.test(file)) problems.push(file + ': ' + what + ' must not be committed');
  if (!existsSync(file) || statSync(file).size > 2_000_000) continue;
  const text = readFileSync(file, 'utf8');
  if (text.includes('\u0000')) continue; // binary
  text.split('\n').forEach((line, i) => {
    if (line.includes(ALLOW)) return;
    for (const [re, what] of FORBIDDEN_CONTENT) if (re.test(line)) problems.push(file + ':' + (i + 1) + ': looks like a ' + what);
  });
}

if (problems.length) {
  console.error('Secret check failed:\n  ' + problems.join('\n  '));
  console.error('\nRemove the secret (and rotate it if it was real). If a line is a fake example, end it with: ' + ALLOW);
  process.exit(1);
}
console.log('Secret check passed (' + files.length + ' file' + (files.length === 1 ? '' : 's') + ').');
