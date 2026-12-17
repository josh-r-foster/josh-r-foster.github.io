import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const identifier = /^[\w-]{22}$/;
const editToken = /^[\w-]{32}$/;
const availability = ['yes', 'maybe', 'no'];
const maxResponses = 50;
const publicFiles = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['polls.css', 'text/css; charset=utf-8'],
  ['polls.js', 'text/javascript; charset=utf-8'],
  ['calendar.js', 'text/javascript; charset=utf-8'],
]);

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const randomId = (bytes = 16) => randomBytes(bytes).toString('base64url');
const digest = (token) => createHash('sha256').update(token).digest('hex');

function publicPoll(poll) {
  const { id, title, description, timezone, duration, slots, closedAt, selectedSlot } = poll;
  return { id, title, description, timezone, duration, slots, closedAt, selectedSlot };
}

function organizerPoll(poll) {
  return {
    ...publicPoll(poll),
    createdAt: poll.createdAt,
    responses: Object.values(poll.responses).map(({ name, choices }) => ({ name, choices })),
  };
}

function validatePoll(body) {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (!title || title.length > 100 || description.length > 500) {
    throw new RequestError(400, 'Enter a meeting name of up to 100 characters and a note of up to 500.');
  }

  const { slots, duration, timezone } = body;
  try {
    if (typeof timezone !== 'string' || timezone.length > 100) throw new RangeError();
    new Intl.DateTimeFormat('en', { timeZone: timezone });
  } catch {
    throw new RequestError(400, 'Choose a valid time zone.');
  }

  const now = Date.now();
  const latestSlot = now + 366 * 24 * 60 * 60 * 1000;
  if (![15, 30, 45, 60, 90, 120].includes(duration) || !Array.isArray(slots) ||
      slots.length < 2 || slots.length > 24 || new Set(slots).size !== slots.length ||
      !slots.every((slot) => Number.isSafeInteger(slot) && slot % 60000 === 0 && slot > now && slot <= latestSlot)) {
    throw new RequestError(400, 'Enter 2 to 24 distinct future times within the next year.');
  }

  return { title, description, duration, timezone, slots: [...slots].sort((a, b) => a - b) };
}

async function readBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) {
    throw new RequestError(415, 'Send JSON data.');
  }
  let length = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 8_192) {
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

function requirePoll(poll) {
  if (!poll) throw new RequestError(404, 'This poll could not be found.');
  return poll;
}

export function createPollServer({ store, authorize, origin, firebase, staticDir }) {
  return createServer(async (request, response) => {
    const method = request.method;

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
      if (staticDir && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.host || '')) {
        throw new RequestError(403, 'Local preview is only available on this computer.');
      }
      if (staticDir && url.pathname === '/') {
        response.writeHead(302, { Location: '/polls/' }).end();
        return;
      }

      if (staticDir && method === 'GET' && url.pathname.startsWith('/polls/')) {
        const filename = url.pathname.slice('/polls/'.length) || 'index.html';
        if (publicFiles.has(filename)) {
          const content = await readFile(join(staticDir, filename));
          response.writeHead(200, { 'Content-Type': publicFiles.get(filename), 'Cache-Control': 'no-store' }).end(content);
          return;
        }
      }

      if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) {
        throw new RequestError(404, 'Page not found.');
      }

      const requestOrigin = request.headers.origin;
      if (requestOrigin) {
        const acceptedOrigin = origin || `http://${request.headers.host}`;
        if (requestOrigin !== acceptedOrigin) throw new RequestError(403, 'This origin is unavailable.');
        response.setHeader('Access-Control-Allow-Origin', acceptedOrigin);
        response.setHeader('Vary', 'Origin');
      }
      if (method === 'OPTIONS') {
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        return send(204);
      }

      if (url.pathname === '/api/config' && method === 'GET') {
        return send(200, firebase ? { firebase } : { local: true });
      }
      if (url.pathname === '/api/organizer' && method === 'GET') {
        await authorize(request);
        const polls = await store.list();
        return send(200, polls.map(({ id, title, createdAt, closedAt, responses }) => ({
          id, title, createdAt, closedAt, responseCount: Object.keys(responses).length,
        })));
      }
      if (url.pathname === '/api/polls' && method === 'POST') {
        await authorize(request);
        const details = validatePoll(await readBody(request));
        const poll = {
          ...details, id: randomId(), createdAt: Date.now(), closedAt: null, selectedSlot: null, responses: {},
        };
        await store.create(poll);
        return send(201, organizerPoll(poll));
      }

      const [, , resource, id, action, extra] = url.pathname.split('/');
      if (resource !== 'polls' || !identifier.test(id || '') || extra !== undefined) {
        throw new RequestError(404, 'This poll could not be found.');
      }
      if (!action && method === 'GET') return send(200, publicPoll(requirePoll(await store.get(id))));
      if (action === 'manage') {
        await authorize(request);
        if (method === 'GET') return send(200, organizerPoll(requirePoll(await store.get(id))));
        if (method === 'PATCH') {
          const { selectedSlot } = await readBody(request);
          const poll = await store.update(id, (existing) => {
            if (!existing.slots.includes(selectedSlot)) throw new RequestError(400, 'Choose a proposed time.');
            if (existing.closedAt) {
              throw new RequestError(409, 'This poll already has a confirmed time.');
            }
            existing.selectedSlot = selectedSlot;
            existing.closedAt = Date.now();
          });
          return send(200, organizerPoll(poll));
        }
      }

      if (action === 'response' && method === 'GET') {
        const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
        const poll = requirePoll(await store.get(id));
        const vote = editToken.test(token || '') && poll.responses[digest(token)];
        if (!vote) throw new RequestError(404, 'This response link is unavailable.');
        return send(200, vote);
      }
      if (action === 'response' && method === 'POST') {
        const { name, choices, token, firstSubmission } = await readBody(request);
        const cleanName = typeof name === 'string' ? name.trim() : '';
        if (!cleanName || cleanName.length > 60 || !Array.isArray(choices) ||
            !choices.every((choice) => availability.includes(choice)) ||
            typeof token !== 'string' || !editToken.test(token) || typeof firstSubmission !== 'boolean') {
          throw new RequestError(400, 'Enter your name and mark Yes, Maybe, or No for every time.');
        }
        const hash = digest(token);
        await store.update(id, (poll) => {
          if (poll.closedAt) throw new RequestError(409, 'The organizer has closed this poll.');
          if (choices.length !== poll.slots.length) throw new RequestError(400, 'Mark every proposed time.');
          if (!poll.responses[hash]) {
            if (!firstSubmission) throw new RequestError(404, 'This response link is unavailable.');
            if (Object.keys(poll.responses).length >= maxResponses) {
              throw new RequestError(409, 'This poll has reached its response limit.');
            }
          }
          poll.responses[hash] = { name: cleanName, choices };
        });
        return send(200, { token });
      }

      throw new RequestError(404, 'This action is unavailable.');
    } catch (error) {
      if (error instanceof RequestError) return send(error.status, { error: error.message });
      console.error(error);
      return send(500, { error: 'Something went wrong. Please try again.' });
    }
  });
}

export async function localStore(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const get = async (id) => {
    try {
      return JSON.parse(await readFile(join(directory, `${id}.json`), 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return null;
    }
  };

  let pending = Promise.resolve();
  const save = async (poll) => {
    const temporary = join(directory, `${poll.id}.tmp`);
    await writeFile(temporary, JSON.stringify(poll), { mode: 0o600 });
    await rename(temporary, join(directory, `${poll.id}.json`));
  };

  return {
    get,
    create: save,
    async list() {
      const files = (await readdir(directory)).filter((file) => file.endsWith('.json'));
      const polls = await Promise.all(files.map((file) => get(basename(file, '.json'))));
      return polls.filter(Boolean).sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
    },
    update(id, change) {
      const updated = pending.then(async () => {
        const poll = requirePoll(await get(id));
        change(poll);
        await save(poll);
        return poll;
      });
      pending = updated.catch(() => {});
      return updated;
    },
  };
}

async function start() {
  const port = Number(process.env.PORT || 4177);
  if (process.argv.includes('--local')) {
    if (process.env.K_SERVICE) throw new Error('Local preview is unavailable on Cloud Run.');
    const store = await localStore(fileURLToPath(new URL('./.local/', import.meta.url)));
    const staticDir = fileURLToPath(new URL('../polls/', import.meta.url));
    createPollServer({ store, staticDir, authorize: async () => {} }).listen(port, '127.0.0.1', () => {
      console.log(`Meeting Polls preview at http://127.0.0.1:${port}/polls/`);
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
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = initializeApp({ projectId: GOOGLE_CLOUD_PROJECT });
  const db = getFirestore(app);
  const collection = db.collection('meetingPolls');
  const store = {
    async get(id) {
      return (await collection.doc(id).get()).data();
    },
    async create(poll) {
      await collection.doc(poll.id).create(poll);
    },
    async list() {
      const snapshot = await collection.orderBy('createdAt', 'desc').limit(100).get();
      return snapshot.docs.map((document) => document.data());
    },
    async update(id, change) {
      const reference = collection.doc(id);
      return db.runTransaction(async (transaction) => {
        const poll = requirePoll((await transaction.get(reference)).data());
        change(poll);
        transaction.set(reference, poll);
        return poll;
      });
    },
  };

  async function authorize(request) {
    const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new RequestError(401, 'Sign in to manage polls.');
    let identity;
    try {
      identity = await getAuth(app).verifyIdToken(token);
    } catch {
      throw new RequestError(401, 'Your session has expired. Sign in again.');
    }
    if (identity.uid !== ORGANIZER_UID || identity.firebase.sign_in_provider !== 'google.com') {
      throw new RequestError(403, 'This account cannot manage polls.');
    }
  }

  const firebase = { apiKey: FIREBASE_WEB_API_KEY, authDomain: FIREBASE_AUTH_DOMAIN, projectId: GOOGLE_CLOUD_PROJECT };
  createPollServer({ store, authorize, origin: SITE_ORIGIN, firebase }).listen(port, '0.0.0.0');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await start();
