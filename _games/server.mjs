import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { ConflictError, createRooms, memoryStore } from './rooms.mjs';
import { RequestError } from './util.mjs';

const roomCode = /^[A-Z]{4}$/;
const playerToken = /^[\w-]{32}$/;
const heartbeat = 15_000;
const maxBuffered = 1_000_000;
const mimeTypes = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
};

async function readBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) {
    throw new RequestError(415, 'Send JSON data.');
  }
  let length = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 4_096) {
      request.resume();
      throw new RequestError(413, 'This request is too large.');
    }
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // Malformed JSON and non-object JSON use the same response.
  }
  throw new RequestError(400, 'The request contains invalid data.');
}

function cleanName(value) {
  if (value !== undefined && typeof value !== 'string') throw new RequestError(400, 'Enter a nickname.');
  const name = (value || '').replace(/[\p{C}\s]+/gu, ' ').trim();
  if ([...name].length > 24) throw new RequestError(400, 'Use a nickname of up to 24 characters.');
  return name;
}

export function createGameServer({ rooms, authorize, origin, firebase, staticDir }) {
  // Sends one JSON view per line for as long as the page is open. Blank lines keep the connection alive.
  function openStream(request, response, room, id) {
    response.writeHead(200, {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Content-Type-Options': 'nosniff',
    });
    const write = (text) => {
      if (response.writableLength > maxBuffered) response.destroy();
      else response.write(text);
    };
    const stream = {
      id,
      send: (view) => write(`${JSON.stringify(view)}\n`),
      end: (message) => response.end(message ? `${JSON.stringify({ ended: message })}\n` : undefined),
    };
    const beat = setInterval(() => write('\n'), heartbeat);
    response.on('close', () => {
      clearInterval(beat);
      room.disconnect(stream);
    });
    room.connect(stream);
  }

  const server = createServer(async (request, response) => {
    const { method } = request;

    function send(status, body) {
      response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(status === 204 ? undefined : JSON.stringify(body));
    }

    try {
      const url = URL.parse(request.url, 'http://localhost');
      if (!url) throw new RequestError(400, 'This request has an invalid URL.');
      if (staticDir) {
        if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.host || '')) {
          throw new RequestError(403, 'Local preview is only available on this computer.');
        }
        if (url.pathname === '/') return response.writeHead(302, { Location: '/games/host/' }).end();
        // URL parsing has already resolved any "..", so the path stays inside the folder.
        const file = url.pathname.replace(/\/$/, '/index.html');
        if (method === 'GET' && /^\/games\/[\w./-]+$/.test(file) && mimeTypes[extname(file)]) {
          const content = await readFile(join(staticDir, file)).catch(() => null);
          if (!content) throw new RequestError(404, 'Page not found.');
          return response.writeHead(200, { 'Content-Type': mimeTypes[extname(file)], 'Cache-Control': 'no-store' }).end(content);
        }
      }

      const requestOrigin = request.headers.origin;
      if (requestOrigin) {
        const acceptedOrigin = origin || `http://${request.headers.host}`;
        if (requestOrigin !== acceptedOrigin) throw new RequestError(403, 'This origin is unavailable.');
        response.setHeader('Access-Control-Allow-Origin', acceptedOrigin);
        response.setHeader('Vary', 'Origin');
      }
      if (method === 'OPTIONS') {
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        response.setHeader('Access-Control-Max-Age', '3600');
        return send(204);
      }

      if (url.pathname === '/api/config' && method === 'GET') return send(200, firebase ? { firebase } : { local: true });
      if (url.pathname === '/api/rooms' && method === 'POST') {
        await authorize(request);
        return send(201, { code: await rooms.create() });
      }

      const [, api, resource, code, seat, extra] = url.pathname.split('/');
      if (api !== 'api' || resource !== 'rooms' || !['host', 'play', 'join'].includes(seat) || extra !== undefined) {
        throw new RequestError(404, 'Page not found.');
      }
      if (!roomCode.test(code)) throw new RequestError(404, 'Enter the four-letter code on the screen.');

      if (seat === 'host') {
        await authorize(request);
        if (method === 'GET') return openStream(request, response, await rooms.get(code), 'host');
        if (method === 'POST') {
          const body = await readBody(request);
          (await rooms.get(code)).hostAction(body);
          return send(200, {});
        }
        if (method === 'DELETE') {
          await (await rooms.get(code)).close();
          return send(200, {});
        }
      }
      if (seat === 'join' && method === 'POST') {
        const { token, name } = await readBody(request);
        if (typeof token !== 'string' || !playerToken.test(token)) throw new RequestError(400, 'Reload the page and join again.');
        const player = (await rooms.get(code)).join(token, cleanName(name));
        return send(200, { name: player.name });
      }
      if (seat === 'play') {
        const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1] || '';
        if (method === 'GET') {
          const room = await rooms.get(code);
          return openStream(request, response, room, room.findPlayer(token).id);
        }
        if (method === 'POST') {
          const body = await readBody(request);
          const room = await rooms.get(code);
          room.playerAction(room.findPlayer(token).id, body);
          return send(200, {});
        }
      }
      throw new RequestError(404, 'This action is unavailable.');
    } catch (error) {
      if (response.headersSent) return response.destroy(error);
      if (error instanceof RequestError) return send(error.status, { error: error.message });
      console.error(error);
      return send(500, { error: 'Something went wrong. Please try again.' });
    }
  });

  const sweeper = setInterval(() => rooms.sweep(), 60_000);
  sweeper.unref();
  server.on('close', () => clearInterval(sweeper));
  return server;
}

// Rooms are stored as JSON text because Firestore does not allow arrays inside arrays.
export function firestoreStore(collection, Timestamp) {
  const conflicts = new Set([5, 6, 9]); // not found, already exists, failed precondition
  return {
    async load(code) {
      const snapshot = await collection.doc(code).get();
      return snapshot.exists ? { state: JSON.parse(snapshot.get('state')), revision: snapshot.updateTime } : null;
    },
    async save(state, revision) {
      const reference = collection.doc(state.code);
      const data = { state: JSON.stringify(state), expiresAt: Timestamp.fromMillis(state.expiresAt) };
      try {
        const result = await (revision ? reference.update(data, { lastUpdateTime: revision }) : reference.create(data));
        return result.writeTime;
      } catch (error) {
        if (conflicts.has(error.code)) throw new ConflictError(`Room ${state.code} changed elsewhere.`, { cause: error });
        throw error;
      }
    },
    async remove(code) { await collection.doc(code).delete(); },
  };
}

async function start() {
  const port = Number(process.env.PORT || 4178);
  if (process.argv.includes('--local')) {
    if (process.env.K_SERVICE) throw new Error('Local preview is unavailable on Cloud Run.');
    const staticDir = fileURLToPath(new URL('../', import.meta.url));
    const rooms = createRooms({ store: memoryStore() });
    createGameServer({ rooms, staticDir, authorize: async () => {} }).listen(port, '127.0.0.1', () => {
      console.log(`Classroom games preview at http://127.0.0.1:${port}/games/host/`);
    });
    return;
  }

  const { ORGANIZER_UID, SITE_ORIGIN, FIREBASE_WEB_API_KEY, FIREBASE_AUTH_DOMAIN, GOOGLE_CLOUD_PROJECT } = process.env;
  if (![ORGANIZER_UID, SITE_ORIGIN, FIREBASE_WEB_API_KEY, FIREBASE_AUTH_DOMAIN, GOOGLE_CLOUD_PROJECT].every(Boolean) ||
      new URL(SITE_ORIGIN).origin !== SITE_ORIGIN || !SITE_ORIGIN.startsWith('https://')) {
    throw new Error('Set the organizer UID, HTTPS site origin, and Firebase web app settings before starting.');
  }
  const { initializeApp } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  const { getFirestore, Timestamp } = await import('firebase-admin/firestore');
  const app = initializeApp({ projectId: GOOGLE_CLOUD_PROJECT });
  const rooms = createRooms({ store: firestoreStore(getFirestore(app).collection('classroomGames'), Timestamp) });

  async function authorize(request) {
    const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new RequestError(401, 'Sign in to run a game.');
    let identity;
    try {
      identity = await getAuth(app).verifyIdToken(token);
    } catch {
      throw new RequestError(401, 'Your session has expired. Sign in again.');
    }
    if (identity.uid !== ORGANIZER_UID || identity.firebase.sign_in_provider !== 'google.com') {
      throw new RequestError(403, 'This account cannot run games.');
    }
  }

  const firebase = { apiKey: FIREBASE_WEB_API_KEY, authDomain: FIREBASE_AUTH_DOMAIN, projectId: GOOGLE_CLOUD_PROJECT };
  createGameServer({ rooms, authorize, origin: SITE_ORIGIN, firebase }).listen(port, '0.0.0.0');
  process.on('SIGTERM', async () => {
    await rooms.flush();
    process.exit(0);
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await start();
