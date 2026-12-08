'use strict';

// Cached sprites. Every sprite is painted once into an offscreen canvas and then blitted with
// drawImage, so drawing the map costs a handful of image copies instead of hundreds of
// path fills. Each sprite canvas carries .ax/.ay: the point inside it that maps to the
// entity's anchor in the world (see gfx.sprite). Visual only: nothing here touches gameplay.
(function (S) {
  const TAU = Math.PI * 2;

  // ---------- helpers ----------
  function make(w, h, ax, ay, paint) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.ax = ax; c.ay = ay;
    const x = c.getContext('2d');
    x.lineJoin = 'round'; x.lineCap = 'round';
    paint(x);
    return c;
  }

  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }

  // Stable per-position variant so a tree keeps its look from frame to frame.
  function hash(x, y) {
    return (Math.imul(Math.floor(x), 73856093) ^ Math.imul(Math.floor(y), 19349663)) >>> 0;
  }

  function shadow(c, x, y, rx, ry, a) {
    c.fillStyle = 'rgba(0,0,0,' + (a === undefined ? 0.28 : a) + ')';
    c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill();
  }

  // One path made of several circles: [[x, y, r], ...], optionally grown/shifted.
  function blobs(c, list, dx, dy, dr) {
    c.beginPath();
    for (const b of list) {
      const r = b[2] + (dr || 0), x = b[0] + (dx || 0), y = b[1] + (dy || 0);
      c.moveTo(x + r, y);
      c.arc(x, y, r, 0, TAU);
    }
  }

  function radial(c, x, y, r0, r1, stops) {
    const g = c.createRadialGradient(x, y, r0, x, y, r1);
    for (const [o, col] of stops) g.addColorStop(o, col);
    return g;
  }
  function linear(c, x0, y0, x1, y1, stops) {
    const g = c.createLinearGradient(x0, y0, x1, y1);
    for (const [o, col] of stops) g.addColorStop(o, col);
    return g;
  }

  function poly(c, pts) {
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.closePath();
  }

  // Paint at an origin with a scale, for sprites shared between the map and the item icons.
  function at(c, x, y, s, fn) {
    c.save(); c.translate(x, y); c.scale(s, s); fn(c); c.restore();
  }

  // ---------- painters (draw around the origin) ----------
  function paintRock(c, r, seed) {
    const R = rng(seed), n = 9, pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + (R() - 0.5) * 0.45, d = r * (0.84 + R() * 0.28);
      pts.push([Math.cos(a) * d, Math.sin(a) * d * 0.88]);
    }
    shadow(c, 0, r * 0.72, r * 1.05, r * 0.36);
    poly(c, pts);
    c.fillStyle = linear(c, -r, -r, r, r, [[0, '#d7dadf'], [0.5, '#9aa0a9'], [1, '#5d626b']]);
    c.fill();
    c.lineWidth = Math.max(1, r / 9); c.strokeStyle = '#3d4148'; c.stroke();
    if (r >= 4) {
      // lit facet on the upper left
      poly(c, pts.slice(0, 5).map(p => [p[0] * 0.6 - r * 0.12, p[1] * 0.6 - r * 0.2]));
      c.fillStyle = 'rgba(255,255,255,0.28)'; c.fill();
    }
    if (r >= 7) {
      c.strokeStyle = 'rgba(30,32,38,0.4)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(r * 0.15, -r * 0.1); c.lineTo(r * 0.35, r * 0.25); c.lineTo(r * 0.1, r * 0.45); c.stroke();
    }
  }

  function flame(c, x, baseY, w, h, lean, fill) {
    c.fillStyle = fill;
    c.beginPath();
    c.moveTo(x, baseY);
    c.bezierCurveTo(x - w, baseY - h * 0.25, x - w * 0.7, baseY - h * 0.7, x + lean, baseY - h);
    c.bezierCurveTo(x + w * 0.7, baseY - h * 0.62, x + w, baseY - h * 0.25, x, baseY);
    c.fill();
  }

  function paintCampfire(c, lit, f, noGlow) {
    shadow(c, 0, 11, 16, 5);
    if (lit && !noGlow) {
      c.fillStyle = radial(c, 0, 0, 2, 22, [[0, 'rgba(255,170,50,0.55)'], [1, 'rgba(255,120,20,0)']]);
      c.beginPath(); c.arc(0, 0, 22, 0, TAU); c.fill();
    }
    // stone ring
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU;
      c.fillStyle = i % 2 ? '#8a8f97' : '#a6abb3';
      c.strokeStyle = '#4a4e55'; c.lineWidth = 1;
      c.beginPath(); c.ellipse(Math.cos(a) * 13, Math.sin(a) * 9 + 3, 4.2, 3.2, 0, 0, TAU);
      c.fill(); c.stroke();
    }
    // crossed logs
    for (const rot of [-0.45, 0.45]) {
      c.save(); c.translate(0, 4); c.rotate(rot);
      c.fillStyle = linear(c, 0, -3, 0, 3, [[0, '#8a5a30'], [1, '#4f2f14']]);
      c.strokeStyle = '#2f1a0a'; c.lineWidth = 1;
      c.beginPath(); c.roundRect(-11, -2.6, 22, 5.2, 2.5); c.fill(); c.stroke();
      c.restore();
    }
    if (lit) {
      const lean = [-2, 0, 2][f % 3], hh = [1, 0.9, 1.08][f % 3];
      flame(c, 0, 5, 9, 22 * hh, lean, '#e0361a');
      flame(c, 0, 5, 7, 17 * hh, lean * 0.7, '#ff8a1f');
      flame(c, 0, 5, 4.6, 12 * hh, lean * 0.4, '#ffd23f');
      flame(c, 0, 5, 2.4, 6.5 * hh, 0, '#fff6c2');
    } else {
      c.fillStyle = '#3b3b3f';
      c.beginPath(); c.ellipse(0, 3, 9, 3.5, 0, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(170,170,175,0.45)'; c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(-1, 0); c.bezierCurveTo(-5, -5, 3, -8, -1, -13); c.stroke();
    }
  }

  function paintPad(c, phase) {
    shadow(c, 0, 12, 16, 5);
    c.beginPath(); c.arc(0, 0, 16, 0, TAU);
    c.fillStyle = linear(c, -12, -14, 12, 14, [[0, '#c4c8cf'], [1, '#6c717a']]);
    c.fill(); c.lineWidth = 1.5; c.strokeStyle = '#3d4148'; c.stroke();
    c.beginPath(); c.arc(0, 0, 11.5, 0, TAU); c.fillStyle = '#2b1a45'; c.fill();
    const glow = 0.4 + 0.25 * Math.sin(phase * (TAU / 4));
    c.fillStyle = radial(c, 0, 0, 1, 12, [[0, 'rgba(200,130,255,' + (glow + 0.3) + ')'], [1, 'rgba(160,80,255,0)']]);
    c.beginPath(); c.arc(0, 0, 12, 0, TAU); c.fill();
    c.strokeStyle = '#d3a0ff'; c.lineWidth = 1.4;
    c.beginPath(); c.arc(0, 0, 8, 0, TAU); c.stroke();
    c.lineWidth = 1;
    for (const off of [-Math.PI / 2, Math.PI / 2]) {      // hexagram
      poly(c, [0, 1, 2].map(i => [Math.cos(off + i * TAU / 3) * 6.5, Math.sin(off + i * TAU / 3) * 6.5]));
      c.stroke();
    }
    c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, 1.4, 0, TAU); c.fill();
  }

  function paintTurretBase(c, gold) {
    shadow(c, 0, 12, 16, 5);
    const pts = [];
    for (let i = 0; i < 8; i++) pts.push([Math.cos(i * TAU / 8 + TAU / 16) * 16, Math.sin(i * TAU / 8 + TAU / 16) * 16]);
    poly(c, pts);
    c.fillStyle = gold ? linear(c, -14, -14, 14, 14, [[0, '#ffe27a'], [0.5, '#f0b81c'], [1, '#9a6a00']])
      : linear(c, -14, -14, 14, 14, [[0, '#b27a45'], [1, '#6a3d1b']]);
    c.fill(); c.lineWidth = 1.5; c.strokeStyle = gold ? '#5a3c00' : '#3a200d'; c.stroke();
    c.fillStyle = gold ? '#fff6c8' : '#d8b07a';
    for (const [x, y] of [[-10, -10], [10, -10], [-10, 10], [10, 10]]) {
      c.beginPath(); c.arc(x, y, 1.4, 0, TAU); c.fill();
    }
  }
  // barrel + dome, drawn live so the barrel can point at what the turret is shooting
  function paintTurretTop(c, angle, gold) {
    c.save(); c.rotate(angle);
    c.fillStyle = gold ? linear(c, 0, -3, 0, 3, [[0, '#ffe58a'], [1, '#a77100']]) : linear(c, 0, -3, 0, 3, [[0, '#8b9099'], [1, '#3e434b']]);
    c.strokeStyle = '#25282d'; c.lineWidth = 1;
    c.beginPath(); c.roundRect(2, -3, 15, 6, 1.5); c.fill(); c.stroke();
    c.fillStyle = '#20232a'; c.fillRect(15, -2, 3, 4);
    c.restore();
    c.beginPath(); c.arc(0, 0, 8, 0, TAU);
    c.fillStyle = gold ? radial(c, -3, -3, 1, 9, [[0, '#fff8d0'], [1, '#c58f08']]) : radial(c, -3, -3, 1, 9, [[0, '#e1e4e9'], [1, '#6d727b']]);
    c.fill(); c.lineWidth = 1.2; c.strokeStyle = gold ? '#5a3c00' : '#2f3339'; c.stroke();
  }

  // ---------- map sprites ----------
  const cache = new Map();
  // Named bots (S.VIPS): a phoenix, a spaceship and a bat instead of the personality hull. The hull is
  // painted in the hull's own space (14, 13 is the centre, same as the other tanks) and keeps the team
  // colours (wing tips / trim), so the side still reads. The barrel + hub are drawn live like any tank.
  function paintVipHull(c, vip, hi, mid, lo, edge) {
    const mir = pts => pts.map(p => [28 - p[0], p[1]]);
    const both = (pts, fill, stroke, lw) => {
      for (const q of [pts, mir(pts)]) { poly(c, q); c.fillStyle = fill; c.fill(); if (stroke) { c.lineWidth = lw || 1; c.strokeStyle = stroke; c.stroke(); } }
    };
    c.lineJoin = 'round';
    if (vip === 'phoenix') {
      // tail feathers (flame colours), wings with a team-coloured edge, golden body, beak, crest
      for (const [pts, col] of [[[[14, 19], [9, 27], [12.5, 24.5], [14, 29], [15.5, 24.5], [19, 27]], '#ff5a1f'], [[[14, 19], [11, 26], [14, 23], [17, 26]], '#ffd23a']]) {
        poly(c, pts); c.fillStyle = col; c.fill(); c.lineWidth = 0.8; c.strokeStyle = '#7a2a00'; c.stroke();
      }
      const wing = [[12, 9], [6, 3.5], [1, 5], [3.5, 9], [0.5, 12], [4, 14.5], [2, 18.5], [6.5, 18], [12, 17]];
      both(wing, linear(c, 0, 4, 12, 18, [[0, '#ff3d12'], [0.55, '#ff8a1f'], [1, '#ffd23a']]), mid, 1.6);
      c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 0.8;
      for (const q of [wing, mir(wing)]) { c.beginPath(); c.moveTo(q[0][0], q[0][1] + 1); c.lineTo(q[3][0], q[3][1] + 0.5); c.moveTo(q[0][0], q[0][1] + 3); c.lineTo(q[5][0], q[5][1]); c.stroke(); }
      poly(c, [[14, 3.5], [18, 9], [17.2, 19], [14, 22], [10.8, 19], [10, 9]]);
      c.fillStyle = linear(c, 10, 4, 18, 22, [[0, '#ffe45e'], [0.5, '#ffa21f'], [1, '#e8531a']]); c.fill(); c.lineWidth = 1.2; c.strokeStyle = '#7a2a00'; c.stroke();
      poly(c, [[14, 0.5], [16.2, 4.5], [11.8, 4.5]]); c.fillStyle = '#ffcf33'; c.fill(); c.lineWidth = 0.8; c.strokeStyle = '#7a4a00'; c.stroke();
      c.fillStyle = '#ff3d12'; c.fillRect(13.3, 0, 1.4, 2.2);                                  // crest
      c.fillStyle = '#2a1000'; c.fillRect(12.2, 5.4, 1.1, 1.1); c.fillRect(14.7, 5.4, 1.1, 1.1);   // eyes
      c.fillStyle = hi; c.fillRect(13, 18.5, 2, 1.8);                                           // team mark on the chest
    } else if (vip === 'spaceship') {
      // swept wings in the team colour, silver fuselage, cyan cockpit, engine flames
      const wing = [[10.5, 11], [0.5, 22], [1.5, 25.5], [10, 21.5]];
      both(wing, linear(c, 0, 11, 10, 25, [[0, hi], [0.5, mid], [1, lo]]), edge, 1.4);
      c.fillStyle = '#7fe8ff';
      for (const x of [11.3, 15.7]) c.fillRect(x, 23, 1.7, 3.2);                               // engine flames
      c.fillStyle = '#e8fdff'; for (const x of [11.9, 16.3]) c.fillRect(x, 23, 0.6, 2);
      poly(c, [[14, 0.5], [18.5, 9], [19, 20], [14, 23.5], [9, 20], [9.5, 9]]);
      c.fillStyle = linear(c, 9, 2, 19, 22, [[0, '#f4f7fb'], [0.5, '#b4bcc8'], [1, '#6c7584']]); c.fill(); c.lineWidth = 1.3; c.strokeStyle = '#2b303a'; c.stroke();
      c.fillStyle = mid; c.fillRect(10.2, 17, 7.6, 1.5);                                       // team stripe
      c.beginPath(); c.ellipse(14, 9, 2.6, 4, 0, 0, TAU);
      c.fillStyle = linear(c, 11, 5, 17, 13, [[0, '#d8fbff'], [1, '#2f9fd0']]); c.fill(); c.lineWidth = 0.9; c.strokeStyle = '#17415a'; c.stroke();
    } else {                                                                                   // bat
      const wing = [[12, 9.5], [7, 4], [1, 6.5], [2, 12], [4.5, 11], [5, 16.5], [8, 14.5], [9.5, 19.5], [12, 17]];
      both(wing, linear(c, 0, 4, 12, 19, [[0, '#4a2a6e'], [0.6, '#2a1740'], [1, lo]]), mid, 1.5);
      c.strokeStyle = 'rgba(190,150,240,0.45)'; c.lineWidth = 0.8;                             // wing bones
      for (const q of [wing, mir(wing)]) { c.beginPath(); c.moveTo(q[0][0], q[0][1]); c.lineTo(q[2][0], q[2][1] + 0.5); c.moveTo(q[0][0], q[0][1] + 1); c.lineTo(q[5][0], q[5][1] - 1); c.stroke(); }
      both([[10.8, 5], [10.6, 0.5], [13, 3.6]], '#2a1740', '#0d0618', 1);                       // ears
      c.beginPath(); c.ellipse(14, 12.5, 4.6, 6.8, 0, 0, TAU);
      c.fillStyle = linear(c, 9, 6, 19, 19, [[0, '#6a4a92'], [1, '#1c0f2e']]); c.fill(); c.lineWidth = 1.2; c.strokeStyle = '#0d0618'; c.stroke();
      c.fillStyle = '#ff2a2a'; c.fillRect(11.6, 6.2, 1.5, 1.5); c.fillRect(14.9, 6.2, 1.5, 1.5);  // eyes
      c.fillStyle = '#fff'; c.fillRect(12.6, 9.2, 0.9, 1.6); c.fillRect(14.5, 9.2, 0.9, 1.6);   // fangs
      c.fillStyle = hi; c.fillRect(12.5, 17.5, 3, 1.4);                                         // team mark on the belly
    }
  }

  // Barrels of the named bots, drawn rotated about the tank centre (ctx already translated + rotated).
  function paintVipTop(ctx, vip) {
    if (vip === 'phoenix') {                            // golden beak cannon, flame hub
      poly(ctx, [[2, -3], [12, -1.4], [17, 0], [12, 1.4], [2, 3]]);
      ctx.fillStyle = linear(ctx, 0, -3, 0, 3, [[0, '#ffe45e'], [1, '#e8861a']]); ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = '#7a2a00'; ctx.stroke();
      ctx.fillStyle = '#ff3d12'; ctx.fillRect(2, -1, 5, 2);
      ctx.beginPath(); ctx.arc(0, 0, 3.8, 0, TAU); ctx.fillStyle = '#ff8a1f'; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = '#7a2a00'; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 1.6, 0, TAU); ctx.fillStyle = '#fff2a8'; ctx.fill();
    } else if (vip === 'spaceship') {                   // twin lasers, glowing hub
      for (const y of [-3.2, 1.8]) {
        ctx.fillStyle = '#39434f'; ctx.strokeStyle = '#161a20'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.rect(2, y, 13, 1.4); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#7fe8ff'; ctx.fillRect(13, y, 3, 1.4);
      }
      ctx.beginPath(); ctx.arc(0, 0, 3.4, 0, TAU); ctx.fillStyle = '#2b303a'; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = '#0d1014'; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 1.7, 0, TAU); ctx.fillStyle = '#7fe8ff'; ctx.fill();
    } else {                                            // bat: short dark barrel with fangs, red-eyed hub
      ctx.fillStyle = linear(ctx, 0, -2.2, 0, 2.2, [[0, '#5a3a80'], [1, '#1c0f2e']]); ctx.strokeStyle = '#0d0618'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.rect(2, -2.2, 10, 4.4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff';
      poly(ctx, [[12, -2.2], [14.5, -2.2], [12, 0.4]]); ctx.fill();
      poly(ctx, [[12, 2.2], [14.5, 2.2], [12, -0.4]]); ctx.fill();
      ctx.beginPath(); ctx.arc(0, 0, 3.6, 0, TAU); ctx.fillStyle = '#2a1740'; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = '#0d0618'; ctx.stroke();
      ctx.fillStyle = '#ff2a2a'; ctx.fillRect(-1.2, -1.2, 2.4, 2.4);
    }
  }

  function cached(key, build) {
    let v = cache.get(key);
    if (!v) { v = build(); cache.set(key, v); }
    return v;
  }

  const TREE_PAL = [
    ['#17521f', '#2c8a3a', '#62c46d'],
    ['#14492a', '#26794a', '#5bbd86'],
    ['#2d5a16', '#5a9a28', '#9bd653'],
  ];

  const sprites = {
    tree(x, y) {
      const v = hash(x, y) % 3;
      return cached('tree' + v, () => make(46, 48, 23, 22, c => {
        const pal = TREE_PAL[v];
        shadow(c, 23, 40, 12, 4);
        c.fillStyle = linear(c, 19, 0, 27, 0, [[0, '#7a4e26'], [1, '#4a2c12']]);
        c.strokeStyle = '#2c1809'; c.lineWidth = 1;
        c.beginPath(); c.roundRect(19.5, 26, 7, 14, 1.5); c.fill(); c.stroke();
        const crown = [[14, 22, 9], [32, 22, 9], [23, 14, 11], [23, 24, 10]];
        blobs(c, crown, 0, 0, 0.8); c.fillStyle = '#10361a'; c.fill();       // outline
        blobs(c, crown); c.fillStyle = pal[0]; c.fill();
        blobs(c, crown, -1.2, -2.2, -1.8); c.fillStyle = pal[1]; c.fill();
        blobs(c, [[18, 14, 5], [28, 17, 3.5], [14, 22, 3]], -0.6, -1.4, -0.6); c.fillStyle = pal[2]; c.fill();
      }));
    },

    rock(size, x, y) {
      const r = Math.max(2, size + 1), v = hash(x, y) % 3;
      return cached('rock' + r + ':' + v, () => {
        const pad = 4, w = Math.ceil(r * 2.4) + pad * 2, h = Math.ceil(r * 2.2) + pad * 2;
        return make(w, h, w / 2, h / 2 - r * 0.1, c => at(c, w / 2, h / 2 - r * 0.1, 1, cc => paintRock(cc, r, v * 7919 + r)));
      });
    },

    lake() {
      return cached('lake', () => make(40, 32, 20, 16, c => {
        c.fillStyle = '#d6c18c'; c.strokeStyle = '#8e7a46'; c.lineWidth = 1;
        c.beginPath(); c.ellipse(20, 16, 18.5, 13.5, 0, 0, TAU); c.fill(); c.stroke();
        c.beginPath(); c.ellipse(20, 16, 15.5, 10.8, 0, 0, TAU);
        c.fillStyle = linear(c, 0, 5, 0, 27, [[0, '#63bcff'], [1, '#1b58be']]);
        c.fill(); c.strokeStyle = '#15479a'; c.lineWidth = 1.2; c.stroke();
        c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1.3;
        c.beginPath(); c.arc(16, 14, 5, Math.PI * 1.1, Math.PI * 1.75); c.stroke();
        c.beginPath(); c.arc(25, 19, 4, Math.PI * 0.1, Math.PI * 0.75); c.stroke();
        c.fillStyle = 'rgba(255,255,255,0.35)';
        c.beginPath(); c.ellipse(13, 12, 3.2, 1.3, -0.4, 0, TAU); c.fill();
      }));
    },

    bush() {
      return cached('bush', () => make(38, 34, 19, 17, c => {
        shadow(c, 19, 26, 14, 4);
        const body = [[11, 19, 8], [27, 19, 8], [19, 13, 9], [19, 21, 9]];
        blobs(c, body, 0, 0, 0.8); c.fillStyle = '#12461e'; c.fill();
        blobs(c, body); c.fillStyle = '#2d8a3c'; c.fill();
        blobs(c, body, -1, -2, -2); c.fillStyle = '#44a853'; c.fill();
        c.fillStyle = 'rgba(190,255,190,0.35)';
        c.beginPath(); c.ellipse(15, 11, 4.5, 2.2, -0.5, 0, TAU); c.fill();
        for (const [bx, by] of [[11, 18], [25, 15], [20, 23], [16, 10], [28, 23]]) {
          c.fillStyle = '#c4161c'; c.strokeStyle = '#6e0a0e'; c.lineWidth = 0.9;
          c.beginPath(); c.arc(bx, by, 2.9, 0, TAU); c.fill(); c.stroke();
          c.fillStyle = 'rgba(255,255,255,0.85)';
          c.beginPath(); c.arc(bx - 0.9, by - 1, 0.9, 0, TAU); c.fill();
        }
      }));
    },

    campfire(lit, frame) {
      const f = lit ? frame % 3 : 0;
      return cached('fire' + (lit ? 1 : 0) + f, () => make(48, 48, 24, 24, c => at(c, 24, 24, 1, cc => paintCampfire(cc, lit, f))));
    },

    pad(frame) {
      const f = frame % 4;
      return cached('pad' + f, () => make(40, 40, 20, 20, c => at(c, 20, 20, 1, cc => paintPad(cc, f))));
    },

    turretBase(tier) {
      const gold = tier === 2;
      return cached(gold ? 'turretGold' : 'turret', () => make(40, 40, 20, 20, c => at(c, 20, 20, 1, cc => paintTurretBase(cc, gold))));
    },
    // Barrel and dome, drawn straight onto the main canvas at (sx, sy).
    drawTurretTop(ctx, sx, sy, angle, gold) {
      ctx.save(); ctx.translate(Math.round(sx), Math.round(sy));
      paintTurretTop(ctx, angle, !!gold);
      ctx.restore();
    },
    // Decoy dummy and bed: anchored at the entity's centre (x + 16, y + 16), like the turret.
    decoy() { return cached('decoy', () => make(44, 52, 22, 30, c => at(c, 22, 30, 1, cc => paintDecoy(cc)))); },
    beacon() { return cached('beacon', () => make(48, 48, 24, 24, c => at(c, 24, 24, 1, cc => paintBeacon(cc)))); },
    bed() { return cached('bed', () => make(48, 36, 24, 18, c => at(c, 24, 18, 1, cc => paintBed(cc)))); },
    // Storage chest (32x32, centred like the farm); the icon is the same picture.
    chest() { return cached('chest', () => make(32, 32, 16, 16, c => paintChest(c))); },

    // Block tanks: a hull per team (cached) plus a barrel and hub drawn live so the barrel can swing
    // toward whatever the tank is aiming at. The player gets a white rim. Bots also differ by
    // personality (arch: rusher / sniper / tank / scavenger / balanced): a different hull silhouette and
    // barrel, so the type reads from the tank itself. Draw only; hit radii and speeds don't change.
    tank(team, isPlayer, arch, vip) {
      return cached('tank' + team + (isPlayer ? 'P' : '') + (arch || '') + (vip ? '#' + vip : ''), () => make(32, 32, 16, 15, c => {
        c.translate(2, 2);
        const red = team === 'red';
        const hi = red ? '#ff8f86' : '#6f98ff', mid = red ? '#d23a34' : '#2f5fd6', lo = red ? '#7a1712' : '#17389a';
        const edge = red ? '#3d0a08' : '#0a1a4d';
        const body = (x0, y0, x1, y1) => linear(c, x0, y0, x1, y1, [[0, hi], [0.5, mid], [1, lo]]);
        shadow(c, 14, 21, 9, 3);
        if (vip) { paintVipHull(c, vip, hi, mid, lo, edge); return; }
        if (isPlayer) {
          c.beginPath(); c.roundRect(5.5, 4.5, 17, 17, 3);
          c.fillStyle = 'rgba(255,255,255,0.95)'; c.fill();
        }
        if (arch === 'rusher') {                          // arrowhead hull with orange chevrons
          shadow(c, 14, 22, 9, 3);
          poly(c, [[14, 2.5], [22.5, 12], [20, 21], [8, 21], [5.5, 12]]);
          c.fillStyle = body(6, 3, 22, 21); c.fill(); c.lineWidth = 1.5; c.strokeStyle = edge; c.stroke();
          c.fillStyle = '#ff8a1f'; c.strokeStyle = '#7a3a00'; c.lineWidth = 0.8;
          for (const dy of [0, 5]) { poly(c, [[14, 5.5 + dy], [19.5, 12 + dy], [19.5, 14.5 + dy], [14, 8 + dy], [8.5, 14.5 + dy], [8.5, 12 + dy]]); c.fill(); c.stroke(); }
        } else if (arch === 'sniper') {                   // slim hull, dark camo panels
          c.beginPath(); c.roundRect(9, 4.5, 10, 17, 2);
          c.fillStyle = body(9, 5, 19, 21); c.fill(); c.lineWidth = 1.5; c.strokeStyle = edge; c.stroke();
          c.fillStyle = 'rgba(0,0,0,0.28)';
          c.fillRect(10, 8, 4, 4); c.fillRect(14, 13, 4, 4); c.fillRect(10, 17, 3, 3);
          c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 1;
          c.beginPath(); c.moveTo(10.5, 19.5); c.lineTo(10.5, 6); c.lineTo(17.5, 6); c.stroke();
        } else if (arch === 'tank') {                     // wide hull on treads with a steel plate
          for (const x of [2.5, 20.5]) {
            c.fillStyle = '#2b2f36'; c.strokeStyle = '#0d0f12'; c.lineWidth = 1;
            c.beginPath(); c.roundRect(x, 3, 5, 20, 2); c.fill(); c.stroke();
            c.strokeStyle = '#5a616c'; c.lineWidth = 1;
            for (let y = 5.5; y < 22; y += 3) { c.beginPath(); c.moveTo(x + 0.8, y); c.lineTo(x + 4.2, y); c.stroke(); }
          }
          c.beginPath(); c.roundRect(5.5, 4.5, 17, 17, 2);
          c.fillStyle = body(6, 5, 22, 21); c.fill(); c.lineWidth = 1.5; c.strokeStyle = edge; c.stroke();
          c.beginPath(); c.roundRect(8.5, 7.5, 11, 11, 1.5);
          c.fillStyle = linear(c, 9, 8, 19, 18, [[0, '#d6dbe3'], [1, '#7c8696']]); c.fill();
          c.strokeStyle = '#3f4652'; c.lineWidth = 1; c.stroke();
          c.fillStyle = '#3f4652';
          for (const [x, y] of [[10, 9], [18, 9], [10, 17], [18, 17]]) { c.beginPath(); c.arc(x, y, 0.9, 0, TAU); c.fill(); }
        } else if (arch === 'scavenger') {                // plain hull (the brass barrel marks the type)
          c.beginPath(); c.roundRect(7, 6, 14, 14, 2);
          c.fillStyle = body(7, 6, 21, 20); c.fill(); c.lineWidth = 1.5; c.strokeStyle = edge; c.stroke();
        } else {                                          // balanced (and the player): the original cube
          c.beginPath(); c.roundRect(7, 6, 14, 14, 2);
          c.fillStyle = body(7, 6, 21, 20);
          c.fill(); c.lineWidth = 1.5; c.strokeStyle = edge; c.stroke();
          c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 1;
          c.beginPath(); c.moveTo(8.5, 18.5); c.lineTo(8.5, 7.5); c.lineTo(19.5, 7.5); c.stroke();
          if (arch === 'balanced') {                      // teal corner trim marks the type
            c.fillStyle = '#3fd6c0'; c.fillRect(8, 18, 12, 1.4); c.fillRect(8, 6.8, 12, 1);
          }
        }
      }));
    },
    drawTankTop(ctx, sx, sy, angle, arch, vip) {
      ctx.save(); ctx.translate(Math.round(sx), Math.round(sy)); ctx.rotate(angle);
      ctx.lineJoin = 'round';
      const grey = (y0, y1) => linear(ctx, 0, y0, 0, y1, [[0, '#dfe2e7'], [1, '#aeb3bb']]);
      if (vip) {
        paintVipTop(ctx, vip);
      } else if (arch === 'rusher') {                            // short wide cannon, orange muzzle
        ctx.fillStyle = grey(-3.5, 3.5); ctx.strokeStyle = '#6f747d'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.rect(2, -3.5, 8, 7); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#ff8a1f'; ctx.fillRect(8.5, -3.5, 2.5, 7);
        ctx.fillStyle = '#c9ccd1'; ctx.strokeStyle = '#8d929b'; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.rect(-3, -3, 6, 6); ctx.fill(); ctx.stroke();
      } else if (arch === 'sniper') {                     // long thin barrel, muzzle brake, scope
        ctx.fillStyle = linear(ctx, 0, -1.5, 0, 1.5, [[0, '#8e949e'], [1, '#4d525b']]); ctx.strokeStyle = '#2a2d33'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.rect(2, -1.5, 22, 3); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#2a2d33'; ctx.fillRect(21, -2.8, 4, 5.6);
        ctx.fillStyle = '#6f747d'; ctx.fillRect(22.3, -2.8, 0.8, 5.6);
        ctx.fillStyle = '#23262c'; ctx.strokeStyle = '#000'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.rect(6, -4.8, 9, 2.4); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#7fe8ff'; ctx.fillRect(14, -4.5, 1.3, 1.8);
        ctx.fillStyle = '#c9ccd1'; ctx.strokeStyle = '#8d929b'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(0, 0, 3, 0, TAU); ctx.fill(); ctx.stroke();
      } else if (arch === 'tank') {                       // thick barrel with bands, big hub
        ctx.fillStyle = grey(-4.5, 4.5); ctx.strokeStyle = '#5c616a'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.rect(2, -4.5, 13, 9); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#6a707a'; ctx.fillRect(6, -4.5, 1.6, 9); ctx.fillRect(11, -4.5, 1.6, 9);
        ctx.fillStyle = '#4a4f58'; ctx.fillRect(13, -5.5, 3.5, 11);
        ctx.fillStyle = linear(ctx, -5, -5, 5, 5, [[0, '#d6dbe3'], [1, '#8a93a1']]); ctx.strokeStyle = '#4a515d'; ctx.lineWidth = 1.3;
        poly(ctx, [[-2, -5.5], [2, -5.5], [5.5, -2], [5.5, 2], [2, 5.5], [-2, 5.5], [-5.5, 2], [-5.5, -2]]); ctx.fill(); ctx.stroke();
      } else if (arch === 'scavenger') {                  // brass barrel, round gold hub
        ctx.fillStyle = linear(ctx, 0, -2, 0, 2, [[0, '#e8c77a'], [1, '#a9833a']]); ctx.strokeStyle = '#6b4f17'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.rect(2, -2, 13, 4); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#7a5a1c'; ctx.fillRect(13, -2, 2, 4);
        ctx.fillStyle = '#f1d68a'; ctx.strokeStyle = '#8a6a22'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(0, 0, 3.8, 0, TAU); ctx.fill(); ctx.stroke();
      } else {                                            // balanced / player: the original, balanced gets a teal band
        ctx.fillStyle = grey(-2.5, 2.5);
        ctx.strokeStyle = '#6f747d'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.rect(2, -2.5, 12, 5); ctx.fill(); ctx.stroke();      // barrel
        ctx.fillStyle = arch === 'balanced' ? '#3fd6c0' : '#7d828b'; ctx.fillRect(12, -2.5, 2, 5);   // muzzle band
        ctx.fillStyle = '#c9ccd1'; ctx.strokeStyle = arch === 'balanced' ? '#2a9c8b' : '#8d929b'; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.rect(-3.5, -3.5, 7, 7); ctx.fill(); ctx.stroke();      // turret hub
      }
      ctx.restore();
    },
    // Turn `cur` toward `target` (radians) by up to `step`, the short way round.
    turn(cur, target, step) {
      let d = target - cur;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      return Math.abs(d) <= step ? target : cur + Math.sign(d) * step;
    },

    // The player's own shots: gold with a white rim, so they stand out from blue bot fire.
    farm() {
      return cached('farm', () => make(32, 32, 16, 16, c => {
        c.fillStyle = '#6b4423'; c.fillRect(2, 2, 28, 28);
        for (let y = 7; y < 30; y += 9) for (let x = 7; x < 30; x += 9) {
          c.fillStyle = '#4ec04e'; c.fillRect(x - 3, y - 2, 6, 5);
          c.fillStyle = '#e0303a'; c.fillRect(x - 1, y - 1, 3, 3);
        }
      }));
    },
    stoneMine() {
      return cached('stoneMine', () => make(32, 32, 16, 16, c => {
        c.fillStyle = '#4a4e58'; c.fillRect(2, 2, 28, 28);
        c.fillStyle = '#7d828e';
        for (const [x, y, w, h] of [[3, 3, 9, 6], [16, 3, 12, 7], [3, 21, 9, 7], [21, 21, 8, 7]]) c.fillRect(x, y, w, h);
        c.fillStyle = '#15161a'; c.fillRect(9, 11, 14, 17);              // tunnel mouth
        c.fillStyle = '#7a4a22';                                          // timber frame
        c.fillRect(7, 9, 3, 19); c.fillRect(22, 9, 3, 19); c.fillRect(7, 8, 18, 3);
        c.fillStyle = '#a8adb8';                                          // stone pile at the door
        for (const [x, y, r] of [[13, 26, 2.6], [18, 26, 2.2], [16, 23.5, 2.2]]) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }
      }));
    },
    well() {
      return cached('well', () => make(32, 32, 16, 16, c => {
        const dot = (r, col) => { c.fillStyle = col; c.beginPath(); c.arc(16, 16, r, 0, Math.PI * 2); c.fill(); };
        dot(14, '#555c68'); dot(12, '#a8b0bc'); dot(8, '#2a6fd0');
        c.fillStyle = '#7a4a22'; c.fillRect(2, 14, 28, 4);
      }));
    },
    playerBullet() {
      return cached('bulletMine', () => make(13, 13, 6.5, 6.5, c => {
        c.fillStyle = '#ffffff'; c.beginPath(); c.arc(6.5, 6.5, 5.5, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#ffb000'; c.beginPath(); c.arc(6.5, 6.5, 3.5, 0, Math.PI * 2); c.fill();
      }));
    },
    bullet(team) {
      return cached('bullet' + team, () => make(11, 11, 5.5, 5.5, c => {
        const red = team === 'red';
        c.fillStyle = radial(c, 5.5, 5.5, 0.5, 5.5, [[0, red ? 'rgba(255,90,70,0.85)' : 'rgba(90,150,255,0.85)'], [1, 'rgba(0,0,0,0)']]);
        c.beginPath(); c.arc(5.5, 5.5, 5.5, 0, TAU); c.fill();
        c.fillStyle = red ? '#b01010' : '#1038c0';
        c.beginPath(); c.arc(5.5, 5.5, 2.4, 0, TAU); c.fill();
        c.fillStyle = '#fff';
        c.beginPath(); c.arc(5, 5, 1, 0, TAU); c.fill();
      }));
    },

    // Animation frame (0..n-1), offset by a seed so neighbouring fires don't flicker in step.
    frame(n, seed) { return Math.floor(performance.now() / 130 + (seed || 0)) % n; },
  };

  // ---------- tool painters (32x32 icons) ----------
  function metal(c, gold, x0, y0, x1, y1) {
    c.fillStyle = gold ? linear(c, x0, y0, x1, y1, [[0, '#fff3a0'], [0.45, '#f5c21c'], [1, '#b07a00']])
      : linear(c, x0, y0, x1, y1, [[0, '#e4e9f0'], [0.5, '#9aa3b2'], [1, '#5b6475']]);
    c.strokeStyle = gold ? '#7a5200' : '#2f3644';
  }
  function handle(c, x0, y0, x1, y1) {
    c.lineCap = 'round';
    c.strokeStyle = '#3a2210'; c.lineWidth = 4.6; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    c.strokeStyle = '#9a6a38'; c.lineWidth = 2.8; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    c.strokeStyle = 'rgba(255,230,190,0.45)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(x0 - 1, y0 - 1); c.lineTo(x1 - 1, y1 - 1); c.stroke();
    c.lineCap = 'butt';
  }
  function paintPickaxe(c, gold) {
    handle(c, 6, 28, 20, 12);
    c.beginPath(); c.moveTo(7, 7); c.quadraticCurveTo(24, 0, 30, 20); c.quadraticCurveTo(22, 9, 7, 7); c.closePath();
    metal(c, gold, 8, 6, 28, 18); c.fill(); c.lineWidth = 1.4; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.65)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(11, 7); c.quadraticCurveTo(22, 3, 26, 11); c.stroke();
  }
  function paintAxe(c, gold) {
    handle(c, 6, 28, 20, 10);
    poly(c, [[15, 4], [24, 3], [29, 6], [27, 12], [29, 19], [24, 18], [17, 16], [18, 10]]);
    metal(c, gold, 16, 4, 28, 18); c.fill(); c.lineWidth = 1.4; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.65)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(21, 5); c.lineTo(27, 7); c.stroke();
  }
  function paintHoe(c, gold) {
    handle(c, 6, 28, 21, 8);
    poly(c, [[17, 5], [26, 4], [30, 11], [26, 13], [22, 9], [19, 10]]);
    metal(c, gold, 17, 4, 29, 12); c.fill(); c.lineWidth = 1.4; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(19, 6); c.lineTo(25, 5.5); c.stroke();
  }
  function paintBucket(c, gold) {
    shadow(c, 16, 28, 10, 2.5);
    c.strokeStyle = gold ? '#7a5200' : '#2f3644'; c.lineWidth = 1.6;          // bail
    c.beginPath(); c.moveTo(7, 10); c.bezierCurveTo(7, -1, 25, -1, 25, 10); c.stroke();
    c.beginPath(); c.moveTo(6, 10); c.lineTo(26, 10); c.lineTo(22.5, 27); c.quadraticCurveTo(16, 29.5, 9.5, 27); c.closePath();
    metal(c, gold, 6, 10, 26, 27); c.fill(); c.lineWidth = 1.4; c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.3)'; c.lineWidth = 1;                         // hoops
    c.beginPath(); c.moveTo(7.3, 16); c.lineTo(24.7, 16); c.moveTo(8.3, 22); c.lineTo(23.7, 22); c.stroke();
    c.beginPath(); c.ellipse(16, 10, 10, 3, 0, 0, TAU);
    c.fillStyle = linear(c, 8, 8, 24, 12, [[0, '#7fd0ff'], [1, '#2a7be0']]); c.fill();
    c.strokeStyle = gold ? '#7a5200' : '#2f3644'; c.lineWidth = 1.4; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(11, 9.5); c.lineTo(16, 8.8); c.stroke();
  }
  function paintRod(c, gold) {
    handle(c, 4, 28, 25, 5);
    c.fillStyle = gold ? '#f5c21c' : '#aab3c2'; c.strokeStyle = gold ? '#7a5200' : '#2f3644'; c.lineWidth = 1;   // reel
    c.beginPath(); c.arc(10, 21, 3.6, 0, TAU); c.fill(); c.stroke();
    c.beginPath(); c.arc(10, 21, 1.1, 0, TAU); c.stroke();
    if (gold) { c.strokeStyle = '#f5c21c'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(21, 9); c.lineTo(26, 3.5); c.stroke(); }
    c.strokeStyle = 'rgba(235,245,255,0.9)'; c.lineWidth = 1;                                                     // line
    c.beginPath(); c.moveTo(26, 4.5); c.quadraticCurveTo(31, 14, 28, 24); c.stroke();
    c.fillStyle = '#fff'; c.strokeStyle = '#7a1010'; c.lineWidth = 1;                                              // bobber
    c.beginPath(); c.arc(28, 24, 3, 0, TAU); c.fill(); c.stroke();
    c.fillStyle = '#e02020'; c.beginPath(); c.arc(28, 24, 3, Math.PI, 0); c.fill();
  }

  // ---------- hammer, chest, boots, backpack ----------
  function paintHammer(c) {
    handle(c, 6, 28, 20, 13);
    poly(c, [[19, 2], [30, 13], [25, 18], [14, 7]]);
    metal(c, false, 14, 4, 30, 16); c.fill(); c.lineWidth = 1.4; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.65)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(17, 5.5); c.lineTo(23, 3.5); c.stroke();
  }
  function paintChest(c) {
    shadow(c, 16, 27.5, 12, 2.6);
    c.fillStyle = linear(c, 0, 12, 0, 27, [[0, '#a9733d'], [1, '#6b4220']]);          // body
    c.fillRect(4, 13, 24, 14);
    c.strokeStyle = 'rgba(40,22,8,0.55)'; c.lineWidth = 1;                            // planks
    for (const y of [17.5, 22]) { c.beginPath(); c.moveTo(4, y); c.lineTo(28, y); c.stroke(); }
    c.fillStyle = linear(c, 0, 5, 0, 14, [[0, '#c48a4c'], [1, '#8a5a2c']]);           // lid
    c.beginPath(); c.moveTo(4, 14); c.lineTo(4, 9); c.quadraticCurveTo(16, 2.5, 28, 9); c.lineTo(28, 14); c.closePath(); c.fill();
    c.strokeStyle = '#3a200d'; c.lineWidth = 1.5; c.strokeRect(4.5, 13.5, 23, 13);
    c.beginPath(); c.moveTo(4.5, 14); c.lineTo(4.5, 9); c.quadraticCurveTo(16, 2.5, 27.5, 9); c.lineTo(27.5, 14); c.stroke();
    c.fillStyle = '#4a4f59';                                                          // iron bands
    for (const x of [8, 22]) { c.fillRect(x, 6, 3, 21); }
    c.strokeStyle = '#23262c'; c.lineWidth = 1;
    for (const x of [8, 22]) c.strokeRect(x + 0.5, 6.5, 2, 20);
    c.fillStyle = '#f5c21c'; c.fillRect(14, 12, 4, 6);                                 // latch
    c.strokeStyle = '#7a5200'; c.strokeRect(14.5, 12.5, 3, 5);
    c.fillStyle = '#5a3c00'; c.fillRect(15.5, 14, 1, 2);
  }
  function paintBoots(c) {
    shadow(c, 16, 28, 12, 2.5);
    poly(c, [[10, 4], [21, 4], [21, 16], [28, 20], [28, 27], [9, 27]]);
    c.fillStyle = linear(c, 9, 4, 28, 27, [[0, '#b97a45'], [0.55, '#8a5328'], [1, '#5a3315']]); c.fill();
    c.lineWidth = 1.5; c.strokeStyle = '#33190a'; c.stroke();
    c.fillStyle = '#e8d3a8'; c.fillRect(10, 4, 11, 4);                                // cuff
    c.strokeStyle = '#8a6a3a'; c.lineWidth = 1; c.strokeRect(10.5, 4.5, 10, 3);
    c.fillStyle = '#2b1a0e'; c.fillRect(9, 24, 19, 3);                                 // sole
    c.strokeStyle = 'rgba(255,230,190,0.55)'; c.lineWidth = 1;                         // laces
    for (const y of [10, 13]) { c.beginPath(); c.moveTo(12, y); c.lineTo(19, y + 1); c.stroke(); }
    c.fillStyle = 'rgba(255,255,255,0.3)'; c.fillRect(12, 8, 2, 8);
  }
  function paintBackpack(c) {
    shadow(c, 16, 29, 10, 2.4);
    c.fillStyle = linear(c, 6, 4, 26, 28, [[0, '#6fae4e'], [1, '#356b2a']]);          // body
    c.beginPath(); c.roundRect(7, 7, 18, 21, 5); c.fill();
    c.lineWidth = 1.5; c.strokeStyle = '#1f4118'; c.stroke();
    c.fillStyle = '#8bcf66'; c.beginPath(); c.roundRect(7, 7, 18, 8, [5, 5, 2, 2]); c.fill(); c.stroke();   // flap
    c.fillStyle = '#4c8a38'; c.beginPath(); c.roundRect(10, 18, 12, 8, 2); c.fill(); c.stroke();            // pocket
    c.strokeStyle = '#6b4220'; c.lineWidth = 2;                                                              // handle loop
    c.beginPath(); c.moveTo(13, 7); c.quadraticCurveTo(16, 1, 19, 7); c.stroke();
    c.fillStyle = '#f5c21c'; c.fillRect(14.5, 13.5, 3, 3);                                                   // buckle
    c.strokeStyle = '#7a5200'; c.lineWidth = 1; c.strokeRect(14.5, 13.5, 3, 3);
  }

  // ---------- wall icon, decoy, bed (explicitly requested) ----------
  function paintWallIcon(c, kind) {
    const P = WALL_PAL[kind], rows = P.irow, bh = 16 / rows, st = P.istep;
    shadow(c, 16, 27, 12, 2.5);
    c.fillStyle = P.base; c.fillRect(3, 9, 26, 16);
    c.strokeStyle = P.mortar; c.lineWidth = 1;
    for (let r = 0; r < rows; r++) for (let x = r ? -st / 2 : 3; x < 29; x += st) {
      const bx = Math.max(3, x), ex = Math.min(29, x + st);
      c.fillStyle = ((Math.floor(x / st) + r) & 1) ? P.a : P.b; c.fillRect(bx, 9 + r * bh, ex - bx, bh); c.strokeRect(bx + 0.5, 9 + r * bh + 0.5, ex - bx - 1, bh - 1);
    }
    c.fillStyle = P.hi; c.fillRect(3, 9, 26, 2);
    c.strokeStyle = P.edge; c.lineWidth = 1.4; c.strokeRect(3.5, 9.5, 25, 15);
  }
  // Training dummy on a post: burlap torso with a bullseye, sack head, crossbar arms. Painted around the origin
  // (about 28 wide, 40 tall: head at y -23, post foot at y 17).
  function paintDecoy(c) {
    shadow(c, 0, 16, 12, 3.5);
    c.fillStyle = '#6b4220'; c.fillRect(-2, -4, 4, 20);                              // post
    c.strokeStyle = '#33190a'; c.lineWidth = 1; c.strokeRect(-1.5, -3.5, 3, 19);
    c.fillStyle = linear(c, 0, -8, 0, -3, [[0, '#a9733d'], [1, '#7a4c24']]); c.fillRect(-14, -8, 28, 4);   // crossbar
    c.strokeRect(-13.5, -7.5, 27, 3);
    c.strokeStyle = '#e5c44a'; c.lineWidth = 1.2;                                    // straw at the wrists
    for (const sx of [-1, 1]) for (const k of [-2, 0, 2]) { c.beginPath(); c.moveTo(sx * 14, -6 + k * 0.6); c.lineTo(sx * 17.5, -6 + k * 1.6); c.stroke(); }
    c.fillStyle = linear(c, -8, -12, 8, 8, [[0, '#ead49a'], [1, '#b58f4c']]);        // burlap torso
    c.beginPath(); c.roundRect(-8, -13, 16, 21, 4); c.fill();
    c.strokeStyle = '#6b5326'; c.lineWidth = 1.2; c.stroke();
    [[6.2, '#d33b32'], [4.4, '#ffffff'], [2.6, '#d33b32'], [1, '#ffffff']].forEach(([r, col]) => { c.fillStyle = col; c.beginPath(); c.arc(0, -3, r, 0, TAU); c.fill(); });
    c.strokeStyle = '#6b2420'; c.lineWidth = 0.8; c.beginPath(); c.arc(0, -3, 6.2, 0, TAU); c.stroke();
    c.fillStyle = radial(c, -2, -19, 1, 8, [[0, '#f2e2b4'], [1, '#c9a766']]);        // sack head
    c.beginPath(); c.arc(0, -18, 6.5, 0, TAU); c.fill();
    c.strokeStyle = '#6b5326'; c.lineWidth = 1.2; c.stroke();
    c.strokeStyle = '#3b2a10'; c.lineWidth = 1;                                      // stitched X eyes and mouth
    for (const ex of [-2.6, 2.6]) { c.beginPath(); c.moveTo(ex - 1.2, -20.2); c.lineTo(ex + 1.2, -17.8); c.moveTo(ex + 1.2, -20.2); c.lineTo(ex - 1.2, -17.8); c.stroke(); }
    c.beginPath(); c.moveTo(-3, -14.8); c.lineTo(3, -14.8); c.stroke();
    c.fillStyle = '#c9a766'; poly(c, [[-4, -23.5], [-1, -26], [1, -23.5]]); c.fill();   // sack tie
  }
  // Bed seen from above: wooden frame, headboard on the left, pillow and a blue blanket (the player's colour).
  // Painted around the origin (about 38 x 24).
  function paintBed(c) {
    shadow(c, 0, 11.5, 19, 4.5);
    c.fillStyle = linear(c, 0, -12, 0, 12, [[0, '#b07a42'], [1, '#6b4220']]); c.fillRect(-18, -11, 36, 22);
    c.strokeStyle = '#3a200d'; c.lineWidth = 1.5; c.strokeRect(-17.5, -10.5, 35, 21);
    c.fillStyle = '#4a2c12'; c.fillRect(-19, -12, 4, 24);                              // headboard
    c.fillStyle = '#f2efe6'; c.fillRect(-14, -8, 31, 16);                              // mattress
    c.fillStyle = '#ffffff'; c.beginPath(); c.roundRect(-13, -6, 10, 12, 3); c.fill();    // pillow
    c.strokeStyle = '#b9b4a6'; c.lineWidth = 1; c.stroke();
    c.fillStyle = linear(c, -3, -8, 17, 8, [[0, '#5b86ee'], [1, '#2a4fb8']]); c.fillRect(-2, -8, 19, 16);   // blanket
    c.strokeStyle = '#142a5c'; c.strokeRect(-1.5, -7.5, 18, 15);
    c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(-2, -8, 19, 3);                 // folded edge
  }

  // Respawn beacon seen from above: stone base plate, short post and a glowing cyan crystal. Painted around the origin.
  function paintBeacon(c) {
    shadow(c, 0, 9, 12, 4);
    c.fillStyle = linear(c, 0, -2, 0, 12, [[0, '#8d9299'], [1, '#4d5258']]);
    c.beginPath(); c.ellipse(0, 7, 11, 5.5, 0, 0, TAU); c.fill();
    c.strokeStyle = '#2b2e33'; c.lineWidth = 1.2; c.stroke();
    c.fillStyle = '#5d6168'; c.fillRect(-2.5, -3, 5, 10);
    c.strokeStyle = 'rgba(120,235,255,0.35)'; c.lineWidth = 3;
    c.beginPath(); c.arc(0, -9, 9, 0, TAU); c.stroke();                                 // glow ring
    c.fillStyle = linear(c, -5, -17, 5, -2, [[0, '#d8fbff'], [0.5, '#4fd6f0'], [1, '#168db0']]);
    poly(c, [[0, -19], [6, -9], [0, -1], [-6, -9]]); c.fill();                          // crystal
    c.strokeStyle = '#0b5a73'; c.lineWidth = 1; c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.7)'; poly(c, [[-1, -16], [-4, -9.5], [-1.5, -9.5]]); c.fill();
  }

  // ---------- item icons (32x32, painted around (16,16)) ----------
  const ICONS = {
    sapling(c) {
      c.fillStyle = '#6b4423'; c.beginPath(); c.ellipse(16, 27, 9, 3.2, 0, 0, TAU); c.fill();
      c.strokeStyle = '#5a3a1a'; c.lineWidth = 2.2;
      c.beginPath(); c.moveTo(16, 27); c.quadraticCurveTo(15, 19, 16, 11); c.stroke();
      for (const s of [-1, 1]) {
        c.save(); c.translate(16, s < 0 ? 15 : 11); c.rotate(s * 0.9);
        c.fillStyle = s < 0 ? '#3fae4a' : '#6fd36f'; c.strokeStyle = '#1f6a2a'; c.lineWidth = 1;
        c.beginPath(); c.ellipse(s * 5.5, 0, 6.5, 3.4, 0, 0, TAU); c.fill(); c.stroke();
        c.restore();
      }
    },
    stick(c) {
      c.strokeStyle = '#4a2c12'; c.lineWidth = 5;
      c.beginPath(); c.moveTo(6, 26); c.lineTo(26, 6); c.stroke();
      c.strokeStyle = '#8a5a30'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(6, 26); c.lineTo(26, 6); c.stroke();
      c.strokeStyle = '#4a2c12'; c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(15, 17); c.lineTo(10, 11); c.stroke();
      c.strokeStyle = '#8a5a30'; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(15, 17); c.lineTo(10, 11); c.stroke();
      c.strokeStyle = 'rgba(255,230,190,0.5)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(9, 23); c.lineTo(23, 9); c.stroke();
    },
    leaf(c) {
      c.beginPath();
      c.moveTo(5, 27);
      c.bezierCurveTo(3, 12, 14, 3, 28, 4);
      c.bezierCurveTo(29, 18, 20, 29, 5, 27);
      c.fillStyle = linear(c, 5, 27, 28, 4, [[0, '#1d7a2c'], [1, '#6fd36f']]); c.fill();
      c.strokeStyle = '#14551f'; c.lineWidth = 1.3; c.stroke();
      c.strokeStyle = 'rgba(230,255,230,0.8)'; c.lineWidth = 1.3;
      c.beginPath(); c.moveTo(5, 27); c.quadraticCurveTo(15, 17, 26, 6); c.stroke();
      c.lineWidth = 0.9;
      for (const [x, y, ex, ey] of [[11, 21, 9, 13], [16, 16, 14, 8], [20, 12, 24, 15], [12, 20, 18, 22]]) {
        c.beginPath(); c.moveTo(x, y); c.lineTo(ex, ey); c.stroke();
      }
    },
    wood(c) {
      c.fillStyle = linear(c, 0, 9, 0, 23, [[0, '#9a6636'], [0.5, '#7a4a22'], [1, '#4a2a10']]);
      c.strokeStyle = '#2f1a0a'; c.lineWidth = 1.3;
      c.beginPath(); c.roundRect(7, 9, 20, 14, 3); c.fill(); c.stroke();
      c.strokeStyle = 'rgba(40,20,5,0.55)'; c.lineWidth = 1;
      for (const y of [13, 16, 19]) { c.beginPath(); c.moveTo(13, y); c.lineTo(25, y); c.stroke(); }
      c.beginPath(); c.ellipse(8, 16, 4.6, 7.4, 0, 0, TAU);
      c.fillStyle = '#e2b982'; c.fill(); c.strokeStyle = '#2f1a0a'; c.lineWidth = 1.3; c.stroke();
      c.strokeStyle = '#a97a44'; c.lineWidth = 1;
      c.beginPath(); c.ellipse(8, 16, 2.6, 4.6, 0, 0, TAU); c.stroke();
      c.beginPath(); c.ellipse(8, 16, 0.8, 1.6, 0, 0, TAU); c.stroke();
    },
    berry(c) {
      c.strokeStyle = '#3a8a3a'; c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(16, 11); c.quadraticCurveTo(17, 6, 21, 4); c.stroke();
      c.fillStyle = '#3fae4a'; c.strokeStyle = '#1f6a2a'; c.lineWidth = 1;
      c.beginPath(); c.ellipse(21, 5.5, 5, 2.4, -0.5, 0, TAU); c.fill(); c.stroke();
      for (const [x, y, r] of [[11, 20, 7], [21, 20, 7], [16, 13, 6.5]]) {
        c.beginPath(); c.arc(x, y, r, 0, TAU);
        c.fillStyle = radial(c, x - 2, y - 2, 1, r, [[0, '#ff6b6b'], [0.6, '#d0161e'], [1, '#7a0a10']]);
        c.fill(); c.strokeStyle = '#5a070b'; c.lineWidth = 1; c.stroke();
        c.fillStyle = 'rgba(255,255,255,0.85)';
        c.beginPath(); c.arc(x - r * 0.35, y - r * 0.4, r * 0.22, 0, TAU); c.fill();
      }
    },
    water(c) {
      c.beginPath();
      c.moveTo(16, 3);
      c.bezierCurveTo(16, 3, 6, 15, 6, 21);
      c.arc(16, 21, 10, Math.PI, 0, true);
      c.bezierCurveTo(26, 15, 16, 3, 16, 3);
      c.fillStyle = linear(c, 8, 8, 24, 30, [[0, '#7fd0ff'], [0.55, '#2a7be0'], [1, '#143f9a']]);
      c.fill(); c.strokeStyle = '#102f78'; c.lineWidth = 1.4; c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.7)';
      c.beginPath(); c.ellipse(12, 20, 2, 4.2, 0.35, 0, TAU); c.fill();
    },
    teleportPad(c) { at(c, 16, 15, 0.84, cc => paintPad(cc, 1)); },
    campfire(c) { at(c, 16, 17, 0.88, cc => paintCampfire(cc, true, 1, true)); },
    stone(c) { at(c, 16, 15, 1, cc => paintRock(cc, 11.5, 2)); },
    salt(c) {
      const crystals = [[10, 22, 8, 1], [21, 22, 7, 1], [15.5, 15, 8, 1]];
      shadow(c, 16, 27, 12, 3);
      for (const [x, y, s] of crystals) {
        c.fillStyle = '#f4f8ff'; c.strokeStyle = '#7d8aa3'; c.lineWidth = 1.1;
        poly(c, [[x - s * 0.5, y - s * 0.5], [x + s * 0.5, y - s * 0.5], [x + s * 0.5, y + s * 0.5], [x - s * 0.5, y + s * 0.5]]);
        c.fill(); c.stroke();
        c.fillStyle = '#c9d4e8';
        poly(c, [[x + s * 0.5, y - s * 0.5], [x + s * 0.5 + 3, y - s * 0.5 - 3], [x + s * 0.5 + 3, y + s * 0.5 - 3], [x + s * 0.5, y + s * 0.5]]);
        c.fill(); c.stroke();
        c.fillStyle = '#ffffff';
        poly(c, [[x - s * 0.5, y - s * 0.5], [x - s * 0.5 + 3, y - s * 0.5 - 3], [x + s * 0.5 + 3, y - s * 0.5 - 3], [x + s * 0.5, y - s * 0.5]]);
        c.fill(); c.stroke();
      }
    },
    coal(c) {
      shadow(c, 16, 27, 12, 3);
      for (const [x, y, r, seed] of [[11, 20, 8, 3], [21, 19, 7.5, 5], [16, 12, 7.5, 8]]) {
        const R = rng(seed * 101), pts = [];
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * TAU + (R() - 0.5) * 0.5, d = r * (0.85 + R() * 0.25);
          pts.push([x + Math.cos(a) * d, y + Math.sin(a) * d]);
        }
        poly(c, pts);
        c.fillStyle = linear(c, x - r, y - r, x + r, y + r, [[0, '#4a4d55'], [0.5, '#1c1d21'], [1, '#0a0a0c']]);
        c.fill(); c.strokeStyle = '#000'; c.lineWidth = 1; c.stroke();
        c.fillStyle = 'rgba(190,200,230,0.35)';
        c.beginPath(); c.ellipse(x - r * 0.3, y - r * 0.35, r * 0.28, r * 0.14, -0.6, 0, TAU); c.fill();
      }
    },
    gold(c) {
      shadow(c, 16, 27, 11, 3);
      poly(c, [[5, 22], [8, 12], [15, 6], [23, 8], [28, 16], [25, 24], [14, 26]]);
      c.fillStyle = linear(c, 6, 6, 26, 26, [[0, '#fff3a0'], [0.4, '#f5c21c'], [1, '#b07a00']]);
      c.fill(); c.strokeStyle = '#7a5200'; c.lineWidth = 1.4; c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(9, 14); c.lineTo(15, 9); c.lineTo(20, 10); c.stroke();
      c.strokeStyle = 'rgba(120,80,0,0.45)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(14, 26); c.lineTo(15, 17); c.lineTo(25, 17); c.stroke();
      c.fillStyle = '#fff';                                  // sparkle
      poly(c, [[24, 2], [25.2, 5], [28, 6], [25.2, 7], [24, 10], [22.8, 7], [20, 6], [22.8, 5]]); c.fill();
    },
    turret(c) {
      at(c, 16, 15, 0.84, cc => { paintTurretBase(cc); paintTurretTop(cc, -Math.PI / 4); });
    },
    goldTurret(c) {
      at(c, 16, 15, 0.84, cc => { paintTurretBase(cc, true); paintTurretTop(cc, -Math.PI / 4, true); });
    },
    hammer(c) { paintHammer(c); },
    chest(c) { paintChest(c); },
    boots(c) { paintBoots(c); },
    backpack(c) { paintBackpack(c); },
    spikeTrap(c) { at(c, 16, 16, 0.66, cc => paintSpikes(cc, 0)); },
    landmine(c) { at(c, 16, 16, 1.2, cc => paintMine(cc)); },
    gate(c) {
      shadow(c, 16, 28, 12, 2.5);
      c.fillStyle = linear(c, 0, 12, 0, 26, [[0, '#b07a42'], [1, '#6b4220']]); c.fillRect(6, 12, 20, 14);      // planks, lower than the posts
      c.strokeStyle = 'rgba(40,20,5,0.6)'; c.lineWidth = 1;
      for (const x of [11.5, 16.5, 21.5]) { c.beginPath(); c.moveTo(x, 12); c.lineTo(x, 26); c.stroke(); }
      c.fillStyle = '#4a4f59'; c.fillRect(7, 15, 18, 2); c.fillRect(7, 22, 18, 2);                              // bands
      c.fillStyle = '#4a4f59'; c.fillRect(2, 5, 5, 22); c.fillRect(25, 5, 5, 22);                               // tall iron posts
      poly(c, [[2, 5], [4.5, 1.5], [7, 5]]); c.fill(); poly(c, [[25, 5], [27.5, 1.5], [30, 5]]); c.fill();       // pointed caps
      c.strokeStyle = '#23262c'; c.lineWidth = 1; c.strokeRect(2.5, 5.5, 4, 21); c.strokeRect(25.5, 5.5, 4, 21);
      c.fillStyle = '#3b69c9'; poly(c, [[16, 14], [20, 19], [16, 24], [12, 19]]); c.fill();                     // team plate
      c.strokeStyle = '#142a5c'; c.lineWidth = 1; c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillRect(15, 16, 2, 2);
    },
    // ----- tools (basic = grey metal, gold = gold; handles are wood) -----
    pickaxe(c) { paintPickaxe(c, false); },
    goldPickaxe(c) { paintPickaxe(c, true); },
    axe(c) { paintAxe(c, false); },
    goldAxe(c) { paintAxe(c, true); },
    hoe(c) { paintHoe(c, false); },
    goldHoe(c) { paintHoe(c, true); },
    bucket(c) { paintBucket(c, false); },
    goldBucket(c) { paintBucket(c, true); },
    fishingRod(c) { paintRod(c, false); },
    goldFishingRod(c) { paintRod(c, true); },
    wall(c) { paintWallIcon(c, 'stone'); },
    woodWall(c) { paintWallIcon(c, 'wood'); },
    goldWall(c) { paintWallIcon(c, 'gold'); },
    decoy(c) { at(c, 16, 18, 0.62, cc => paintDecoy(cc)); },
    bed(c) { at(c, 16, 17, 0.8, cc => paintBed(cc)); },
    beacon(c) { at(c, 16, 18, 0.85, cc => paintBeacon(cc)); },
    meat(c) {
      shadow(c, 16, 27, 11, 2.5);
      c.fillStyle = '#efe4d2'; c.strokeStyle = '#8a7a64'; c.lineWidth = 1.2;       // bone
      c.beginPath(); c.moveTo(22, 20); c.lineTo(28, 25); c.stroke();
      c.beginPath(); c.arc(28.5, 23.5, 2.2, 0, TAU); c.arc(26.5, 26.5, 2.2, 0, TAU); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(7, 17); c.bezierCurveTo(6, 8, 18, 6, 23, 11);
      c.bezierCurveTo(28, 16, 24, 25, 15, 24); c.bezierCurveTo(10, 24, 8, 21, 7, 17); c.closePath();
      c.fillStyle = linear(c, 8, 8, 22, 24, [[0, '#f08a8a'], [0.55, '#c8383f'], [1, '#8e1f27']]);
      c.fill(); c.strokeStyle = '#5e1219'; c.lineWidth = 1.4; c.stroke();
      c.strokeStyle = 'rgba(255,225,215,0.7)'; c.lineWidth = 1.3;                  // marbling
      c.beginPath(); c.moveTo(11, 15); c.quadraticCurveTo(15, 11, 19, 14); c.stroke();
      c.beginPath(); c.moveTo(12, 20); c.quadraticCurveTo(16, 17, 21, 19); c.stroke();
    },
    fish(c) {
      shadow(c, 16, 27, 11, 2.5);
      c.fillStyle = linear(c, 24, 8, 30, 24, [[0, '#4f9fd8'], [1, '#2a6aa8']]);
      c.beginPath(); c.moveTo(22, 16); c.lineTo(30, 8); c.lineTo(29, 16); c.lineTo(30, 24); c.closePath();
      c.fill(); c.strokeStyle = '#17426e'; c.lineWidth = 1.2; c.stroke();
      c.beginPath(); c.ellipse(14, 16, 10, 6.5, 0, 0, TAU);
      c.fillStyle = linear(c, 14, 9, 14, 23, [[0, '#cfe6f7'], [0.45, '#7fb6e0'], [1, '#e9f2f8']]);
      c.fill(); c.strokeStyle = '#17426e'; c.lineWidth = 1.3; c.stroke();
      c.strokeStyle = 'rgba(23,66,110,0.45)'; c.lineWidth = 1;
      for (const x of [12, 16, 20]) { c.beginPath(); c.arc(x, 16, 3.2, -1, 1); c.stroke(); }
      c.fillStyle = '#10243a'; c.beginPath(); c.arc(8, 14.5, 1.5, 0, TAU); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(7.6, 14.1, 0.5, 0, TAU); c.fill();
    },
    // Food and survival (explicitly requested): cooked meat / fish, jerky, bandage, torch.
    cookedMeat(c) {
      shadow(c, 16, 27, 11, 2.5);
      c.fillStyle = '#efe4d2'; c.strokeStyle = '#8a7a64'; c.lineWidth = 1.2;       // bone
      c.beginPath(); c.moveTo(22, 20); c.lineTo(28, 25); c.stroke();
      c.beginPath(); c.arc(28.5, 23.5, 2.2, 0, TAU); c.arc(26.5, 26.5, 2.2, 0, TAU); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(7, 17); c.bezierCurveTo(6, 8, 18, 6, 23, 11);
      c.bezierCurveTo(28, 16, 24, 25, 15, 24); c.bezierCurveTo(10, 24, 8, 21, 7, 17); c.closePath();
      c.fillStyle = linear(c, 8, 8, 22, 24, [[0, '#d9944f'], [0.55, '#9a5424'], [1, '#5e2f12']]);
      c.fill(); c.strokeStyle = '#3a1a08'; c.lineWidth = 1.4; c.stroke();
      c.strokeStyle = 'rgba(40,16,4,0.65)'; c.lineWidth = 1.6;                      // grill marks
      for (const o of [0, 5, 10]) { c.beginPath(); c.moveTo(10 + o, 21 - o * 0.2); c.lineTo(15 + o, 11 + o * 0.2); c.stroke(); }
      c.fillStyle = 'rgba(255,230,180,0.55)'; c.beginPath(); c.ellipse(13, 12, 3, 1.4, -0.5, 0, TAU); c.fill();   // shine
    },
    cookedFish(c) {
      shadow(c, 16, 27, 11, 2.5);
      c.fillStyle = linear(c, 24, 8, 30, 24, [[0, '#c98a45'], [1, '#8a5424']]);
      c.beginPath(); c.moveTo(22, 16); c.lineTo(30, 8); c.lineTo(29, 16); c.lineTo(30, 24); c.closePath();
      c.fill(); c.strokeStyle = '#4a2a0e'; c.lineWidth = 1.2; c.stroke();
      c.beginPath(); c.ellipse(14, 16, 10, 6.5, 0, 0, TAU);
      c.fillStyle = linear(c, 14, 9, 14, 23, [[0, '#e8b872'], [0.5, '#c98a45'], [1, '#a86a30']]);
      c.fill(); c.strokeStyle = '#4a2a0e'; c.lineWidth = 1.3; c.stroke();
      c.strokeStyle = 'rgba(60,30,8,0.55)'; c.lineWidth = 1.4;                      // grill marks
      for (const x of [10, 14, 18]) { c.beginPath(); c.moveTo(x, 11); c.lineTo(x + 2, 21); c.stroke(); }
      c.fillStyle = '#2a1608'; c.beginPath(); c.arc(8, 14.5, 1.4, 0, TAU); c.fill();
    },
    jerky(c) {
      shadow(c, 16, 27, 11, 2.5);
      const strip = (x, y, a, fill) => {
        c.save(); c.translate(x, y); c.rotate(a);
        c.fillStyle = fill; c.strokeStyle = '#2e140a'; c.lineWidth = 1.3;
        c.beginPath(); c.roundRect(-11, -4, 22, 8, 3); c.fill(); c.stroke();
        c.strokeStyle = 'rgba(255,200,160,0.35)'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(-8, -1.5); c.lineTo(7, -1.5); c.stroke();
        c.fillStyle = 'rgba(255,255,255,0.75)';                                        // salt crystals
        for (const [dx, dy] of [[-6, 1.4], [-1, 0.4], [4, 1.6], [8, -0.8]]) c.fillRect(dx, dy, 1.3, 1.3);
        c.restore();
      };
      strip(15, 21, -0.18, linear(c, 0, 17, 0, 25, [[0, '#9a4a2a'], [1, '#5a2412']]));
      strip(17, 14, 0.14, linear(c, 0, 10, 0, 18, [[0, '#a85a34'], [1, '#6a2e16']]));
      strip(14, 8, -0.1, linear(c, 0, 4, 0, 12, [[0, '#8e4226'], [1, '#52200f']]));
    },
    bandage(c) {
      shadow(c, 16, 27, 11, 2.5);
      c.save(); c.translate(16, 16); c.rotate(-0.55);
      c.fillStyle = '#f4efe2'; c.strokeStyle = '#9d9684'; c.lineWidth = 1.3;
      c.beginPath(); c.roundRect(-13, -6, 26, 12, 3); c.fill(); c.stroke();
      c.fillStyle = '#e2dccb'; c.fillRect(-13, -6, 5, 12); c.fillRect(8, -6, 5, 12);   // wrapped ends
      c.strokeStyle = 'rgba(157,150,132,0.9)'; c.beginPath(); c.moveTo(-8, -6); c.lineTo(-8, 6); c.moveTo(8, -6); c.lineTo(8, 6); c.stroke();
      c.fillStyle = '#d8353b'; c.fillRect(-1.5, -4.5, 3, 9); c.fillRect(-4.5, -1.5, 9, 3);   // red cross
      c.restore();
    },
    torch(c) {
      shadow(c, 16, 28, 7, 2);
      c.strokeStyle = '#3a2210'; c.lineWidth = 6; c.lineCap = 'round';
      c.beginPath(); c.moveTo(10, 28); c.lineTo(19, 13); c.stroke();
      c.strokeStyle = '#9a6a38'; c.lineWidth = 3.6;
      c.beginPath(); c.moveTo(10, 28); c.lineTo(19, 13); c.stroke();
      c.lineCap = 'butt';
      c.fillStyle = '#2a2a2e'; c.strokeStyle = '#111'; c.lineWidth = 1;               // coal-wrapped head
      c.beginPath(); c.ellipse(20, 12, 5, 4, -0.5, 0, TAU); c.fill(); c.stroke();
      c.fillStyle = 'rgba(255,170,60,0.35)'; c.beginPath(); c.arc(21, 7, 9, 0, TAU); c.fill();   // glow
      c.fillStyle = '#ff7a14'; c.beginPath(); c.moveTo(15, 10); c.quadraticCurveTo(15, 3, 21, 0.5);
      c.quadraticCurveTo(21, 5, 26, 7); c.quadraticCurveTo(27, 12, 21, 13); c.quadraticCurveTo(15, 13, 15, 10); c.fill();
      c.fillStyle = '#ffd54a'; c.beginPath(); c.moveTo(18, 11); c.quadraticCurveTo(18, 7, 21, 4.5);
      c.quadraticCurveTo(23, 8, 24, 10); c.quadraticCurveTo(22, 13, 18, 11); c.fill();
    },
  };

  // ---------- buildable wall ----------
  // Stone slab with a lighter top edge, staggered bricks and (tier 1/2) growing cracks. Painted flat,
  // 4 px bigger than the wall on every side for the shadow; the anchor is the wall's centre.
  // Palettes: stone (the original wall), wood (planks) and gold. rows/bw = brick rows and width in the world
  // sprite, irow/istep the same for the 32 px item icon.
  const WALL_PAL = {
    stone: { base: '#6b6e78', a: '#8b8f9b', b: '#9a9ea9', mortar: '#3f424c', edge: '#2b2d35', hi: 'rgba(255,255,255,0.28)', rows: 2, bw: 25, irow: 2, istep: 10 },
    wood: { base: '#5a3a1a', a: '#a8733c', b: '#bb8a50', mortar: '#4a2c12', edge: '#33190a', hi: 'rgba(255,230,190,0.30)', rows: 1, bw: 20, irow: 1, istep: 6 },
    gold: { base: '#8a6a10', a: '#e0aa1a', b: '#f7d54e', mortar: '#8a6205', edge: '#4a3504', hi: 'rgba(255,255,230,0.55)', rows: 2, bw: 25, irow: 2, istep: 10 },
  };
  function paintWall(c, len, th, tier, kind) {
    const x0 = 2, y0 = 2, P = WALL_PAL[kind] || WALL_PAL.stone;
    c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(x0 + 2, y0 + 3, len, th);
    c.fillStyle = P.base; c.fillRect(x0, y0, len, th);
    const rows = P.rows, bh = th / rows, bw = P.bw;
    c.strokeStyle = P.mortar; c.lineWidth = 1;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 ? bw / 2 : 0;
      for (let x = -off; x < len; x += bw) {
        const bx = Math.max(0, x), ex = Math.min(len, x + bw);
        c.fillStyle = ((Math.floor(x / bw) + r) & 1) ? P.a : P.b;
        c.fillRect(x0 + bx, y0 + r * bh, ex - bx, bh);
        c.strokeRect(x0 + bx + 0.5, y0 + r * bh + 0.5, ex - bx - 1, bh - 1);
      }
    }
    c.fillStyle = P.hi; c.fillRect(x0, y0, len, 3);
    c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(x0, y0 + th - 3, len, 3);
    c.strokeStyle = P.edge; c.lineWidth = 1.5; c.strokeRect(x0 + 0.5, y0 + 0.5, len - 1, th - 1);
    if (kind === 'gold') {                                // a few fixed glints so gold reads as metal
      c.fillStyle = 'rgba(255,255,255,0.8)';
      for (const gx of [30, 85, 140, 185]) { c.fillRect(x0 + gx, y0 + 6, 3, 1.5); c.fillRect(x0 + gx + 12, y0 + th - 11, 2, 1.5); }
    }
    if (tier > 0) {                                       // cracks: fixed pseudo-random zigzags
      const R = rng(7), n = tier === 1 ? 4 : 9;
      c.strokeStyle = 'rgba(20,20,26,0.85)'; c.lineWidth = 1.3;
      for (let i = 0; i < n; i++) {
        let x = x0 + 10 + R() * (len - 20), y = y0 + 2 + R() * (th - 4);
        c.beginPath(); c.moveTo(x, y);
        for (let k = 0; k < 4; k++) { x += (R() - 0.5) * 14; y += (R() - 0.3) * 8; c.lineTo(x, Math.max(y0 + 1, Math.min(y0 + th - 1, y))); }
        c.stroke();
      }
    }
  }
  sprites.wall = function (vert, tier, kind) {
    const len = S.WALL.len, th = S.WALL.thick, w = len + 4, h = th + 4;
    return cached('wall' + (kind || '') + (vert ? 1 : 0) + tier, () => vert
      ? make(h, w, h / 2, w / 2, c => { c.translate(h / 2, w / 2); c.rotate(Math.PI / 2); c.translate(-w / 2, -h / 2); paintWall(c, len, th, tier, kind); })
      : make(w, h, w / 2, h / 2, c => paintWall(c, len, th, tier, kind)));
  };

  // ---------- spike trap, landmine, gate (explicitly requested) ----------
  // Spike trap: a wooden disc of radius 22 (about the trigger radius S.SPIKE.radius) studded with iron
  // pyramids seen from above. wear 1 rusts it, wear 2 also drops some spikes. Painted around the origin.
  function paintSpike(c, x, y, s, rust) {
    const col = rust ? ['#d29a68', '#9a5632', '#4a2412', '#b8723f'] : ['#f6f8fc', '#b4bccb', '#5b6475', '#d9dfea'];
    const P = [[x - s, y - s], [x + s, y - s], [x + s, y + s], [x - s, y + s]];
    for (let i = 0; i < 4; i++) { c.fillStyle = col[i]; poly(c, [P[i], P[(i + 1) % 4], [x, y]]); c.fill(); }
    c.strokeStyle = rust ? '#2a1208' : '#262d3b'; c.lineWidth = 0.8; c.strokeRect(x - s, y - s, s * 2, s * 2);
    c.fillStyle = 'rgba(255,255,255,0.9)'; c.fillRect(x - 0.7, y - 0.7, 1.4, 1.4);
  }
  function paintSpikes(c, wear) {
    c.fillStyle = 'rgba(0,0,0,0.26)'; c.beginPath(); c.ellipse(1.5, 3, 22, 20, 0, 0, TAU); c.fill();
    c.beginPath(); c.arc(0, 0, 22, 0, TAU);
    c.fillStyle = radial(c, -7, -7, 2, 26, [[0, '#b27a44'], [1, '#5a3618']]); c.fill();
    c.strokeStyle = '#2f1a0a'; c.lineWidth = 1.6; c.stroke();
    c.strokeStyle = 'rgba(40,20,5,0.45)'; c.lineWidth = 1;
    for (const y of [-12, -4, 4, 12]) { const hx = Math.sqrt(22 * 22 - y * y) - 2; c.beginPath(); c.moveTo(-hx, y); c.lineTo(hx, y); c.stroke(); }
    const pts = [[0, 0]];
    for (let i = 0; i < 6; i++) pts.push([Math.cos(i / 6 * TAU + 0.3) * 9, Math.sin(i / 6 * TAU + 0.3) * 9]);
    for (let i = 0; i < 10; i++) pts.push([Math.cos(i / 10 * TAU) * 16.5, Math.sin(i / 10 * TAU) * 16.5]);
    pts.forEach(([x, y], i) => {
      if (wear >= 2 && i % 4 === 1) { c.fillStyle = 'rgba(20,10,4,0.75)'; c.beginPath(); c.arc(x, y, 2.2, 0, TAU); c.fill(); return; }
      paintSpike(c, x, y, i === 0 ? 4.6 : 3.8, wear > 0);
    });
  }
  sprites.spikes = function (wear) {
    return cached('spikes' + wear, () => make(52, 52, 26, 26, c => at(c, 26, 26, 1, cc => paintSpikes(cc, wear))));
  };

  // Landmine: a squat steel disc with rivets and a red pressure dome. Painted around the origin (radius 12).
  function paintMine(c) {
    c.fillStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.ellipse(1, 2, 12.5, 11.5, 0, 0, TAU); c.fill();
    c.beginPath(); c.arc(0, 0, 12, 0, TAU);
    c.fillStyle = radial(c, -4, -4, 1, 14, [[0, '#7b8472'], [0.6, '#4a5244'], [1, '#2b3126']]); c.fill();
    c.strokeStyle = '#161a12'; c.lineWidth = 1.5; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = 1; c.beginPath(); c.arc(0, 0, 9.2, 0, TAU); c.stroke();
    c.fillStyle = '#c9ccb8';
    for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + TAU / 8; c.beginPath(); c.arc(Math.cos(a) * 9.4, Math.sin(a) * 9.4, 1, 0, TAU); c.fill(); }
    c.beginPath(); c.arc(0, 0, 5, 0, TAU);
    c.fillStyle = radial(c, -1.5, -1.5, 0.5, 5.5, [[0, '#ff8a7a'], [0.5, '#d41e1e'], [1, '#7a0a0a']]); c.fill();
    c.strokeStyle = '#3a0505'; c.lineWidth = 1; c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.8)'; c.beginPath(); c.arc(-1.6, -1.8, 1, 0, TAU); c.fill();
  }
  sprites.mine = function () { return cached('mine', () => make(40, 40, 20, 20, c => at(c, 20, 20, 1, paintMine))); };

  // Gate: a wooden gate between iron posts with a blue plate (the player's colour). Same slab size, anchor and
  // crack tiers as the wall; the tutorial and the preview use the same canvases.
  function paintGate(c, len, th, tier) {
    const x0 = 2, y0 = 2, post = 14;
    c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(x0 + 2, y0 + 3, len, th);
    c.fillStyle = linear(c, 0, y0, 0, y0 + th, [[0, '#b07a42'], [1, '#6b4220']]); c.fillRect(x0, y0, len, th);
    c.strokeStyle = 'rgba(40,20,5,0.6)'; c.lineWidth = 1;
    for (let x = post + 14; x < len - post; x += 14) { c.beginPath(); c.moveTo(x0 + x + 0.5, y0); c.lineTo(x0 + x + 0.5, y0 + th); c.stroke(); }
    c.fillStyle = '#4a4f59'; c.fillRect(x0 + post, y0 + 6, len - post * 2, 3); c.fillRect(x0 + post, y0 + th - 9, len - post * 2, 3);   // iron bands
    c.fillStyle = '#4a4f59'; c.fillRect(x0, y0, post, th); c.fillRect(x0 + len - post, y0, post, th);                                      // posts
    c.fillStyle = '#6b7384'; c.fillRect(x0, y0, post, 4); c.fillRect(x0 + len - post, y0, post, 4);
    c.strokeStyle = '#23262c'; c.strokeRect(x0 + 0.5, y0 + 0.5, post - 1, th - 1); c.strokeRect(x0 + len - post + 0.5, y0 + 0.5, post - 1, th - 1);
    const cx = x0 + len / 2, cy = y0 + th / 2;
    c.fillStyle = '#3b69c9'; poly(c, [[cx, cy - 11], [cx + 14, cy], [cx, cy + 11], [cx - 14, cy]]); c.fill();               // team plate
    c.strokeStyle = '#142a5c'; c.lineWidth = 1.5; c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.75)'; c.fillRect(cx - 1.5, cy - 4, 3, 3);
    c.strokeStyle = '#2b1608'; c.lineWidth = 1.5; c.strokeRect(x0 + 0.5, y0 + 0.5, len - 1, th - 1);
    if (tier > 0) {
      const R = rng(11), n = tier === 1 ? 4 : 9;
      c.strokeStyle = 'rgba(20,12,6,0.85)'; c.lineWidth = 1.3;
      for (let i = 0; i < n; i++) {
        let x = x0 + post + 6 + R() * (len - post * 2 - 12), y = y0 + 2 + R() * (th - 4);
        c.beginPath(); c.moveTo(x, y);
        for (let k = 0; k < 4; k++) { x += (R() - 0.5) * 14; y += (R() - 0.3) * 8; c.lineTo(x, Math.max(y0 + 1, Math.min(y0 + th - 1, y))); }
        c.stroke();
      }
    }
  }
  sprites.gate = function (vert, tier) {
    const len = S.WALL.len, th = S.WALL.thick, w = len + 4, h = th + 4;
    return cached('gate' + (vert ? 1 : 0) + tier, () => vert
      ? make(h, w, h / 2, w / 2, c => { c.translate(h / 2, w / 2); c.rotate(Math.PI / 2); c.translate(-w / 2, -h / 2); paintGate(c, len, th, tier); })
      : make(w, h, w / 2, h / 2, c => paintGate(c, len, th, tier)));
  };

  // ---------- wandering animals ----------
  // Painted facing right on a 40x30 canvas, body centre at (20, 17); the left-facing version is a mirror.
  // Two walking frames (legs swap). The entity's (x, y) is the body centre.
  function limbs(c, list, f, col, w) {          // legs as short vertical strokes; f swaps which pair is forward
    c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round';
    for (const [x, y0, len] of list) {
      const sh = ((x * 7) & 1) === f ? 1.6 : -1.6;
      c.beginPath(); c.moveTo(x, y0); c.lineTo(x + sh, y0 + len); c.stroke();
    }
  }
  const CRITTERS = {
    cow(c, f) {
      shadow(c, 20, 25, 13, 3.2);
      limbs(c, [[12, 20, 6], [16, 21, 6], [25, 21, 6], [29, 20, 6]], f, '#3a2a24', 2.4);
      c.fillStyle = '#d9a0a8'; c.beginPath(); c.ellipse(24, 23, 3, 1.8, 0, 0, TAU); c.fill();            // udder
      c.strokeStyle = '#3a2a24'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(7, 14); c.quadraticCurveTo(4, 17, 5, 22); c.stroke();   // tail
      c.fillStyle = '#3a2a24'; c.beginPath(); c.arc(5, 22.5, 1.4, 0, TAU); c.fill();
      c.beginPath(); c.ellipse(20, 16, 13, 8, 0, 0, TAU);
      c.fillStyle = linear(c, 0, 8, 0, 24, [[0, '#ffffff'], [1, '#d7dbe2']]); c.fill();
      c.strokeStyle = '#4a4650'; c.lineWidth = 1.2; c.stroke();
      c.fillStyle = '#2b2730';
      for (const [x, y, rx, ry, a] of [[15, 13, 4, 3, 0.3], [23, 19, 4.5, 2.6, -0.2], [27, 12, 3, 2.2, 0.5]]) { c.beginPath(); c.ellipse(x, y, rx, ry, a, 0, TAU); c.fill(); }
      c.fillStyle = '#e8e8ee';                                                                       // horns
      poly(c, [[31, 9], [30, 5], [33, 8]]); c.fill(); c.stroke();
      c.beginPath(); c.ellipse(33, 15, 5.5, 5, 0, 0, TAU);                                             // head
      c.fillStyle = '#ffffff'; c.fill(); c.strokeStyle = '#4a4650'; c.stroke();
      c.fillStyle = '#2b2730'; c.beginPath(); c.ellipse(32, 12.5, 2.4, 1.8, 0.2, 0, TAU); c.fill();
      c.fillStyle = '#f0b8c0'; c.beginPath(); c.ellipse(36.6, 17, 3, 2.6, 0, 0, TAU); c.fill(); c.strokeStyle = '#4a4650'; c.stroke();
      c.fillStyle = '#1a1a1e'; c.beginPath(); c.arc(34.6, 13.4, 0.9, 0, TAU); c.fill();                // eye
      c.beginPath(); c.arc(37.4, 16.6, 0.5, 0, TAU); c.fill();
    },
    pig(c, f) {
      shadow(c, 20, 24, 11, 3);
      limbs(c, [[14, 20, 5], [18, 21, 5], [24, 21, 5], [28, 20, 5]], f, '#c46f7c', 2.6);
      c.strokeStyle = '#c46f7c'; c.lineWidth = 1.4;                                                    // curly tail
      c.beginPath(); c.moveTo(8, 15); c.quadraticCurveTo(4, 12, 6, 10); c.quadraticCurveTo(8, 9, 7, 12); c.stroke();
      c.beginPath(); c.ellipse(20, 16, 12, 7.5, 0, 0, TAU);
      c.fillStyle = linear(c, 0, 9, 0, 24, [[0, '#ffc2cc'], [1, '#ec96a6']]); c.fill();
      c.strokeStyle = '#a24c5c'; c.lineWidth = 1.2; c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.35)'; c.beginPath(); c.ellipse(18, 12, 6, 2, -0.1, 0, TAU); c.fill();
      c.beginPath(); c.ellipse(31, 15, 5.5, 5, 0, 0, TAU);
      c.fillStyle = '#ffb3c0'; c.fill(); c.strokeStyle = '#a24c5c'; c.stroke();
      c.fillStyle = '#ec96a6';                                                                         // ear
      poly(c, [[29, 11], [28, 7], [32, 10]]); c.fill(); c.stroke();
      c.fillStyle = '#f48aa0'; c.beginPath(); c.ellipse(35.4, 16.5, 2.8, 3, 0, 0, TAU); c.fill(); c.stroke();   // snout
      c.fillStyle = '#8a3446'; c.beginPath(); c.arc(35.4, 15.4, 0.7, 0, TAU); c.arc(35.4, 17.7, 0.7, 0, TAU); c.fill();
      c.fillStyle = '#1a1a1e'; c.beginPath(); c.arc(32, 13.2, 0.9, 0, TAU); c.fill();
    },
    chicken(c, f) {
      shadow(c, 20, 24, 7, 2.2);
      limbs(c, [[18, 21, 4], [22, 21, 4]], f, '#e8a020', 1.5);
      c.fillStyle = '#e8e8ee'; c.strokeStyle = '#8a8a94'; c.lineWidth = 1.1;                           // tail feathers
      poly(c, [[12, 17], [8, 10], [12, 12], [10, 8], [15, 13]]); c.fill(); c.stroke();
      c.beginPath(); c.ellipse(20, 17, 7.5, 5.5, 0, 0, TAU);
      c.fillStyle = linear(c, 0, 12, 0, 22, [[0, '#ffffff'], [1, '#d9dce4']]); c.fill(); c.stroke();
      c.strokeStyle = '#b4b8c4'; c.lineWidth = 1;
      c.beginPath(); c.arc(19, 17, 3.2, -0.2, Math.PI * 0.8); c.stroke();                              // wing
      c.beginPath(); c.arc(25, 12, 3.4, 0, TAU);
      c.fillStyle = '#fff'; c.fill(); c.strokeStyle = '#8a8a94'; c.lineWidth = 1.1; c.stroke();
      c.fillStyle = '#d8262c'; c.strokeStyle = '#7a1014';                                              // comb + wattle
      c.beginPath(); c.arc(24, 8.6, 1.3, 0, TAU); c.arc(26, 8.4, 1.3, 0, TAU); c.fill(); c.stroke();
      c.beginPath(); c.ellipse(27.6, 15, 1, 1.8, 0, 0, TAU); c.fill();
      c.fillStyle = '#f2a31a'; poly(c, [[28, 11], [32, 12.4], [28, 13.8]]); c.fill(); c.strokeStyle = '#9a6208'; c.stroke();
      c.fillStyle = '#1a1a1e'; c.beginPath(); c.arc(26.2, 11.2, 0.8, 0, TAU); c.fill();
    },
  };
  S.CRITTER_PAINT = CRITTERS;       // another animal = one more painter here (plus its S.SPECIES row)

  sprites.critter = function (kind, dir, frame) {
    return cached('crit' + kind + dir + frame, () => make(40, 30, 20, 17, c => {
      if (dir < 0) { c.translate(40, 0); c.scale(-1, 1); }
      (CRITTERS[kind] || CRITTERS.cow)(c, frame);
    }));
  };

  sprites.icon = function (key) {
    if (key === 'farm' || key === 'well' || key === 'stoneMine') return sprites[key]();
    return cached('icon' + key, () => {
      const paint = ICONS[key];
      return make(32, 32, 0, 0, c => { if (paint) paint(c); });
    });
  };
  function buildExportCatalog() {
    // Build every tree variant.
    for (let i = 0; i < 3; i++) sprites.tree(i, 0);

    // Build fixed map sprites.
    sprites.lake();
    sprites.bush();
    sprites.decoy();
    sprites.beacon();
    sprites.bed();
    sprites.chest();
    sprites.farm();
    sprites.stoneMine();
    sprites.well();
    sprites.playerBullet();
    sprites.mine();

    // Build both campfire states and every animation frame.
    for (const lit of [false, true]) {
      const frames = lit ? 3 : 1;
      for (let frame = 0; frame < frames; frame++) {
        sprites.campfire(lit, frame);
      }
    }

    // Build every pad animation frame.
    for (let frame = 0; frame < 4; frame++) {
      sprites.pad(frame);
    }

    // Build turret bases.
    sprites.turretBase(1);
    sprites.turretBase(2);

    // Build both teams' bullets.
    sprites.bullet('red');
    sprites.bullet('blue');

    // Build every tank hull variant.
    const arches = [
      undefined,
      'rusher',
      'sniper',
      'tank',
      'scavenger',
      'balanced',
    ];

    for (const team of ['red', 'blue']) {
      for (const isPlayer of [false, true]) {
        for (const arch of arches) {
          sprites.tank(team, isPlayer, arch);
        }
      }

      for (const vip of ['phoenix', 'spaceship', 'bat']) {
        sprites.tank(team, false, undefined, vip);
      }
    }

    // Export the normally live-drawn turret tops.
    cached('turretTop', () => make(48, 32, 16, 16, c => {
      sprites.drawTurretTop(c, 16, 16, 0, false);
    }));

    cached('turretTopGold', () => make(48, 32, 16, 16, c => {
      sprites.drawTurretTop(c, 16, 16, 0, true);
    }));

    // Export the normally live-drawn tank tops.
    for (const arch of arches) {
      const name = 'tankTop' + (arch || 'default');

      cached(name, () => make(48, 32, 16, 16, c => {
        sprites.drawTankTop(c, 16, 16, 0, arch);
      }));
    }

    for (const vip of ['phoenix', 'spaceship', 'bat']) {
      cached('tankTop' + vip, () => make(48, 32, 16, 16, c => {
        sprites.drawTankTop(c, 16, 16, 0, undefined, vip);
      }));
    }

    // Build every wall style, orientation, and damage tier.
    for (const kind of ['stone', 'wood', 'gold']) {
      for (const vert of [false, true]) {
        for (let tier = 0; tier <= 2; tier++) {
          sprites.wall(vert, tier, kind);
        }
      }
    }

    // Build every gate orientation and damage tier.
    for (const vert of [false, true]) {
      for (let tier = 0; tier <= 2; tier++) {
        sprites.gate(vert, tier);
      }
    }

    // Build every spike trap wear state.
    for (let wear = 0; wear <= 2; wear++) {
      sprites.spikes(wear);
    }

    // Build every critter, direction, and walking frame.
    for (const kind of ['cow', 'pig', 'chicken']) {
      for (const dir of [-1, 1]) {
        for (let frame = 0; frame < 2; frame++) {
          sprites.critter(kind, dir, frame);
        }
      }
    }

    // Build every item icon.
    for (const key of Object.keys(ICONS)) {
      sprites.icon(key);
    }
  }

  async function downloadSpriteCache(zipFilename) {
    const zip = new JSZip();
    let fileCount = 0;

    for (const [name, canvas] of cache) {
      const blob = await new Promise(resolve => {
        canvas.toBlob(resolve, 'image/png');
      });

      if (!blob) {
        console.error('Failed to export sprite:', name);
        continue;
      }

      const filename = name.replace(/[^a-z0-9_-]/gi, '_') + '.png';
      zip.file(filename, blob);
      fileCount++;
    }

    if (fileCount === 0) {
      console.error('Export aborted: no sprites were available to export.');
      return false;
    }

    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');

    a.href = url;
    a.download = zipFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);

    return true;
  }

  S.exportSprites = async function () {
    return downloadSpriteCache('cached-sprites.zip');
  };

  S.exportAllSprites = async function () {
    buildExportCatalog();
    return downloadSpriteCache('sprites.zip');
  };

  S.sprites = sprites;
})(Skizzle);
