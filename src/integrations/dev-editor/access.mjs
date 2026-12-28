const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_HOST = /^(?:127\.0\.0\.1|\[::1\]|(?:[a-z0-9-]+\.)*localhost)(?::([1-9]\d{0,4}))?$/i;

// Neither a Host header nor a forwarded address proves where a connection came from.
export function isOwnRequest({ socket, headers, method }, previewOrigin) {
  if (!LOOPBACK.has(socket.remoteAddress)) return false;
  const { host, origin } = headers;
  const read = method === 'GET' || method === 'HEAD';
  if (previewOrigin) {
    // Serve terminates TLS and preserves the external Host, including the HTTPS port.
    return read && `https://${host}` === previewOrigin && (origin === undefined || origin === previewOrigin);
  }

  if (Object.keys(headers).some((key) => key === 'forwarded' || key.startsWith('x-forwarded-'))) return false;
  const local = LOCAL_HOST.exec(host ?? '');
  if (!local || Number(local[1] ?? (socket.encrypted ? 443 : 80)) !== socket.localPort) return false;
  return origin === undefined ? read : origin === `${socket.encrypted ? 'https' : 'http'}://${host}`;
}

export function previewAccess(previewOrigin) {
  return {
    name: 'acompa-read-only-preview',
    enforce: 'pre',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!isOwnRequest(req, previewOrigin) || /^\/__open-in-editor/i.test(req.url)) {
          return res.writeHead(403).end('Forbidden');
        }
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
        next();
      });
    },
  };
}
