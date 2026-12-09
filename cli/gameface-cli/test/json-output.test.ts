import { describe, test, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry, DROPDOWN_CLOSURE } from './fixtures.js';
import * as track from './track-fixtures.js';
import type { ComponentEntry, Registry } from '../types.js';
import {
  startFixtureServer, makeProject, removeProject, readInstalled, readRawPackageJson,
  runCli, UNREACHABLE_URL,
  type FixtureServer,
} from './setup.js';

let server: FixtureServer;
const projects: string[] = [];

function project(opts?: Parameters<typeof makeProject>[0]) {
  const dir = makeProject(opts);
  projects.push(dir);
  return dir;
}

// Below vitest's 5s test timeout: a run stuck on a prompt is killed and the
// test fails on its output, rather than the suite timing out.
const RUN_TIMEOUT = 4000;

const runAt = (registryUrl: string, dir: string, ...args: string[]) =>
  runCli(args, { cwd: dir, registryUrl, noInput: true, timeout: RUN_TIMEOUT });

/** Every run closes stdin, so "with no input available" holds for all of them. */
const run = (dir: string, ...args: string[]) => runAt(server.url, dir, ...args);

/**
 * The whole of stdout must be one JSON object — any clack line, help text or
 * second object around it makes JSON.parse throw.
 */
function parseJson(stdout: string): any {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`stdout is not a single JSON value:\n${stdout}`);
  }
  expect(parsed).toBeTypeOf('object');
  expect(parsed).not.toBeNull();
  expect(Array.isArray(parsed)).toBe(false);
  return parsed;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** Registry ids of everything `add Dropdown` pulls in. */
const DROPDOWN_CLOSURE_IDS = ['Basic/Dropdown', 'Layout/Scroll', 'BaseComponent', 'types', 'utils'];
/** The ones with a name and version, so the only ones reported as installed. */
const DROPDOWN_RECORDED_IDS = ['Basic/Dropdown', 'Layout/Scroll'];

/** Starts a throwaway fixture server for one test and closes it afterwards. */
async function withServer<T>(reg: unknown, fn: (s: FixtureServer) => Promise<T>): Promise<T> {
  const s = await startFixtureServer(reg);
  try {
    return await fn(s);
  } finally {
    await s.close();
  }
}

/** An npm package no fixture project has, so it always counts as missing. */
const MISSING_NPM_PKG = 'gameface-cli-fixture-missing-pkg';

/** The mini registry, but Dropdown also needs an npm package the project lacks. */
function registryNeedingNpm(): Registry {
  const entries = structuredClone(registry.entries);
  entries['Basic/Dropdown'].npmDependencies = ['solid-js', MISSING_NPM_PKG];
  return { ...registry, entries };
}

describe('--json', () => {
  beforeAll(async () => { server = await startFixtureServer(registry); });
  afterAll(async () => { await server.close(); });

  beforeEach(() => {
    server.hits.length = 0;
    server.reset();
  });

  afterEach(() => {
    projects.splice(0).forEach(removeProject);
  });

  describe('add', () => {
    test('add --json prints a single JSON object and nothing else', async () => {
      const dir = project();
      const { code, stdout } = await run(dir, 'add', 'Dropdown', '--json');

      const json = parseJson(stdout);
      expect(json.ok).toBe(true);
      expect(code).toBe(0);
    });

    test('add --json lists the component and its dependencies as installed', async () => {
      const dir = project();
      const { stdout } = await run(dir, 'add', 'Dropdown', '--json');

      const json = parseJson(stdout);
      const installed = [...json.installed].sort(byName);
      const expected = DROPDOWN_RECORDED_IDS
        .map(id => registry.entries[id] as ComponentEntry)
        .map((e, i) => ({ id: DROPDOWN_RECORDED_IDS[i], name: e.name, version: e.version }))
        .sort(byName);

      expect(installed).toHaveLength(expected.length);
      expected.forEach((entry, i) => expect(installed[i]).toMatchObject(entry));
      // Same versions the version map records, so the two never disagree
      expect(Object.fromEntries(installed.map((e: any) => [e.name, e.version]))).toEqual(DROPDOWN_CLOSURE);

      const dropdown = installed.find((e: any) => e.name === 'Dropdown');
      expect(dropdown.action).toBe('add');
    });

    test('add --json lists every written file with its registry hash', async () => {
      const dir = project();
      const { stdout } = await run(dir, 'add', 'Dropdown', '--json');

      const json = parseJson(stdout);
      const expected = DROPDOWN_CLOSURE_IDS
        .flatMap(id => registry.entries[id].files)
        .map(f => ({ path: f.path, hash: f.hash }))
        .sort((a, b) => a.path.localeCompare(b.path));
      const files = [...json.files].sort((a: any, b: any) => a.path.localeCompare(b.path));

      expect(files).toEqual(expected);
      // Each one listed really is on disk
      for (const f of files) expect(fs.existsSync(path.join(dir, f.path))).toBe(true);
    });

    test('add --json reports a component that is already current as skipped', async () => {
      const dir = project({ installed: { ...DROPDOWN_CLOSURE } });
      const { stdout } = await run(dir, 'add', 'Dropdown', '--json');

      const json = parseJson(stdout);
      expect(json.skipped).toContainEqual(expect.objectContaining({ name: 'Dropdown', reason: 'up-to-date' }));
      expect(json.installed).toEqual([]);
    });

    test('add --json reports an unknown name as failed and installs the rest', async () => {
      const dir = project();
      const { code, stdout } = await run(dir, 'add', 'Foo', 'Dropdown', '--json');

      const json = parseJson(stdout);
      expect(json.failed).toContainEqual(expect.objectContaining({ name: 'Foo', reason: 'unknown' }));
      expect(json.installed).toContainEqual(expect.objectContaining({ name: 'Dropdown' }));
      expect(code).toBe(1);
    });

    test('add --json updates an outdated component without prompting', async () => {
      const dir = project({ installed: { Dropdown: '1.0.0' } });
      const { stdout } = await run(dir, 'add', 'Dropdown', '--json');

      const json = parseJson(stdout);
      const dropdown = json.installed.find((e: any) => e.name === 'Dropdown');
      expect(dropdown).toMatchObject({ id: 'Basic/Dropdown', version: '1.1.0' });
      expect(dropdown.action).toBe('update');
    });
  });

  describe('update', () => {
    test('update --json updates outdated components and skips current ones', async () => {
      const dir = project({ installed: { Dropdown: '1.0.0', Scroll: '1.0.3' } });
      const { stdout } = await run(dir, 'update', '--json');

      const json = parseJson(stdout);
      const dropdown = json.installed.find((e: any) => e.name === 'Dropdown');
      expect(dropdown).toMatchObject({ id: 'Basic/Dropdown', version: '1.1.0' });
      expect(dropdown.action).toBe('update');
      expect(json.skipped).toContainEqual(expect.objectContaining({ name: 'Scroll', reason: 'up-to-date' }));
    });

    test('update --json adds a named component that is not installed', async () => {
      const dir = project();
      const { stdout } = await run(dir, 'update', 'Icon', '--json');

      const json = parseJson(stdout);
      const icon = json.installed.find((e: any) => e.name === 'Icon');
      expect(icon).toMatchObject({ id: 'Basic/Icon', version: '1.0.0' });
      expect(icon.action).toBe('add');
    });

    test('update --json keeps local edits when an older CLI recorded a lib', async () => {
      // As in Gameface UI: ImageShared is a lib with a name and a version, and depends on a component
      const entries = structuredClone(registry.entries);
      entries['Utility/Navigation'] = {
        kind: 'component', name: 'Navigation', version: '1.0.0', category: 'Utility',
        files: [{ path: 'src/components/Utility/Navigation/Navigation.tsx', hash: 'n' }],
        dependsOn: [], npmDependencies: [],
      };
      entries['ImageShared'] = {
        kind: 'lib', name: 'ImageShared', version: '1.0.0',
        files: [{ path: 'src/components/Media/shared/types.ts', hash: 's' }],
        dependsOn: ['Utility/Navigation'], npmDependencies: [],
      } as Registry['entries'][string];

      await withServer({ ...registry, entries }, async libServer => {
        // What `add Image` with CLI 1.1.0 recorded
        const dir = project({ installed: { Navigation: '1.0.0', ImageShared: '1.0.0' } });
        const navigation = path.join(dir, 'src/components/Utility/Navigation/Navigation.tsx');
        fs.mkdirSync(path.dirname(navigation), { recursive: true });
        fs.writeFileSync(navigation, '// my edits\n');

        const { stdout } = await runAt(libServer.url, dir, 'update', '--json');

        expect(parseJson(stdout).files).toEqual([]);
        expect(fs.readFileSync(navigation, 'utf-8')).toBe('// my edits\n');
      });
    });
  });

  describe('status', () => {
    test('status --json lists installed and latest versions', async () => {
      const dir = project({ installed: { Dropdown: '1.0.0' } });
      const { stdout } = await run(dir, 'status', '--json');

      const json = parseJson(stdout);
      expect(json.components).toContainEqual(expect.objectContaining({
        id: 'Basic/Dropdown', name: 'Dropdown', installed: '1.0.0', latest: '1.1.0',
      }));
    });

    test('status --json lists every component available to add', async () => {
      // More available components than the standart (no --json) output lists inline
      const many: Registry = { ...registry, entries: { ...registry.entries } };
      for (const name of ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot']) {
        many.entries[name] = {
          kind: 'component', name, version: '1.0.0',
          files: [{ path: `src/components/Basic/${name}/${name}.tsx`, hash: 'z' }],
          dependsOn: [], npmDependencies: [],
        };
      }
      const expected = Object.values(many.entries)
        .filter(e => e.kind === 'component')
        .map(e => e.name)
        .sort();

      await withServer(many, async wide => {
        const dir = project({ installed: { utils: '1.0.0' } });
        const { stdout } = await runAt(wide.url, dir, 'status', '--json');

        const json = parseJson(stdout);
        expect([...json.available].sort()).toEqual(expected);
      });
    });
  });

  describe('track', () => {
    test('track --json records detected components without prompting', async () => {
      await withServer(track.registry, async trackServer => {
        const dir = project();
        const files = {
          [track.FILES.iconPng]: track.CONTENTS[track.FILES.iconPng],
          [track.FILES.scrollTsx]: 'export const Scroll = () => "edited";\n',
        };
        for (const [rel, contents] of Object.entries(files)) {
          fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
          fs.writeFileSync(path.join(dir, rel), contents);
        }

        const { stdout } = await runAt(trackServer.url, dir, 'track', '--json');

        const json = parseJson(stdout);
        expect(json.recorded).toHaveLength(2);
        expect(json.recorded).toContainEqual(expect.objectContaining({
          id: 'Media/Icon', name: 'Icon', version: track.VERSIONS.Icon, matches: true,
        }));
        expect(json.recorded).toContainEqual(expect.objectContaining({
          id: 'Layout/Scroll', name: 'Scroll', version: '0.0.0', matches: false,
        }));
        expect(readInstalled(dir)).toEqual({
          Icon: { version: track.VERSIONS.Icon, release: track.registry.version },
          Scroll: '0.0.0',
        });
      });
    });
  });

  describe('errors', () => {
    test('--json reports an unreachable registry as a JSON error', async () => {
      const dir = project();
      const before = readRawPackageJson(dir);

      const { code, stdout } = await runAt(UNREACHABLE_URL, dir, 'add', 'Dropdown', '--json');

      const json = parseJson(stdout);
      expect(json.ok).toBe(false);
      expect(json.error.code).toBe('registry-unavailable');
      expect(code).toBe(1);
      expect(readRawPackageJson(dir)).toBe(before);
      expect(fs.existsSync(path.join(dir, 'src'))).toBe(false);
    });

    test('--json reports a folder without package.json as a JSON error', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameface-cli-noproject-'));
      projects.push(dir);

      // Given: nothing above the folder is a project either
      for (let d = dir; ; d = path.dirname(d)) {
        expect(fs.existsSync(path.join(d, 'package.json'))).toBe(false);
        if (path.dirname(d) === d) break;
      }

      const { stdout } = await run(dir, 'status', '--json');

      const json = parseJson(stdout);
      expect(json.ok).toBe(false);
      expect(json.error.code).toBe('no-project');
    });

    test('--json reports a project without SolidJS as a JSON error', async () => {
      const dir = project({ dependencies: {} });
      const { stdout } = await run(dir, 'add', 'Dropdown', '--json');

      const json = parseJson(stdout);
      expect(json.ok).toBe(false);
      expect(json.error.code).toBe('not-solid');
    });

    test('--json reports a package.json that is not valid JSON as a JSON error', async () => {
      const dir = project();
      fs.writeFileSync(path.join(dir, 'package.json'), '{ "dependencies": { "solid-js": "^1" }, }');

      const { stdout, code } = await run(dir, 'status', '--json');

      const json = parseJson(stdout);
      expect(json.ok).toBe(false);
      expect(json.error.code).toBe('invalid-package-json');
      expect(code).toBe(1);
    });

    test('--json reports an unknown command as a JSON error', async () => {
      const dir = project();
      const { stdout } = await run(dir, 'install', 'Dropdown', '--json');

      const json = parseJson(stdout);
      expect(json.ok).toBe(false);
      expect(json.error.code).toBe('invalid-input');
      expect(stdout).not.toContain('Usage');
      expect(stdout).not.toContain('gameface-cli <command>');
    });

    test('--json reports an unknown flag as a JSON error', async () => {
      const dir = project();
      const { stdout } = await run(dir, 'add', 'Dropdown', '--json', '--test');

      const json = parseJson(stdout);
      expect(json.ok).toBe(false);
      expect(json.error.code).toBe('invalid-input');
    });

    test('--json reports a failed file download as a JSON error', async () => {
      const dir = project();
      server.failFileWith('src/components/Basic/Dropdown/Dropdown.tsx', 500);

      const { code, stdout } = await run(dir, 'add', 'Dropdown', '--json');

      const json = parseJson(stdout);
      expect(json.ok).toBe(false);
      expect(json.error.code).toBe('fetch-failed');
      expect(code).toBe(1);
    });

    test('--json reports a failed file write as a JSON error', async () => {
      const dir = project();
      // A folder where a file should go: writing to it fails on every OS
      fs.mkdirSync(path.join(dir, 'src/components/Basic/Dropdown/Dropdown.tsx'), { recursive: true });

      const { code, stdout } = await run(dir, 'add', 'Dropdown', '--json');

      const json = parseJson(stdout);
      expect(json.ok).toBe(false);
      expect(json.error.code).toBe('write-failed');
      expect(code).toBe(1);
    });

    test('track --json reports a failed package.json write as a JSON error', async () => {
      await withServer(track.registry, async trackServer => {
        const dir = project();
        const pkgPath = path.join(dir, 'package.json');
        // An untracked Scroll, so track has something to record
        const scroll = path.join(dir, track.FILES.scrollTsx);
        fs.mkdirSync(path.dirname(scroll), { recursive: true });
        fs.writeFileSync(scroll, track.CONTENTS[track.FILES.scrollTsx]);
        fs.chmodSync(pkgPath, 0o444);

        try {
          const { code, stdout } = await runAt(trackServer.url, dir, 'track', '--json');

          const json = parseJson(stdout);
          expect(json.ok).toBe(false);
          expect(json.error.code).toBe('write-failed');
          expect(code).toBe(1);
        } finally {
          // Writable again, so the project can be removed
          fs.chmodSync(pkgPath, 0o644);
        }
      });
    });
  });
});

describe('--no-install', () => {
  test('--no-install lists missing npm packages instead of installing them', async () => {
    await withServer(registryNeedingNpm(), async npmServer => {
      const dir = project();
      const deps = JSON.parse(readRawPackageJson(dir)).dependencies;

      const { stdout } = await runAt(npmServer.url, dir, 'add', 'Dropdown', '--no-install', '--json');

      const json = parseJson(stdout);
      expect(json.npm.needed).toEqual([MISSING_NPM_PKG]);
      expect(json.npm.installed).toEqual([]);
      expect(JSON.parse(readRawPackageJson(dir)).dependencies).toEqual(deps);
    });
  });

  test('--no-install without --json shows the install command', async () => {
    await withServer(registryNeedingNpm(), async npmServer => {
      const dir = project();

      const { stdout } = await runAt(npmServer.url, dir, 'add', 'Dropdown', '--no-install');

      expect(stdout).toMatch(new RegExp(`npm i [^\\n]*\\b${MISSING_NPM_PKG}\\b`));
    });
  });

  test('add --no-install --json still lists npm packages that were never installed', async () => {
    await withServer(registryNeedingNpm(), async npmServer => {
      const dir = project();
      await runAt(npmServer.url, dir, 'add', 'Dropdown', '--no-install', '--json');

      const { stdout } = await runAt(npmServer.url, dir, 'add', 'Dropdown', '--no-install', '--json');

      const json = parseJson(stdout);
      expect(json.npm.needed).toEqual([MISSING_NPM_PKG]);
      expect(json.files).toEqual([]);
    });
  });

  test('update --no-install --json lists missing npm packages of current components', async () => {
    await withServer(registryNeedingNpm(), async npmServer => {
      const dir = project({ installed: { ...DROPDOWN_CLOSURE } });

      const { stdout } = await runAt(npmServer.url, dir, 'update', '--no-install', '--json');

      const json = parseJson(stdout);
      expect(json.npm.needed).toEqual([MISSING_NPM_PKG]);
      expect(json.files).toEqual([]);
    });
  });

  test('--no-install does not list npm packages found in devDependencies', async () => {
    const dir = project({ dependencies: {} });
    const pkgPath = path.join(dir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    pkg.devDependencies = { 'solid-js': '^1.8.0' };
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

    const { stdout } = await withServer(registry, s => runAt(s.url, dir, 'add', 'Dropdown', '--no-install', '--json'));

    expect(parseJson(stdout).npm.needed).not.toContain('solid-js');
  });
});

describe('npm install failure', () => {
  // An npm registry nothing listens on, so `npm i` fails fast and offline
  const NPM_DOWN = { npm_config_registry: 'http://127.0.0.1:9/', npm_config_fetch_retries: '0' };
  const runNpmDown = (registryUrl: string, dir: string, ...args: string[]) =>
    runCli(args, { cwd: dir, registryUrl, noInput: true, timeout: RUN_TIMEOUT, env: NPM_DOWN });

  test('exits 1 when npm install fails', async () => {
    await withServer(registryNeedingNpm(), async npmServer => {
      const dir = project();

      const { stdout, code } = await runNpmDown(npmServer.url, dir, 'add', 'Dropdown', '--json');

      expect(parseJson(stdout).npm.failed).toEqual([MISSING_NPM_PKG]);
      expect(code).toBe(1);
    });
  });

  test('shows the manual npm i command even when no files were written', async () => {
    const dir = project();
    await withServer(registryNeedingNpm(), s => runAt(s.url, dir, 'add', 'Dropdown', '--no-install'));

    // Give the registry the real hashes of what is now on disk, so the next run writes nothing
    const reg = registryNeedingNpm();
    for (const entry of Object.values(reg.entries)) {
      for (const file of entry.files) {
        const onDisk = path.join(dir, file.path);
        if (fs.existsSync(onDisk)) file.hash = crypto.createHash('sha256').update(fs.readFileSync(onDisk)).digest('hex');
      }
    }

    await withServer(reg, async s => {
      const { stdout } = await runNpmDown(s.url, dir, 'update', 'Dropdown', '--hard');

      expect(stdout).toContain('Everything already up to date');
      expect(stdout).toContain('npm installation failed');
      expect(stdout).toMatch(new RegExp(`npm i [^\\n]*\\b${MISSING_NPM_PKG}\\b`));
    });
  });
});
