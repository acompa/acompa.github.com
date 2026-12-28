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
  const serve = spawn(cli, ['serve', `--https=${port}`, `http://127.0.0.1:${site.address.port}`], { stdio: 'inherit' });
  // Vite calls process.exit() on interactive quit or stdin EOF, bypassing async cleanup.
  const events = ['SIGINT', 'SIGTERM', 'SIGHUP', 'exit'];
  const stop = () => {
    if (serve.exitCode === null && serve.signalCode === null && !serve.killed) serve.kill('SIGINT');
  };
  for (const event of events) process.once(event, stop);
  try {
    const [code] = await once(serve, 'exit');
    process.exitCode = code ?? 0;
  } finally {
    for (const event of events) process.off(event, stop);
  }
} finally {
  await site.stop();
}
