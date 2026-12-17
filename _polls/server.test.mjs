import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';

import { calendarEvent } from '../polls/calendar.js';
import { createPollServer, localStore, RequestError } from './server.mjs';

const attendeeKey = () => randomBytes(24).toString('base64url');

function request(server, url, { method = 'GET', body, token, origin } = {}) {
  return new Promise((resolve, reject) => {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    Object.assign(req, {
      url, method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(origin ? { origin } : {}),
      },
    });
    const res = {
      headers: {},
      setHeader(name, value) { this.headers[name] = value; },
      writeHead(status, headers) {
        this.status = status;
        Object.assign(this.headers, headers);
        return this;
      },
      end(payload) { resolve({ status: this.status, data: payload && JSON.parse(payload), headers: this.headers }); },
    };
    try {
      server.emit('request', req, res);
    } catch (error) {
      reject(error);
    }
  });
}

test('private, retryable guest responses and concurrent voting through to confirmation', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'meeting-polls-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const origin = 'https://josh-r-foster.github.io';
  const store = await localStore(directory);
  const server = createPollServer({
    origin, store,
    async authorize(req) {
      if (req.headers.authorization !== 'Bearer organizer') {
        throw new RequestError(401, 'Sign in to manage polls.');
      }
    },
  });

  const now = Math.ceil(Date.now() / 60000) * 60000;
  const proposal = {
    title: 'Seminar meeting', description: 'Choose a time.', duration: 30, timezone: 'America/Toronto',
    slots: [now + 86400000, now + 172800000],
  };

  assert.equal((await request(server, '/api/polls', { method: 'POST', body: proposal })).status, 401);
  assert.equal((await request(server, '/api/config', { origin: 'https://other.example' })).status, 403);
  const created = await request(server, '/api/polls', {
    method: 'POST', token: 'organizer', body: proposal, origin,
  });
  assert.equal(created.status, 201);
  assert.equal(created.headers['Access-Control-Allow-Origin'], origin);
  const poll = `/api/polls/${created.data.id}`;
  const vote = `${poll}/response`;
  const manage = `${poll}/manage`;

  const respond = (token, name, choices, firstSubmission = true) => request(server, vote, {
    method: 'POST', body: { token, name, choices, firstSubmission },
  });
  const firstKey = attendeeKey();
  const secondKey = attendeeKey();
  const responses = await Promise.all([
    respond(firstKey, 'Priya', ['yes', 'maybe']),
    respond(secondKey, 'Alex', ['no', 'yes']),
    respond(firstKey, 'Priya', ['yes', 'maybe']),
  ]);
  assert.deepEqual(responses.map(({ status }) => status), [200, 200, 200]);

  const publicView = await request(server, poll);
  assert.equal(Object.hasOwn(publicView.data, 'responses'), false);
  assert.equal((await request(server, manage)).status, 401);
  assert.equal((await request(server, vote, { token: attendeeKey() })).status, 404);
  assert.deepEqual((await request(server, vote, { token: firstKey })).data, {
    name: 'Priya', choices: ['yes', 'maybe'],
  });
  assert.equal((await respond(firstKey, 'Priya', ['yes'], false)).status, 400);
  assert.equal((await respond(firstKey, 'Priya', ['maybe', 'yes'], false)).status, 200);

  const reopenedStore = await localStore(directory);
  assert.equal(Object.keys((await reopenedStore.get(created.data.id)).responses).length, 2);
  const organizerView = await request(server, manage, { token: 'organizer' });
  assert.deepEqual(organizerView.data.responses, [
    { name: 'Priya', choices: ['maybe', 'yes'] }, { name: 'Alex', choices: ['no', 'yes'] },
  ]);

  const selectedSlot = proposal.slots[1];
  const [closed, duplicateClose] = await Promise.all([selectedSlot, proposal.slots[0]].map((slot) =>
    request(server, manage, { method: 'PATCH', token: 'organizer', body: { selectedSlot: slot } })));
  assert.equal(closed.status, 200);
  assert.equal(duplicateClose.status, 409);
  assert.equal((await respond(secondKey, 'Alex', ['yes', 'no'], false)).status, 409);
  const confirmed = await request(server, poll);
  assert.equal(confirmed.data.selectedSlot, selectedSlot);
  assert.ok(confirmed.data.closedAt);
});

test('calendar event preserves slot and duration in UTC and safely encodes the meeting text', () => {
  const event = calendarEvent({
    id: 'sample', title: 'Seminar, room 3; west wing', description: 'First line\nSecond line',
    selectedSlot: Date.parse('2027-01-15T21:30:00Z'), duration: 45,
  }, Date.parse('2027-01-14T16:00:00Z'));
  assert.match(event, /DTSTART:20270115T213000Z\r\nDTEND:20270115T221500Z/);
  assert.ok(event.includes('SUMMARY:Seminar\\, room 3\\; west wing'));
  assert.ok(event.includes('DESCRIPTION:First line\\nSecond line'));
});
