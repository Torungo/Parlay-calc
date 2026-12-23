import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import express from 'express';
import { errorHandler, HttpError } from './lib/http';
import { musicRouter } from './music/router';
import { playlistRouter } from './playlists/router';

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin'); // YouTube needs the referrer, or error 153
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Local app only: refuse other hosts and cross-site writes.
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) { res.status(403).end(); return; }
  if (req.method !== 'GET' && req.headers.origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.origin)) { res.status(403).end(); return; }
  next();
});
app.use(express.json({ limit: '60mb' }));
app.use('/api', musicRouter);
app.use('/api', playlistRouter);
app.use('/api', (_q, _r, next) => next(new HttpError(404, 'not_found', 'No such route.')));
const dist = resolve('dist');
if (existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(resolve(dist, 'index.html')) : next()));
}
app.use(errorHandler);

const port = Number(process.env.PORT ?? 4747);
const server = app.listen(port, 'localhost', () => { console.log(`World Crate is running at http://localhost:${port}`); process.send?.({ ready: port }); });
server.on('error', (e: NodeJS.ErrnoException) => { process.send?.({ failed: e.code }); console.error(e.code === 'EADDRINUSE' ? `Port ${port} is busy.` : e.message); process.exit(1); });
