// DAWNLIGHT COURIER — renderer: bright dawn valley, chase/cockpit cameras,
// big readable HUD. Everything is drawn from live state each frame.
const DCRender = (() => {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  function mix(c1, c2, t) {
    const p = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
    const a = p(c1), b = p(c2);
    return `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], t))).join(',')})`;
  }

  // World -> screen projector for the chase camera.
  function projector(W, H, plane) {
    const focal = H * 1.55;
    const horizon = H * 0.40 + plane.pitch * H * 0.55 + plane.bank * 0;
    const sin = Math.sin(plane.heading), cos = Math.cos(plane.heading);
    return {
      horizon, focal,
      project(x, y, alt = 0) {
        const dx = x - plane.x, dy = y - plane.y;
        const fwd = dx * sin + dy * cos;
        const right = dx * cos - dy * sin;
        if (fwd < 6) return null;
        const s = focal / fwd;
        return { x: W / 2 + right * s, y: horizon + (plane.alt - alt) * s, s, fwd, right };
      },
    };
  }

  function sky(ctx, W, H, dawn, heading) {
    const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
    g.addColorStop(0, mix('#6fb7ec', '#4fa8e8', dawn));
    g.addColorStop(0.55, mix('#bfe3f7', '#a5dcf5', dawn));
    g.addColorStop(1, mix('#ffd9a0', '#fff0c8', dawn));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // Sun climbs as rings wake villages: the DAWN mechanic made visible.
    const sunX = W * (0.72 - 0.1 * Math.sin(heading));
    const sunY = H * (0.34 - dawn * 0.20);
    const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 150);
    glow.addColorStop(0, 'rgba(255,236,170,0.95)'); glow.addColorStop(1, 'rgba(255,236,170,0)');
    ctx.fillStyle = glow; ctx.fillRect(sunX - 160, sunY - 160, 320, 320);
    ctx.fillStyle = '#fff3b0'; ctx.beginPath(); ctx.arc(sunX, sunY, 26, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffe27a'; ctx.beginPath(); ctx.arc(sunX, sunY, 19, 0, 7); ctx.fill();
  }

  function mountains(ctx, W, H, horizon, heading) {
    const layers = [
      { col: '#7fa8cf', amp: 74, base: 6, par: 90, seed: 3 },
      { col: '#5d8f7b', amp: 46, base: 16, par: 170, seed: 7 },
    ];
    for (const L of layers) {
      ctx.fillStyle = L.col; ctx.beginPath(); ctx.moveTo(0, horizon + L.base);
      for (let x = 0; x <= W; x += 32) {
        const t = (x + heading * L.par) / 210;
        const y = horizon + L.base - Math.abs(Math.sin(t * 1.7 + L.seed)) * L.amp
                - Math.abs(Math.sin(t * 4.3 + L.seed * 2)) * L.amp * 0.35;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, horizon + L.base); ctx.closePath(); ctx.fill();
      // snow glints on the far ridge
      if (L.seed === 3) {
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        for (let x = 40; x < W; x += 150) {
          const t = (x + heading * L.par) / 210;
          const y = horizon + L.base - Math.abs(Math.sin(t * 1.7 + L.seed)) * L.amp;
          ctx.beginPath(); ctx.moveTo(x - 13, y + 14); ctx.lineTo(x, y - 2); ctx.lineTo(x + 13, y + 14); ctx.closePath(); ctx.fill();
        }
      }
    }
  }

  const FIELD = ['#79b84a', '#8fc653', '#6cab43', '#c9c25a', '#a4c65a', '#7fb84e', '#d9b95c'];
  function terrain(ctx, W, H, proj, plane, dawn) {
    ctx.fillStyle = mix('#6da844', '#7dbc4e', dawn);
    ctx.fillRect(0, proj.horizon, W, H - proj.horizon);
    const cell = 200, cells = [];
    const cx0 = Math.floor((plane.x - 2400) / cell), cx1 = Math.floor((plane.x + 2400) / cell);
    const cy0 = Math.floor((plane.y - 2400) / cell), cy1 = Math.floor((plane.y + 2600) / cell);
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const x = cx * cell, y = cy * cell;
      const c = proj.project(x + cell / 2, y + cell / 2, 0);
      if (!c || c.fwd > 2800) continue;
      cells.push({ x, y, fwd: c.fwd, cx, cy });
    }
    cells.sort((a, b) => b.fwd - a.fwd);
    for (const c of cells) {
      const corners = [[c.x, c.y], [c.x + cell, c.y], [c.x + cell, c.y + cell], [c.x, c.y + cell]]
        .map(([x, y]) => proj.project(x, y, 0));
      if (corners.some((p) => !p)) continue;
      const midX = c.x + cell / 2, midY = c.y + cell / 2;
      const riverDist = Math.abs(midX - DCWorld.riverX(midY));
      let col;
      if (riverDist < 95) col = '#3f9fd8';
      else if (riverDist < 150) col = '#e8d9a0'; // sandy bank
      else {
        const h = Math.abs(Math.sin(c.cx * 12.9898 + c.cy * 78.233) * 43758.5453) % 1;
        col = FIELD[Math.floor(h * FIELD.length)];
        if ((c.cy + c.cx) % 5 === 0) col = '#e5c65e'; // golden terrace
      }
      ctx.fillStyle = col;
      ctx.beginPath();
      corners.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
      ctx.closePath(); ctx.fill();
      if (riverDist >= 150 && c.fwd < 900) { // terrace contour lines up close
        ctx.strokeStyle = 'rgba(70,110,40,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
      }
      if (riverDist < 95 && c.fwd < 1200) { // river sparkle
        ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = Math.max(1, 900 / c.fwd);
        ctx.beginPath();
        const a = proj.project(DCWorld.riverX(c.y), c.y, 0), b = proj.project(DCWorld.riverX(c.y + cell), c.y + cell, 0);
        if (a && b) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      }
    }
  }

  function runway(ctx, proj, time) {
    const R = DCWorld.RUNWAY;
    const quad = [[R.x - R.halfWidth, R.y0], [R.x + R.halfWidth, R.y0],
                  [R.x + R.halfWidth, R.y1], [R.x - R.halfWidth, R.y1]]
      .map(([x, y]) => proj.project(x, y, 0));
    if (quad.some((p) => !p)) return;
    ctx.fillStyle = '#8a7a5c';
    ctx.beginPath(); quad.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fff8e6'; ctx.lineWidth = 3; ctx.stroke();
    // centreline dashes + threshold bars
    ctx.fillStyle = '#ffffff';
    for (let y = R.y0 + 30; y < R.y1 - 20; y += 64) {
      const a = proj.project(R.x - 2.2, y, 0), b = proj.project(R.x + 2.2, y + 30, 0);
      if (a && b) ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y),
        Math.max(2, Math.abs(b.x - a.x)), Math.max(2, Math.abs(b.y - a.y)));
    }
    for (const y of [R.y0 + 8, R.y1 - 8]) for (let i = -2; i <= 2; i++) {
      const p = proj.project(R.x + i * 9, y, 0);
      if (p) ctx.fillRect(p.x - 3 * p.s * 0.14, p.y - 2, Math.max(2, 5 * p.s * 0.14), 4);
    }
    // windsock pole beside the strip
    const wp = proj.project(R.x + 44, R.y1 - 60, 0), wt = proj.project(R.x + 44, R.y1 - 60, 14);
    if (wp && wt) {
      ctx.strokeStyle = '#5b4a33'; ctx.lineWidth = Math.max(1.5, wp.s * 0.25);
      ctx.beginPath(); ctx.moveTo(wp.x, wp.y); ctx.lineTo(wt.x, wt.y); ctx.stroke();
      ctx.fillStyle = '#ff7a3c';
      const fl = Math.sin(time * 6) * 3;
      ctx.beginPath(); ctx.moveTo(wt.x, wt.y); ctx.lineTo(wt.x + 26 * wt.s * 0.16, wt.y + 4 + fl);
      ctx.lineTo(wt.x, wt.y + 9 * wt.s * 0.16); ctx.closePath(); ctx.fill();
    }
  }

  function bridge(ctx, proj) {
    ctx.strokeStyle = '#a8542f'; ctx.lineCap = 'round';
    let prev = null;
    for (let i = 0; i <= 16; i++) {
      const t = i / 16, y = 1760, x = DCWorld.riverX(y) - 130 + t * 260;
      const alt = Math.sin(t * Math.PI) * 17 + 3;
      const p = proj.project(x, y, alt);
      if (p && prev) { ctx.lineWidth = Math.max(1.5, p.s * 2.2); ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(p.x, p.y); ctx.stroke(); }
      prev = p;
    }
  }

  function house(ctx, proj, h, lit, dawn) {
    const base = proj.project(h.x, h.y, 0);
    if (!base || base.fwd > 2300 || base.fwd < 38) return;
    if (base.y > 472) return;
    const w = h.w * base.s, bh = h.h * base.s;
    if (w < 2) return;
    ctx.fillStyle = h.seed > 0.5 ? '#fdf3dd' : '#f7e3c2';
    ctx.fillRect(base.x - w / 2, base.y - bh, w, bh);
    ctx.fillStyle = h.roof;
    ctx.beginPath();
    ctx.moveTo(base.x - w * 0.62, base.y - bh);
    ctx.lineTo(base.x, base.y - bh - w * 0.42);
    ctx.lineTo(base.x + w * 0.62, base.y - bh);
    ctx.closePath(); ctx.fill();
    if (w > 14) { // windows: dark before dawn-wake, lamplit after
      ctx.fillStyle = lit ? '#ffd94d' : 'rgba(70,90,110,0.8)';
      const ww = Math.max(2, w * 0.14);
      ctx.fillRect(base.x - w * 0.3, base.y - bh * 0.62, ww, ww * 1.3);
      ctx.fillRect(base.x + w * 0.16, base.y - bh * 0.62, ww, ww * 1.3);
      if (lit) {
        const g = ctx.createRadialGradient(base.x, base.y - bh * 0.5, 1, base.x, base.y - bh * 0.5, w * 0.9);
        g.addColorStop(0, 'rgba(255,210,80,0.35)'); g.addColorStop(1, 'rgba(255,210,80,0)');
        ctx.fillStyle = g; ctx.fillRect(base.x - w, base.y - bh - w * 0.5, w * 2, w * 1.6);
      }
    }
  }

  const labelQueue = [];
  function tower(ctx, proj, v, lit) {
    const base = proj.project(v.x, v.y, 0);
    if (!base || base.fwd > 2600) return;
    const w = 15 * base.s, h = 52 * base.s;
    if (w < 3) return;
    ctx.fillStyle = '#f3e2c0'; ctx.fillRect(base.x - w / 2, base.y - h, w, h);
    ctx.fillStyle = '#b8432f';
    ctx.beginPath(); ctx.moveTo(base.x - w * 0.7, base.y - h);
    ctx.lineTo(base.x, base.y - h - w * 1.1); ctx.lineTo(base.x + w * 0.7, base.y - h);
    ctx.closePath(); ctx.fill();
    // clock face
    ctx.fillStyle = lit ? '#ffe98a' : '#ffffff';
    ctx.beginPath(); ctx.arc(base.x, base.y - h * 0.82, Math.max(2, w * 0.34), 0, 7); ctx.fill();
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = Math.max(1, w * 0.05); ctx.stroke();
    if (w > 12) {
      ctx.beginPath(); ctx.moveTo(base.x, base.y - h * 0.82);
      ctx.lineTo(base.x + w * 0.2, base.y - h * 0.82 - w * 0.18); ctx.stroke();
    }
    if (base.fwd < 1500 && w > 10 && base.x > 110 && base.x < 1170) {
      labelQueue.push({ x: base.x, y: base.y + 6, size: clamp(w * 0.62, 13, 20), label: v.name.toUpperCase() });
    }
  }

  function tree(ctx, proj, t) {
    const base = proj.project(t.x, t.y, 0);
    if (!base || base.fwd > 1800 || base.fwd < 42) return;
    if (base.y > 468) return;
    const s = base.s * t.s;
    if (s < 0.35) return;
    ctx.fillStyle = '#7a5230'; ctx.fillRect(base.x - s * 0.8, base.y - s * 5, s * 1.6, s * 5);
    ctx.fillStyle = t.seed > 0.82 ? '#e8913c' : '#3e8f3e';
    for (const [dx, dy, r] of [[0, -11, 6.5], [-4.5, -7.5, 4.6], [4.5, -7.5, 4.6]]) {
      ctx.beginPath(); ctx.arc(base.x + dx * s, base.y + dy * s, r * s, 0, 7); ctx.fill();
    }
  }

  function ring(ctx, proj, r, kind, time) {
    const c = proj.project(r.x, r.y, r.alt);
    if (!c) return null;
    const rad = r.r * c.s;
    if (rad < 3) return c;
    const pulse = kind === 'active' ? 1 + Math.sin(time * 5) * 0.045 : 1;
    const cols = { active: '#ffb400', next: '#2f9be8', done: 'rgba(90,200,110,0.55)', later: 'rgba(255,255,255,0.75)' };
    if (kind === 'active') {
      const g = ctx.createRadialGradient(c.x, c.y, rad * 0.4, c.x, c.y, rad * 1.7);
      g.addColorStop(0, 'rgba(255,200,40,0)'); g.addColorStop(0.75, 'rgba(255,200,40,0.30)'); g.addColorStop(1, 'rgba(255,200,40,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, c.y, rad * 1.7, 0, 7); ctx.fill();
    }
    ctx.strokeStyle = cols[kind];
    ctx.lineWidth = clamp(rad * 0.16, 3, 15);
    ctx.beginPath(); ctx.arc(c.x, c.y, rad * pulse, 0, 7); ctx.stroke();
    ctx.strokeStyle = kind === 'active' ? '#fff3c4' : 'rgba(255,255,255,0.65)';
    ctx.lineWidth = clamp(rad * 0.055, 1.5, 5);
    ctx.beginPath(); ctx.arc(c.x, c.y, rad * pulse, 0, 7); ctx.stroke();
    // pennant flags around the hoop
    if (rad > 26) {
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2 + time * (kind === 'active' ? 0.7 : 0);
        const fx = c.x + Math.cos(a) * rad * pulse, fy = c.y + Math.sin(a) * rad * pulse;
        ctx.fillStyle = i % 2 ? '#e8452c' : '#fff6dd';
        ctx.beginPath(); ctx.moveTo(fx, fy);
        ctx.lineTo(fx + Math.cos(a + 0.5) * rad * 0.16, fy + Math.sin(a + 0.5) * rad * 0.16);
        ctx.lineTo(fx + Math.cos(a) * rad * 0.2, fy + Math.sin(a) * rad * 0.2);
        ctx.closePath(); ctx.fill();
      }
    }
    return c;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  // The courier biplane, seen from behind-above: big in frame, banking.
  function planeChase(ctx, W, H, p, time, cxFrac = 0.5) {
    const cx = W * cxFrac - p.bank * 46;
    const cy = H * 0.60 - p.pitch * 90 + Math.sin(time * 2.1) * 3;
    const S = H / 480; // design scale
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-p.bank * 0.72); ctx.scale(S, S);
    // tail feathers (nearest camera, lowest)
    ctx.fillStyle = '#c93a26';
    ctx.beginPath(); ctx.moveTo(-64, 62); ctx.lineTo(64, 62); ctx.lineTo(48, 84); ctx.lineTo(-48, 84); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff1d6'; ctx.fillRect(-64, 62, 128, 7);
    ctx.fillStyle = '#c93a26';
    ctx.beginPath(); ctx.moveTo(-7, 84); ctx.lineTo(0, 34); ctx.lineTo(9, 84); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff1d6'; ctx.beginPath(); ctx.arc(0, 52, 6, 0, 7); ctx.fill();
    // lower wing
    wing(ctx, -138, 26, 276, 30, '#f6e3bb');
    // fuselage
    const fg = ctx.createLinearGradient(-26, 0, 26, 0);
    fg.addColorStop(0, '#a92e1e'); fg.addColorStop(0.5, '#e0492f'); fg.addColorStop(1, '#a92e1e');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(-24, 78); ctx.quadraticCurveTo(-30, 0, -17, -58);
    ctx.quadraticCurveTo(0, -78, 17, -58); ctx.quadraticCurveTo(30, 0, 24, 78);
    ctx.quadraticCurveTo(0, 90, -24, 78); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff1d6'; ctx.fillRect(-25, 30, 50, 10); // cream cheatline
    // mail sacks strapped behind the cockpit
    ctx.fillStyle = '#c99a5b';
    ctx.beginPath(); ctx.ellipse(-13, 48, 12, 15, 0.3, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(13, 50, 11, 14, -0.3, 0, 7); ctx.fill();
    ctx.strokeStyle = '#8a6535'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(-24, 42); ctx.lineTo(24, 56); ctx.stroke();
    // cockpit + pilot + scarf
    ctx.fillStyle = '#5b3a22'; ctx.beginPath(); ctx.ellipse(0, 2, 17, 24, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#f2c49b'; ctx.beginPath(); ctx.arc(0, -4, 11.5, 0, 7); ctx.fill();
    ctx.fillStyle = '#7a4a26'; ctx.beginPath(); ctx.arc(0, -8, 12, Math.PI, 0); ctx.fill(); // leather cap
    ctx.fillStyle = '#2f6fb8'; ctx.fillRect(-12, -10, 24, 5); // goggle strap
    const scarf = Math.sin(time * 9) * 5;
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath(); ctx.moveTo(8, 6); ctx.quadraticCurveTo(30, 16 + scarf, 44, 34 + scarf);
    ctx.quadraticCurveTo(28, 34, 10, 18); ctx.closePath(); ctx.fill();
    // struts
    ctx.strokeStyle = '#8a5a33'; ctx.lineWidth = 4;
    for (const sx of [-96, -52, 52, 96]) { ctx.beginPath(); ctx.moveTo(sx, 30); ctx.lineTo(sx * 1.08, -34); ctx.stroke(); }
    // upper wing (widest, sunlit)
    wing(ctx, -172, -52, 344, 34, '#fdf0d2');
    // nose + spinning prop blur peeking above the wing
    ctx.fillStyle = '#8f2718'; ctx.beginPath(); ctx.ellipse(0, -66, 16, 13, 0, 0, 7); ctx.fill();
    ctx.save(); ctx.translate(0, -72); ctx.rotate(time * 38);
    ctx.fillStyle = 'rgba(90,60,35,0.55)';
    ctx.beginPath(); ctx.ellipse(0, 0, 62, 7, 0, 0, 7); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffd23e'; ctx.beginPath(); ctx.arc(0, -72, 6, 0, 7); ctx.fill();
    ctx.restore();
    return { x: cx, y: cy };
  }

  function wing(ctx, x, y, w, h, col) {
    ctx.fillStyle = col;
    roundRect(ctx, x, y, w, h, h / 2); ctx.fill();
    ctx.fillStyle = '#c93a26'; // red tips
    roundRect(ctx, x, y, 42, h, h / 2); ctx.fill();
    roundRect(ctx, x + w - 42, y, 42, h, h / 2); ctx.fill();
    ctx.fillStyle = '#fff1d6';
    ctx.beginPath(); ctx.arc(x + 21, y + h / 2, h * 0.3, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + w - 21, y + h / 2, h * 0.3, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(160,120,70,0.45)'; ctx.lineWidth = 1.6; // ribs
    for (let i = 1; i < 12; i++) {
      ctx.beginPath(); ctx.moveTo(x + w * i / 12, y + 3); ctx.lineTo(x + w * i / 12, y + h - 3); ctx.stroke();
    }
  }

  function cockpit(ctx, W, H, p, time, state) {
    // wing roots either side
    ctx.fillStyle = '#fdf0d2';
    ctx.beginPath(); ctx.moveTo(0, H * 0.86); ctx.lineTo(W * 0.30, H * 0.72); ctx.lineTo(W * 0.30, H * 0.80); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(W, H * 0.86); ctx.lineTo(W * 0.70, H * 0.72); ctx.lineTo(W * 0.70, H * 0.80); ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c93a26';
    ctx.beginPath(); ctx.moveTo(0, H * 0.86); ctx.lineTo(W * 0.07, H * 0.825); ctx.lineTo(W * 0.07, H * 0.93); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(W, H * 0.86); ctx.lineTo(W * 0.93, H * 0.825); ctx.lineTo(W * 0.93, H * 0.93); ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    // nose + prop
    ctx.fillStyle = '#c93a26';
    ctx.beginPath(); ctx.moveTo(W * 0.44, H * 0.78); ctx.quadraticCurveTo(W / 2, H * 0.60, W * 0.56, H * 0.78);
    ctx.lineTo(W * 0.58, H * 0.86); ctx.lineTo(W * 0.42, H * 0.86); ctx.closePath(); ctx.fill();
    ctx.save(); ctx.translate(W / 2, H * 0.66); ctx.rotate(time * 38);
    ctx.fillStyle = 'rgba(90,60,35,0.5)';
    ctx.beginPath(); ctx.ellipse(0, 0, W * 0.13, 8, 0, 0, 7); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#ffd23e'; ctx.beginPath(); ctx.arc(W / 2, H * 0.66, 9, 0, 7); ctx.fill();
    // dashboard
    const dashY = H * 0.80;
    ctx.fillStyle = '#4a3220';
    ctx.beginPath(); ctx.moveTo(W * 0.16, H); ctx.quadraticCurveTo(W / 2, dashY - H * 0.09, W * 0.84, H); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5d4028';
    ctx.beginPath(); ctx.moveTo(W * 0.20, H); ctx.quadraticCurveTo(W / 2, dashY - H * 0.045, W * 0.80, H); ctx.closePath(); ctx.fill();
    const comp = DCFlight.compass(p.heading);
    gauge(ctx, W * 0.36, H * 0.875, H * 0.078, 'ALT', `${Math.round(p.alt)}m`, clamp(p.alt / 300, 0, 1));
    gauge(ctx, W * 0.50, H * 0.858, H * 0.09, 'SPEED', `${Math.round(p.speed * 3.6)}`, clamp(p.speed / 75, 0, 1));
    gauge(ctx, W * 0.64, H * 0.875, H * 0.078, 'HDG', `${comp.deg}°${comp.name}`, comp.deg / 360);
    gauge(ctx, W * 0.265, H * 0.905, H * 0.052, 'FUEL', `${Math.round(p.fuel)}`, clamp(p.fuel / 100, 0, 1));
    gauge(ctx, W * 0.735, H * 0.905, H * 0.052, 'HULL', `${Math.round(100 - p.damage)}`, clamp(1 - p.damage / 100, 0, 1));
    // windshield frame
    ctx.strokeStyle = 'rgba(60,40,25,0.9)'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(W * 0.16, H); ctx.lineTo(W * 0.24, H * 0.30);
    ctx.quadraticCurveTo(W / 2, H * 0.16, W * 0.76, H * 0.30); ctx.lineTo(W * 0.84, H); ctx.stroke();
  }

  function gauge(ctx, x, y, r, label, value, frac) {
    ctx.fillStyle = '#1d2733'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = '#c9a45c'; ctx.lineWidth = 3; ctx.stroke();
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI * 0.75 + i / 8 * Math.PI * 1.5;
      ctx.strokeStyle = '#e8e2d0'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78);
      ctx.lineTo(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9); ctx.stroke();
    }
    const na = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
    ctx.strokeStyle = '#ffb400'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(na) * r * 0.72, y + Math.sin(na) * r * 0.72); ctx.stroke();
    ctx.fillStyle = '#ffd94d'; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 7); ctx.fill();
    ctx.fillStyle = '#9fb4c4'; ctx.font = `700 ${Math.max(9, r * 0.3)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.fillText(label, x, y - r * 0.42);
    ctx.fillStyle = '#ffffff'; ctx.font = `800 ${Math.max(11, r * 0.42)}px system-ui, sans-serif`;
    ctx.fillText(value, x, y + r * 0.66);
  }

  function pill(ctx, x, y, lines, align = 'left') {
    ctx.font = '800 19px system-ui, sans-serif';
    const w = Math.max(...lines.map((l) => ctx.measureText(l.text).width)) + 26;
    const h = lines.length * 24 + 14;
    const px = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    ctx.fillStyle = 'rgba(24,36,32,0.78)';
    roundRect(ctx, px, y, w, h, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,200,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
    lines.forEach((l, i) => {
      ctx.font = `${l.bold ? '800' : '600'} ${l.size || 17}px system-ui, sans-serif`;
      ctx.fillStyle = l.color || '#fff6dd';
      ctx.textAlign = align === 'center' ? 'center' : 'left';
      ctx.fillText(l.text, align === 'center' ? x : px + 13, y + 26 + i * 24);
    });
    return { x: px, y, w, h };
  }

  function bar(ctx, x, y, w, frac, col, label) {
    ctx.fillStyle = 'rgba(24,36,32,0.78)'; roundRect(ctx, x, y, w, 26, 9); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; roundRect(ctx, x + 52, y + 6, w - 60, 14, 7); ctx.fill();
    ctx.fillStyle = col; roundRect(ctx, x + 52, y + 6, Math.max(6, (w - 60) * clamp(frac, 0, 1)), 14, 7); ctx.fill();
    ctx.fillStyle = '#fff6dd'; ctx.font = '800 13px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(label, x + 9, y + 18);
  }

  function minimap(ctx, x, y, w, h, state) {
    ctx.fillStyle = 'rgba(24,44,36,0.82)'; roundRect(ctx, x, y, w, h, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,200,0.4)'; ctx.lineWidth = 1.5; ctx.stroke();
    const mx = (wx) => x + 8 + (wx / 4000) * (w - 16);
    const my = (wy) => y + h - 8 - (wy / 4000) * (h - 16);
    ctx.strokeStyle = '#4db2e8'; ctx.lineWidth = 3; ctx.beginPath();
    for (let wy = 200; wy <= 3900; wy += 150) {
      const px = mx(DCWorld.riverX(wy)), py = my(wy);
      wy === 200 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.fillRect(mx(2000) - 2, my(920), 4, my(380) - my(920));
    DCWorld.VILLAGES.forEach((v, i) => {
      ctx.fillStyle = state.lit[i] ? '#ffd94d' : '#c8b490';
      ctx.beginPath(); ctx.arc(mx(v.x), my(v.y), 4, 0, 7); ctx.fill();
    });
    state.rings.forEach((r, i) => {
      ctx.strokeStyle = r.lit ? '#6fe07f' : i === state.activeRing ? '#ffb400' : '#9fd4f5';
      ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(mx(r.x), my(r.y), 4.5, 0, 7); ctx.stroke();
    });
    const p = state.plane;
    ctx.save(); ctx.translate(mx(p.x), my(p.y)); ctx.rotate(p.heading);
    ctx.fillStyle = '#ff5a3c';
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#fff6dd'; ctx.font = '800 11px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('VALLEY', x + 10, y + 16);
  }

  function hud(ctx, W, H, state, time) {
    const p = state.plane, comp = DCFlight.compass(p.heading);
    pill(ctx, 14, 12, [
      { text: state.sortie.title.toUpperCase(), bold: true, size: 18, color: '#ffd94d' },
      { text: state.objectiveText, size: 15 },
    ]);
    // DAWN meter: sun dial that rises with every ring
    const dx = W / 2, dy = 40;
    ctx.fillStyle = 'rgba(24,36,32,0.78)'; roundRect(ctx, dx - 108, 10, 216, 58, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,200,0.35)'; ctx.stroke();
    ctx.strokeStyle = '#ffb400'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(dx - 62, dy + 14, 24, Math.PI, 0); ctx.stroke();
    const sa = Math.PI + state.dawn * Math.PI;
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath(); ctx.arc(dx - 62 + Math.cos(sa) * 24, dy + 14 + Math.sin(sa) * 24, 8, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff6dd'; ctx.font = '800 15px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('DAWN', dx - 24, dy - 2);
    ctx.font = '800 19px system-ui, sans-serif'; ctx.fillStyle = '#ffd94d';
    ctx.fillText(`${Math.round(state.dawn * 100)}%`, dx - 24, dy + 20);
    pill(ctx, W - 14, 12, [
      { text: `SCORE ${state.score}`, bold: true, size: 19, color: '#ffd94d' },
      { text: `COMBO ×${state.combo}   ${state.timerText}`, size: 15 },
    ], 'right');
    if (state.camera === 'chase') {
      pill(ctx, 14, H - 108, [
        { text: `ALT ${Math.round(p.alt)} m`, bold: true, size: 20 },
        { text: `SPEED ${Math.round(p.speed * 3.6)} km/h`, bold: true, size: 20, color: '#aee6ff' },
        { text: `HDG ${comp.deg}° ${comp.name}`, bold: true, size: 20, color: '#ffd9a0' },
      ]);
    }
    const fuelFrac = p.fuel / DCFlight.specs(state.tiers).fuelCap;
    bar(ctx, W - 196, H - 92, 182, fuelFrac, fuelFrac < 0.22 ? '#ff5a3c' : '#ffb400', 'FUEL');
    bar(ctx, W - 196, H - 60, 182, 1 - p.damage / 100, p.damage > 60 ? '#ff5a3c' : '#6fe07f', 'HULL');
    minimap(ctx, W - 196, H - 92 - 128, 182, 118, state);
    if (p.stalled) {
      ctx.fillStyle = Math.sin(time * 10) > 0 ? '#ff3b26' : '#c22a18';
      roundRect(ctx, W / 2 - 92, 82, 184, 40, 12); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = '900 24px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('⚠ STALL', W / 2, 110);
    }
    if (state.message && time < state.messageUntil) {
      ctx.font = '900 30px system-ui, sans-serif'; ctx.textAlign = 'center';
      const tw = ctx.measureText(state.message).width;
      ctx.fillStyle = 'rgba(24,36,32,0.8)'; roundRect(ctx, W / 2 - tw / 2 - 20, H * 0.24, tw + 40, 48, 14); ctx.fill();
      ctx.fillStyle = '#ffd94d'; ctx.fillText(state.message, W / 2, H * 0.24 + 34);
    }
    // throttle rail, inset from the left edge with a big readable label
    const railX = 22, railW = 38, railY = H * 0.34, railH = H * 0.3;
    ctx.fillStyle = 'rgba(24,36,32,0.85)';
    roundRect(ctx, railX - 7, railY - 34, railW + 14, 28, 9); ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,200,0.4)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#ffd94d'; ctx.font = '900 16px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('THR', railX + railW / 2, railY - 14);
    ctx.fillStyle = 'rgba(24,36,32,0.78)'; roundRect(ctx, railX, railY, railW, railH, 11); ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,200,0.35)'; ctx.stroke();
    ctx.fillStyle = '#ffb400';
    const th = railH - 14;
    roundRect(ctx, railX + 7, railY + 7 + th * (1 - p.throttle), railW - 14, th * p.throttle, 8); ctx.fill();
  }

  // Edge arrow + distance toward the active objective.
  function objectiveArrow(ctx, W, H, proj, state) {
    const target = state.objective;
    if (!target) return;
    const p = state.plane;
    const dist = Math.round(Math.hypot(p.x - target.x, p.y - target.y, p.alt - (target.alt || 0)));
    const c = proj.project(target.x, target.y, target.alt || 0);
    const onScreen = c && c.x > 70 && c.x < W - 70 && c.y > 90 && c.y < H - 90;
    if (onScreen) {
      pill(ctx, c.x, c.y + (target.r ? target.r * c.s : 30) + 10,
        [{ text: `${target.label} ${dist} m`, bold: true, size: 16, color: '#ffd94d' }], 'center');
      return;
    }
    const bearing = Math.atan2(target.x - p.x, target.y - p.y);
    let rel = bearing - p.heading;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    const ax = W / 2 + Math.sin(rel) * W * 0.36;
    const ay = Math.abs(rel) > 2.2 ? H - 130 : 128;
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(rel);
    ctx.fillStyle = '#ffb400';
    ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(14, 12); ctx.lineTo(0, 4); ctx.lineTo(-14, 12); ctx.closePath(); ctx.fill();
    ctx.restore();
    pill(ctx, ax, ay + 22, [{ text: `${target.label} ${dist} m`, bold: true, size: 16, color: '#ffd94d' }], 'center');
  }

  function board(ctx, W, H, state) {
    const bw = W * 0.56, bx = W - bw - 18, by = 16, bh = H - 32;
    ctx.fillStyle = '#fff8e6'; roundRect(ctx, bx, by, bw, bh, 18); ctx.fill();
    ctx.strokeStyle = '#c93a26'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#8f2718'; ctx.font = '900 27px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('DAWNLIGHT COURIER', bx + 24, by + 40);
    ctx.fillStyle = '#5b4a33'; ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillText('Thread the sky-rings — every ring wakes a village', bx + 24, by + 64);
    ctx.fillText(`24 sorties · 8 villages · 18 upgrades · stamps ${state.stamps}`, bx + 24, by + 86);
    // sortie grid: 8 village rows x 3 mission columns
    const gx = bx + 24, gy = by + 96, colW = (bw - 48) / 3, rowH = 23;
    DCWorld.MISSION_TYPES.forEach((m, i) => {
      ctx.fillStyle = '#8f2718'; ctx.font = '800 14px system-ui, sans-serif';
      ctx.fillText(m.label.toUpperCase(), gx + i * colW + 22, gy + 14);
    });
    DCWorld.VILLAGES.forEach((v, vi) => {
      const y = gy + 24 + vi * rowH;
      ctx.fillStyle = '#3c2f22'; ctx.font = '700 15px system-ui, sans-serif';
      ctx.fillText(v.name, gx, y + 15);
      for (let mi = 0; mi < 3; mi++) {
        const idx = vi * 3 + mi, cxp = gx + mi * colW + colW * 0.62;
        const done = state.completed[idx], open = idx <= state.unlocked;
        ctx.fillStyle = done ? '#57b84e' : open ? '#ffb400' : '#d8cbb2';
        ctx.beginPath(); ctx.arc(cxp, y + 9, 9, 0, 7); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.font = '900 11px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(done ? '✓' : open ? '▶' : '·', cxp, y + 13);
        ctx.textAlign = 'left';
      }
    });
    // upgrades strip
    const uy = gy + 22 + 8 * rowH + 12;
    ctx.fillStyle = '#8f2718'; ctx.font = '800 15px system-ui, sans-serif';
    ctx.fillText('UPGRADES — click a part to fit the next tier', gx, uy);
    DCWorld.PARTS.forEach((part, i) => {
      const x = gx + (i % 3) * colW, y = uy + 10 + Math.floor(i / 3) * 40;
      const tier = state.tiers[part.id] || 0;
      ctx.fillStyle = '#fff3d9'; roundRect(ctx, x, y, colW - 10, 35, 10); ctx.fill();
      ctx.strokeStyle = '#d8b98a'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#3c2f22'; ctx.font = '800 14px system-ui, sans-serif';
      ctx.fillText(`${part.label} ${'●'.repeat(tier)}${'○'.repeat(3 - tier)}`, x + 10, y + 17);
      ctx.fillStyle = '#8a6a45'; ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillText(tier >= 3 ? part.tiers[2] : `${part.tiers[tier]} · ${120 * (tier + 1)} stamps`, x + 10, y + 33);
    });
    ctx.fillStyle = '#5b4a33'; ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText('Keys 1-3 pick mission · Enter fly · mouse or A/D + arrows steer', gx, by + bh - 16);
  }

  function endCard(ctx, W, H, state) {
    ctx.fillStyle = 'rgba(20,30,28,0.45)'; ctx.fillRect(0, 0, W, H);
    const cw = 460, ch = 250, cx = W / 2 - cw / 2, cy = H / 2 - ch / 2;
    ctx.fillStyle = 'rgba(255,248,230,0.97)'; roundRect(ctx, cx, cy, cw, ch, 20); ctx.fill();
    ctx.strokeStyle = state.plane.crashed ? '#c22a18' : '#57b84e'; ctx.lineWidth = 4; ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8f2718'; ctx.font = '900 34px system-ui, sans-serif';
    ctx.fillText(state.endTitle, W / 2, cy + 56);
    ctx.fillStyle = '#5b4a33'; ctx.font = '700 18px system-ui, sans-serif';
    state.endLines.forEach((l, i) => ctx.fillText(l, W / 2, cy + 96 + i * 30));
    ctx.fillStyle = '#8f2718'; ctx.font = '800 17px system-ui, sans-serif';
    ctx.fillText('R fly again · B mission board', W / 2, cy + ch - 24);
  }

  // Final terrain pass: dark pill signs, clamped fully inside the frame.
  function villageLabels(ctx, W, H) {
    for (const L of labelQueue.splice(0)) {
      ctx.font = `800 ${L.size}px system-ui, sans-serif`; ctx.textAlign = 'center';
      const tw = ctx.measureText(L.label).width;
      const pw = tw + 20, ph = L.size + 11;
      const px = clamp(L.x - pw / 2, 10, W - pw - 10);
      const py = clamp(L.y, 8, H - ph - 8);
      ctx.fillStyle = 'rgba(22,34,26,0.88)';
      roundRect(ctx, px, py, pw, ph, 9); ctx.fill();
      ctx.strokeStyle = 'rgba(255,240,200,0.45)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#fff6dd'; ctx.fillText(L.label, px + pw / 2, py + L.size + 2);
    }
  }

  function draw(ctx, W, H, state, time) {
    const p = state.plane;
    sky(ctx, W, H, state.dawn, p.heading);
    const proj = projector(W, H, p);
    mountains(ctx, W, H, proj.horizon, p.heading);
    terrain(ctx, W, H, proj, p, state.dawn);
    bridge(ctx, proj);
    runway(ctx, proj, time);
    // scenery far-to-near
    const items = [];
    for (const h of state.scenery.houses) items.push({ d: Math.hypot(h.x - p.x, h.y - p.y), kind: 'house', o: h });
    for (const t of state.scenery.trees) items.push({ d: Math.hypot(t.x - p.x, t.y - p.y), kind: 'tree', o: t });
    DCWorld.VILLAGES.forEach((v, i) => items.push({ d: Math.hypot(v.x - p.x, v.y - p.y), kind: 'tower', o: v, i }));
    items.sort((a, b) => b.d - a.d);
    for (const it of items) {
      if (it.d > 2600) continue;
      if (it.kind === 'house') house(ctx, proj, it.o, state.lit[it.o.village], state.dawn);
      else if (it.kind === 'tree') tree(ctx, proj, it.o);
      else tower(ctx, proj, it.o, state.lit[it.i]);
    }
    // Village name signs are queued here but drawn in the LAST terrain
    // pass (after rings, clouds and the plane/cockpit), so no tree,
    // house or windshield frame can ever cover the text.
    // mail beacon pillar
    if (state.objective && state.objective.beacon) {
      const b = state.objective;
      const base = proj.project(b.x, b.y, 0), top = proj.project(b.x, b.y, 130);
      if (base && top) {
        const g = ctx.createLinearGradient(0, top.y, 0, base.y);
        g.addColorStop(0, 'rgba(255,180,0,0)'); g.addColorStop(1, 'rgba(255,180,0,0.55)');
        ctx.fillStyle = g;
        ctx.fillRect(base.x - 14 * base.s * 0.2, top.y, 28 * base.s * 0.2, base.y - top.y);
        ctx.strokeStyle = '#ffb400'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(base.x, base.y, 30 * base.s, 9 * base.s, 0, 0, 7); ctx.stroke();
      }
    }
    // parcels in flight
    for (const parcel of state.parcels) {
      const c = proj.project(parcel.x, parcel.y, parcel.alt);
      if (!c) continue;
      const s = Math.max(3, 3.2 * c.s);
      ctx.fillStyle = '#c99a5b'; ctx.fillRect(c.x - s / 2, c.y - s / 2, s, s * 0.8);
      ctx.fillStyle = '#fff1d6';
      ctx.beginPath(); ctx.arc(c.x, c.y - s * 0.8, s * 0.85, Math.PI, 0); ctx.fill(); // parachute
    }
    // rings, far first
    const ringOrder = state.rings.map((r, i) => ({ r, i, d: Math.hypot(r.x - p.x, r.y - p.y) }))
      .sort((a, b) => b.d - a.d);
    for (const { r, i } of ringOrder) {
      const kind = r.lit ? 'done' : i === state.activeRing ? 'active' : i === state.activeRing + 1 ? 'next' : 'later';
      ring(ctx, proj, r, kind, time);
    }
    // clouds
    for (const c of state.scenery.clouds) {
      const s = proj.project(c.x, c.y, c.alt);
      if (!s || s.fwd > 3200) continue;
      const r = c.s * s.s * 0.5;
      if (r < 6) continue;
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      for (const [dx, dy, rr] of [[0, 0, 1], [-0.8, 0.18, 0.7], [0.8, 0.15, 0.75], [0.2, -0.3, 0.65]]) {
        ctx.beginPath(); ctx.arc(s.x + dx * r, s.y + dy * r, rr * r * 0.55, 0, 7); ctx.fill();
      }
    }
    // plane shadow on the grass
    const sh = proj.project(p.x, p.y, 0);
    if (sh && p.alt < 260) {
      ctx.fillStyle = `rgba(40,70,30,${0.34 * (1 - p.alt / 300)})`;
      ctx.beginPath(); ctx.ellipse(sh.x, sh.y, 26 * sh.s, 7 * sh.s, 0, 0, 7); ctx.fill();
    }
    if (state.camera === 'cockpit') cockpit(ctx, W, H, p, time, state);
    else planeChase(ctx, W, H, p, time, state.mode === 'board' ? 0.25 : 0.5);
    villageLabels(ctx, W, H); // last terrain pass, above every entity
    hud(ctx, W, H, state, time);
    if (state.mode === 'fly') objectiveArrow(ctx, W, H, proj, state);
    if (state.mode === 'board') board(ctx, W, H, state);
    if (state.mode === 'done' || state.mode === 'crash') endCard(ctx, W, H, state);
  }

  return { draw, projector, roundRect };
})();
if (typeof module !== 'undefined') module.exports = DCRender;
