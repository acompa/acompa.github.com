import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { previewAccess } from './access.mjs';
import { createEditorApiPlugin } from './api.mjs';
import { createIslandsPlugin } from './islands.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Shared previews mount only the read-only picker at `/editor`. Local dev mounts:
 *  - `/editor` in-place post editor
 *  - `/__editor/islands/[slug]` the rendered components of an MDX post
 *  - `/__editor/api/*` local file read/write/upload middleware
 *
 * Completely inactive during `astro build` so zero editor code ships to production.
 */
export default function devEditor({ previewOrigin } = {}) {
  return {
    name: 'acompa-dev-editor',
    hooks: {
      'astro:config:setup'({ command, config, injectRoute, injectScript, updateConfig }) {
        if (command !== 'dev') {
          return;
        }

        if (![false, 'localhost', '127.0.0.1', '::1'].includes(config.server.host)) {
          throw new Error('Keep Astro on loopback. Use npm run dev:tailscale to share a read-only preview.');
        }

        if (previewOrigin !== undefined) {
          const url = new URL(previewOrigin);
          const magicDNS = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+\.ts\.net$/;
          if (url.origin !== previewOrigin || url.protocol !== 'https:' || !magicDNS.test(url.hostname)) {
            throw new Error('Expected the exact HTTPS origin of the Tailscale node.');
          }
          // The shared process never mounts the writable API or the MDX editing routes.
          injectRoute({ pattern: '/editor', entrypoint: path.join(__dirname, 'PreviewPage.astro') });
          updateConfig({
            server: { host: '127.0.0.1', allowedHosts: [url.hostname] },
            devToolbar: { enabled: false },
            vite: {
              server: { cors: false, strictPort: true },
              plugins: [previewAccess(previewOrigin)],
            },
          });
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
