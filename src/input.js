'use strict';

// Keyboard and mouse. Screens read `events` (edge presses and key repeats, once per
// tick), `held(key)` for continuous actions, and `clicks` for mouse presses.
(function (S) {
  const REPEAT_DELAY = 12;  // ticks a key must be held before it starts repeating
  const REPEAT_EVERY = 3;   // then repeat every 3 ticks

  const down = new Set();
  const counts = new Map();
  let queued = new Set();   // keys pressed since the last tick
  let fresh = new Set();    // keys pressed this tick
  let queuedWheel = 0;      // scroll notches since the last tick
  let wheelAcc = 0;         // pixels scrolled toward the next notch

  // Keys the browser should never act on (besides whatever is currently bound).
  const HANDLED = new Set(['tab', 'enter', 'escape',
    '0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);

  // ----- rebindable controls -----
  const STORE = 'skizzle.controls';
  const binds = {};                     // action id -> key
  const isReserved = k => k === 'escape' || k === 'dead' || k === 'unidentified' || k === 'process' || (k.length === 1 && k >= '0' && k <= '9');
  const NAMES = {
    ' ': 'Space', arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right',
    escape: 'Esc', capslock: 'Caps', pageup: 'PgUp', pagedown: 'PgDn'
  };

  function setDefaults() { for (const a of S.ACTIONS) binds[a.id] = a.def; }
  setDefaults();

  function loadBinds() {
    try {
      const raw = localStorage.getItem(STORE);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || data.version !== 1) return;
      if (data.keys && typeof data.keys === 'object') {
        const next = {}, used = new Set();
        // keys the save already uses; an action added after the save was made must not steal one
        const stored = new Set();
        for (const a of S.ACTIONS) if (a.id in data.keys && typeof data.keys[a.id] === 'string') stored.add(data.keys[a.id]);
        const spare = 'mnbvcxzjkl'.split('');
        for (const a of S.ACTIONS) {
          let k;
          if (a.id in data.keys) k = data.keys[a.id];
          else {
            k = a.def;
            if (stored.has(k) || used.has(k)) k = spare.find(c => !stored.has(c) && !used.has(c) && !S.ACTIONS.some(o => o.def === c)) || k;
          }
          if (typeof k !== 'string' || !k || k.length > 12 || isReserved(k) || used.has(k)) return;  // malformed: keep defaults
          next[a.id] = k; used.add(k);
        }
        Object.assign(binds, next);
      }
      Input.invertScroll = data.invertScroll === true;
    } catch (e) { /* ignore */ }
  }

  const Input = {
    events: [],                    // [{ key, repeat }] for this tick
    clicks: [],                    // [{ x, y }] queued mouse presses
    mouse: { x: 0, y: 0, down: false },
    shift: false,
    capture: false,                // true while the controls screen is waiting for a key to bind
    invertScroll: false,           // flips the scroll-wheel direction for the hotbar

    // The key currently bound to an action id (see S.ACTIONS).
    key(action) { return binds[action]; },
    isDown(action) { return this.held(binds[action]); },
    keyName(k) {
      if (NAMES[k]) return NAMES[k];
      return k.length === 1 ? k.toUpperCase() : k.charAt(0).toUpperCase() + k.slice(1);
    },
    // Bind `key` to `action`. If another action already uses it, that action gets this action's old
    // key (a swap). Returns { ok, swapped } where swapped is the other action's id, if any.
    setBind(action, key) {
      if (!key || isReserved(key) || key.length > 12) return { ok: false };
      const old = binds[action];
      let swapped = null;
      for (const id in binds)
        if (id !== action && binds[id] === key) { binds[id] = old; swapped = id; }
      binds[action] = key;
      this.saveBinds();
      return { ok: true, swapped };
    },
    resetBinds() { setDefaults(); this.invertScroll = false; this.saveBinds(); },
    saveBinds() {
      try { localStorage.setItem(STORE, JSON.stringify({ version: 1, keys: binds, invertScroll: this.invertScroll })); }
      catch (e) { /* storage unavailable */ }
    },

    held(k) { return down.has(k) || fresh.has(k); },

    tick() {
      this.events.length = 0;
      fresh = queued;
      queued = new Set();
      for (const k of Array.from(counts.keys()))
        if (!down.has(k) && !fresh.has(k)) counts.delete(k);
      for (const k of fresh) {
        counts.set(k, 1);
        this.events.push({ key: k, repeat: false });
      }
      for (const k of down) {
        if (fresh.has(k)) continue;
        const n = (counts.get(k) || 0) + 1;
        counts.set(k, n);
        if (n > REPEAT_DELAY && (n - REPEAT_DELAY) % REPEAT_EVERY === 0)
          this.events.push({ key: k, repeat: true });
      }
    },

    // Scroll notches since the last call: + is scrolling down, - is up.
    takeWheel() {
      const n = queuedWheel;
      queuedWheel = 0;
      return n;
    },

    takeClicks() {
      const c = this.clicks;
      this.clicks = [];
      return c;
    },

    mouseOver(x, y, w, h) {
      const m = this.mouse;
      return m.x >= x && m.x <= x + w && m.y >= y && m.y <= y + h;
    },

    // Mouse position in world coordinates, for a camera centered on `player`.
    mouseWorld(player) {
      const v = S.gfx.view, z = S.ZOOM;   // only the game screen is zoomed, and this is only used there
      return { x: player.x + (this.mouse.x - v.w / 2) / z, y: player.y + (this.mouse.y - v.h / 2) / z };
    },
  };

  window.addEventListener('keydown', e => {
    Input.shift = e.shiftKey;
    if (e.ctrlKey || e.metaKey || e.altKey) return;  // leave browser shortcuts alone
    const k = e.key.toLowerCase();
    // also on key repeats, so holding Tab never moves the browser focus
    if (Input.capture || HANDLED.has(k) || Object.values(binds).includes(k)) e.preventDefault();
    if (e.repeat) return;

    if (k === 'p' && !Input.capture) {
      e.preventDefault();
      S.gfx.exportPng('game.png');
    }
    if (k === 'o' && !Input.capture) {
      e.preventDefault();

      if (e.shiftKey) {
        Skizzle.exportAllSprites();
      } else {
        Skizzle.exportSprites();
      }
    }

    if (!down.has(k)) { down.add(k); queued.add(k); }
  }, true);

  window.addEventListener('keyup', e => {
    Input.shift = e.shiftKey;
    down.delete(e.key.toLowerCase());
  }, true);

  window.addEventListener('blur', () => {
    down.clear();
    Input.mouse.down = false;
    Input.shift = false;
  });

  function setMouse(e) {
    const r = S.gfx.canvas.getBoundingClientRect();
    // scale in case the page shows the canvas at a different size than its pixel size
    Input.mouse.x = (e.clientX - r.left) * (S.gfx.canvas.width / (r.width || 1));
    Input.mouse.y = (e.clientY - r.top) * (S.gfx.canvas.height / (r.height || 1));
  }
  window.addEventListener('mousemove', setMouse, true);
  S.gfx.canvas.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    setMouse(e);
    Input.mouse.down = true;
    Input.clicks.push({ x: Input.mouse.x, y: Input.mouse.y });
  });
  window.addEventListener('mouseup', e => { if (e.button === 0) Input.mouse.down = false; }, true);
  S.gfx.canvas.addEventListener('contextmenu', e => e.preventDefault());

  // One scroll-wheel notch selects the next/previous hotbar slot. Trackpads send many small
  // deltas, so they are accumulated; ctrl+wheel is left to the browser (page zoom).
  window.addEventListener('wheel', e => {
    if (e.ctrlKey) return;
    e.preventDefault();
    const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 100 : 1);
    if (dy === 0) return;
    if (Math.sign(dy) !== Math.sign(wheelAcc)) wheelAcc = 0;
    wheelAcc += dy;
    if (Math.abs(wheelAcc) >= 50) { queuedWheel += Math.sign(wheelAcc); wheelAcc = 0; }
  }, { passive: false });

  loadBinds();
  S.Input = Input;
})(Skizzle);
