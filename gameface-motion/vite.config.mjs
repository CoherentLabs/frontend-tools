import { defineConfig } from 'vite';
import { resolve } from 'path';
import dts from 'vite-plugin-dts';

// ESM build for bundlers (GFUI's Utility/Motion, the editor's view agent).
// animejs stays external so the consumer's bundler dedupes it.
export default defineConfig({
    plugins: [
        dts({
            rollupTypes: true,
            outDir: 'dist/types',
            tsconfigPath: './tsconfig.json',
        }),
    ],
    esbuild: {
        keepNames: true,
    },
    build: {
        outDir: 'esm',
        minify: false,
        sourcemap: true,
        lib: {
            entry: resolve(__dirname, 'src/gameface-motion.ts'),
            name: 'gameface-motion',
            formats: ['es'],
            fileName: (_, name) => `${name}.js`,
        },
        rollupOptions: {
            external: [/^animejs(\/.*)?$/],
        },
    },
});
