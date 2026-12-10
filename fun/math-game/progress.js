(function () {
  "use strict";

  const progressKey = "storymath.progress.v1";
  const studentCodeKey = "storymath.studentCode.v1";
  const modes = ["classic", "grade", "challenge"];
  const uuid = /^[a-f0-9-]{36}$/;
  const codePattern = /^\d{4}$/;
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

  function validCode(value) {
    return typeof value === "string" && codePattern.test(value);
  }

  function studentProgressKey(code) {
    return progressKey + ".github." + code;
  }

  async function publishedBackup(code) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const response = await fetch("saves/" + code + ".json", { cache: "no-store", signal: controller.signal });
      if (response.status === 404) throw new Error("That code didn’t match a sticker book. Check the four digits.");
      if (!response.ok) throw new Error("GitHub couldn’t load the backup. Try again in a moment.");
      const snapshot = normalize(await response.json());
      if (!snapshot) throw new Error("This sticker book’s backup format isn’t supported.");
      return snapshot;
    } catch (error) {
      if (error.name === "AbortError") throw new Error("GitHub took too long to load the backup. Try again.");
      if (error.name === "SyntaxError") throw new Error("This sticker book’s backup file couldn’t be read.");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  function create(stickers, onChange, onStatus) {
    const previousCode = read(studentCodeKey);
    let code = validCode(previousCode) ? previousCode : null;
    let codeStored = Boolean(code);
    const empty = () => normalize({ version: 1 });
    const readStudent = student => normalize(read(studentProgressKey(student))) || empty();

    function readLocal() {
      const snapshot = normalize(read(progressKey));
      if (snapshot) return snapshot;
      const legacy = empty();
      const stars = Number(read("storymath.totalStars")) || 0;
      const old = read("storymath.stickers");
      const owned = stickers.filter(sticker => Array.isArray(old) && old.includes(sticker));
      if (stars > 0 || owned.length) {
        const id = owned.reduce((mask, item) => mask | (1 << stickers.indexOf(item)), 0).toString(36) + "s" + stars.toString(36);
        legacy.legacy[id] = { stars, stickers: owned };
      }
      return legacy;
    }

    let state = code ? readStudent(code) : readLocal();
    let status = code ? "cached" : "local";
    let selection = 0;
    let localOK = write(cacheKey(), state);

    function cacheKey() {
      return code ? studentProgressKey(code) : progressKey;
    }

    function updateStatus(next = status) {
      status = next;
      onStatus({ state: status, localOK, code, codeStored });
    }

    function setState(next, switched = false) {
      if (!switched && JSON.stringify(state) === JSON.stringify(next)) return;
      state = next;
      localOK = write(cacheKey(), state);
      onChange();
      updateStatus();
    }

    function refreshLocal() {
      const snapshot = normalize(read(cacheKey()));
      if (snapshot) setState(merge(state, snapshot));
    }

    async function refreshPublished() {
      if (!code) return;
      const opening = selection;
      try {
        const remote = await publishedBackup(code);
        if (selection !== opening) return;
        refreshLocal();
        setState(merge(state, remote));
        updateStatus("loaded");
      } catch {
        if (selection === opening) updateStatus("cached");
      }
    }

    async function openCode(value) {
      const nextCode = typeof value === "string" ? value.trim() : "";
      if (!validCode(nextCode)) throw new Error("Enter a four-digit student code.");
      const opening = ++selection;
      const remote = await publishedBackup(nextCode);
      if (selection !== opening) return;
      refreshLocal();
      const local = code === nextCode ? state : readStudent(nextCode);
      code = nextCode;
      codeStored = write(studentCodeKey, code);
      status = "loaded";
      setState(merge(local, remote), true);
    }

    function playLocally() {
      selection++;
      code = null;
      codeStored = false;
      write(studentCodeKey, null);
      status = "local";
      setState(readLocal(), true);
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

    window.addEventListener("online", refreshPublished);
    window.addEventListener("storage", event => {
      if (event.key === cacheKey()) refreshLocal();
    });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshPublished(); });
    updateStatus();
    if (code) refreshPublished();

    return {
      summary, openCode, playLocally, refreshPublished,
      backupFilename: () => code ? code + ".json" : "story-math-backup.json",
      current: mode => state.active[mode] || null,
      save(mode, session) {
        refreshLocal();
        if (state.rounds[session.id]) return;
        const next = normalize({ ...state, active: { ...state.active, [mode]: session } });
        setState(merge(state, next));
      },
      complete(mode, id, stars, review) {
        refreshLocal();
        if (!state.rounds[id]) {
          const earned = summary().stickers;
          const available = stickers.filter(sticker => !earned.includes(sticker));
          const choices = available.length ? available : stickers;
          const sticker = choices[Math.floor(Math.random() * choices.length)];
          setState(normalize({ ...state, rounds: { ...state.rounds, [id]: { mode, stars, at: Date.now(), review, sticker } } }));
        }
        return summary();
      },
      backup() {
        refreshLocal();
        return JSON.stringify(state, null, 2) + "\n";
      },
      restore(raw) {
        const snapshot = normalize(JSON.parse(raw));
        if (!snapshot) throw new Error("Choose a Story Math backup file.");
        refreshLocal();
        setState(merge(state, snapshot));
      }
    };
  }

  window.StoryMathProgress = { create, newRoundId };
})();
