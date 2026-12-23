import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEditorApiPlugin } from './api.mjs';
import { createIslandsPlugin } from './islands.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Dev-only Astro integration that mounts:
 *  - `/editor` in-place post editor
 *  - `/__editor/islands/[slug]` the rendered components of an MDX post
 *  - `/__editor/api/*` local file read/write/upload middleware
 *
 * Completely inactive during `astro build` so zero editor code ships to production.
 */
export default function devEditor() {
  return {
    name: 'acompa-dev-editor',
    hooks: {
      'astro:config:setup'({ command, config, injectRoute, injectScript, updateConfig }) {
        if (command !== 'dev') {
          return;
        }

        const rootDir = fileURLToPath(config.root);
        const blogDir = path.join(rootDir, 'src', 'content', 'blog');
        const imagesDir = path.join(rootDir, 'public', 'images');

        injectRoute({
          pattern: '/editor',
          entrypoint: path.join(__dirname, 'EditorPage.astro'),
        });

        injectRoute({
          pattern: '/__editor/islands/[slug]',
          entrypoint: path.join(__dirname, 'IslandsPage.astro'),
        });

        injectScript(
          'page',
          `if (import.meta.hot) {
            const path = window.location.pathname;
            const isEditorPage = path === '/editor' || path === '/editor/';
            const isEditorPreview = new URLSearchParams(window.location.search).has('__editor_preview');
            const isComponent = path.startsWith('/__editor/islands/');
            if (isEditorPage || isEditorPreview || isComponent) {
              import.meta.hot.on('vite:beforeFullReload', (payload) => {
                payload.path = '/__editor-prevent-reload.html';
              });
            }
          }`,
        );

        updateConfig({
          vite: {
            plugins: [createEditorApiPlugin({ blogDir, imagesDir }), createIslandsPlugin({ blogDir })],
            // Vite reloads the page when it finds a dependency late, and the script above stops reloads.
            optimizeDeps: { entries: [path.join(__dirname, 'editor-client.ts')] },
          },
        });
      },
    },
  };
}
