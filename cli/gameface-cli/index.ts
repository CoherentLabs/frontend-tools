#!/usr/bin/env node
import { cancel, confirm, isCancel, spinner, note, outro, log, intro, select } from '@clack/prompts';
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
// `releases/latest` always resolves to the newest published release
const REGISTRY_URL = ORIGIN_OVERRIDE
  ? `${ORIGIN_OVERRIDE}/registry.json`
  : `https://github.com/${REPO}/releases/latest/download/registry.json`;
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

async function fetchRegistry(): Promise<Registry> {
  const spin = ui.spinner();
  spin.start('Fetching component registry...');

  try {
    const res = await fetch(REGISTRY_URL);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);

    const registry = await res.json() as Registry;
    spin.stop(`Gameface UI v${registry.version}`);
    return registry;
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

async function decideAdd(ctx: Context, name: string): Promise<Decision> {
  const { entries, pkg: { installedComponents } } = ctx;

  const id = findComponentId(name, entries);

  // Invalid component
  if (!id) {
    ui.log.error(`${name} is not a valid component.`);
    return { status: 'error', name, reason: 'unknown' };
  }

  const installedName = findInstalledComponent(installedComponents, name);
  // Not installed -> Add
  if (!installedName) return { status: 'install', name, id, action: 'add' };

  // Already installed? Compare versions
  const currVer = installedComponents[installedName];
  const remoteVer = versionOf(entries[id]);

  if (remoteVer && compareVersions(currVer, remoteVer) === 0) {
    ui.log.info(`${name} is already installed and up to date (v${currVer}).`);
    return { status: 'skip', name, reason: 'up-to-date' };
  }

  if (!ctx.yes) {
    const shouldUpdate = await confirm({
      message: `${name} is installed at v${currVer}. Update to v${remoteVer}?`,
    });

    if (isCancel(shouldUpdate) || !shouldUpdate) {
      ui.log.warn(`Skipped ${name}.`);
      return { status: 'skip', name, reason: 'declined' };
    }
  }

  return { status: 'install', name, id, action: 'update' };
}

async function decideUpdate(ctx: Context, name: string): Promise<Decision> {
  const { entries, pkg: { installedComponents } } = ctx;

  const id = findComponentId(name, entries);

  if (!id) {
    ui.log.error(`${name} is not a valid component.`);
    return { status: 'error', name, reason: 'unknown' };
  }

  // Check if the component is missing from the installed components
  const installedName = findInstalledComponent(installedComponents, name)

  if (!installedName) {
    if (!ctx.yes) {
      const shouldInstall = await confirm({
        message: `${name} is not installed. Do you wish to add it now?`,
      });

      if (isCancel(shouldInstall) || !shouldInstall) {
        ui.log.warn(`Skipped ${name}.`);
        return { status: 'skip', name, reason: 'declined' };
      }
    }

    return { status: 'install', name, id, action: 'add' };
  }

  // Compare versions
  if (!ctx.hard) {
    const currVer = installedComponents[installedName];
    const remoteVer = versionOf(entries[id]);
    const areEqual = !!remoteVer && compareVersions(currVer, remoteVer) === 0;
  
    if (areEqual) {
      ui.log.info(`${name} is already installed and up to date (v${currVer}).`);
      return { status: 'skip', name, reason: 'up-to-date' };
    }
  }

  return { status: 'install', name, id, action: 'update' };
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

async function resolve(ctx: Context, rootIds: string[], currentIds: string[] = []): Promise<ResolveResult> {
  const {
    entries,
    pkg: { installedComponents, packageJson, pkgPath, indent },
    registry,
    verbose,
    noInstall
  } = ctx;

  const componentsToCopy = new Set<string>();
  const npmDepsToInstall = new Set<string>();
  const root = path.dirname(pkgPath);
  const changedComponents = new Set<string>();
  const installed: InstallResult['installed'] = [];
  /** Registry files actually written, for the counts and the summary below. */
  const written: InstallResult['files'] = [];

  const spin = ui.spinner();
  spin.start(rootIds.length > 0
    ? `Resolving ${rootIds.length} component${plural(rootIds.length)}...`
    : 'Checking npm packages...');

  const hasNpmDep = (npmDep: string) =>
    Object.hasOwn(packageJson.dependencies ?? {}, npmDep) || Object.hasOwn(packageJson.devDependencies ?? {}, npmDep);

  function findDeps(id: string, seen: Set<string>) {
    if (seen.has(id)) return;

    seen.add(id);
    // Resolve npm deps
    entries[id].npmDependencies.forEach(npmDep => {
      !hasNpmDep(npmDep) && npmDepsToInstall.add(npmDep)
    });

    // Resolve component deps
    entries[id].dependsOn.forEach(depId => findDeps(depId, seen));
  }

  rootIds.forEach(id => findDeps(id, componentsToCopy));
  // Walked for their npm packages only: nothing here is copied
  const current = new Set<string>();
  currentIds.forEach(id => findDeps(id, current));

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
        const recordedVer = recordedName && installedComponents[recordedName];
        if (rootIds.includes(id) || !recordedVer || compareVersions(recordedVer, entry.version) !== 0) {
          installed.push({ id, name: entry.name, version: entry.version, action: recordedVer ? 'update' : 'add' });
        }
        installedComponents[entry.name] = entry.version;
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

  const result ={ installed, files: written, npm };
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
  };

  if (localComponents.length === 0) {
    ui.log.info('No components installed.');
    ui.outro('Run "gameface-cli add <component>" to install a component.');
    return { code: 0, result };
  }

  let outdatedCount = 0;
  const componentStatus = []
  // For alignment
  const nameWidth = Math.max(...localComponents.map(n => n.length));
  
  for (const id of localComponents) {
    const localVersion = installedComponents[id];
    const componentId = findComponentId(id, entries);

    const entry = componentId ? entries[componentId] : undefined;
    // Not in the registry, or a lib (no version to compare): skip
    if (!componentId || !entry || entry.kind === 'lib') continue;

    const componentName = entry.name;
    const remoteVersion = entry.version;
    const equal = compareVersions(localVersion, remoteVersion) === 0;

    if (!equal) outdatedCount++;

    const status = equal ? '(up to date)' :`→ v${remoteVersion}`
    componentStatus.push(`${componentName.padEnd(nameWidth)} v${localVersion} ${status}`)
    result.components.push({ id: componentId, name: componentName, installed: localVersion, latest: remoteVersion });
  }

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

  const decisions: Decision[] = [];
  for (const name of targets) decisions.push(await action(ctx, name));

  const rootIds = decisions.flatMap(d => d.status === 'install' ? [d.id] : []);
  // Up-to-date components aren't copied again, but npm packages they need may still be missing
  const currentIds = decisions.flatMap(d => d.status === 'skip' && d.reason === 'up-to-date'
    ? [findComponentId(d.name, entries)!]
    : []);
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
      Object.assign(result, await resolve(ctx, rootIds, currentIds));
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

async function handleTrack(ctx: Context): Promise<Outcome> {
  const {
    entries, 
    pkg: { installedComponents, packageJson, pkgPath, indent },
    yes,
    verbose
  } = ctx;
  const root = path.dirname(pkgPath);
  

  let needUpdate = [] as string[];
  let upToDate = 0, alreadyTracked = 0;
  const recorded: TrackResult['recorded'] = [];
  
  Object.entries(entries).forEach(([id, data]) => {
    if (data.kind === "lib") return;

    if (findInstalledComponent(installedComponents, data.name)) {
      alreadyTracked++;
      return;
    }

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

    // skip, not installed
    if (info.missing.length === all) {
      if (verbose && data.kind !== 'recipe') {
        ui.log.info(`${data.name} is not installed, skipping.`);
      }
      return;
    }

    // stale
    if (info.missing.length > 0 || info.differ.length > 0) {
      needUpdate.push(data.name);
      installedComponents[data.name] = "0.0.0";
      recorded.push({ id, name: data.name, version: "0.0.0", matches: false });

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

      return;
    }

    // up to date
    installedComponents[data.name] = data.version;
    recorded.push({ id, name: data.name, version: data.version, matches: true });
    verbose && ui.log.success(`${data.name} is up to date (v${data.version})`);
    upToDate++;
  })

  const result: TrackResult = { ok: true, command: 'track', release: ctx.registry.version, recorded, alreadyTracked };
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

  const options = [
    { value: 'record', label: 'Record versions only', hint: 'Writes component versions to package.json' },
    ...(needUpdate.length > 0 ? [{ value: 'update', label: 'Record and update now', hint: 'Overwrites component files' }] : []),
    { value: 'cancel', label: 'Cancel', hint: 'Abort the operation' },
  ]

  ui.log.message(`Detected ${needUpdate.length} component${plural(needUpdate.length)} to update and ${upToDate} component${plural(upToDate)} up to date.`);

  const action = yes ? 'record' : await select({
    message: `Record ${needUpdate.length + upToDate} component${plural(needUpdate.length + upToDate)}?`,
    options
  });

  if (isCancel(action) || action === 'cancel') {
    ui.cancel('Aborted.');
    return { code: 1 };
  }

  if (action === 'update') {
    return handleInstall({ ...ctx, command: 'update', names: needUpdate });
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

  try {
    registry = await fetchRegistry();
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
    // --json never prompts: it takes the default answer (and `track` records)
    yes: Boolean(values.yes) || JSON_MODE,
    hard: Boolean(values.hard),
    verbose: Boolean(values.verbose),
    noInstall: Boolean(values['no-install']),
  }}
}

async function runCommand(ctx: Context): Promise<Outcome> {
  switch (ctx.command) {
    case 'track':
      try {
        return await handleTrack(ctx);
      } catch (err) {
        if (!(err instanceof WriteError)) throw err;
        ui.log.error(err.message);
        ui.outro('Tracking failed.');
        reportJsonError('write-failed', err.message);
        return { code: 1 };
      }
    case 'status': return handleStatus(ctx);
    case 'add':
    case 'update': return handleInstall(ctx);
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