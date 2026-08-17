import http from 'node:http';
import path from 'node:path';
import { handleApi } from './api.js';
import { readJsonBody, sendJson, serveFile } from './http-util.js';
import { seed } from './seed.js';
import { ROOT, UPLOAD_DIR, db } from './store.js';

const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT ?? 4000);
const EVIDENCE_PREFIX = '/api/evidence/';

db.load();
if (db.isEmpty) {
  seed();
  console.log('Seeded demo network: 3 programmes, 17 identities.');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
  try {
    if (url.pathname.startsWith(EVIDENCE_PREFIX)) {
      const file = decodeURIComponent(url.pathname.slice(EVIDENCE_PREFIX.length));
      if (serveFile(res, UPLOAD_DIR, file)) return;
      return sendJson(res, 404, { error: 'Evidence file not found.' });
    }

    if (url.pathname.startsWith('/api/')) {
      const body = req.method === 'POST' ? await readJsonBody(req) : {};
      const result = await handleApi(req, res, { url, body });
      if (!result) return sendJson(res, 404, { error: `No API route for ${req.method} ${url.pathname}` });
      return sendJson(res, result.status, result.payload);
    }

    const relative = url.pathname === '/' ? '/index.html' : url.pathname;
    if (serveFile(res, PUBLIC_DIR, relative)) return;
    if (!path.extname(relative) && serveFile(res, PUBLIC_DIR, `${relative}.html`)) return;
    sendJson(res, 404, { error: 'Not found' });
  } catch (error) {
    const status = error.status ?? 500;
    if (status >= 500) console.error(error);
    sendJson(res, status, { error: error.message, ...(error.extra ?? {}) });
  }
});

server.listen(PORT, () => {
  console.log(`\n  SevaChain prototype running on http://localhost:${PORT}\n`);
  console.log('  Donor & public portal  /         NGO console         /gov');
  console.log('  Field app              /field    Audit & compliance  /audit\n');
  console.log('  Demo PIN for every digital identity: 1234\n');
});
