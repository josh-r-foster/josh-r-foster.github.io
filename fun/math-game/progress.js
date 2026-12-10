(function () {
  "use strict";

  const saveEndpoint = "https://br-patient-night-be6tnijw-storymathprogress.compute.c-9.us-east-2.aws.neon.tech/";
  const progressKey = "storymath.progress.v1";
  const recoveryKey = "storymath.recovery.v1";
  const modes = ["classic", "grade", "challenge"];
  const uuid = /^[a-f0-9-]{36}$/;
  const codePattern = /^[A-Za-z0-9_-]{43}$/;
  const skillId = /^[A-Za-z]{1,30}$/;
  const levels = ["easy", "medium", "tricky"];
  const operations = ["mult", "div", "mix"];

  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); }
    catch { return null; }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch { return false; }
  }

  function encode(bytes) {
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 8192) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    }
    return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  }

  function decode(text) {
    return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), char => char.charCodeAt(0));
  }

  function newRoundId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const digits = Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("");
    return [digits.slice(0, 8), digits.slice(8, 12), digits.slice(12, 16), digits.slice(16, 20), digits.slice(20)].join("-");
  }

  function reviewList(value) {
    return Array.isArray(value) ? value.filter(id => typeof id === "string" && skillId.test(id)).slice(0, 5) : [];
  }

  function answers(value) {
    return Array.isArray(value) ? value.slice(0, 5).map(choice =>
      typeof choice === "string" && choice.length <= 128 ? choice : "") : [];
  }

  function activity(value) {
    if (!value || !uuid.test(value.id) || !levels.includes(value.level) || !operations.includes(value.op) ||
        !Number.isInteger(value.index) || value.index < 0 || value.index > 4 ||
        !Number.isInteger(value.revision) || value.revision < 0 ||
        !Number.isSafeInteger(value.updated) || value.updated < 0) return null;
    return {
      id: value.id, level: value.level, op: value.op, review: reviewList(value.review),
      practice: reviewList(value.practice), index: value.index, revision: value.revision, updated: value.updated,
      results: Array.from({ length: 5 }, (_, i) => ["star", "ok"].includes(value.results?.[i]) ? value.results[i] : null),
      responses: Array.from({ length: 5 }, (_, i) => answers(value.responses?.[i])),
      input: typeof value.input === "string" && /^\d{0,3}$/.test(value.input) ? value.input : "",
      choice: answers(value.choice),
      tries: Math.max(0, Math.min(3, Number(value.tries) || 0)),
      hintUsed: value.hintUsed === true
    };
  }

  function normalize(value) {
    if (value?.version !== 1) return null;
    const legacy = {};
    for (const [id, record] of Object.entries(value.legacy || {}).sort()) {
      if (/^[a-z0-9]{1,16}$/.test(id) && record && Number.isSafeInteger(record.stars) && record.stars >= 0) {
        legacy[id] = {
          stars: record.stars,
          stickers: Array.isArray(record.stickers) ? record.stickers.filter(s => typeof s === "string" && s.length <= 10).slice(0, 30) : []
        };
      }
    }
    const rounds = {};
    for (const [id, record] of Object.entries(value.rounds || {}).sort()) {
      if (uuid.test(id) && modes.includes(record?.mode) && Number.isInteger(record.stars) &&
          record.stars >= 0 && record.stars <= 5 && Number.isSafeInteger(record.at)) {
        rounds[id] = {
          mode: record.mode, stars: record.stars, at: record.at, review: reviewList(record.review),
          sticker: typeof record.sticker === "string" && record.sticker.length <= 10 ? record.sticker : ""
        };
      }
    }
    const active = {};
    for (const mode of modes) {
      const valid = activity(value.active?.[mode]);
      if (valid && !rounds[valid.id]) active[mode] = valid;
    }
    return { version: 1, legacy, rounds, active };
  }

  function newer(left, right) {
    if (!left || !right) return left || right;
    if (left.id === right.id) {
      if (left.index !== right.index) return left.index > right.index ? left : right;
      if (Boolean(left.results[left.index]) !== Boolean(right.results[right.index])) {
        return left.results[left.index] ? left : right;
      }
      if (left.revision !== right.revision) return left.revision > right.revision ? left : right;
    }
    return left.updated > right.updated ? left : right;
  }

  function merge(local, remote) {
    const rounds = { ...remote.rounds };
    for (const [id, record] of Object.entries(local.rounds)) {
      const existing = rounds[id];
      if (!existing || record.stars > existing.stars || (record.stars === existing.stars && record.at < existing.at)) {
        rounds[id] = record;
      }
    }
    const active = {};
    for (const mode of modes) {
      const left = local.active[mode];
      const right = remote.active[mode];
      active[mode] = newer(left && !rounds[left.id] ? left : null, right && !rounds[right.id] ? right : null);
    }
    return normalize({ version: 1, legacy: { ...remote.legacy, ...local.legacy }, rounds, active });
  }

  async function keys(code) {
    const encoder = new TextEncoder();
    const digest = label => crypto.subtle.digest("SHA-256", encoder.encode("storymath-v1/" + label + "/" + code));
    const token = Array.from(new Uint8Array(await digest("auth")), value => value.toString(16).padStart(2, "0")).join("");
    const key = await crypto.subtle.importKey("raw", await digest("encryption"), "AES-GCM", false, ["encrypt", "decrypt"]);
    return { token, key };
  }

  async function encrypt(snapshot, key) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const binary = new TextEncoder().encode(JSON.stringify(snapshot));
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, binary));
    const combined = new Uint8Array(iv.length + ciphertext.length);
    combined.set(iv);
    combined.set(ciphertext, iv.length);
    return encode(combined);
  }

  async function decrypt(save, key) {
    const bytes = decode(save);
    const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, key, bytes.subarray(12));
    const snapshot = normalize(JSON.parse(new TextDecoder().decode(raw)));
    if (!snapshot) throw new Error("This save uses an unsupported format.");
    return snapshot;
  }

  async function request(token, body) {
    const headers = { Authorization: "Bearer " + token };
    if (body) headers["Content-Type"] = "application/json";
    const response = await fetch(saveEndpoint, {
      method: body ? "PUT" : "GET", headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000)
    });
    if ([404, 409].includes(response.status)) return { status: response.status };
    if (!response.ok) throw new Error("The cloud save service is temporarily unavailable.");
    return response.json();
  }

  async function recoveryCodeFromInvite(invite, pin) {
    if (!/^\d{4}$/.test(pin)) throw new Error("Enter the four digits from your private link.");
    try {
      // v1 contains a 32-byte private salt, a 12-byte IV, and an encrypted recovery code.
      const bytes = decode(invite);
      if (bytes.length !== 103) throw new Error("Invalid invite");
      const material = await crypto.subtle.importKey(
        "raw", new TextEncoder().encode("storymath/invite/v1/" + pin), "PBKDF2", false, ["deriveKey"]
      );
      const key = await crypto.subtle.deriveKey(
        { name: "PBKDF2", salt: bytes.subarray(0, 32), iterations: 150_000, hash: "SHA-256" },
        material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]
      );
      const raw = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.subarray(32, 44) }, key, bytes.subarray(44)
      );
      return new TextDecoder().decode(raw);
    } catch {
      throw new Error("That code didn’t unlock this link. Check the four digits and try again.");
    }
  }

  function create(stickers, onChange, onStatus) {
    let recovery = read(recoveryKey);
    recovery = typeof recovery === "string" && codePattern.test(recovery) ? recovery : null;
    let recoveryStored = Boolean(recovery);
    let stored = normalize(read(progressKey));
    let state = stored || normalize({ version: 1 });
    let status = recovery ? "pending" : "local";
    let timer;
    let syncing = false;
    let queued = false;

    if (!stored) {
      const stars = Number(read("storymath.totalStars")) || 0;
      const old = read("storymath.stickers");
      const owned = stickers.filter(sticker => Array.isArray(old) && old.includes(sticker));
      if (stars > 0 || owned.length) {
        const code = owned.reduce((mask, item) => mask | (1 << stickers.indexOf(item)), 0).toString(36) + "s" + stars.toString(36);
        state.legacy[code] = { stars, stickers: owned };
      }
    }

    let localOK = write(progressKey, state);
    function updateStatus(next) {
      status = next;
      onStatus({ state: status, localOK, recovery, recoveryStored });
    }

    function setState(next) {
      if (JSON.stringify(state) === JSON.stringify(next)) return;
      state = next;
      localOK = write(progressKey, state);
      onChange();
    }

    function schedule() {
      if (!recovery) { updateStatus("local"); return; }
      updateStatus("pending");
      clearTimeout(timer);
      timer = setTimeout(sync, 500);
    }

    function refreshLocal() {
      const snapshot = normalize(read(progressKey));
      if (snapshot) setState(merge(state, snapshot));
    }

    async function sync() {
      if (!recovery) return;
      if (syncing) { queued = true; return; }
      syncing = true;
      try {
        const { token, key } = await keys(recovery);
        for (let attempt = 0; attempt < 5; attempt++) {
          const cloud = await request(token);
          if (cloud.status === 404) throw new Error("Cloud save unavailable.");
          const remote = await decrypt(cloud.save, key);
          refreshLocal();
          setState(merge(state, remote));
          const snapshot = state;
          if (JSON.stringify(snapshot) !== JSON.stringify(remote)) {
            const written = await request(token, { version: cloud.version, save: await encrypt(snapshot, key) });
            if (written.status === 409) continue;
          }
          updateStatus(state === snapshot ? "saved" : "pending");
          if (state !== snapshot) queued = true;
          return;
        }
        throw new Error("Save is busy.");
      } catch {
        updateStatus("offline");
      } finally {
        syncing = false;
        if (queued) { queued = false; schedule(); }
      }
    }

    async function connect(code, invite) {
      if (recovery) return;
      code = code?.trim();
      const fresh = !code && !invite;
      if (fresh) code = encode(crypto.getRandomValues(new Uint8Array(32)));
      else if (invite) code = await recoveryCodeFromInvite(invite, code);
      else if (/^\d{4}$/.test(code)) throw new Error("Open your private game link to use the four-digit code.");
      if (typeof code !== "string" || !codePattern.test(code)) {
        throw new Error("Paste the complete recovery code.");
      }
      const { token, key } = await keys(code);
      if (fresh) {
        const saved = await request(token, { version: 0, save: await encrypt(state, key) });
        if (saved.status === 409) throw new Error("Please try creating a save again.");
      } else {
        const cloud = await request(token);
        if (cloud.status === 404) throw new Error("That code didn’t match a save. Check the code and try again.");
        setState(merge(state, await decrypt(cloud.save, key)));
      }
      recovery = code;
      recoveryStored = write(recoveryKey, recovery);
      schedule();
    }

    function summary() {
      const history = Object.entries(state.rounds).sort(([idA, a], [idB, b]) => a.at - b.at || idA.localeCompare(idB));
      const imported = Object.values(state.legacy);
      const earned = new Set(imported.flatMap(record => record.stickers));
      const awards = {};
      for (const [id, record] of history) {
        if (stickers.includes(record.sticker)) {
          earned.add(record.sticker);
          awards[id] = record.sticker;
        }
      }
      const stars = imported.reduce((sum, record) => sum + record.stars, 0) +
        history.reduce((sum, [, record]) => sum + record.stars, 0);
      const review = history.slice().reverse().find(([, record]) => record.mode !== "classic")?.[1].review || [];
      const lastActive = Object.entries(state.active).sort(([, a], [, b]) => b.updated - a.updated)[0]?.[0];
      const recentMode = lastActive || history.at(-1)?.[1].mode;
      return { stars, stickers: [...earned], awards, review, recentMode };
    }

    window.addEventListener("online", sync);
    window.addEventListener("storage", event => {
      if (event.key !== progressKey) return;
      const other = normalize(read(progressKey));
      if (other) setState(merge(state, other));
    });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });
    setInterval(() => { if (!document.hidden) sync(); }, 35_000);
    if (recovery) schedule();
    else updateStatus(status);

    return {
      summary, connect, sync,
      current: mode => state.active[mode] || null,
      save(mode, session) {
        refreshLocal();
        if (state.rounds[session.id]) return;
        const next = normalize({ ...state, active: { ...state.active, [mode]: session } });
        setState(merge(state, next));
        schedule();
      },
      complete(mode, id, stars, review) {
        refreshLocal();
        if (!state.rounds[id]) {
          const earned = summary().stickers;
          const available = stickers.filter(sticker => !earned.includes(sticker));
          const choices = available.length ? available : stickers;
          const sticker = choices[Math.floor(Math.random() * choices.length)];
          setState(normalize({ ...state, rounds: { ...state.rounds, [id]: { mode, stars, at: Date.now(), review, sticker } } }));
          schedule();
        }
        return summary();
      },
      backup: () => JSON.stringify(state),
      restore(raw) {
        const snapshot = normalize(JSON.parse(raw));
        if (!snapshot) throw new Error("Choose a Story Math backup file.");
        refreshLocal();
        setState(merge(state, snapshot));
        schedule();
      }
    };
  }

  window.StoryMathProgress = { create, newRoundId };
})();
