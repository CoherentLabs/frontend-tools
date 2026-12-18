#!/usr/bin/env node
import { cancel, confirm, isCancel, spinner, note, outro, log, intro, select, multiselect } from '@clack/prompts';
import detectIndent from 'detect-indent';
import fs from 'node:fs'
import path from 'node:path'
import { exec } from 'node:child_process'
import { parseArgs, promisify } from 'node:util'
import { printHelp } from './help.js';
import {
  compareVersions,
  findComponentId,
  versionOf,
  touchedDirs,
  CHANGELOG_URL,
  SETUP_URL,
  MAX_LISTED_COMPONENTS,
  findInstalledComponent,
  missingSetupSteps,
  plural,
  matchesHash,
  recordOf,
  closureOf,
} from './helpers.js';
import {
  COMMANDS,
  type Boot,
  type Command,
  type ComponentEntry,
  type Context,
  type Decision,
  type ErrorCode,
  type GameFacePackageJson,
  type InstallResult,
  type NpmResult,
  type Outcome,
  type PackageJsonInfo,
  type Registry,
  type StatusResult,
  type TrackResult,
} from './types.js';

const execAsync = promisify(exec)
const REPO = 'CoherentLabs/Gameface-UI';
const ORIGIN_OVERRIDE = process.env.GAMEFACE_REGISTRY_URL;
/** The registry of a release, or of the newest one when no release is given. */
function registryUrl(release?: string): string {
  if (ORIGIN_OVERRIDE) return release ? `${ORIGIN_OVERRIDE}/${release}/registry.json` : `${ORIGIN_OVERRIDE}/registry.json`;
  return release
    ? `https://github.com/${REPO}/releases/download/v${release}/registry.json`
    // `releases/latest` always resolves to the newest published release
    : `https://github.com/${REPO}/releases/latest/download/registry.json`;
}
// Files come from the tag the registry names, so a run is one consistent snapshot
function filesBaseUrl(registry: Registry): string {
  const ref = registry.tag ?? `v${registry.version}`;
  return ORIGIN_OVERRIDE ?? `https://raw.githubusercontent.com/${REPO}/${ref}`;
}

/** Read from the raw args, so even a run whose flags fail to parse can answer in JSON. */
const JSON_MODE = process.argv.slice(2).includes('--json');

const noop = () => {};
/**
 * Everything shown to a person goes through `ui`. With --json all of it is
 * silent, so stdout carries only the one JSON object.
 */
const ui = JSON_MODE
  ? {
      intro: noop, outro: noop, cancel: noop, note: noop, print: noop, help: noop,
      log: { info: noop, success: noop, warn: noop, error: noop, message: noop },
      spinner: () => ({ start: noop, stop: noop, message: noop, error: noop }),
    }
  : { intro, outro, cancel, note, print: console.log, help: printHelp, log, spinner };

function printJson(value: object) {
  console.log(JSON.stringify(value, null, 2));
}

/** With --json, prints the error a failed run ends with. Without it, does nothing: the caller has told the person via `ui`. */
function reportJsonError(code: ErrorCode, message: string) {
  if (JSON_MODE) printJson({ ok: false, error: { code, message } });
}

/** Stops the run before anything is written: Ctrl+C at a question, or a question with no terminal to answer it. */
class Abort extends Error {}

/** Asks a question. With no terminal, or on Ctrl+C, the whole run stops. */
async function ask<T>(prompt: () => Promise<T | symbol>): Promise<T> {
  if (!process.stdin.isTTY) {
    ui.log.error('This needs an answer, but there is no terminal. Pass --yes to go ahead without questions.');
    throw new Abort();
  }
  const answer = await prompt();
  if (isCancel(answer)) {
    ui.cancel('Aborted.');
    throw new Abort();
  }
  return answer;
}

async function fetchRegistry(release?: string): Promise<Registry> {
  const res = await fetch(registryUrl(release));
  if (!res.ok) throw new Error(`${release ? `v${release}: ` : ''}${res.status} ${res.statusText}`);
  return await res.json() as Registry;
}

/**
 * Fetches the latest registry, plus the registry of every other release
 * package.json records, so edits can be checked against what each release shipped.
 */
async function fetchRegistries(installedComponents: PackageJsonInfo['installedComponents']) {
  const spin = ui.spinner();
  spin.start('Fetching component registry...');

  try {
    const registry = await fetchRegistry();
    const releases = new Map([[registry.version, registry]]);
    const recorded = new Set(Object.values(installedComponents).map(e => recordOf(e).release));

    await Promise.all([...recorded].map(async release => {
      if (release === null || releases.has(release)) return;
      // Only the latest registry is required. Without an older one, edits against it can't be checked.
      try {
        releases.set(release, await fetchRegistry(release));
      } catch {}
    }));

    spin.stop(`Gameface UI v${registry.version}`);
    return { registry, releases };
  } catch (err: any) {
    spin.stop();
    throw new Error(
      `Could not fetch the registry (${err.message}).\n` +
      `Check your internet connection and try again. If the problem persists, ` +
      `submit an issue at https://github.com/${REPO}/issues.`
    );
  }
}

function findProjectRoot(startDir: string): string {
  let dir = startDir;

  while (true) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;

    const parent = path.dirname(dir);

    // No package.json at all: not a project. Can't proceed.
    if (parent === dir) {
      ui.print('No package.json found. Start a GamefaceUI or SolidJS project first:');
      ui.print('  npm create gameface-app my-app');
      reportJsonError('no-project', 'No package.json found. Start a GamefaceUI or SolidJS project first: npm create gameface-app my-app');
      process.exit(1);
    }

    dir = parent;
  }
}

function getPackageJson(): PackageJsonInfo {
  const root = findProjectRoot(process.cwd());
  const pkgPath = path.join(root, 'package.json');
  const raw = fs.readFileSync(pkgPath, 'utf-8')
  let packageJson: GameFacePackageJson;
  try {
    packageJson = JSON.parse(raw);
  } catch (err: any) {
    const message = `${pkgPath} is not valid JSON: ${err.message}`;
    ui.print(message);
    reportJsonError('invalid-package-json', message);
    process.exit(1);
  }
  const { indent } = detectIndent(raw);

  const hasSolid = packageJson.dependencies?.['solid-js'] ?? packageJson.devDependencies?.['solid-js'];
  if (!hasSolid) {
    ui.print('Gameface UI components require a SolidJS project. Start a new project with:');
    ui.print('  npm create gameface-app my-app');
    reportJsonError('not-solid', 'Gameface UI components require a SolidJS project. Start a new project with: npm create gameface-app my-app');
    process.exit(1);
  }

  if (!packageJson['gameface-ui-components']) {
    packageJson['gameface-ui-components'] = {};
  }

  return { 
    pkgPath, 
    packageJson, 
    installedComponents: packageJson['gameface-ui-components'], 
    indent,
    missingSetup: missingSetupSteps(root)
  }
}

const isValidCommand = (v: string): v is Command => (COMMANDS as readonly string[]).includes(v);

/** Bad arguments: clack's cancel line (plus the help, when asked), or the JSON error. */
function invalidInput(message: string, showHelp = false) {
  ui.cancel(message);
  if (showHelp) ui.help();
  reportJsonError('invalid-input', message);
}

function validateInput(command: string, names: string[]): Command | null {
  const cmd = command?.toLowerCase();

  if (!cmd || !isValidCommand(cmd)) {
    invalidInput(command ? `Unknown command: ${command}` : 'Please provide a command.', true);
    return null;
  }

  if (cmd === 'add' && names.length === 0) {
    invalidInput('Please provide a component name to add.');
    return null;
  }
  return cmd;
}

/**
 * Whether an installed component's own files differ from what its recorded
 * release shipped. A deleted file counts as an edit. null when that can't be
 * checked: a plain-version entry has no release to compare with, or its
 * release's registry couldn't be fetched.
 */
function isEdited(ctx: Context, name: string): boolean | null {
  const { releases, pkg: { installedComponents, pkgPath } } = ctx;
  const installedName = findInstalledComponent(installedComponents, name);
  if (!installedName) return false;

  const { version, release } = recordOf(installedComponents[installedName]);
  // `track` records a component whose files matched no release as plain 0.0.0
  if (release === null) return version === '0.0.0' ? true : null;

  const entries = releases.get(release)?.entries;
  if (!entries) return null;
  const id = findComponentId(installedName, entries);
  if (!id) return null;

  return !allFilesMatch(path.dirname(pkgPath), entries[id].files);
}

/**
 * The edits writing `rootId` would overwrite: the ids of edited components in
 * its closure, and of the ones whose edits can't be checked.
 */
function editsOf(ctx: Context, rootId: string): { edited: string[]; unchecked: string[] } {
  const edited: string[] = [];
  const unchecked: string[] = [];

  for (const id of closureOf(ctx.entries, [rootId])) {
    const entry = ctx.entries[id];
    if (entry.kind === 'lib') continue;

    const state = isEdited(ctx, entry.name);
    if (state === null) unchecked.push(id);
    else if (state) edited.push(id);
  }

  return { edited, unchecked };
}

/**
 * A name the registry doesn't have. If package.json records it, it was removed
 * from Gameface UI: skipped, its files left alone. Otherwise it's a typo.
 */
function notInRegistry(ctx: Context, name: string): Decision {
  if (findInstalledComponent(ctx.pkg.installedComponents, name)) {
    ui.log.info(`${name} is deprecated. Its files are left as they are.`);
    return { status: 'skip', name, reason: 'deprecated' };
  }

  ui.log.error(`${name} is not a valid component.`);
  return { status: 'error', name, reason: 'unknown' };
}

async function decideAdd(ctx: Context, name: string): Promise<Decision> {
  const { entries, pkg: { installedComponents } } = ctx;

  const id = findComponentId(name, entries);
  if (!id) return notInRegistry(ctx, name);

  const installedName = findInstalledComponent(installedComponents, name);
  // Not installed -> Add, but its dependencies may be installed and edited
  if (!installedName) {
    if (!ctx.yes) {
      const { edited, unchecked: maybeEdited } = editsOf(ctx, id);
      // A dependency already matching the latest release isn't written, so its edits don't matter
      const root = path.dirname(ctx.pkg.pkgPath);
      const unchecked = maybeEdited.filter(depId => !allFilesMatch(root, entries[depId].files));
      const names = (ids: string[]) => ids.map(depId => entries[depId].name).join(', ');

      let message = '';
      if (edited.length > 0) {
        message = `Adding ${name} overwrites local edits in ${names(edited)}. Add it anyway?`;
      } else if (unchecked.length > 0) {
        message = `Adding ${name} updates ${names(unchecked)}, whose edits can't be checked. Add it anyway?`;
      }

      if (message && !(await ask(() => confirm({ message, initialValue: false })))) {
        ui.log.warn(`Skipped ${name}.`);
        return { status: 'skip', name, reason: 'declined' };
      }
    }

    return { status: 'install', name, id, action: 'add' };
  }

  // Already installed? Compare versions
  const currVer = recordOf(installedComponents[installedName]).version;
  const remoteVer = versionOf(entries[id]);

  if (remoteVer && compareVersions(currVer, remoteVer) === 0) {
    ui.log.info(`${name} is already installed and up to date (v${currVer}).`);
    return { status: 'skip', name, reason: 'up-to-date' };
  }

  if (!ctx.yes) {
    const { edited, unchecked } = editsOf(ctx, id);
    const hasEdits = edited.length > 0;
    const hasUnchecked = unchecked.length > 0;

    let message = `${name} is installed at v${currVer}. Update to v${remoteVer}?`;
    if (hasEdits) {
      message = `${name} is installed at v${currVer} and has local edits. Update to v${remoteVer} and overwrite them?`;
    } else if (hasUnchecked) {
      message = `${name} is installed at v${currVer}, and its edits can't be checked. Update to v${remoteVer}?`;
    }

    const shouldUpdate = await ask(() => confirm({
      message,
      // Overwriting edits, or edits that can't be checked, is never the default
      initialValue: !(hasEdits || hasUnchecked),
    }));

    if (!shouldUpdate) {
      ui.log.warn(`Skipped ${name}.`);
      return { status: 'skip', name, reason: 'declined' };
    }
  }

  return { status: 'install', name, id, action: 'update' };
}

async function decideUpdate(ctx: Context, name: string): Promise<Decision> {
  const { entries, pkg: { installedComponents } } = ctx;

  const id = findComponentId(name, entries);
  if (!id) return notInRegistry(ctx, name);

  // Check if the component is missing from the installed components
  const installedName = findInstalledComponent(installedComponents, name)

  if (!installedName) {
    if (!ctx.yes) {
      const shouldInstall = await ask(() => confirm({
        message: `${name} is not installed. Do you wish to add it now?`,
      }));

      if (!shouldInstall) {
        ui.log.warn(`Skipped ${name}.`);
        return { status: 'skip', name, reason: 'declined' };
      }
    }

    return { status: 'install', name, id, action: 'add' };
  }

  // Compare versions
  if (!ctx.hard) {
    const currVer = recordOf(installedComponents[installedName]).version;
    const remoteVer = versionOf(entries[id]);
    const areEqual = !!remoteVer && compareVersions(currVer, remoteVer) === 0;
  
    if (areEqual) {
      ui.log.info(`${name} is already installed and up to date (v${currVer}).`);
      return { status: 'skip', name, reason: 'up-to-date' };
    }
  }

  return { status: 'install', name, id, action: 'update' };
}

type InstallDecision = Extract<Decision, { status: 'install' }>;

/**
 * `update` asks once, for every install that would overwrite edits (or edits it
 * can't check). A target another install's closure brings along has no row of
 * its own: it goes with that row, since one can't be updated without the other.
 * Unpicked rows, and targets no kept row brings along, are skipped as declined.
 */
async function confirmOverwrites(ctx: Context, decisions: Decision[]): Promise<Decision[]> {
  // --hard means overwrite, no questions asked
  if (ctx.yes || ctx.hard) return decisions;

  const installs = decisions.filter((d): d is InstallDecision => d.status === 'install');
  const closures = new Map(installs.map(d => [d.id, closureOf(ctx.entries, [d.id])]));
  const bringsAlong = (d: InstallDecision, id: string) => d.id !== id && closures.get(d.id)!.includes(id);
  // Of two targets that bring each other along (Grid and GridTile), the first one keeps the row
  const folded = new Set(installs
    .filter((d, i) => installs.some((o, j) => bringsAlong(o, d.id) && (!bringsAlong(d, o.id) || j < i)))
    .map(d => d.id));

  const rows = installs
    .filter(d => !folded.has(d.id))
    .map(d => ({ d, ...editsOf(ctx, d.id) }))
    .filter(r => r.edited.length > 0 || r.unchecked.length > 0);
  if (rows.length === 0) return decisions;

  const label = ({ d, edited }: typeof rows[number]) => {
    if (edited.length === 0) return `${d.name} (edits can't be checked)`;
    if (edited.length === 1 && edited[0] === d.id) return `${d.name} (edits)`;
    return `${d.name} (edits in ${edited.map(id => ctx.entries[id].name).join(', ')})`;
  };

  const pickedIds = await ask(() => multiselect({
    message: 'Updating these overwrites local edits. Pick the ones to update:',
    options: rows.map(r => ({ value: r.d.id, label: label(r) })),
    initialValues: [],
    required: false,
  }));

  const declined = new Set(rows.map(r => r.d.id).filter(id => !pickedIds.includes(id)));
  const kept = installs.filter(d => !folded.has(d.id) && !declined.has(d.id));
  for (const d of installs) {
    if (folded.has(d.id) && !kept.some(k => bringsAlong(k, d.id))) declined.add(d.id);
  }

  if (declined.size > 0) {
    const names = installs.filter(d => declined.has(d.id)).map(d => d.name);
    ui.log.warn(`Skipped ${names.join(', ')}.`);
  }

  return decisions.map(d => d.status === 'install' && declined.has(d.id)
    ? { status: 'skip', name: d.name, reason: 'declined' }
    : d);
}

/** The part of the --json result that resolving produces. */
type ResolveResult = Pick<InstallResult, 'installed' | 'files' | 'npm'>;

/** A disk error while installing, so it is reported as `write-failed` rather than `fetch-failed`. */
class WriteError extends Error {}

/** Runs a disk operation, turning any failure into a WriteError. */
function runDiskOperation<T>(op: () => T): T {
  try {
    return op();
  } catch (err: any) {
    throw new WriteError(err.message ?? String(err));
  }
}

/**
 * Installs `rootIds` and everything they depend on. `edits`: ids of components
 * with local edits, and of ones whose edits can't be checked, found before
 * anything is written. `currentIds` are up to date, so their files are left
 * alone, but npm packages they need are still installed.
 */
async function resolve(
  ctx: Context,
  rootIds: string[],
  edits: { edited: Set<string>; unchecked: Set<string> },
  currentIds: string[] = [],
): Promise<ResolveResult> {
  const {
    entries,
    pkg: { installedComponents, packageJson, pkgPath, indent },
    registry,
    verbose,
    noInstall
  } = ctx;

  const componentsToCopy = closureOf(entries, rootIds);
  const hasNpmDep = (npmDep: string) =>
    Object.hasOwn(packageJson.dependencies ?? {}, npmDep) || Object.hasOwn(packageJson.devDependencies ?? {}, npmDep);
  // Up-to-date components aren't copied, but npm packages they need may still be missing
  const npmDepsToInstall = new Set(
    closureOf(entries, [...rootIds, ...currentIds])
      .flatMap(id => entries[id].npmDependencies)
      .filter(npmDep => !hasNpmDep(npmDep))
  );
  const root = path.dirname(pkgPath);
  const changedComponents = new Set<string>();
  const installed: InstallResult['installed'] = [];
  /** Registry files actually written, for the counts and the summary below. */
  const written: InstallResult['files'] = [];

  const spin = ui.spinner();
  spin.start(rootIds.length > 0
    ? `Resolving ${rootIds.length} component${plural(rootIds.length)}...`
    : 'Checking npm packages...');

  try {
    const fileBaseUrl = filesBaseUrl(registry);
    // Fetch everything before writing anything, so a failed fetch leaves the project untouched
    const toWrite: { id: string; destPath: string; file: { path: string; hash: string }; content: Buffer }[] = [];

    for (const id of componentsToCopy) {
      const entry = entries[id];
      if (entry.name) spin.message(`Fetching ${entry.name}...`);

      // Libs are copied but never recorded or reported
      if (entry.kind !== 'lib') {
        // Roots always count as installed; a dependency only when it was missing or older
        const recordedName = findInstalledComponent(installedComponents, entry.name);
        const recordedVer = recordedName && recordOf(installedComponents[recordedName]).version;
        if (rootIds.includes(id) || !recordedVer || compareVersions(recordedVer, entry.version) !== 0) {
          installed.push({ id, name: entry.name, version: entry.version, action: recordedVer ? 'update' : 'add' });
        }
        installedComponents[entry.name] = { version: entry.version, release: registry.version };
      }

      for (const file of entry.files) {
        const destPath = path.join(root, file.path);
        // Do not overwrite files that are already the absolute same as the remote version
        if (fs.existsSync(destPath) && runDiskOperation(() => matchesHash(destPath, file.hash))) continue;

        const res = await fetch(`${fileBaseUrl}/${file.path}`);

        if (!res.ok) {
          throw new Error(`Failed to fetch ${file.path}: ${res.status} ${res.statusText}`);
        }

        toWrite.push({ id, destPath, file, content: Buffer.from(await res.arrayBuffer()) });
      }
    }

    for (const { id, destPath, file, content } of toWrite) {
      runDiskOperation(() => {
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.writeFileSync(destPath, content);
      });
      changedComponents.add(id);
      written.push({ path: file.path, hash: file.hash });
    }

    // With no roots nothing was recorded, so package.json stays as it is
    if (rootIds.length > 0) {
      runDiskOperation(() => fs.writeFileSync(pkgPath, JSON.stringify(packageJson, null, indent) + '\n'));
    }
    spin.stop(
      written.length > 0
        ? `Wrote ${written.length} file${plural(written.length)}`
        : `Everything already up to date`);
  } catch (err) {
    spin.error(err instanceof WriteError ? `Failed to write component files` : `Failed to fetch component files`);
    throw err;
  }

  // Files are already on disk by now, so a failed npm i degrades to a warning
  // rather than failing the whole operation. The user retries it by hand.
  const npm: NpmResult = { needed: Array.from(npmDepsToInstall), installed: [], failed: [] };

  if (npm.needed.length > 0 && !noInstall) {
    const deps = npm.needed;
    const installSpin = ui.spinner();
    installSpin.start(`Installing ${deps.length} npm package${plural(deps.length)}: ${deps.join(', ')}`);

    try {
      await execAsync(`npm i ${deps.join(' ')}`);
      installSpin.stop(`Installed npm deps: ${deps.join(', ')}`);
      npm.installed = deps;
    } catch (err: any) {
      installSpin.stop(`Could not install npm deps`);
      npm.failed = deps;
    }
  }

  // Safe to log again only now that both spinners have stopped
  for (const id of rootIds) {
    const version = versionOf(entries[id]);
    ui.log.success(`${entries[id].name}${version ? ` (v${version})` : ''}`);
  }

  // An edited component counts as overwritten only once a file of it was actually written
  const changedOf = (ids: Set<string>) => componentsToCopy.filter(id => ids.has(id) && changedComponents.has(id));
  const overwritten = changedOf(edits.edited);
  const replaced = changedOf(edits.unchecked);
  for (const entry of installed) {
    if (overwritten.includes(entry.id)) entry.editsOverwritten = true;
    if (replaced.includes(entry.id)) entry.editsOverwritten = null;
  }
  const names = (ids: string[]) => ids.map(id => entries[id].name).join(', ');
  if (overwritten.length > 0) {
    ui.log.warn(`Overwrote local edits in ${names(overwritten)}.`);
  }
  if (replaced.length > 0) {
    ui.log.warn(`Replaced files in ${names(replaced)}; ${replaced.length === 1 ? 'its' : 'their'} local edits couldn't be checked.`);
  }

  // Only roots that actually changed count against the total.
  const changedRoots = rootIds.filter(id => changedComponents.has(id));
  const libDeps = Array.from(changedComponents).filter(id => !changedRoots.includes(id));
  const npmCount = npm.installed.length;

  if (libDeps.length > 0 || npmCount > 0) {
    const detail = verbose ? libDeps.map(id => `\n  ${id}`).join('') : '';
    ui.log.message(`+ ${libDeps.length} dependenc${libDeps.length === 1 ? 'y' : 'ies'} · ${npmCount} npm package${plural(npmCount)}${detail}`);
  }

  if (noInstall && npm.needed.length > 0) {
    ui.log.info(
      `Skipped npm install. Install the dependencies yourself:\n\n` +
      `  npm i ${npm.needed.join(' ')}`
    );
  }

  if (npm.failed.length > 0) {
    ui.log.warn(
      `npm installation failed. Install the dependencies manually:\n\n` +
      `  npm i ${npm.failed.join(' ')}`
    );
  }

  const result = { installed, files: written, npm };
  if (written.length === 0) return result;

  const writtenPaths = written.map(f => f.path);
  if (verbose) {
    // Every file that was written, in full
    const listed = [...writtenPaths].sort().map(p => `  ${p}`);
    ui.log.message(['Modified:', ...listed].join('\n'));
  } else {
    // Just the top-level directories they live in, for a concise summary
    ui.log.message(`Modified: ${touchedDirs(writtenPaths).join(", ")}`);
  }

  return result;
}

function handleStatus(ctx: Context): Outcome {
  const { entries, pkg: { installedComponents } } = ctx;
  const localComponents = Object.keys(installedComponents);
  const available = Object.values(entries).filter((c): c is ComponentEntry => c.kind === 'component' && !localComponents.includes(c.name));
  const result: StatusResult = {
    ok: true,
    command: 'status',
    release: ctx.registry.version,
    components: [],
    // Sorted so the list is stable between runs — an entry appearing or
    // disappearing then actually means something.
    available: available.map(c => c.name).sort(),
    deprecated: [],
  };

  if (localComponents.length === 0) {
    ui.log.info('No components installed.');
    ui.outro('Run "gameface-cli add <component>" to install a component.');
    return { code: 0, result };
  }

  let outdatedCount = 0;
  /** Recorded by an older CLI: no release, so their edits can't be checked until `track` records one. */
  let withoutRelease = 0;
  const componentStatus = []
  // For alignment
  const nameWidth = Math.max(...localComponents.map(n => n.length));
  
  for (const id of localComponents) {
    const { version: localVersion, release } = recordOf(installedComponents[id]);
    const componentId = findComponentId(id, entries);

    // Recorded, but no longer in Gameface UI: nothing to update it to
    if (!componentId) {
      result.deprecated.push(id);
      componentStatus.push(`${id.padEnd(nameWidth)} v${localVersion} (deprecated)`);
      continue;
    }

    const entry = entries[componentId];
    // A lib (no version to compare): skip
    if (entry.kind === 'lib') continue;

    const componentName = entry.name;
    const remoteVersion = entry.version;
    const equal = compareVersions(localVersion, remoteVersion) === 0;

    if (!equal) outdatedCount++;

    const edited = isEdited(ctx, componentName);
    // Plain 0.0.0 is `track`'s "matched no release": running it again changes nothing
    if (release === null && localVersion !== '0.0.0') withoutRelease++;

    const status = equal ? '(up to date)' :`→ v${remoteVersion}`
    const editState = edited === null ? ` · edits can't be checked` : edited ? ' · edited' : '';
    componentStatus.push(`${componentName.padEnd(nameWidth)} v${localVersion} ${status}${editState}`)
    result.components.push({ id: componentId, name: componentName, installed: localVersion, latest: remoteVersion, release, edited });
  }

  result.deprecated.sort();
  ui.note(componentStatus.join('\n'), 'Installed Components');

  if (available.length > 0) {
    const names = result.available;
    const shown = names.slice(0, MAX_LISTED_COMPONENTS);
    const rest = names.length - shown.length;

    ui.log.info(
      `${available.length} component${plural(available.length)} available to add: ` +
      (rest > 0 ? `${shown.join(', ')} and ${rest} more` : shown.join(', '))
    );
    ui.log.message(`See what's new at ${CHANGELOG_URL}`);
  }

  if (withoutRelease > 0) {
    const one = withoutRelease === 1;
    ui.log.info(
      `${withoutRelease} component${plural(withoutRelease)} ${one ? 'was' : 'were'} recorded without ${one ? 'its' : 'their'} release, ` +
      `so ${one ? 'its' : 'their'} edits can't be checked. Run \`gameface-cli track\` to record ${one ? 'it' : 'them'}.`
    );
  }

  ui.outro(outdatedCount === 0
    ? 'All components are up to date!'
    : `${outdatedCount} out of ${localComponents.length} outdated · run \`gameface-cli update\` to upgrade`);

  return { code: 0, result };
}

async function handleInstall(ctx: Context): Promise<Outcome> {
  const { command, names, pkg, entries } = ctx;

  const action = command === 'add'
    ? decideAdd
    : decideUpdate;

  // Libs have no version, so a lib an older CLI recorded is never updated on its own
  const isLib = (name: string) => {
    const id = findComponentId(name, entries);
    return !!id && entries[id].kind === 'lib';
  };

  const targets = (command === 'update' && names.length === 0)
    ? Object.keys(pkg.installedComponents).filter(name => !isLib(name)) // update all
    : names;

  let decisions: Decision[] = [];
  for (const name of targets) decisions.push(await action(ctx, name));
  // `add` asked per name already; `update` asks once, for everything at once
  if (command === 'update') decisions = await confirmOverwrites(ctx, decisions);

  const rootIds = decisions.flatMap(d => d.status === 'install' ? [d.id] : []);
  // Up-to-date components aren't copied again, but npm packages they need may still be missing
  const currentIds = decisions.flatMap(d => d.status === 'skip' && d.reason === 'up-to-date'
    ? [findComponentId(d.name, entries)!]
    : []);
  // Before anything is written, so the edits can still be seen
  const rootEdits = rootIds.map(id => editsOf(ctx, id));
  const edits = {
    edited: new Set(rootEdits.flatMap(e => e.edited)),
    unchecked: new Set(rootEdits.flatMap(e => e.unchecked)),
  };
  const result: InstallResult = {
    ok: true,
    command: command === 'add' ? 'add' : 'update',
    release: ctx.registry.version,
    installed: [],
    skipped: decisions.flatMap(d => d.status === 'skip' ? [{ name: d.name, reason: d.reason }] : []),
    failed: decisions.flatMap(d => d.status === 'error' ? [{ name: d.name, reason: d.reason }] : []),
    files: [],
    npm: { needed: [], installed: [], failed: [] },
    missingSetup: pkg.missingSetup,
  };

  if (rootIds.length > 0 || currentIds.length > 0) {
    try {
      Object.assign(result, await resolve(ctx, rootIds, edits, currentIds));
    } catch (err: any) {
      const message = err.message ?? String(err);
      ui.log.error(message);
      ui.outro('Installation failed.');
      reportJsonError(err instanceof WriteError ? 'write-failed' : 'fetch-failed', message);
      return { code: 1 };
    }

    if (rootIds.length > 0 && pkg.missingSetup.length > 0) {
      ui.note(
        [
          `This project is missing ${pkg.missingSetup.join(' and ')}.`,
          'Components will not resolve until that is in place:',
          SETUP_URL,
        ].join('\n'),
        'Setup required'
      );
    }
  }

  const skipped = result.skipped.length;
  const failed = result.failed.length;

  ui.outro(`${rootIds.length} installed · ${skipped} skipped · ${failed} failed`);
  return { code: failed > 0 || result.npm.failed.length > 0 ? 1 : 0, result };
}

/**
 * Every published release that ships a registry, by version. Releases from
 * before the registry existed have nothing to compare with, so they are left out.
 */
async function listReleases(): Promise<string[]> {
  const url = ORIGIN_OVERRIDE
    ? `${ORIGIN_OVERRIDE}/releases.json`
    : `https://api.github.com/repos/${REPO}/releases?per_page=100`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`could not list releases: ${res.status} ${res.statusText}`);
  if (ORIGIN_OVERRIDE) return await res.json() as string[];

  const releases = await res.json() as { tag_name: string; draft: boolean; assets: { name: string }[] }[];
  return releases
    .filter(r => !r.draft && r.assets.some(a => a.name === 'registry.json'))
    .map(r => r.tag_name.replace(/^v/, ''));
}

/** Whether every file `files` lists is on disk with the hash given for it. */
function allFilesMatch(root: string, files: { path: string; hash: string }[]): boolean {
  return files.every(file => {
    const localPath = path.join(root, file.path);
    return fs.existsSync(localPath) && runDiskOperation(() => matchesHash(localPath, file.hash));
  });
}

/**
 * The newest release before the latest whose files of `name` all match the
 * disk. Each release is checked against its own file list, since files come
 * and go between releases. Registries are fetched only when needed, once.
 */
async function findOlderRelease(ctx: Context, name: string, olderReleases: () => Promise<string[]>) {
  const root = path.dirname(ctx.pkg.pkgPath);

  for (const release of await olderReleases()) {
    if (!ctx.releases.has(release)) ctx.releases.set(release, await fetchRegistry(release));
    const { entries } = ctx.releases.get(release)!;

    const id = findComponentId(name, entries);
    const entry = id ? entries[id] : undefined;
    if (!entry || entry.kind === 'lib') continue;

    if (allFilesMatch(root, entry.files)) return { version: entry.version, release };
  }
  return null;
}

async function handleTrack(ctx: Context): Promise<Outcome> {
  const {
    entries,
    registry,
    pkg: { installedComponents, packageJson, pkgPath, indent },
    yes,
    verbose
  } = ctx;
  const root = path.dirname(pkgPath);

  let needUpdate = [] as string[];
  let upToDate = 0, alreadyTracked = 0;
  const recorded: TrackResult['recorded'] = [];

  // Listed at most once, and only if some component doesn't match the latest release
  let older: string[] | undefined;
  const olderReleases = async () => older ??= (await listReleases())
    .filter(r => r !== registry.version)
    .sort((a, b) => compareVersions(b, a));

  for (const [id, data] of Object.entries(entries)) {
    if (data.kind === "lib") continue;

    // A plain version records no release, so it is checked again
    const recordedName = findInstalledComponent(installedComponents, data.name);
    if (recordedName && typeof installedComponents[recordedName] !== 'string') {
      alreadyTracked++;
      continue;
    }
    const key = recordedName ?? data.name;

    const all = data.files.length;

    const info = {
      differ: [] as string[],
      missing: [] as string[],
    }

    data.files.forEach((file) => {
      const localFilePath = path.join(root, file.path);

      if (!fs.existsSync(localFilePath)) {
        info.missing.push(file.path);
        return;
      }

      if (!runDiskOperation(() => matchesHash(localFilePath, file.hash))) info.differ.push(file.path);
    })

    // skip, not installed: none of the latest release's files are there
    if (info.missing.length === all) {
      if (verbose && data.kind !== 'recipe') {
        ui.log.info(`${data.name} is not installed, skipping.`);
      }
      continue;
    }

    // doesn't match the latest release: maybe an older one
    if (info.missing.length > 0 || info.differ.length > 0) {
      // A plain version that is already the latest: edited, not outdated, so `update` leaves it alone
      if (recordedName && installedComponents[recordedName] === data.version) {
        installedComponents[key] = { version: data.version, release: registry.version };
        recorded.push({ id, name: data.name, version: data.version, release: registry.version, matches: false });
        ui.log.warn(`${data.name} is at the latest version (v${data.version}) and has local edits.`);
        upToDate++;
        continue;
      }

      let match: Awaited<ReturnType<typeof findOlderRelease>>;
      try {
        match = await findOlderRelease(ctx, data.name, olderReleases);
      } catch (err: any) {
        const message = `Could not fetch older registries (${err.message}).`;
        ui.log.error(message);
        ui.outro('Aborted.');
        reportJsonError('registry-unavailable', message);
        return { code: 1 };
      }

      needUpdate.push(data.name);

      // outdated, not edited
      if (match) {
        installedComponents[key] = match;
        recorded.push({ id, name: data.name, ...match, matches: true });
        verbose && ui.log.info(`${data.name} matches release v${match.release} (v${match.version})`);
        continue;
      }

      // edited: `track`'s plain 0.0.0
      installedComponents[key] = "0.0.0";
      recorded.push({ id, name: data.name, version: "0.0.0", release: null, matches: false });

      const { missing, differ } = info;
      const summary = [
        missing.length ? `${missing.length} missing file${plural(missing.length)}` : null,
        differ.length ? `${differ.length} modified file${plural(differ.length)}` : null,
      ].filter(Boolean).join(' and ');

      const lines = [`${data.name} has ${summary}. Recording as v0.0.0`];

      if (verbose) {
        for (const f of missing) lines.push(`  missing   ${f}`);
        for (const f of differ) lines.push(`  modified  ${f}`);
      }
      ui.log.warn(lines.join('\n'));

      continue;
    }

    // up to date
    installedComponents[key] = { version: data.version, release: registry.version };
    recorded.push({ id, name: data.name, version: data.version, release: registry.version, matches: true });
    verbose && ui.log.success(`${data.name} is up to date (v${data.version})`);
    upToDate++;
  }

  const result: TrackResult = { ok: true, command: 'track', release: registry.version, recorded, alreadyTracked };
  const total = needUpdate.length + upToDate;
  if (total === 0) {
    if (alreadyTracked > 0) {
      ui.outro(`Already tracking ${alreadyTracked} component${plural(alreadyTracked)}. Nothing new to record.`);
      return { code: 0, result };
    }
    ui.log.info('No Gameface UI components detected in target project.');
    ui.outro('Run "gameface-cli add <component>" to install a component.');
    return { code: 0, result };
  }

  // Updating also writes their dependencies: name the edited ones the warnings above didn't
  const editedDeps = [...new Set(needUpdate.flatMap(name => editsOf(ctx, findComponentId(name, entries)!).edited))]
    .map(depId => entries[depId].name!)
    .filter(name => !needUpdate.includes(name));
  const updateHint = editedDeps.length > 0
    ? `Overwrites component files, and the local edits in ${editedDeps.join(', ')}`
    : 'Overwrites component files';

  const options = [
    { value: 'record', label: 'Record versions only', hint: 'Writes component versions to package.json' },
    ...(needUpdate.length > 0 ? [{ value: 'update', label: 'Record and update now', hint: updateHint }] : []),
    { value: 'cancel', label: 'Cancel', hint: 'Abort the operation' },
  ]

  ui.log.message(`Detected ${needUpdate.length} component${plural(needUpdate.length)} to update and ${upToDate} component${plural(upToDate)} up to date.`);

  const action = yes ? 'record' : await ask(() => select({
    message: `Record ${needUpdate.length + upToDate} component${plural(needUpdate.length + upToDate)}?`,
    options
  }));

  if (action === 'cancel') {
    ui.cancel('Aborted.');
    return { code: 1 };
  }

  if (action === 'update') {
    // Picking "update now" already agreed to overwrite, so no edit question follows
    return handleInstall({ ...ctx, command: 'update', names: needUpdate, yes: true });
  }

  // Record the component versions to package.json
  runDiskOperation(() => fs.writeFileSync(pkgPath, JSON.stringify(packageJson, null, indent) + '\n'));
  ui.log.success(needUpdate.length > 0
    ? `Tracking complete. ${needUpdate.length} component${plural(needUpdate.length)} need update · run \`gameface-cli update\` to update.`
    : 'Tracking complete.');
  ui.outro(`${upToDate} component${plural(upToDate)} up to date.`);

  return { code: 0, result };
}

async function bootStrap(): Promise<Boot> {
  let values: Record<string, boolean | undefined>;
  let positionals: string[];

  try {
    ({ values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        help: { type: 'boolean', short: 'h' },
        yes: { type: 'boolean', short: 'y' },
        hard: { type: 'boolean' },
        verbose: { type: 'boolean', short: 'v' },
        // Read from the raw args (JSON_MODE); declared so parseArgs accepts it
        json: { type: 'boolean' },
        'no-install': { type: 'boolean' },
      },
    }));
  } catch (err: any) {
    invalidInput(err.message.split('.')[0], true);
    return { ok: false, code: 1 };
  }

  if (values.help) {
    printHelp();
    return { ok: false, code: 0 };
  }

  const [command, ...rest] = positionals
  const names = [...new Set(rest)]
  // Early exit if input is invalid, so we don't fetch the registry unnecessarily
  const validatedCommand = validateInput(command, names);
  if (!validatedCommand) return { ok: false, code: 1 };

  // CLI entry after input validation
  ui.intro('gameface-cli')

  const pkg = getPackageJson();
  let registry: Registry;
  let releases: Map<string, Registry>;

  try {
    ({ registry, releases } = await fetchRegistries(pkg.installedComponents));
  } catch (err: any) {
    ui.log.error(err.message);
    ui.outro('Aborted.');
    reportJsonError('registry-unavailable', err.message);
    return { ok: false, code: 1 };
  }

  return { ok: true, ctx: {
    command: validatedCommand,
    names,
    pkg,
    registry,
    entries: registry.entries,
    releases,
    // --json never prompts: it takes the default answer (and `track` records)
    yes: Boolean(values.yes) || JSON_MODE,
    hard: Boolean(values.hard),
    verbose: Boolean(values.verbose),
    noInstall: Boolean(values['no-install']),
  }}
}

async function runCommand(ctx: Context): Promise<Outcome> {
  try {
    switch (ctx.command) {
      case 'track': return await handleTrack(ctx);
      case 'status': return handleStatus(ctx);
      case 'add':
      case 'update': return await handleInstall(ctx);
    }
  } catch (err) {
    // `ask` has already said why
    if (err instanceof Abort) return { code: 1 };
    if (!(err instanceof WriteError)) throw err;
    ui.log.error(err.message);
    ui.outro(ctx.command === 'track' ? 'Tracking failed.' : 'Failed.');
    reportJsonError('write-failed', err.message);
    return { code: 1 };
  }
}

async function main() {
  const boot = await bootStrap();
  if (!boot.ok) return boot.code;

  const { code, result } = await runCommand(boot.ctx);
  // The one JSON object a successful --json run prints; failures printed theirs already
  if (JSON_MODE && result) printJson(result);
  return code;
}

process.exitCode = await main();