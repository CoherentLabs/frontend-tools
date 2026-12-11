import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { expect } from 'vitest';

const CLI_PATH = fileURLToPath(new URL('../dist/index.js', import.meta.url));

/** Clack emits colours and cursor codes; strip them before asserting on output. */
const ANSI = /\x1B\[[0-?]*[ -/]*[@-~]/g;
const strip = (s: string) => s.replace(ANSI, '');

export interface FixtureServer {
  url: string;
  /** Every path requested, in order. Duplicate entries mean a duplicate fetch. */
  hits: string[];
  /** Make /registry.json respond with this status instead of the fixture. */
  failRegistryWith: (status: number) => void;
  /** Make /registry.json respond 200 with a body that isn't JSON. */
  serveInvalidRegistry: () => void;
  /** Make one file, by registry path, respond with this status. */
  failFileWith: (filePath: string, status: number) => void;
  /** Restore normal registry and file serving. */
  reset: () => void;
  close: () => Promise<void>;
}

/** What the fixture server serves for a file, by registry path. */
export const servedContents = (filePath: string) => `// fixture contents for /${filePath}\n`;

export const sha256 = (contents: string | Buffer) =>
  crypto.createHash('sha256').update(contents).digest('hex');

/**
 * Stands in for raw.githubusercontent.com. Serves the registry at
 * /registry.json and synthesises contents for every other path, so fixtures
 * only have to declare file paths, not file bodies.
 *
 * `releases` are older releases' registries, served at /<release>/registry.json.
 * Any other /<release>/registry.json responds 404. /releases.json lists them,
 * standing in for GitHub's list of releases.
 */
export async function startFixtureServer(
  registry: unknown,
  opts: { releases?: Record<string, unknown> } = {},
): Promise<FixtureServer> {
  const releases = opts.releases ?? {};
  const hits: string[] = [];
  const state = {
    registryStatus: 200,
    registryBody: null as string | null,
    failedFiles: new Map<string, number>(),
  };

  const server = http.createServer((req, res) => {
    const url = req.url ?? '';
    hits.push(url);

    if (url === '/registry.json') {
      if (state.registryStatus !== 200) {
        res.writeHead(state.registryStatus, { 'content-type': 'text/plain' });
        res.end('registry unavailable');
        return;
      }

      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(state.registryBody ?? JSON.stringify(registry));
      return;
    }

    if (url === '/releases.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(Object.keys(releases)));
      return;
    }

    const release = url.match(/^\/([^/]+)\/registry\.json$/)?.[1];
    if (release !== undefined) {
      if (!Object.hasOwn(releases, release)) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('no such release');
        return;
      }

      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(releases[release]));
      return;
    }

    const failStatus = state.failedFiles.get(url.replace(/^\//, ''));
    if (failStatus) {
      res.writeHead(failStatus, { 'content-type': 'text/plain' });
      res.end('file unavailable');
      return;
    }

    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end(servedContents(url.replace(/^\//, '')));
  });

  // Port 0 lets the OS pick a free one, so parallel test files never collide
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    hits,
    failRegistryWith: (status: number) => { state.registryStatus = status; },
    serveInvalidRegistry: () => { state.registryBody = '<html>not json</html>'; },
    failFileWith: (filePath: string, status: number) => { state.failedFiles.set(filePath, status); },
    reset: () => { state.registryStatus = 200; state.registryBody = null; state.failedFiles.clear(); },
    close: () => new Promise<void>(resolve => { server.close(() => resolve()); }),
  };
}

/**
 * A component's entry in package.json's `gameface-ui-components`: what the CLI
 * writes now, or a plain version (written by an older gameface-cli, or by
 * `track` for files that differ from the registry).
 */
export type Recorded = string | { version: string; release: string };

/** A port with nothing listening on it, for simulating an unreachable host. */
export const UNREACHABLE_URL = 'http://127.0.0.1:1';

/**
 * A throwaway SolidJS project.
 *
 * `dependencies` must list every npm package the fixture components declare —
 * findDeps only queues packages that are missing, so a complete list keeps the
 * suite from shelling out to a real `npm i`.
 */
export function makeProject(opts: {
  dependencies?: Record<string, string>;
  installed?: Record<string, Recorded>;
  /** Indentation to write package.json with — '\t', 4, etc. Defaults to 2 spaces. */
  indent?: string | number;
} = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameface-cli-'));

  const packageJson: Record<string, unknown> = {
    name: 'fixture-app',
    version: '1.0.0',
    dependencies: opts.dependencies ?? { 'solid-js': '^1.8.0' },
  };

  if (opts.installed) packageJson['gameface-ui-components'] = opts.installed;

  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify(packageJson, null, opts.indent ?? 2) + '\n',
  );
  return dir;
}

/** The project's package.json as written on disk, whitespace and all. */
export function readRawPackageJson(dir: string): string {
  return fs.readFileSync(path.join(dir, 'package.json'), 'utf-8');
}

export function removeProject(dir: string) {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}

export function readInstalled(dir: string): Record<string, Recorded> | undefined {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8'));
  return pkg['gameface-ui-components'];
}

/**
 * The whole of stdout must be one JSON object — any clack line, help text or
 * second object around it makes JSON.parse throw.
 */
export function parseJson(stdout: string): any {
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

/** Puts files on disk at their registry paths, as an existing project would have them. */
export function writeFiles(dir: string, files: Record<string, string>) {
  for (const [rel, contents] of Object.entries(files)) {
    const dest = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, contents);
  }
}

export interface CliResult {
  stdout: string;
  stderr: string;
  code: number;
}

/**
 * Spawns the built CLI against a temp project and a fixture registry.
 *
 * `noInput` closes stdin straight away, so a prompt has nothing to read.
 * `timeout` kills a run that still waits on one, instead of hanging the suite.
 */
export function runCli(
  args: string[],
  opts: { cwd: string; registryUrl: string; noInput?: boolean; timeout?: number; env?: Record<string, string> },
): Promise<CliResult> {
  return new Promise(resolve => {
    const child = execFile(
      process.execPath,
      [CLI_PATH, ...args],
      {
        cwd: opts.cwd,
        env: { ...process.env, ...opts.env, GAMEFACE_REGISTRY_URL: opts.registryUrl },
        timeout: opts.timeout ?? 0,
      },
      (err, stdout, stderr) => {
        const code = typeof (err as any)?.code === 'number' ? (err as any).code : err ? 1 : 0;
        resolve({ stdout: strip(stdout), stderr: strip(stderr), code });
      },
    );
    if (opts.noInput) child.stdin?.end();
  });
}
