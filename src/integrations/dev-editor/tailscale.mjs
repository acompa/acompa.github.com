import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { dev } from 'astro';

const macApp = '/Applications/Tailscale.app/Contents/MacOS/Tailscale';
const cli = existsSync(macApp) ? macApp : 'tailscale';
const status = (...args) => JSON.parse(execFileSync(cli, [...args, 'status', '--json'], { encoding: 'utf8' }));

const port = Number(process.argv[2] ?? 8443);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error('Choose a Tailscale HTTPS port between 1024 and 65535.');
}
const { BackendState, Self } = status();
if (BackendState !== 'Running' || !Self?.DNSName) throw new Error('Connect to Tailscale first.');
const routes = status('serve');
const hostname = Self.DNSName.replace(/\.$/, '').toLowerCase();
const inUse = (route) => route?.TCP?.[port] || route?.AllowFunnel?.[`${hostname}:${port}`];
if ([routes, ...Object.values(routes?.Foreground ?? {})].some(inUse)) {
  throw new Error(`Tailscale port ${port} is in use. Pick another with npm run dev:tailscale -- <port>.`);
}

process.env.TAILSCALE_PREVIEW_ORIGIN = `https://${hostname}:${port}`;
const site = await dev({ server: { host: '127.0.0.1', port } });
try {
  if (site.address.address !== '127.0.0.1') throw new Error('Expected a loopback listener.');
  // Use the actual port Astro acquired. Foreground Serve removes this route when it exits.
  const serve = spawn(cli, ['serve', `--https=${port}`, `http://127.0.0.1:${site.address.port}`], { stdio: 'inherit' });
  const stop = () => serve.kill('SIGINT');
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const [code] = await once(serve, 'exit');
  process.exitCode = code ?? 0;
} finally {
  await site.stop();
}
