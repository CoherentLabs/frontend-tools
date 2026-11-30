import { build } from 'vite';
import { realpathSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
// The real path: on Windows the shell's drive letter case (g: vs G:) can differ from
// the one Vite resolves imports with, and the bundle would then hold every module
// twice (two writer registries). Root and entry must use the same spelling.
const rootDir = realpathSync.native(resolve(__dirname, '..'));

// UMD build for plain <script> pages (tests, the Player). animejs is bundled in.
const config = (fileName, minify = false, sourcemap = false) => ({
    configFile: false,
    root: rootDir,
    build: {
        outDir: 'dist',
        emptyOutDir: false,
        sourcemap,
        minify,
        lib: {
            entry: resolve(rootDir, 'src/gameface-motion.ts'),
            name: 'gamefaceMotion',
            formats: ['umd'],
            fileName,
        },
    },
});

await build(config(() => 'gameface-motion.js'));
await build(config(() => 'gameface-motion.min.js', 'esbuild', true));
