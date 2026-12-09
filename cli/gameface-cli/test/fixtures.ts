import crypto from 'node:crypto';
import type { Registry } from '../types.js';

/**
 * A miniature registry that mirrors the shapes of the real one
 */
export const registry: Registry = {
  version: '1.0.0',
  entries: {
    'Basic/Dropdown': {
      kind: 'component',
      name: 'Dropdown',
      version: '1.1.0',
      category: 'Basic',
      files: [
        { path: 'src/components/Basic/Dropdown/Dropdown.tsx', hash: 'a' },
        { path: 'src/components/Basic/Dropdown/Dropdown.module.scss', hash: 'b' },
      ],
      dependsOn: ['Layout/Scroll', 'BaseComponent'],
      npmDependencies: ['solid-js'],
    },
    'Layout/Scroll': {
      kind: 'component',
      name: 'Scroll',
      version: '1.0.3',
      category: 'Layout',
      files: [{ path: 'src/components/Layout/Scroll/Scroll.tsx', hash: 'c' }],
      dependsOn: ['utils'],
      npmDependencies: [],
    },
    'Basic/Icon': {
      kind: 'component',
      name: 'Icon',
      version: '1.0.0',
      category: 'Basic',
      files: [
        { path: 'src/components/Basic/Icon/Icon.tsx', hash: 'd' },
        { path: 'scripts/gen-icons.mjs', hash: 'e' },
      ],
      dependsOn: [],
      npmDependencies: [],
    },
    // Recipes go through the same pipeline as components, but live in
    // src/recipes/ and are excluded from the "components available" count.
    'HealthBar': {
      kind: 'recipe',
      name: 'HealthBar',
      version: '1.0.0',
      files: [{ path: 'src/recipes/HealthBar/HealthBar.tsx', hash: 'i' }],
      dependsOn: ['Layout/Scroll'],
      npmDependencies: [],
    },
    // Libs as in the real registry: most have no name and no version,
    // BaseComponent has a name but no version.
    'utils': {
      kind: 'lib',
      files: [{ path: 'src/components/utils/clamp.ts', hash: 'f' }],
      dependsOn: [],
      npmDependencies: [],
    },
    'types': {
      kind: 'lib',
      files: [{ path: 'src/components/types/index.ts', hash: 'g' }],
      dependsOn: ['BaseComponent'],
      npmDependencies: [],
    },
    'BaseComponent': {
      kind: 'lib',
      name: 'BaseComponent',
      files: [{ path: 'src/components/BaseComponent/BaseComponent.tsx', hash: 'h' }],
      dependsOn: ['types'],
      npmDependencies: [],
    },
  },
};

/** What `add Dropdown` records in package.json: the versioned entries it pulls in. Libs are copied, not recorded. */
export const DROPDOWN_CLOSURE = {
  Dropdown: '1.1.0',
  Scroll: '1.0.3',
};

/** What `add Dropdown` writes to package.json: each component with the release it came from. */
export const DROPDOWN_CLOSURE_RECORDS = {
  Dropdown: { version: '1.1.0', release: registry.version },
  Scroll: { version: '1.0.3', release: registry.version },
};

/** The older release the "installed from an older release" fixtures came from. */
export const OLD_RELEASE = '0.9.0';

/** A file as an older release shipped it: different bytes from what the fixture server serves now. */
export const oldContents = (release: string, filePath: string) =>
  `// ${filePath} as released in ${release}\n`;

const sha256 = (contents: string) => crypto.createHash('sha256').update(contents).digest('hex');

/**
 * The registry of an older release: `latest`'s entries, with the component
 * versions in `versions` (by name) and the real hashes of `oldContents`, so
 * files written with `oldContents` match it exactly.
 */
export function olderRegistry(latest: Registry, release: string, versions: Record<string, string> = {}): Registry {
  const entries = structuredClone(latest.entries);
  for (const entry of Object.values(entries)) {
    if (entry.kind !== 'lib' && versions[entry.name]) entry.version = versions[entry.name];
    for (const file of entry.files) file.hash = sha256(oldContents(release, file.path));
  }
  return { version: release, entries };
}

/** Registry ids of the libs, which every component here eventually pulls in. */
export const LIB_IDS = ['utils', 'types', 'BaseComponent'];

/** The files of `ids` as `release` installed them, ready for `writeFiles`. */
export function oldFiles(reg: Registry, release: string, ids: string[]): Record<string, string> {
  return Object.fromEntries(
    ids.flatMap(id => reg.entries[id].files).map(f => [f.path, oldContents(release, f.path)]),
  );
}

/** The shared registry's previous release: Dropdown, Icon and HealthBar were older; Scroll was already current. */
export const oldRegistry = olderRegistry(registry, OLD_RELEASE, { Dropdown: '1.0.0', Icon: '0.9.0', HealthBar: '0.9.0' });

/**
 * A project that installed `versions` (by component name) from the older
 * release, unedited: what to record in package.json, and the files to put on
 * disk (those components' and every lib's, as that release shipped them).
 */
export function fromOldRelease(versions: Record<string, string>) {
  const installed = Object.fromEntries(
    Object.entries(versions).map(([name, version]) => [name, { version, release: OLD_RELEASE }]),
  );
  const ids = Object.keys(oldRegistry.entries).filter(id => oldRegistry.entries[id].name! in versions);
  return { installed, files: oldFiles(oldRegistry, OLD_RELEASE, [...ids, ...LIB_IDS]) };
}
