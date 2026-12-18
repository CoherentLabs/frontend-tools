/**
 * A component as package.json records it. Older CLIs wrote a plain version;
 * now every write also records the release the files came from.
 */
export type RecordedEntry = string | { version: string; release: string };

/** A recorded entry, read: `release` is null for a plain-version entry. */
export type InstalledRecord = { version: string; release: string | null };

export interface GameFacePackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  'gameface-ui-components'?: Record<string, RecordedEntry>;
  [key: string]: unknown;
}

export interface PackageJsonInfo {
  pkgPath: string;
  packageJson: GameFacePackageJson;
  installedComponents: Record<string, RecordedEntry>;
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

/** `deprecated`: recorded in package.json, but no longer in Gameface UI. */
export type SkipReason = 'up-to-date' | 'declined' | 'deprecated';

export type Decision =
  | { status: 'install'; name: string; id: string; action: 'add' | 'update' }
  | { status: 'skip';    name: string; reason: SkipReason }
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
  /** The registry of every release recorded in package.json, plus the latest, by release. */
  releases: Map<string, Registry>;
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
  installed: { id: string; name: string; version: string; action: 'add' | 'update'; editsOverwritten?: true | null }[];
  skipped: { name: string; reason: SkipReason }[];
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
  /** `release` is null for a plain-version entry; `edited` is null when that can't be checked. */
  components: { id: string; name: string; installed: string; latest: string; release: string | null; edited: boolean | null }[];
  /** Every component not installed yet, uncapped. */
  available: string[];
  /** Components package.json records that are no longer in Gameface UI. */
  deprecated: string[];
};

/** What `track` prints with --json. */
export type TrackResult = {
  ok: true;
  command: 'track';
  release: string;
  /**
   * Each component at the newest release its files all match. One whose files
   * match no release is recorded as plain 0.0.0, with `release: null` and `matches: false`.
   */
  recorded: { id: string; name: string; version: string; release: string | null; matches: boolean }[];
  alreadyTracked: number;
};

export type ErrorCode = 'invalid-input' | 'no-project' | 'invalid-package-json' | 'not-solid' | 'registry-unavailable' | 'fetch-failed' | 'write-failed';

/** A command's exit code, plus the object --json prints for it. No result when the run failed (the error is already printed). */
export type Outcome = { code: number; result?: InstallResult | StatusResult | TrackResult };
