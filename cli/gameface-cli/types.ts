export interface GameFacePackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  'gameface-ui-components'?: Record<string, string>;
  [key: string]: unknown;
}

export interface PackageJsonInfo {
  pkgPath: string;
  packageJson: GameFacePackageJson;
  installedComponents: Record<string, string>;
  indent: string;
  /** Setup steps the project still needs; empty in a wired-up project. */
  missingSetup: string[];
}

interface EntryBase {
  category?: string
  files: { path: string; hash: string }[]
  dependsOn: string[]
  npmDependencies: string[]
}

export interface ComponentEntry extends EntryBase {
  kind: 'component' | 'recipe'
  name: string
  version: string
}

/** Libs carry no version, and most have no name either. They are copied, never recorded. */
export interface LibEntry extends EntryBase {
  kind: 'lib'
  name?: string
}

export type RegistryEntry = ComponentEntry | LibEntry

export interface Registry {
  version: string
  /** Git tag the files live at. Falls back to `v${version}` when absent. */
  tag?: string
  entries: Record<string, RegistryEntry>
}

export type Decision =
  | { status: 'install'; name: string; id: string; action: 'add' | 'update' }
  | { status: 'skip';    name: string; reason: 'up-to-date' | 'declined' }
  | { status: 'error';   name: string; reason: 'unknown' }

export const COMMANDS = ['add', 'update', 'status', 'track'] as const;
export type Command = typeof COMMANDS[number];

export type Context = {
  command: Command;
  names: string[];
  yes: boolean;
  hard: boolean;
  verbose: boolean;
  /** Skip `npm i`; the missing packages are only listed. */
  noInstall: boolean;
  registry: Registry;
  entries: Registry['entries'];
  pkg: PackageJsonInfo;
};

export type Boot = { ok: true;  ctx: Context } | { ok: false; code: number };

/** Packages the components need that the project lacked, and what `npm i` did with them. */
export type NpmResult = { needed: string[]; installed: string[]; failed: string[] };

/** What `add` / `update` print with --json. */
export type InstallResult = {
  ok: true;
  command: 'add' | 'update';
  release: string;
  /** Everything newly recorded in package.json: the roots and any dependency that was missing or older. */
  installed: { id: string; name: string; version: string; action: 'add' | 'update' }[];
  skipped: { name: string; reason: 'up-to-date' | 'declined' }[];
  failed: { name: string; reason: 'unknown' }[];
  /** Files written this run, with the hash the registry gives for them. */
  files: { path: string; hash: string }[];
  npm: NpmResult;
  missingSetup: string[];
};

/** What `status` prints with --json. */
export type StatusResult = {
  ok: true;
  command: 'status';
  release: string;
  components: { id: string; name: string; installed: string; latest: string }[];
  /** Every component not installed yet, uncapped. */
  available: string[];
};

/** What `track` prints with --json. */
export type TrackResult = {
  ok: true;
  command: 'track';
  release: string;
  /** Files that differ from the registry are recorded as 0.0.0 with `matches: false`. */
  recorded: { id: string; name: string; version: string; matches: boolean }[];
  alreadyTracked: number;
};

export type ErrorCode = 'invalid-input' | 'no-project' | 'invalid-package-json' | 'not-solid' | 'registry-unavailable' | 'fetch-failed' | 'write-failed';

/** A command's exit code, plus the object --json prints for it. No result when the run failed (the error is already printed). */
export type Outcome = { code: number; result?: InstallResult | StatusResult | TrackResult };
