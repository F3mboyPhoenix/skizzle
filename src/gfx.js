'use strict';

// Canvas wrapper: drawing helpers plus the camera ("view").
(function (S) {
  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');

  // view.w/h = canvas size. world -> screen is (x + ox, y + oy), centered on the player.
  // While the world is drawn, view.w/h is the zoomed (logical) size and view.zoom the factor;
  // see g.beginWorld/endWorld. Offsets are snapped to whole screen pixels so tiles don't show seams.
  const view = {
    w: 0, h: 0, ox: 0, oy: 0, zoom: 1,
    follow(p) {
      const z = this.zoom;
      this.ox = Math.round((this.w / 2 - p.x) * z) / z;
      this.oy = Math.round((this.h / 2 - p.y) * z) / z;
    },
    visible(x, y, margin) {
      const sx = x + this.ox, sy = y + this.oy;
      return sx > -margin && sx < this.w + margin && sy > -margin && sy < this.h + margin;
    },
  };

  function downloadCanvas(canvas, filename) {
    canvas.toBlob(blob => {
      if (!blob) {
        console.error('Failed to export canvas:', filename);
        return;
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');

      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();

      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  }
  function resize() {
    view.w = canvas.width = window.innerWidth;
    view.h = canvas.height = window.innerHeight;
    ctx.font = '10px sans-serif';
    ctx.imageSmoothingEnabled = false;
  }
  window.addEventListener('resize', resize);
  resize();

  // The original drew circles as 3x3 pixel blocks; keep that look. One Path2D per radius.
  const circlePaths = new Map();
  function circlePath(r) {
    let p = circlePaths.get(r);
    if (!p) {
      p = new Path2D();
      for (let i = -r; i < r; i += 3)
        for (let j = -r; j < r; j += 3)
          if (Math.sqrt(i * i + j * j) <= r) p.rect(i, j, 3, 3);
      circlePaths.set(r, p);
    }
    return p;
  }

  const g = {
    canvas, ctx, view,
    exportPng(filename) {
      downloadCanvas(canvas, filename || 'game.png');
    },
    color(c) { ctx.fillStyle = c; ctx.strokeStyle = c; },
    rect(x, y, w, h) { ctx.fillRect(x, y, w, h); },
    outline(x, y, w, h) { ctx.strokeRect(x, y, w, h); },
    text(s, x, y) { ctx.fillText(s, x, y); },
    circle(x, y, r) {
      const z = view.zoom;
      ctx.setTransform(z, 0, 0, z, x * z, y * z);
      ctx.fill(circlePath(r));
      ctx.setTransform(z, 0, 0, z, 0, 0);
    },
    // Draw the world magnified by z: everything between beginWorld and endWorld uses world-sized
    // units, and view.w/h shrink to the part of the world that fits on screen.
    beginWorld(z) {
      view.zoom = z;
      view.w = canvas.width / z;
      view.h = canvas.height / z;
      ctx.setTransform(z, 0, 0, z, 0, 0);
      ctx.imageSmoothingEnabled = false;
    },
    endWorld() {
      view.zoom = 1;
      view.w = canvas.width;
      view.h = canvas.height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    },
    // Blit a cached sprite so that its anchor (img.ax, img.ay) lands on world-screen point (x, y).
    sprite(img, x, y) {
      ctx.drawImage(img, Math.round(x - img.ax), Math.round(y - img.ay));
    },
    // Draw an item icon with its slot's top-left corner at (x, y).
    icon(item, x, y) {
      if (item.key !== 'none') ctx.drawImage(S.sprites.icon(item.key), x, y);
    },
  };

  S.gfx = g;
})(Skizzle);
