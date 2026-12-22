#!/usr/bin/env node
// Single source of truth for the plugin version: package.json.
//
//   node scripts/sync-version.mjs          sync src/core.mjs, gui/plugin.toml, VERSION.txt (if present) and README.md from package.json
//   node scripts/sync-version.mjs --check  validate only (used by `npm test` and `prepublishOnly`)
//
// Must agree with package.json "version":
//   - src/core.mjs "export const VERSION = \"...\""   (runtime version used in reports and logs)
//   - gui/plugin.toml version = "..."                 (manifest read by OpenCode Desktop for the GUI part)
//   - VERSION.txt (optional local mirror; not tracked in Git and not shipped in the npm tarball)
//   - CHANGELOG.md first "## X.Y.Z — YYYY-MM-DD" section
//   - README.md status line and install commands (package@X.Y.Z and #vX.Y.Z)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG = 'opencode-ab-lab';
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const CHECK = process.argv.includes('--check');
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const paths = {
  pkg: join(ROOT, 'package.json'),
  core: join(ROOT, 'src', 'core.mjs'),
  toml: join(ROOT, 'gui', 'plugin.toml'),
  versionTxt: join(ROOT, 'VERSION.txt'),
  changelog: join(ROOT, 'CHANGELOG.md'),
  readme: join(ROOT, 'README.md'),
};

function fail(message) {
  console.error('version: ' + message);
  process.exit(1);
}
function parse(value, where) {
  const m = SEMVER.exec(value);
  if (!m) fail(`${where}: "${value}" is not X.Y.Z`);
  return m.slice(1).map(Number);
}
function compare(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const version = JSON.parse(readFileSync(paths.pkg, 'utf8')).version;
const next = parse(version, 'package.json version');

const coreRaw = readFileSync(paths.core, 'utf8');
const coreMatch = /^export const VERSION = "([^"]+)"\s*$/m.exec(coreRaw);
if (!coreMatch) fail('src/core.mjs has no `export const VERSION = "..."` line');
const oldVersion = coreMatch[1];
const prev = parse(oldVersion, 'src/core.mjs VERSION');

const tomlRaw = readFileSync(paths.toml, 'utf8');
const tomlMatch = /^version = "([^"]+)"\s*$/m.exec(tomlRaw);
if (!tomlMatch) fail('gui/plugin.toml has no `version = "..."` line');
const tomlVersion = tomlMatch[1];

const hasVersionTxt = existsSync(paths.versionTxt);
const versionTxt = hasVersionTxt ? readFileSync(paths.versionTxt, 'utf8').trim() : '';

const changelog = readFileSync(paths.changelog, 'utf8');
const firstHeadingIndex = changelog.search(/^##\s+/m);
const firstHeading = firstHeadingIndex >= 0 ? changelog.slice(firstHeadingIndex) : '';
const firstSection = /^##\s+(\d+\.\d+\.\d+)\s+[—-]\s+\d{4}-\d{2}-\d{2}/.exec(firstHeading);
if (!firstSection) fail('CHANGELOG.md has no "## X.Y.Z — YYYY-MM-DD" section');
if (firstSection[1] !== version) {
  fail(`CHANGELOG.md top section is ${firstSection[1]}, but package.json is ${version}. Add "## ${version} — YYYY-MM-DD" at the top of CHANGELOG.md first.`);
}

function readmeProblems(text) {
  const problems = [];
  const mentioned = new Set();
  for (const m of text.matchAll(new RegExp(`${escapeRegExp(PKG)}@(\\d+\\.\\d+\\.\\d+)`, 'g'))) mentioned.add(m[1]);
  for (const m of text.matchAll(/#v(\d+\.\d+\.\d+)/g)) mentioned.add(m[1]);
  for (const m of text.matchAll(/(?:public repository, version|публичный репозиторий, версия)\s+(\d+\.\d+\.\d+)/g)) mentioned.add(m[1]);
  for (const v of mentioned) {
    if (v !== version) problems.push(`README.md refers to version ${v}, expected ${version}`);
  }
  if (!text.includes(`${PKG}@${version}`)) problems.push(`README.md has no "${PKG}@${version}" install command`);
  if (!text.includes(`#v${version}`)) problems.push(`README.md has no "#v${version}" pinned-release reference`);
  return problems;
}

const readmeRaw = readFileSync(paths.readme, 'utf8');

if (CHECK) {
  const problems = [];
  if (oldVersion !== version) problems.push(`src/core.mjs VERSION is ${oldVersion}, package.json is ${version}`);
  if (tomlVersion !== version) problems.push(`gui/plugin.toml is ${tomlVersion}, package.json is ${version}`);
  if (hasVersionTxt && versionTxt !== version) problems.push(`VERSION.txt is ${versionTxt}, package.json is ${version}`);
  problems.push(...readmeProblems(readmeRaw));
  if (problems.length) {
    for (const p of problems) console.error('  - ' + p);
    fail('inconsistent versions (run "npm run version:sync")');
  }
  console.log(`version OK: ${version} (package.json = src/core.mjs VERSION = gui/plugin.toml = CHANGELOG.md = README.md${hasVersionTxt ? ' = VERSION.txt' : ''})`);
  process.exit(0);
}

if (compare(next, prev) < 0) fail(`refusing to downgrade src/core.mjs VERSION from ${oldVersion} to ${version}`);

const currentProblems = [];
if (tomlVersion !== version) currentProblems.push(`gui/plugin.toml is ${tomlVersion}, package.json is ${version}`);
if (hasVersionTxt && versionTxt !== version) currentProblems.push(`VERSION.txt is ${versionTxt}, package.json is ${version}`);
currentProblems.push(...readmeProblems(readmeRaw));
if (!currentProblems.length) {
  console.log(`version already in sync: ${version}`);
  process.exit(0);
}

// Собираем все устаревшие версии из файлов и ссылок README и заменяем их на актуальную.
const olds = new Set();
if (oldVersion !== version) olds.add(oldVersion);
if (tomlVersion !== version) olds.add(tomlVersion);
if (hasVersionTxt && versionTxt !== version) olds.add(versionTxt);
const refRe = new RegExp(
  `${escapeRegExp(PKG)}@(\\d+\\.\\d+\\.\\d+)|#v(\\d+\\.\\d+\\.\\d+)|(?:public repository, version|публичный репозиторий, версия)\\s+(\\d+\\.\\d+\\.\\d+)`,
  'g',
);
for (const m of readmeRaw.matchAll(refRe)) {
  const v = m[1] || m[2] || m[3];
  if (v && v !== version) olds.add(v);
}

let newReadme = readmeRaw;
for (const ov of olds) {
  const esc = escapeRegExp(ov);
  newReadme = newReadme.replace(new RegExp(`${escapeRegExp(PKG)}@${esc}`, 'g'), `${PKG}@${version}`);
  newReadme = newReadme.replace(new RegExp(`#v${esc}`, 'g'), `#v${version}`);
  newReadme = newReadme.replace(new RegExp(`(public repository, version\\s+)${esc}`, 'g'), `$1${version}`);
  newReadme = newReadme.replace(new RegExp(`(публичный репозиторий, версия\\s+)${esc}`, 'g'), `$1${version}`);
}
const problems = readmeProblems(newReadme);
if (problems.length) {
  for (const p of problems) console.error('  - ' + p);
  fail(`README.md is still inconsistent after syncing to ${version}`);
}

const newCore = coreRaw.replace(/^export const VERSION = "[^"]+"\s*$/m, `export const VERSION = "${version}"`);
const newToml = tomlRaw.replace(/^version = "[^"]+"\s*$/m, `version = "${version}"`);
const changed = [];
if (newCore !== coreRaw) {
  writeFileSync(paths.core, newCore);
  changed.push('src/core.mjs (VERSION)');
}
if (newToml !== tomlRaw) {
  writeFileSync(paths.toml, newToml);
  changed.push('gui/plugin.toml');
}
if (newReadme !== readmeRaw) {
  writeFileSync(paths.readme, newReadme);
  changed.push('README.md');
}
if (hasVersionTxt && versionTxt !== version) {
  writeFileSync(paths.versionTxt, `${version}\n`);
  changed.push('VERSION.txt');
}
if (!changed.length) {
  console.log(`version already in sync: ${version}`);
  process.exit(0);
}
console.log(`synced to ${version} (replaced: ${[...olds].join(', ') || '—'})`);
for (const c of changed) console.log('  ' + c);
console.log(`next: npm test, commit, tag v${version}, push, GitHub Release, npm publish`);
