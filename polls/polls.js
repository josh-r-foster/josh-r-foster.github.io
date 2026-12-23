import { calendarEvent } from './calendar.js';

const app = document.querySelector('#app');
const params = new URLSearchParams(location.search);
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const marks = { yes: 'Yes', maybe: 'Maybe', no: 'No' };
const organizerId = params.get('manage');
const guestId = params.get('p');
const isLoopback = ['localhost', '127.0.0.1'].includes(location.hostname);
const apiBase = document.querySelector('meta[name="poll-api"]').content.trim().replace(/\/$/, '') ||
  (isLoopback ? location.origin : '');
let auth;
let googleAuth;
let localPreview = false;

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const format = (value, timeZone, options) => new Intl.DateTimeFormat(undefined, { timeZone, ...options }).format(value);
const dateText = (value, zone) => format(value, zone, { weekday: 'short', month: 'short', day: 'numeric' });
const timeText = (value, zone) => format(value, zone, { hour: 'numeric', minute: '2-digit' });
const zoneText = (zone) => zone.replaceAll('_', ' ').replaceAll('/', ' / ');
const timeRange = (slot, duration, zone) => `${timeText(slot, zone)} – ${timeText(slot + duration * 60000, zone)}`;
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;
const button = (label, token = 'primary', settings = '') => `<button class="button ${token}" type="button" ${settings}>${label}</button>`;
const home = '<a class="back" href="./"><span aria-hidden="true">←</span> All polls</a>';
const organizerHero = '<section class="hero"><h1>Meeting Polls</h1></section>';
const guestHero = '<section class="hero"><h1>Josh wants to meet with you.</h1><p>And he found the free polling apps annoying so he vibe coded this.</p></section>';
const organizerSignOut = () => auth?.currentUser ? button('Sign out', 'text-button', 'data-sign-out') : '';

function linkFor(id, token) {
  const url = new URL('./', location.href);
  url.searchParams.set('p', id);
  if (token) url.hash = new URLSearchParams({ edit: token });
  return url.href;
}

function status(element, text = '', kind = '') {
  element.textContent = text;
  element.className = ['status', kind].filter(Boolean).join(' ');
}

function render(markup) {
  app.innerHTML = markup;
  app.setAttribute('aria-busy', 'false');
  app.querySelector('[data-sign-out]')?.addEventListener('click', async (event) => {
    const control = event.currentTarget;
    control.disabled = true;
    try {
      await googleAuth.signOut(auth);
    } catch {
      document.querySelector('#announcement').textContent = 'Could not sign out. Please try again.';
      control.disabled = false;
    }
  });
}

function showError(message) {
  render(`<div class="narrow">${home}<section class="page-heading"><h1>Poll unavailable</h1><p class="description">${escapeHtml(message)}</p>${organizerSignOut()}</section></div>`);
}

async function api(path, { method = 'GET', body, organizer = false, token } = {}) {
  if (!apiBase) throw new Error('The poll service has not been connected to this site yet.');
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (organizer && !localPreview && auth?.currentUser) token = await auth.currentUser.getIdToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(`${apiBase}/api${path}`, { method, headers, body: JSON.stringify(body) });
  } catch {
    throw new Error('The poll service could not be reached. Check your connection and try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'The poll service returned an error. Please try again.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function storage(action, key, value) {
  try {
    return localStorage[action](`meeting-polls:${key}`, value);
  } catch {
    return null;
  }
}

function bindShare(section) {
  const input = section.querySelector('input');
  const copy = section.querySelector('button');
  const result = section.querySelector('[role="status"]');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(input.value);
      status(result, 'Link copied.', 'success');
    } catch {
      input.focus();
      input.select();
      status(result, 'Link selected. Copy it from the field.');
    }
  });
}

function shareMarkup(id, { token, label, description }) {
  return `<section class="card share-card" data-share>
    <h2>${label}</h2><p class="subtle">${description}</p>
    <div class="share-row">
      <input type="url" readonly value="${escapeHtml(linkFor(id, token))}" aria-label="${label}">
      ${button('Copy link', 'secondary')}
      ${token ? '' : `<a class="button text-button" href="${escapeHtml(linkFor(id))}" target="_blank" rel="noopener">Open poll <span aria-hidden="true">↗</span></a>`}
    </div><p class="status" role="status"></p>
  </section>`;
}

function bindCalendar(poll) {
  const download = document.querySelector('[data-calendar]');
  if (!download) return;
  download.addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([calendarEvent(poll, poll.closedAt)], { type: 'text/calendar;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'meeting.ics';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

function showSignIn(message = '') {
  render(`${organizerHero}<section class="card narrow"><h2>Organizer sign-in</h2>
    <p class="subtle">Sign in with your organizer account to create and manage meeting polls.</p>
    <div class="fields"><div class="form-actions">${button('Sign in with Google', 'primary', 'id="sign-in"')}
    <p class="status ${message ? 'error' : ''}" role="status">${escapeHtml(message)}</p></div></div></section>`);
  const signIn = document.querySelector('#sign-in');
  signIn.addEventListener('click', async () => {
    signIn.disabled = true;
    try {
      await googleAuth.signInWithPopup(auth, new googleAuth.GoogleAuthProvider());
    } catch (error) {
      const message = error.code === 'auth/popup-blocked' ?
        'Allow the sign-in pop-up in your browser and try again.' : 'Google sign-in did not finish. Please try again.';
      status(signIn.nextElementSibling, message, 'error');
    } finally {
      signIn.disabled = false;
    }
  });
}

async function startOrganizer() {
  const config = await api('/config');
  if (config.local) {
    if (!isLoopback) throw new Error('Local preview is only available on this computer.');
    localPreview = true;
    await showOrganizer();
    return;
  }

  const version = '12.6.0';
  const [firebase, authModule] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${version}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${version}/firebase-auth.js`),
  ]);
  auth = authModule.getAuth(firebase.initializeApp(config.firebase));
  googleAuth = authModule;
  googleAuth.onAuthStateChanged(auth, async (user) => {
    if (!user) return showSignIn();
    try {
      await showOrganizer();
    } catch (error) {
      showError(error.message);
    }
  }, (error) => showError(error.message));
}

async function showOrganizer() {
  if (organizerId) {
    const poll = await api(`/polls/${encodeURIComponent(organizerId)}/manage`, { organizer: true });
    showResults(poll);
    return;
  }
  const polls = await api('/organizer', { organizer: true });
  showDashboard(polls);
}

function proposedTime(date, time) {
  const timestamp = Date.parse(`${date}T${time}`);
  const parsed = new Date(timestamp);
  const localInput = new Date(timestamp - parsed.getTimezoneOffset() * 60000);
  return Number.isFinite(timestamp) && localInput.toISOString().slice(0, 16) === `${date}T${time}` ? timestamp : NaN;
}

function showDashboard(polls) {
  document.title = 'Meeting Polls · Joshua Foster';
  render(`${organizerHero}<div class="columns">
    <section class="card">
      <h2>Create a poll</h2>
      <form id="create-poll" class="fields">
        <label class="field"><span>Meeting name</span><input name="title" required maxlength="100" placeholder="e.g. Coauthor meeting"></label>
        <label class="field"><span>Note <span class="optional">(optional)</span></span><textarea name="description" maxlength="500" placeholder="Add context or a location"></textarea></label>
        <label class="field"><span>Meeting length</span><select name="duration">
          ${[15, 30, 45, 60, 90, 120].map((minutes) => `<option value="${minutes}" ${minutes === 30 ? 'selected' : ''}>${minutes} minutes</option>`).join('')}
        </select></label>
        <section class="slot-section">
          <div class="section-head"><h3>Proposed times</h3><span class="card-tag subtle">${escapeHtml(zoneText(localZone))}</span></div>
          <div id="slot-list" class="slot-list"></div>
          ${button('<span aria-hidden="true">+</span> Add a time', 'secondary', 'id="add-slot"')}
        </section>
        <div class="form-actions"><button class="button primary" type="submit">Create poll <span aria-hidden="true">→</span></button>
          <p class="status" role="status"></p></div>
      </form>
    </section>
    <aside class="card"><div class="section-head"><h2>My polls</h2>${organizerSignOut()}</div>
      ${polls.length ? `<ul class="poll-list">${polls.map((poll) => `<li>
        <a href="?manage=${encodeURIComponent(poll.id)}"><span><strong>${escapeHtml(poll.title)}</strong>
        <small>${poll.closedAt ? 'Confirmed' : 'Open'} · ${plural(poll.responseCount, 'response')}</small></span><span aria-hidden="true">→</span></a></li>`).join('')}</ul>` :
      '<p class="empty-state">Your meeting polls will appear here after you create one.</p>'}
    </aside>
  </div>`);

  const list = document.querySelector('#slot-list');
  const add = document.querySelector('#add-slot');
  const form = document.querySelector('#create-poll');
  const updateRows = () => {
    const rows = [...list.children];
    rows.forEach((row, index) => {
      const number = index + 1;
      row.querySelector('[data-date]').setAttribute('aria-label', `Date for option ${number}`);
      row.querySelector('[data-time]').setAttribute('aria-label', `Start time for option ${number}`);
      const remove = row.querySelector('button');
      remove.disabled = rows.length <= 2;
      remove.setAttribute('aria-label', `Remove option ${number}`);
    });
    add.disabled = rows.length >= 24;
  };

  function addRow(focus = false) {
    const previousDate = list.lastElementChild?.querySelector('[data-date]').value || '';
    const row = document.createElement('div');
    row.className = 'slot-row';
    row.innerHTML = `<label>Date <input type="date" data-date required></label>
      <label>Start time <input type="time" data-time required></label>
      <button type="button" class="icon-button"><span aria-hidden="true">×</span></button>`;
    row.querySelector('[data-date]').value = previousDate;
    row.querySelector('button').addEventListener('click', () => {
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      updateRows();
      next.querySelector('[data-date]').focus();
    });
    list.append(row);
    updateRows();
    if (focus) row.querySelector(previousDate ? '[data-time]' : '[data-date]').focus();
  }
  addRow();
  addRow();
  add.addEventListener('click', () => addRow(true));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    const result = form.querySelector('[role="status"]');
    const submit = form.querySelector('[type="submit"]');
    const slots = [...list.children].map((row) => proposedTime(
      row.querySelector('[data-date]').value,
      row.querySelector('[data-time]').value,
    ));
    if (slots.some((slot) => !Number.isFinite(slot))) {
      status(result, 'One of these local times does not exist because of the clock change. Choose a different time.', 'error');
      return;
    }
    submit.disabled = true;
    status(result, 'Creating poll…');
    try {
      const poll = await api('/polls', {
        method: 'POST', organizer: true,
        body: {
          title: fields.get('title'), description: fields.get('description'),
          duration: Number(fields.get('duration')), timezone: localZone, slots,
        },
      });
      location.assign(`?manage=${encodeURIComponent(poll.id)}`);
    } catch (error) {
      status(result, error.message, 'error');
      submit.disabled = false;
    }
  });
}

function heading(poll, { back = '', titleTag = 'h1' } = {}) {
  document.title = `${poll.title} · Meeting Polls`;
  return `${back}<header class="page-heading">
    ${poll.closedAt ? '<span class="badge">Time confirmed</span>' : ''}
    <${titleTag}>${escapeHtml(poll.title)}</${titleTag}>${poll.description ? `<p class="description">${escapeHtml(poll.description)}</p>` : ''}
  </header>`;
}

function confirmedMarkup(poll, zone) {
  return `<section class="card confirmed"><h2>${dateText(poll.selectedSlot, zone)}</h2>
    <p class="subtle">${timeRange(poll.selectedSlot, poll.duration, zone)} · ${escapeHtml(zoneText(zone))}</p>
    ${button('Download calendar invite', 'primary', 'data-calendar')}
  </section>`;
}

function showResults(poll) {
  const rows = poll.slots.map((slot, index) => {
    const groups = { yes: [], maybe: [], no: [] };
    for (const response of poll.responses) groups[response.choices[index]].push(response.name);
    return { slot, groups, yes: groups.yes.length, maybe: groups.maybe.length };
  });
  const ranked = [...rows].sort((a, b) => b.yes - a.yes || b.maybe - a.maybe);
  const best = ranked[0];
  render(`<div class="narrow">${heading(poll, { back: home })}
    ${poll.closedAt ? confirmedMarkup(poll, poll.timezone) : ''}
    ${shareMarkup(poll.id, poll.closedAt
    ? { label: 'Share the confirmed time', description: 'Guests can open the original poll link to see the time and download a calendar invite.' }
    : { label: 'Share poll', description: 'Send this link to your group. Guests can respond without signing in.' })}
    <section class="card results">
      <div class="section-head"><h2>Availability</h2><span class="card-tag subtle">${plural(poll.responses.length, 'response')}</span></div>
      <p class="subtle">Times shown in ${escapeHtml(zoneText(poll.timezone))}.</p>
      ${poll.responses.length ? '<p class="subtle">Top times have the most Yes votes, with Maybe votes breaking ties.</p>' :
    '<p class="subtle">Responses will appear here as guests submit their availability.</p>'}
      <div class="result-list">${rows.map(({ slot, groups, yes, maybe }) => `<article class="result-item">
        <div class="result-top"><div class="result-time">
          ${poll.closedAt && slot === poll.selectedSlot ? '<span class="badge">Confirmed</span>' : ''}
          ${!poll.closedAt && yes + maybe > 0 && yes === best.yes && maybe === best.maybe ? '<span class="badge">Top time</span>' : ''}
          <strong>${dateText(slot, poll.timezone)}</strong><span>${timeRange(slot, poll.duration, poll.timezone)}</span>
        </div>${poll.closedAt ? '' : button('Choose time', 'secondary', `data-choose="${slot}"`)}</div>
        <div class="tally">${Object.entries(marks).map(([key, label]) => `<span class="${key}">${groups[key].length} ${label}</span>`).join('')}</div>
        ${poll.responses.length ? `<details><summary>See responses</summary><div class="response-names">
          ${Object.entries(marks).map(([key, label]) => `<div><b>${label}</b> ${groups[key].map(escapeHtml).join(', ') || '—'}</div>`).join('')}
        </div></details>` : ''}
      </article>`).join('')}</div>
      ${poll.closedAt ? '' : `<div class="form-actions">${button('Refresh responses', 'text-button', 'data-refresh')}<p class="status" role="status" id="results-status"></p></div>
      <dialog aria-labelledby="confirm-title"><form method="dialog">
        <h2 id="confirm-title">Confirm this meeting time?</h2>
        <p id="confirm-details"></p>
        <div class="form-actions"><button class="button secondary" value="cancel" autofocus>Cancel</button>
          <button class="button primary" value="confirm">Confirm time</button></div>
      </form></dialog>`}
    </section>
  </div>`);
  bindShare(document.querySelector('[data-share]'));
  bindCalendar(poll);
  if (poll.closedAt) return;
  const dialog = document.querySelector('dialog');
  const result = document.querySelector('#results-status');
  let slotToConfirm;
  let selectedButton;
  document.querySelectorAll('[data-choose]').forEach((choice) => choice.addEventListener('click', () => {
    selectedButton = choice;
    slotToConfirm = Number(choice.dataset.choose);
    dialog.returnValue = '';
    document.querySelector('#confirm-details').textContent =
      `${dateText(slotToConfirm, poll.timezone)}, ${timeRange(slotToConfirm, poll.duration, poll.timezone)}. This closes the poll to voting.`;
    dialog.showModal();
  }));
  dialog.addEventListener('close', async () => {
    if (dialog.returnValue !== 'confirm') return;
    const choices = document.querySelectorAll('[data-choose]');
    choices.forEach((choice) => { choice.disabled = true; });
    document.querySelector('[data-refresh]').disabled = true;
    status(result, 'Confirming time…');
    try {
      const updated = await api(`/polls/${poll.id}/manage`, {
        method: 'PATCH', organizer: true, body: { selectedSlot: slotToConfirm },
      });
      showResults(updated);
      app.querySelector('h1').setAttribute('tabindex', '-1');
      app.querySelector('h1').focus();
    } catch (error) {
      if (error.status === 409) {
        try {
          showResults(await api(`/polls/${poll.id}/manage`, { organizer: true }));
          return;
        } catch {
          // Keep the original status visible if the updated poll cannot be loaded.
        }
      }
      choices.forEach((choice) => { choice.disabled = false; });
      document.querySelector('[data-refresh]').disabled = false;
      selectedButton.focus();
      status(result, error.message, 'error');
    }
  });
  document.querySelector('[data-refresh]').addEventListener('click', async (event) => {
    const refresh = event.currentTarget;
    refresh.disabled = true;
    status(result, 'Refreshing…');
    try {
      const updated = await api(`/polls/${poll.id}/manage`, { organizer: true });
      showResults(updated);
      document.querySelector('[data-refresh]')?.focus();
      document.querySelector('#announcement').textContent = 'Responses updated.';
    } catch (error) {
      status(result, error.message, 'error');
      refresh.disabled = false;
    }
  });
}

async function showGuest() {
  const path = `/polls/${encodeURIComponent(guestId)}`;
  const poll = await api(path);
  if (poll.closedAt) {
    render(`<div class="narrow">${heading(poll)}${confirmedMarkup(poll, localZone)}</div>`);
    bindCalendar(poll);
    return;
  }

  const explicitToken = new URLSearchParams(location.hash.slice(1)).get('edit');
  let token = explicitToken || storage('getItem', guestId);
  let pendingToken;
  let reply;
  if (token) {
    try {
      reply = await api(`${path}/response`, { token });
    } catch (error) {
      if (error.status !== 404) throw error;
      if (explicitToken) throw new Error('This edit link could not be found. Ask the organizer for the poll link.');
      storage('removeItem', guestId);
      pendingToken = token;
      token = undefined;
    }
  }

  let zone = localZone;
  render(`${guestHero}<div class="narrow">${heading(poll, { titleTag: 'h2' })}
    <section class="card">
      <h2>${token ? 'Edit your availability' : 'Mark your availability'}</h2>
      <p class="subtle">Your individual response is visible to the organizer.</p>
      <form id="vote" class="fields">
        <label class="field"><span>Your name</span><input name="name" autocomplete="name" placeholder="First and last name"
          required maxlength="60" value="${escapeHtml(reply?.name || '')}"></label>
        <div>
          <div class="zone-bar"><p id="vote-zone"></p>
            ${localZone !== poll.timezone ? button('Show organizer’s time zone', 'text-button', 'id="switch-zone"') : ''}
          </div>
          <div class="vote-list">${poll.slots.map((slot, index) => `<fieldset class="vote-row">
            <legend class="visually-hidden" data-legend="${index}"></legend>
            <div class="vote-date" aria-hidden="true" data-slot="${index}"></div>
            <div class="choices">${Object.entries(marks).map(([value, label]) => `<label class="choice ${value}">
              <input class="visually-hidden" type="radio" name="slot-${index}" value="${value}" required ${reply?.choices[index] === value ? 'checked' : ''}>
              <span>${label}</span></label>`).join('')}</div>
          </fieldset>`).join('')}</div>
        </div>
        <div class="form-actions"><button type="submit" class="button primary">${token ? 'Save changes' : 'Submit availability'}</button>
          <p class="status" role="status"></p></div>
      </form>
    </section>
    <div class="save-note" ${token ? '' : 'hidden'}></div>
  </div>`);

  function showEditLink() {
    const note = document.querySelector('.save-note');
    note.hidden = false;
    note.innerHTML = shareMarkup(poll.id, {
      token, label: 'Edit link', description: 'Save this private link to change your response from another device.',
    });
    bindShare(note);
  }
  if (token) showEditLink();

  function showZone() {
    document.querySelector('#vote-zone').textContent = `Times shown in ${zoneText(zone)}.`;
    poll.slots.forEach((slot, index) => {
      const date = dateText(slot, zone);
      const range = timeRange(slot, poll.duration, zone);
      document.querySelector(`[data-slot="${index}"]`).innerHTML = `<strong>${escapeHtml(date)}</strong><span>${escapeHtml(range)}</span>`;
      document.querySelector(`[data-legend="${index}"]`).textContent = `${date}, ${range}`;
    });
  }
  showZone();
  document.querySelector('#switch-zone')?.addEventListener('click', (event) => {
    zone = zone === localZone ? poll.timezone : localZone;
    event.currentTarget.textContent = zone === localZone ? 'Show organizer’s time zone' : 'Show my time zone';
    showZone();
  });

  const form = document.querySelector('#vote');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    const submit = form.querySelector('[type="submit"]');
    const result = form.querySelector('[role="status"]');
    submit.disabled = true;
    status(result, 'Saving response…');
    try {
      if (!token && !pendingToken) {
        pendingToken = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))))
          .replaceAll('+', '-').replaceAll('/', '_');
      }
      if (!token) storage('setItem', guestId, pendingToken);
      const saved = await api(`${path}/response`, {
        method: 'POST',
        body: {
          token: token || pendingToken,
          firstSubmission: !token,
          name: fields.get('name'),
          choices: poll.slots.map((_, index) => fields.get(`slot-${index}`)),
        },
      });
      token = saved.token;
      storage('setItem', guestId, token);
      history.replaceState(null, '', linkFor(poll.id, token));
      submit.textContent = 'Save changes';
      document.querySelector('.narrow .card h2').textContent = 'Edit your availability';
      showEditLink();
      status(result, 'Your availability was saved.', 'success');
    } catch (error) {
      if (error.status === 409 && /closed this poll/.test(error.message)) {
        await showGuest().catch(() => status(result, error.message, 'error'));
      } else {
        status(result, error.message, 'error');
      }
    } finally {
      submit.disabled = false;
    }
  });
}

try {
  if (guestId) {
    await showGuest();
  } else if (!apiBase) {
    render(`${organizerHero}<section class="card narrow"><h2>Meeting polls are unavailable</h2>
      <p class="subtle">The poll service hasn’t been connected to this site yet.</p></section>`);
  } else {
    await startOrganizer();
  }
} catch (error) {
  showError(error.message);
}
