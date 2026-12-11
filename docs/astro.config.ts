import starlight from '@astrojs/starlight'
import { defineConfig } from 'astro/config'
import starlightSidebarTopics from 'starlight-sidebar-topics'
import starlightLinksValidator from 'starlight-links-validator';
import coherentTheme, { generateMultipleDocsChangelog, generateVersionWithPackageJSON } from 'coherent-docs-theme'
import path from 'path';
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function getConfig() {
  const documentations = [
    'e2e', 
    'gameface-vite-plugin', 
    'vite-solid-style-to-css-plugin', 
    'vite-gameface-style-transformer',
    'vite-gameface-rasterize',
    'interaction-manager',
    'gameface-motion',
    'data-binding-autocomplete', 
    'eslint-plugin-gameface', 
    'create-gameface-app', 
    'gameface-cli'
  ];

  const sideBarTopics = [
    {
      link: '/e2e/getting-started',
      label: 'Gameface E2E',
      id: 'e2e',
      icon: 'rocket',
      items: [
        await generateVersionWithPackageJSON(
          '../e2e/package.json',
          'https://npmjs.org/gameface-e2e'
        ),
        {
          label: 'Getting Started',
          autogenerate: { directory: 'e2e/getting-started' },
        },
        {
          label: 'Concepts',
          autogenerate: { directory: 'e2e/concepts' },
        },
        generateMultipleDocsChangelog('e2e', path.join(__dirname, `./src/content/docs/e2e/changelog/index.mdx`)),
        {
          label: 'API Reference',
          collapsed: true,
          autogenerate: { directory: 'e2e/api', collapsed: true },

        },
      ],
    },
    {
      link: '/interaction-manager/getting-started',
      label: 'Interaction manager',
      id: 'interaction-manager',
      icon: 'puzzle',
      items: [
        await generateVersionWithPackageJSON(
          '../interaction-manager/package.json',
          'https://npmjs.org/coherent-gameface-interaction-manager'
        ),

        { label: 'Getting Started', autogenerate: { directory: 'interaction-manager/getting-started' } },
        { label: 'Features', autogenerate: { directory: 'interaction-manager/features' } },
        generateMultipleDocsChangelog('interaction-manager', path.join(__dirname, `./src/content/docs/interaction-manager/changelog/index.mdx`)),
      ],
    },
    {
      link: '/gameface-motion/getting-started',
      label: 'Gameface Motion',
      id: 'gameface-motion',
      icon: 'star',
      items: [
        await generateVersionWithPackageJSON(
          '../gameface-motion/package.json',
          'https://npmjs.org/gameface-motion'
        ),
        { label: 'Getting Started', autogenerate: { directory: 'gameface-motion/getting-started' } },
        { label: 'Concepts', autogenerate: { directory: 'gameface-motion/concepts' } },
        generateMultipleDocsChangelog('gameface-motion', path.join(__dirname, `./src/content/docs/gameface-motion/changelog/index.mdx`)),
        {
          label: 'API Reference',
          collapsed: true,
          items: [
            'gameface-motion/api/create-motion',
            { label: 'Motion instance methods', collapsed: true, autogenerate: { directory: 'gameface-motion/api/motion' } },
            'gameface-motion/api/timeline',
            { label: 'Functions', collapsed: true, autogenerate: { directory: 'gameface-motion/api/functions' } },
            'gameface-motion/api/types',
          ],
        },
      ],
    },
    {
      link: '/gameface-vite-plugin/getting-started',
      label: 'Gameface Vite Plugin',
      id: 'gameface-vite-plugin',
      icon: 'seti:vite',
      items: [
        await generateVersionWithPackageJSON(
          '../gameface-ui-vite-plugins/vite-gameface/package.json',
          'https://npmjs.org/vite-gameface'
        ),
        {
          label: 'Vite Solid Plugin Notice',
          link: '/gameface-vite-plugin/vite-plugin-solid/',
          badge: {
            text: `Important`,
            variant: 'caution',
          },
        },
        {
          label: 'Getting Started',
          autogenerate: { directory: 'gameface-vite-plugin/getting-started' },
        },
        {
          label: 'Concepts',
          autogenerate: { directory: 'gameface-vite-plugin/concepts' },
        },
        generateMultipleDocsChangelog('gameface-vite-plugin', path.join(__dirname, `./src/content/docs/gameface-vite-plugin/changelog/index.mdx`)),
      ],
    },
    {
      link: '/vite-solid-style-to-css-plugin/getting-started',
      label: 'Solid Style to CSS Plugin',
      id: 'vite-solid-style-to-css-plugin',
      icon: 'seti:css',
      items: [
        await generateVersionWithPackageJSON(
          '../gameface-ui-vite-plugins/vite-solid-style-to-css/package.json',
          'https://npmjs.org/vite-solid-style-to-css'
        ),
        {
          label: 'Getting Started',
          autogenerate: { directory: 'vite-solid-style-to-css-plugin/getting-started' },
        },
        {
          label: 'Concepts',
          autogenerate: { directory: 'vite-solid-style-to-css-plugin/concepts' },
        },
        generateMultipleDocsChangelog('vite-solid-style-to-css-plugin', path.join(__dirname, `./src/content/docs/vite-solid-style-to-css-plugin/changelog/index.mdx`)),
      ],
    },
    {
      link: '/vite-gameface-style-transformer/getting-started',
      label: 'Vite Style Transformer',
      id: 'vite-gameface-style-transformer',
      icon: 'seti:css',
      items: [
        await generateVersionWithPackageJSON(
          '../gameface-ui-vite-plugins/vite-gameface-style-transformer/package.json',
          'https://npmjs.org/vite-plugin-gameface-styles'
        ),
        {
          label: 'Getting Started',
          autogenerate: { directory: 'vite-gameface-style-transformer/getting-started' },
        },
        {
          label: 'Concepts',
          autogenerate: { directory: 'vite-gameface-style-transformer/concepts' },
        },
        generateMultipleDocsChangelog('vite-gameface-style-transformer', path.join(__dirname, `./src/content/docs/vite-gameface-style-transformer/changelog/index.mdx`)),
      ],
    },
    {
      link: '/vite-gameface-rasterize/getting-started',
      label: 'Vite Rasterize',
      id: 'vite-gameface-rasterize',
      icon: 'seti:image',
      items: [
        await generateVersionWithPackageJSON(
          '../gameface-ui-vite-plugins/vite-gameface-rasterize/package.json',
          'https://npmjs.org/vite-gameface-rasterize'
        ),
        {
          label: 'Getting Started',
          autogenerate: { directory: 'vite-gameface-rasterize/getting-started' },
        },
        {
          label: 'Concepts',
          autogenerate: { directory: 'vite-gameface-rasterize/concepts' },
        },
        generateMultipleDocsChangelog('vite-gameface-rasterize', path.join(__dirname, `./src/content/docs/vite-gameface-rasterize/changelog/index.mdx`)),
        {
          label: 'API Reference',
          collapsed: true,
          autogenerate: { directory: 'vite-gameface-rasterize/api', collapsed: true },
        },
      ],
    },
    {
      link: '/eslint-plugin-gameface/getting-started',
      label: 'ESLint plugin for Gameface',
      id: 'eslint-plugin-gameface',
      icon: 'seti:eslint',
      items: [
        await generateVersionWithPackageJSON(
          '../eslint-gameface/packages/eslint-plugin-gameface/package.json',
          'https://npmjs.org/eslint-plugin-gameface'
        ),
        {
          label: 'Getting Started',
          autogenerate: { directory: 'eslint-plugin-gameface/getting-started' },
        },
        {
          label: 'Guides',
          autogenerate: { directory: 'eslint-plugin-gameface/guides' },
        },
        generateMultipleDocsChangelog('eslint-plugin-gameface', path.join(__dirname, `./src/content/docs/eslint-plugin-gameface/changelog/index.mdx`)),
      ],
    },
    {
      link: '/data-binding-autocomplete/getting-started',
      label: 'Data binding autocomplete',
      id: 'data-binding-autocomplete',
      icon: 'vscode',
      items: [
        await generateVersionWithPackageJSON(
          '../language-server/package.json',
          '/data-binding-autocomplete/getting-started/'
        ),
        {
          label: 'Getting Started',
          autogenerate: { directory: 'data-binding-autocomplete/getting-started' },
        },
        {
          label: 'Downloads',
          link: 'data-binding-autocomplete/downloads'
        },
      ],
    },
    {
      link: '/create-gameface-app/getting-started',
      label: 'Create Gameface App',
      id: 'create-gameface-app',
      icon: 'seti:powershell',
      items: [
        await generateVersionWithPackageJSON(
          '../cli/create-gameface-app/package.json',
          'https://npmjs.org/create-gameface-app'
        ),
        {
          label: 'Getting Started',
          autogenerate: { directory: 'create-gameface-app/getting-started' },
        },
        generateMultipleDocsChangelog('create-gameface-app', path.join(__dirname, `./src/content/docs/create-gameface-app/changelog/index.mdx`)),
      ],
    },
    {
      link: '/gameface-cli/getting-started',
      label: 'Gameface CLI',
      id: 'gameface-cli',
      icon: 'seti:powershell',
      items: [
        await generateVersionWithPackageJSON(
          '../cli/gameface-cli/package.json',
          'https://npmjs.org/gameface-cli'
        ),
        {
          label: 'Getting Started',
          autogenerate: { directory: 'gameface-cli/getting-started' },
        },
        generateMultipleDocsChangelog('gameface-cli', path.join(__dirname, `./src/content/docs/gameface-cli/changelog/index.mdx`)),
      ],
    },
  ];

  return defineConfig({
    vite: {
      // Pre-bundle the anime.js entry points the gameface-motion previews use. Without this, the dev
      // server finds them only when a preview loads, re-bundles, and the open page gets 504s.
      optimizeDeps: {
        include: ['animejs', 'animejs/animation', 'animejs/easings', 'animejs/timer', 'animejs/utils'],
      },
      server: {
        fs: {
          allow: ['.', './src/content/docs/interaction-manager', './src/content/docs/eslint-plugin-gameface', './src/content/docs/gameface-cli', '../gameface-motion/src'],
        },
      },
      resolve: {
        preserveSymlinks: true,
        // The gameface-motion previews import the library source; its anime.js comes from the docs' own node_modules.
        dedupe: ['animejs'],
        alias: {
          '@components': path.join(__dirname, "src", "components"),
          '@gameface-motion': path.join(__dirname, "..", "gameface-motion", "src", "gameface-motion.ts"),
        }
      }
    },
    redirects: documentations.reduce((acc: Record<string, string>, doc) => {
      acc[`/${doc}`] = `/${doc}/getting-started/`;
      return acc;
    }, {}),
    integrations: [
      starlight({
        favicon: '/favicon-32x32.png',
        logo: {
          dark: './src/assets/gameface-ui-header-dark.svg',
          light: './src/assets/gameface-ui-header-light.svg',
          replacesTitle: true
        },
        title: 'Gameface Frontend Tools',
        components: {
          Sidebar: 'coherent-docs-theme/components/SideBarWithDropdown.astro',
        },
        credits: false,
        customCss: ['./src/styles/custom.css'],
        plugins: [
          ...coherentTheme({
            documentation: "UI Tools"
          }),
          starlightLinksValidator(),
          starlightSidebarTopics(sideBarTopics, {
            topics: documentations.reduce((acc: Record<string, string[]>, doc) => {
              acc[doc] = [`/${doc}/changelog`];
              return acc;
            }, {})
          }),
        ],
        social: [
          {
            icon: 'laptop',
            label: 'Site',
            href: 'https://coherent-labs.com/',
          },
          {
            icon: 'email',
            label: 'Email',
            href: 'https://coherent-labs.com/get-in-touch'
          },
        ],
      }),
    ],
    site: 'https://frontend-tools.coherent-labs.com',
  })
}

export default getConfig();
