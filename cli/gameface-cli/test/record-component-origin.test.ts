import { describe, test, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { registry, olderRegistry, oldContents, oldFiles, LIB_IDS } from './fixtures.js';
import * as track from './track-fixtures.js';
import type { Registry } from '../types.js';
import {
  startFixtureServer, makeProject, removeProject, readInstalled,
  runCli, writeFiles, servedContents, sha256,
  type FixtureServer, type Recorded,
} from './setup.js';

/** A plain component entry for the local registry below. */
const component = (category: string, name: string) => ({
  kind: 'component' as const,
  name,
  version: '1.0.0',
  category,
  files: [{ path: `src/components/${category}/${name}/${name}.tsx`, hash: '' }],
  dependsOn: [],
  npmDependencies: [],
});

/**
 * The shared mini registry, with Image and a Button, and with the real hashes of what the fixture server
 * serves, so a file the CLI wrote can be told apart from an edited one.
 */
const latest: Registry = structuredClone(registry);
delete latest.entries['Basic/Icon'];
latest.entries['Basic/Image'] = component('Basic', 'Image');
latest.entries['Basic/Button'] = component('Basic', 'Button');
for (const entry of Object.values(latest.entries)) {
  for (const file of entry.files) file.hash = sha256(servedContents(file.path));
}

const LATEST = latest.version;
/** The release the "installed from an older release" projects came from. */
const OLD = '0.9.0';
const old = olderRegistry(latest, OLD, { Dropdown: '1.0.0', Scroll: '1.0.2', Image: '0.9.0', Button: '0.9.0' });

const fromOld = (version: string) => ({ version, release: OLD });
const fromLatest = (version: string) => ({ version, release: LATEST });

const P = {
  dropdownTsx: 'src/components/Basic/Dropdown/Dropdown.tsx',
  scrollTsx: 'src/components/Layout/Scroll/Scroll.tsx',
  buttonTsx: 'src/components/Basic/Button/Button.tsx',
};
const pathsOf = (...ids: string[]) => ids.flatMap(id => latest.entries[id].files.map(f => f.path));

/** Contents that match neither the latest registry nor any older one. */
const EDITED = '// edited by hand\n';

let server: FixtureServer;
const projects: string[] = [];

function project(opts?: Parameters<typeof makeProject>[0]) {
  const dir = makeProject(opts);
  projects.push(dir);
  return dir;
}

const RUN_TIMEOUT = 4000;
const runAt = (registryUrl: string, dir: string, ...args: string[]) =>
  runCli(args, { cwd: dir, registryUrl, noInput: true, timeout: RUN_TIMEOUT });
const run = (dir: string, ...args: string[]) => runAt(server.url, dir, ...args);

function parseJson(stdout: string): any {
  try {
    return JSON.parse(stdout);
  } catch {
    throw new Error(`stdout is not a single JSON value:\n${stdout}`);
  }
}

/** The files of `ids` exactly as the latest release ships them. */
const latestFiles = (ids: string[]) =>
  Object.fromEntries(pathsOf(...ids).map(p => [p, servedContents(p)]));

const edit = (dir: string, rel: string) => fs.writeFileSync(path.join(dir, rel), EDITED);

const latestHash = (rel: string) =>
  Object.values(latest.entries).flatMap(e => e.files).find(f => f.path === rel)!.hash;
const hashOnDisk = (dir: string, rel: string) => sha256(fs.readFileSync(path.join(dir, rel)));

/** A project whose recorded components and libs were installed from `release`, unedited. */
function installedFrom(reg: Registry, release: string, installed: Record<string, Recorded>, ids: string[]) {
  const dir = project({ installed });
  writeFiles(dir, oldFiles(reg, release, ids));
  return dir;
}

/** Dropdown and Scroll installed from the older release, with its libs, all unedited. */
const dropdownFromOld = (installed: Record<string, Recorded> = {}, ids: string[] = []) => installedFrom(
  old, OLD,
  { Dropdown: fromOld('1.0.0'), Scroll: fromOld('1.0.2'), ...installed },
  ['Basic/Dropdown', 'Layout/Scroll', ...LIB_IDS, ...ids],
);

/** A row of the status note box, without its borders. clack draws them as │, or | where Unicode isn't supported. */
function statusRow(stdout: string, name: string): string {
  const line = stdout.split('\n').find(l => new RegExp(`^[│|]\\s+${name}\\s+v`).test(l));
  expect(line, `no status row for ${name} in:\n${stdout}`).toBeDefined();
  return line!.replace(/^[│|]/, '').replace(/[│|]\s*$/, '').trim();
}

beforeAll(async () => {
  server = await startFixtureServer(latest, { releases: { [OLD]: old } });
});
afterAll(async () => { await server.close(); });
beforeEach(() => { server.hits.length = 0; server.reset(); });
afterEach(() => { projects.splice(0).forEach(removeProject); });

describe('Components record their release, and edits are visible', () => {
  describe('Every written component records its release', () => {
    test('add records the release each component came from', async () => {
      const dir = project();

      const { code } = await run(dir, 'add', 'Dropdown');

      expect(code).toBe(0);
      expect(readInstalled(dir)!.Dropdown).toEqual(fromLatest('1.1.0'));
      expect(readInstalled(dir)!.Scroll).toEqual(fromLatest('1.0.3'));
    });

    test('update replaces an outdated component that was not edited, without asking', async () => {
      const dir = dropdownFromOld();

      // No --yes and stdin closed: a question would be cancelled and skip Dropdown
      const { code } = await run(dir, 'update');

      expect(code).toBe(0);
      expect(hashOnDisk(dir, P.dropdownTsx)).toBe(latestHash(P.dropdownTsx));
      expect(readInstalled(dir)!.Dropdown).toEqual(fromLatest('1.1.0'));
    });
  });

  describe('update asks before overwriting edits, and says when it did', () => {
    test.each([
      { command: 'gameface-cli update --yes', args: ['update', '--yes'] },
      { command: 'gameface-cli add Dropdown --yes', args: ['add', 'Dropdown', '--yes'] },
      { command: 'gameface-cli update --hard', args: ['update', '--hard'] },
    ])('--yes and --hard overwrite edits and say so: $command', async ({ args }) => {
      const dir = dropdownFromOld();
      edit(dir, P.dropdownTsx);
      edit(dir, P.scrollTsx);

      const { stdout } = await run(dir, ...args);

      expect(stdout).toContain('Overwrote local edits in Dropdown, Scroll.');
      expect(hashOnDisk(dir, P.dropdownTsx)).toBe(latestHash(P.dropdownTsx));
      expect(hashOnDisk(dir, P.scrollTsx)).toBe(latestHash(P.scrollTsx));
    });

    test('update --json marks the components whose edits it overwrote', async () => {
      const dir = dropdownFromOld({ Image: fromOld('0.9.0') }, ['Basic/Image']);
      edit(dir, P.dropdownTsx);

      const { stdout } = await run(dir, 'update', '--json');

      const json = parseJson(stdout);
      const entry = (name: string) => json.installed?.find((e: any) => e.name === name);
      expect(entry('Dropdown')).toMatchObject({ editsOverwritten: true });
      expect(entry('Image')).toBeDefined();
      expect(entry('Image')).not.toHaveProperty('editsOverwritten');
    });
  });

  describe('status shows which components are edited', () => {
    test('status --json shows the release and edit state of each component', async () => {
      const dir = installedFrom(
        old, OLD,
        { Dropdown: fromOld('1.0.0'), Image: fromLatest('1.0.0'), Scroll: '1.0.3', Button: '0.0.0' },
        ['Basic/Dropdown', ...LIB_IDS],
      );
      edit(dir, P.dropdownTsx);
      writeFiles(dir, { ...latestFiles(['Basic/Image', 'Layout/Scroll']), [P.buttonTsx]: EDITED });

      const { stdout } = await run(dir, 'status', '--json');

      const json = parseJson(stdout);
      const row = (name: string) => json.components?.find((c: any) => c.name === name);
      expect(row('Dropdown')).toMatchObject({ release: OLD, edited: true });
      expect(row('Image')).toMatchObject({ release: LATEST, edited: false });
      expect(row('Scroll')).toMatchObject({ release: null, edited: null });
      expect(row('Button')).toMatchObject({ release: null, edited: true });
    });

    test("status marks edited components and ones whose edits can't be checked", async () => {
      const dir = installedFrom(
        old, OLD,
        { Dropdown: fromOld('1.0.0'), Scroll: '1.0.3' },
        ['Basic/Dropdown', ...LIB_IDS],
      );
      writeFiles(dir, latestFiles(['Layout/Scroll']));
      edit(dir, P.dropdownTsx);

      const { stdout } = await run(dir, 'status');

      expect(statusRow(stdout, 'Dropdown')).toMatch(/· edited$/);
      expect(statusRow(stdout, 'Scroll')).toMatch(/· edits can't be checked$/);
    });

    test('status suggests track for components recorded without their release', async () => {
      // Plain 0.0.0 is track's own "matched no release", so only Scroll counts
      const dir = project({ installed: { Scroll: '1.0.3', Button: '0.0.0' } });
      writeFiles(dir, latestFiles(['Layout/Scroll', 'Basic/Button']));

      const { stdout } = await run(dir, 'status');

      expect(stdout).toContain('1 component was recorded without its release');
      expect(stdout).toContain('gameface-cli track');
    });
  });

  describe('track records each component at the release its files match', () => {
    /** An older release of the track registry, in which Scroll was 1.0.2. */
    const TRACK_OLD = '1.9.0';
    const trackOld = olderRegistry(track.registry, TRACK_OLD, { Scroll: '1.0.2' });

    let trackServer: FixtureServer;
    beforeAll(async () => {
      trackServer = await startFixtureServer(track.registry, { releases: { [TRACK_OLD]: trackOld } });
    });
    afterAll(async () => { await trackServer.close(); });

    test.each([
      {
        match: 'match the latest release',
        contents: track.CONTENTS[track.FILES.scrollTsx],
        recorded: { version: track.VERSIONS.Scroll, release: track.registry.version },
      },
      {
        match: 'match an older release, not the latest',
        contents: oldContents(TRACK_OLD, track.FILES.scrollTsx),
        recorded: { version: '1.0.2', release: TRACK_OLD },
      },
      { match: 'match no release', contents: EDITED, recorded: '0.0.0' },
    ])('track records an unrecorded component by the release it matches: $match', async ({ contents, recorded }) => {
      const dir = project();
      writeFiles(dir, { [track.FILES.scrollTsx]: contents });

      const { code } = await runAt(trackServer.url, dir, 'track', '--json');

      expect(code).toBe(0);
      expect(readInstalled(dir)!.Scroll).toEqual(recorded);
    });

    test('track records a plain-version entry again, at the release its files match', async () => {
      const dir = project({ installed: { Scroll: '1.0.2' } });
      writeFiles(dir, { [track.FILES.scrollTsx]: oldContents(TRACK_OLD, track.FILES.scrollTsx) });

      const { code } = await runAt(trackServer.url, dir, 'track', '--json');

      expect(code).toBe(0);
      expect(readInstalled(dir)!.Scroll).toEqual({ version: '1.0.2', release: TRACK_OLD });
    });
  });

  describe('A component removed from Gameface UI is left alone, not failed', () => {
    test('update skips a component removed from Gameface UI', async () => {
      const dir = project({ installed: { ImageBase: '1.0.0' } });

      const { code, stdout } = await run(dir, 'update', '--json');

      const json = parseJson(stdout);
      expect(code).toBe(0);
      expect(json.skipped).toContainEqual({ name: 'ImageBase', reason: 'removed' });
      expect(json.failed).toEqual([]);
    });

    test('status shows a component removed from Gameface UI', async () => {
      const dir = project({ installed: { ImageBase: '1.0.0' } });

      const { stdout } = await run(dir, 'status');
      const { stdout: jsonOut } = await run(dir, 'status', '--json');

      expect(statusRow(stdout, 'ImageBase')).toMatch(/\(deprecated\)$/);
      expect(parseJson(jsonOut).removed).toEqual(['ImageBase']);
    });
  });
});
