// DAWNLIGHT COURIER — renderer: a layered dawn valley with real depth —
// fogged ridges, textured terraces, a ribbon river, dirt roads, cloud
// shadows, detailed villages and a hand-built biplane. Chase/cockpit
// cameras, slim translucent HUD, full-screen mission board. Everything
// is drawn from live state each frame; nothing is a static picture.
const DCRender = (() => {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const TAU = Math.PI * 2;

  function mix(c1, c2, t) {
    const p = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
    const a = p(c1), b = p(c2);
    return `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], t))).join(',')})`;
  }
  // Deterministic hash so texture detail is stable frame to frame.
  const hash = (a, b) => { const h = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return h - Math.floor(h); };

  // World -> screen projector for the chase camera.
  function projector(W, H, plane) {
    const focal = H * 1.55;
    const horizon = H * 0.40 + plane.pitch * H * 0.55;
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

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function poly(ctx, pts) {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }
  const lerpPt = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });

  // ------------------------------------------------------------- sky
  function sky(ctx, W, H, dawn, heading, time) {
    const g = ctx.createLinearGradient(0, 0, 0, H * 0.66);
    g.addColorStop(0, mix('#5ea9e6', '#3f9be0', dawn));
    g.addColorStop(0.42, mix('#a8d8f2', '#8fd0f2', dawn));
    g.addColorStop(0.78, mix('#f7d9a8', '#ffe9bd', dawn));
    g.addColorStop(1, mix('#ffc98f', '#fff3cf', dawn));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // Sun climbs as rings wake villages: the DAWN mechanic made visible.
    const sunX = W * (0.72 - 0.1 * Math.sin(heading));
    const sunY = H * (0.36 - dawn * 0.21);
    const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 210);
    glow.addColorStop(0, 'rgba(255,240,180,0.95)');
    glow.addColorStop(0.35, 'rgba(255,224,150,0.45)');
    glow.addColorStop(1, 'rgba(255,224,150,0)');
    ctx.fillStyle = glow; ctx.fillRect(sunX - 220, sunY - 220, 440, 440);
    // soft rays
    ctx.save(); ctx.translate(sunX, sunY); ctx.rotate(time * 0.02);
    ctx.fillStyle = 'rgba(255,236,170,0.13)';
    for (let i = 0; i < 8; i++) {
      ctx.rotate(TAU / 8);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(190, -13); ctx.lineTo(190, 13); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#fff6c4'; ctx.beginPath(); ctx.arc(sunX, sunY, 27, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffe98a'; ctx.beginPath(); ctx.arc(sunX, sunY, 20, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fffbe8'; ctx.beginPath(); ctx.arc(sunX - 5, sunY - 6, 8, 0, TAU); ctx.fill();
    // dawn birds drifting across the high sky
    ctx.strokeStyle = 'rgba(50,70,90,0.55)'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const bx = ((i * 263 + time * (9 + i * 2) - heading * 160) % (W + 120) + W + 120) % (W + 120) - 60;
      const by = 42 + (i % 3) * 26 + Math.sin(time * 1.4 + i * 2.1) * 5;
      const flap = Math.sin(time * 7 + i * 1.7) * 3.4;
      ctx.beginPath();
      ctx.moveTo(bx - 8, by + flap); ctx.quadraticCurveTo(bx - 2, by - 3, bx, by);
      ctx.quadraticCurveTo(bx + 2, by - 3, bx + 8, by + flap); ctx.stroke();
    }
  }

  // Three ridge layers with facet shading, snow and valley fog.
  function mountains(ctx, W, H, horizon, heading) {
    const layers = [
      { colA: '#8fb4d8', colB: '#6f9cc4', amp: 96, base: 4, par: 70, seed: 3, snow: true },
      { colA: '#6d9a8c', colB: '#4f7f6e', amp: 62, base: 14, par: 140, seed: 7, snow: false },
      { colA: '#5d8f57', colB: '#47743f', amp: 36, base: 26, par: 230, seed: 11, snow: false },
    ];
    for (const L of layers) {
      const pts = [];
      for (let x = -40; x <= W + 40; x += 40) {
        const t = (x + heading * L.par) / 230;
        const y = horizon + L.base
          - Math.abs(Math.sin(t * 1.6 + L.seed)) * L.amp
          - Math.abs(Math.sin(t * 4.1 + L.seed * 2)) * L.amp * 0.32;
        pts.push({ x, y });
      }
      // one solid ridge, then slope shading: the downhill face of
      // every peak gets the darker tone, like sun from the right
      ctx.fillStyle = L.colA;
      poly(ctx, [...pts, { x: W + 40, y: horizon + L.base + 30 }, { x: -40, y: horizon + L.base + 30 }]);
      ctx.fill();
      ctx.fillStyle = L.colB;
      for (let i = 1; i < pts.length - 1; i++) {
        const p = pts[i];
        if (!(p.y <= pts[i - 1].y && p.y <= pts[i + 1].y)) continue;
        if (p.y > horizon + L.base - L.amp * 0.45) continue;
        poly(ctx, [p, pts[i + 1], { x: p.x + 26, y: horizon + L.base + 30 },
                   { x: p.x - 6, y: horizon + L.base + 30 }]);
        ctx.fill();
      }
      // ridge-line highlight
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
      if (L.snow) {
        for (let i = 1; i < pts.length - 1; i++) {
          const p = pts[i];
          if (p.y > horizon - L.amp * 0.72) continue;
          if (!(p.y <= pts[i - 1].y && p.y <= pts[i + 1].y)) continue;
          const wdt = 17, dep = 19;
          ctx.fillStyle = 'rgba(255,255,255,0.92)';
          poly(ctx, [{ x: p.x - wdt, y: p.y + dep }, p, { x: p.x + wdt, y: p.y + dep },
                     { x: p.x + 6, y: p.y + dep - 6 }, { x: p.x, y: p.y + dep - 2 },
                     { x: p.x - 7, y: p.y + dep - 7 }]);
          ctx.fill();
          ctx.fillStyle = 'rgba(190,215,240,0.8)';
          poly(ctx, [p, { x: p.x + wdt, y: p.y + dep }, { x: p.x + 6, y: p.y + dep - 6 },
                     { x: p.x, y: p.y + dep - 2 }]);
          ctx.fill();
        }
      }
    }
    // pine speckle on the near ridge
    ctx.fillStyle = 'rgba(35,80,45,0.5)';
    for (let i = 0; i < 90; i++) {
      const x = (hash(i, 31) * (W + 200) - heading * 230 % (W + 200) + W + 200) % (W + 200) - 100;
      const t = (x + heading * 230) / 230;
      const y = horizon + 26 - Math.abs(Math.sin(t * 1.6 + 11)) * 36
        - Math.abs(Math.sin(t * 4.1 + 22)) * 11.5 + 4 + hash(i, 7) * 14;
      const s = 3 + hash(i, 13) * 4;
      poly(ctx, [{ x: x - s * 0.5, y }, { x, y: y - s * 1.7 }, { x: x + s * 0.5, y }]); ctx.fill();
    }
  }

  // --------------------------------------------------------- terrain
  const FIELD = ['#7cb84c', '#92c958', '#6cab43', '#c9c25a', '#a9c95e', '#84ba50', '#dcbc5e', '#5fae5e'];
  function terrain(ctx, W, H, proj, plane, dawn, time) {
    const base = ctx.createLinearGradient(0, proj.horizon, 0, H);
    base.addColorStop(0, mix('#8fbf6a', '#9ccb72', dawn));
    base.addColorStop(1, mix('#5d9c3e', '#6cab43', dawn));
    ctx.fillStyle = base; ctx.fillRect(0, proj.horizon, W, H - proj.horizon);

    const cell = 120, cells = [];
    const cx0 = Math.floor((plane.x - 2500) / cell), cx1 = Math.floor((plane.x + 2500) / cell);
    const cy0 = Math.floor((plane.y - 2500) / cell), cy1 = Math.floor((plane.y + 2700) / cell);
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const x = cx * cell, y = cy * cell;
      const c = proj.project(x + cell / 2, y + cell / 2, 0);
      if (!c || c.fwd > 2900) continue;
      if (c.x < -420 || c.x > W + 420) continue;
      cells.push({ x, y, fwd: c.fwd, cx, cy });
    }
    cells.sort((a, b) => b.fwd - a.fwd);
    for (const c of cells) {
      const corners = [[c.x, c.y], [c.x + cell, c.y], [c.x + cell, c.y + cell], [c.x, c.y + cell]]
        .map(([x, y]) => proj.project(x, y, 0));
      if (corners.some((p) => !p)) continue;
      const h = hash(c.cx, c.cy);
      let col = FIELD[Math.floor(h * FIELD.length)];
      if ((c.cy * 3 + c.cx) % 7 === 0) col = '#e8ca63';       // golden terrace
      if ((c.cy + c.cx * 2) % 11 === 0) col = '#4f9e63';      // deep meadow
      // aerial perspective: distant plots melt toward the haze
      const fog = clamp((c.fwd - 700) / 2400, 0, 0.52);
      ctx.fillStyle = mix(col, '#b9d9c2', fog);
      poly(ctx, corners); ctx.fill();

      if (c.fwd < 1500) {
        // sub-plots: each field is really four smallholdings
        const mid = [lerpPt(corners[0], corners[1], 0.5), lerpPt(corners[1], corners[2], 0.5),
                     lerpPt(corners[2], corners[3], 0.5), lerpPt(corners[3], corners[0], 0.5)];
        const ctr = lerpPt(lerpPt(corners[0], corners[2], 0.5), lerpPt(corners[1], corners[3], 0.5), 0.5);
        const quads = [[corners[0], mid[0], ctr, mid[3]], [mid[0], corners[1], mid[1], ctr],
                       [ctr, mid[1], corners[2], mid[2]], [mid[3], ctr, mid[2], corners[3]]];
        quads.forEach((q, qi) => {
          const hh = hash(c.cx * 4 + qi, c.cy * 3 - qi);
          ctx.fillStyle = mix(FIELD[Math.floor(hh * FIELD.length)], '#b9d9c2', fog);
          ctx.globalAlpha = 0.55; poly(ctx, q); ctx.fill(); ctx.globalAlpha = 1;
        });
        // crop rows following the plot's own perspective
        if (c.fwd < 1050) {
          const rows = h > 0.5;
          ctx.strokeStyle = h > 0.72 ? 'rgba(120,90,30,0.30)' : 'rgba(46,92,34,0.34)';
          ctx.lineWidth = clamp(260 / c.fwd, 0.7, 2.2);
          for (let i = 1; i < 6; i++) {
            const t = i / 6;
            const a = rows ? lerpPt(corners[0], corners[3], t) : lerpPt(corners[0], corners[1], t);
            const b = rows ? lerpPt(corners[1], corners[2], t) : lerpPt(corners[3], corners[2], t);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
        // hedgerow edge
        ctx.strokeStyle = 'rgba(38,84,36,0.5)';
        ctx.lineWidth = clamp(420 / c.fwd, 0.8, 3);
        poly(ctx, corners); ctx.stroke();
      }
    }
    river(ctx, proj, plane, time);
    roads(ctx, proj, plane);
    cloudShadows(ctx, proj, plane, time);
    // horizon haze band
    const hz = ctx.createLinearGradient(0, proj.horizon - 6, 0, proj.horizon + H * 0.34);
    hz.addColorStop(0, 'rgba(225,242,230,0.55)');
    hz.addColorStop(1, 'rgba(225,242,230,0)');
    ctx.fillStyle = hz; ctx.fillRect(0, proj.horizon - 6, W, H * 0.34 + 6);
  }

  // The river as a smooth ribbon: sand bank, deep channel, bright spine.
  function river(ctx, proj, plane, time) {
    const strips = [
      { half: 86, col: '#e9d9a4' },   // sandy bank
      { half: 64, col: '#2f8fc9' },   // deep water
      { half: 40, col: '#45aedd' },   // sunlit middle
      { half: 16, col: '#7ccbf0' },   // bright spine
    ];
    for (const st of strips) {
      let prevL = null, prevR = null;
      for (let y = plane.y - 500; y <= plane.y + 2900; y += 70) {
        const cx = DCWorld.riverX(y);
        const L = proj.project(cx - st.half, y, 0), R = proj.project(cx + st.half, y, 0);
        if (L && R && prevL && prevR) {
          ctx.fillStyle = st.col;
          poly(ctx, [prevL, prevR, R, L]); ctx.fill();
        }
        prevL = L; prevR = R;
      }
    }
    // moving sparkle dashes on the water
    ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineCap = 'round';
    for (let i = 0; i < 46; i++) {
      const y = plane.y - 200 + ((i * 173 + time * 26) % 2600);
      const off = (hash(i, 91) - 0.5) * 78;
      const a = proj.project(DCWorld.riverX(y) + off, y, 0);
      const b = proj.project(DCWorld.riverX(y + 26) + off, y + 26, 0);
      if (!a || !b || a.fwd > 1900) continue;
      ctx.lineWidth = clamp(300 / a.fwd, 0.7, 2.6);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  }

  // Dirt roads stitching the villages, bridge and home strip together.
  const ROAD_LINKS = [[0, 1], [1, 3], [0, 2], [2, 4], [3, 5], [4, 6], [5, 7], [6, 7], [2, 3]];
  function roads(ctx, proj, plane) {
    const drawRoad = (ax, ay, bx, by, bend) => {
      let prev = null;
      for (let i = 0; i <= 22; i++) {
        const t = i / 22;
        const x = lerp(ax, bx, t) + Math.sin(t * Math.PI) * bend;
        const y = lerp(ay, by, t) + Math.sin(t * Math.PI * 2) * bend * 0.3;
        const p = proj.project(x, y, 0);
        if (p && prev && p.fwd < 2600) {
          ctx.strokeStyle = 'rgba(196,164,110,0.9)';
          ctx.lineWidth = clamp(8.5 * p.s, 0.8, 13); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(p.x, p.y); ctx.stroke();
          ctx.strokeStyle = 'rgba(232,210,160,0.9)';
          ctx.lineWidth = clamp(5 * p.s, 0.5, 8);
          ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(p.x, p.y); ctx.stroke();
        }
        prev = p;
      }
    };
    ROAD_LINKS.forEach(([a, b], i) => {
      const A = DCWorld.VILLAGES[a], B = DCWorld.VILLAGES[b];
      if (Math.hypot(A.x - plane.x, A.y - plane.y) > 3000 &&
          Math.hypot(B.x - plane.x, B.y - plane.y) > 3000) return;
      drawRoad(A.x, A.y, B.x, B.y, (i % 2 ? 1 : -1) * 90);
    });
    drawRoad(2000, 920, DCWorld.VILLAGES[0].x, DCWorld.VILLAGES[0].y, -70); // strip to Emberford
    drawRoad(DCWorld.VILLAGES[2].x, DCWorld.VILLAGES[2].y, DCWorld.riverX(1760), 1760, 40);
  }

  // Soft cloud shadows sliding over the fields give the ground weather.
  function cloudShadows(ctx, proj, plane, time) {
    for (let i = 0; i < 9; i++) {
      const wx = 400 + hash(i, 51) * 3200 + Math.sin(time * 0.05 + i) * 60 + time * 4 % 300;
      const wy = 300 + hash(i, 57) * 3400;
      const p = proj.project(wx, wy, 0);
      if (!p || p.fwd > 2600 || p.fwd < 120) continue;
      const rx = (150 + hash(i, 59) * 130) * p.s, ry = rx * 0.30;
      const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, rx);
      g.addColorStop(0, 'rgba(38,74,44,0.20)'); g.addColorStop(1, 'rgba(38,74,44,0)');
      ctx.fillStyle = g;
      ctx.save(); ctx.translate(p.x, p.y); ctx.scale(1, ry / rx);
      ctx.beginPath(); ctx.arc(0, 0, rx, 0, TAU); ctx.fill(); ctx.restore();
    }
  }

  // ---------------------------------------------------------- runway
  function runway(ctx, proj, time, showGlide) {
    const R = DCWorld.RUNWAY;
    const quad = [[R.x - R.halfWidth, R.y0], [R.x + R.halfWidth, R.y0],
                  [R.x + R.halfWidth, R.y1], [R.x - R.halfWidth, R.y1]]
      .map(([x, y]) => proj.project(x, y, 0));
    if (quad.some((p) => !p)) return;
    // mown grass apron, striped
    const apron = [[R.x - 58, R.y0 - 26], [R.x + 58, R.y0 - 26],
                   [R.x + 58, R.y1 + 26], [R.x - 58, R.y1 + 26]]
      .map(([x, y]) => proj.project(x, y, 0));
    if (apron.every(Boolean)) { ctx.fillStyle = '#6fa04a'; poly(ctx, apron); ctx.fill(); }
    for (let y = R.y0 - 26, i = 0; y < R.y1 + 26; y += 54, i++) {
      if (i % 2) continue;
      const s = [[R.x - 58, y], [R.x + 58, y], [R.x + 58, y + 54], [R.x - 58, y + 54]]
        .map(([x, yy]) => proj.project(x, yy, 0));
      if (s.every(Boolean)) { ctx.fillStyle = 'rgba(255,255,230,0.10)'; poly(ctx, s); ctx.fill(); }
    }
    // asphalt strip
    const ag = ctx.createLinearGradient(quad[3].x, quad[3].y, quad[0].x, quad[0].y);
    ag.addColorStop(0, '#6b6257'); ag.addColorStop(1, '#8a7f6e');
    ctx.fillStyle = ag; poly(ctx, quad); ctx.fill();
    ctx.strokeStyle = '#fff8e6'; ctx.lineWidth = clamp(2.4 * quad[3].s, 1.4, 5); ctx.stroke();
    // threshold piano keys, both ends
    ctx.fillStyle = '#ffffff';
    for (const yEnd of [R.y0 + 16, R.y1 - 16]) {
      for (let i = -3; i <= 3; i++) {
        if (i === 0) continue;
        const a = proj.project(R.x + i * 7 - 2.4, yEnd - 13, 0);
        const b = proj.project(R.x + i * 7 + 2.4, yEnd + 13, 0);
        if (a && b) { poly(ctx, [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }]); ctx.fill(); }
      }
    }
    // centreline dashes
    for (let y = R.y0 + 52; y < R.y1 - 40; y += 62) {
      const a = proj.project(R.x - 2.2, y, 0), b = proj.project(R.x + 2.2, y + 32, 0);
      if (a && b) { poly(ctx, [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }]); ctx.fill(); }
    }
    // edge lights, glowing amber
    for (let y = R.y0; y <= R.y1; y += 60) {
      for (const sx of [-1, 1]) {
        const p = proj.project(R.x + sx * (R.halfWidth + 5), y, 1.5);
        if (!p) continue;
        const r = clamp(2.6 * p.s, 1.6, 6);
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
        g.addColorStop(0, 'rgba(255,196,64,0.85)'); g.addColorStop(1, 'rgba(255,196,64,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.2, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffd94d'; ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.55, 0, TAU); ctx.fill();
      }
    }
    // approach light row + crossbar before the near threshold
    for (let i = 1; i <= 5; i++) {
      const p = proj.project(R.x, R.y0 - i * 46, 2);
      if (!p) continue;
      const r = clamp(3 * p.s, 1.8, 7);
      ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.6, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,220,130,0.7)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.stroke();
    }
    // PAPI glide lights beside the threshold: two white, two red = on slope
    for (let i = 0; i < 4; i++) {
      const p = proj.project(R.x - R.halfWidth - 16 - i * 9, R.y0 + 42, 2);
      if (!p) continue;
      ctx.fillStyle = i < 2 ? '#ffffff' : '#ff4a30';
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(2.8 * p.s, 1.8, 6), 0, TAU); ctx.fill();
    }
    // glide-path guide dots descending to the threshold
    if (showGlide) {
      for (let i = 0; i < 7; i++) {
        const t = i / 7;
        const p = proj.project(R.x, R.y0 - 40 - t * 330, 6 + t * 62);
        if (!p) continue;
        const r = clamp(3.4 * p.s, 2, 8) * (1 + Math.sin(time * 4 - i) * 0.18);
        ctx.fillStyle = 'rgba(255,217,77,0.9)';
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.55, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(255,217,77,0.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.stroke();
      }
    }
    hangar(ctx, proj, time);
    // windsock
    const wp = proj.project(R.x + 52, R.y1 - 70, 0), wt = proj.project(R.x + 52, R.y1 - 70, 16);
    if (wp && wt) {
      ctx.strokeStyle = '#5b4a33'; ctx.lineWidth = clamp(1.1 * wp.s, 1.5, 4);
      ctx.beginPath(); ctx.moveTo(wp.x, wp.y); ctx.lineTo(wt.x, wt.y); ctx.stroke();
      const fl = Math.sin(time * 6) * 3, len = 30 * wt.s;
      ctx.fillStyle = '#ff7a3c';
      poly(ctx, [wt, { x: wt.x + len, y: wt.y + 3 + fl }, { x: wt.x, y: wt.y + 10 * wt.s }]); ctx.fill();
      ctx.fillStyle = '#fff6dd';
      poly(ctx, [{ x: wt.x + len * 0.45, y: wt.y + 1.4 + fl * 0.45 },
                 { x: wt.x + len * 0.72, y: wt.y + 2.2 + fl * 0.72 },
                 { x: wt.x + len * 0.45, y: wt.y + 6.4 * wt.s }]); ctx.fill();
    }
  }

  function hangar(ctx, proj, time) {
    const R = DCWorld.RUNWAY;
    const b = proj.project(R.x + 96, R.y0 + 120, 0);
    if (!b || b.fwd > 2200) return;
    const w = 74 * b.s, h = 34 * b.s;
    if (w < 8) return;
    ctx.fillStyle = 'rgba(40,70,30,0.25)';
    ctx.beginPath(); ctx.ellipse(b.x + w * 0.1, b.y, w * 0.62, h * 0.16, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#a8542f'; ctx.fillRect(b.x - w / 2, b.y - h, w, h);          // barn red walls
    ctx.fillStyle = '#8a3f22'; ctx.fillRect(b.x + w * 0.18, b.y - h, w * 0.32, h); // shaded side
    ctx.fillStyle = '#6e4a2f';                                                       // gambrel roof
    poly(ctx, [{ x: b.x - w * 0.58, y: b.y - h }, { x: b.x - w * 0.3, y: b.y - h * 1.52 },
               { x: b.x + w * 0.3, y: b.y - h * 1.52 }, { x: b.x + w * 0.58, y: b.y - h }]); ctx.fill();
    ctx.fillStyle = '#7d5736';
    poly(ctx, [{ x: b.x - w * 0.3, y: b.y - h * 1.52 }, { x: b.x, y: b.y - h * 1.52 },
               { x: b.x, y: b.y - h }, { x: b.x - w * 0.58, y: b.y - h }]); ctx.fill();
    // big sliding doors with cross braces
    ctx.fillStyle = '#5d4028'; ctx.fillRect(b.x - w * 0.3, b.y - h * 0.86, w * 0.6, h * 0.86);
    ctx.strokeStyle = '#e8d9b8'; ctx.lineWidth = Math.max(1.2, w * 0.016);
    ctx.strokeRect(b.x - w * 0.3, b.y - h * 0.86, w * 0.6, h * 0.86);
    ctx.beginPath();
    ctx.moveTo(b.x - w * 0.3, b.y - h * 0.86); ctx.lineTo(b.x + w * 0.3, b.y);
    ctx.moveTo(b.x + w * 0.3, b.y - h * 0.86); ctx.lineTo(b.x - w * 0.3, b.y);
    ctx.moveTo(b.x, b.y - h * 0.86); ctx.lineTo(b.x, b.y); ctx.stroke();
    // crates + fuel barrels outside
    ctx.fillStyle = '#c99a5b';
    ctx.fillRect(b.x - w * 0.62, b.y - h * 0.3, w * 0.17, h * 0.3);
    ctx.fillRect(b.x - w * 0.6, b.y - h * 0.56, w * 0.14, h * 0.26);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === 1 ? '#c93a26' : '#3f7f9e';
      ctx.fillRect(b.x + w * (0.4 + i * 0.11), b.y - h * 0.34, w * 0.09, h * 0.34);
    }
  }

  // Stone arch bridge with rails and lamps across the river.
  function bridge(ctx, proj, time) {
    const y = 1760, cx = DCWorld.riverX(y);
    // arches
    ctx.strokeStyle = '#9a8a72'; ctx.lineCap = 'round';
    for (let a = 0; a < 3; a++) {
      const ax = cx - 86 + a * 86;
      let prev = null;
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const p = proj.project(ax - 40 + t * 80, y, Math.sin(t * Math.PI) * 13 + 2);
        if (p && prev) {
          ctx.lineWidth = clamp(3.4 * p.s, 1.2, 7);
          ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(p.x, p.y); ctx.stroke();
        }
        prev = p;
      }
    }
    // deck + rails
    let prevTop = null, prevRail = null;
    for (let i = 0; i <= 20; i++) {
      const t = i / 20, x = cx - 140 + t * 280;
      const alt = Math.sin(t * Math.PI) * 17 + 6;
      const top = proj.project(x, y, alt), rail = proj.project(x, y, alt + 6);
      if (top && prevTop) {
        ctx.strokeStyle = '#b8a888'; ctx.lineWidth = clamp(5.5 * top.s, 1.6, 11);
        ctx.beginPath(); ctx.moveTo(prevTop.x, prevTop.y); ctx.lineTo(top.x, top.y); ctx.stroke();
      }
      if (rail && prevRail) {
        ctx.strokeStyle = '#7a5a38'; ctx.lineWidth = clamp(1.1 * rail.s, 0.8, 3);
        ctx.beginPath(); ctx.moveTo(prevRail.x, prevRail.y); ctx.lineTo(rail.x, rail.y); ctx.stroke();
      }
      if (top && rail && i % 2 === 0) {
        ctx.strokeStyle = 'rgba(122,90,56,0.85)'; ctx.lineWidth = clamp(0.9 * top.s, 0.7, 2.4);
        ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(rail.x, rail.y); ctx.stroke();
      }
      prevTop = top; prevRail = rail;
    }
    // lamps
    for (const t of [0.18, 0.5, 0.82]) {
      const x = cx - 140 + t * 280, alt = Math.sin(t * Math.PI) * 17 + 12;
      const p = proj.project(x, y, alt);
      if (!p) continue;
      const r = clamp(2.6 * p.s, 1.6, 6);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.4);
      g.addColorStop(0, 'rgba(255,214,110,0.9)'); g.addColorStop(1, 'rgba(255,214,110,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.4, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffe98a'; ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.55, 0, TAU); ctx.fill();
    }
  }

  // -------------------------------------------------------- villages
  const ROOFS = ['#c94f38', '#e2703a', '#a8542f', '#d95f43', '#8a5a8e', '#3f7f9e', '#b8432f'];
  const WALLS = ['#fdf3dd', '#f7e3c2', '#fdeeda', '#f3d9b8', '#eef0dc'];
  function house(ctx, proj, h, lit, time) {
    const base = proj.project(h.x, h.y, 0);
    if (!base || base.fwd > 2400 || base.fwd < 78) return;
    if (base.y > 474) return;
    const w = h.w * base.s, bh = h.h * base.s;
    if (w < 2.5) return;
    const dx = w * 0.20, dy = -bh * 0.16; // side-wall offset = cheap 3D
    // ground shadow + garden patch
    ctx.fillStyle = 'rgba(40,70,30,0.28)';
    ctx.beginPath(); ctx.ellipse(base.x + dx * 0.7, base.y, w * 0.72, bh * 0.20, 0, 0, TAU); ctx.fill();
    if (w > 16) {
      ctx.fillStyle = 'rgba(120,170,70,0.55)';
      ctx.beginPath(); ctx.ellipse(base.x - w * 0.55, base.y - 1, w * 0.34, bh * 0.18, 0, 0, TAU); ctx.fill();
    }
    // side wall (shaded), then front wall (sunlit gradient)
    ctx.fillStyle = mix(WALLS[Math.floor(h.seed * WALLS.length) % WALLS.length], '#8a6a45', 0.35);
    poly(ctx, [{ x: base.x + w / 2, y: base.y }, { x: base.x + w / 2 + dx, y: base.y + dy },
               { x: base.x + w / 2 + dx, y: base.y - bh + dy }, { x: base.x + w / 2, y: base.y - bh }]);
    ctx.fill();
    const wg = ctx.createLinearGradient(base.x - w / 2, 0, base.x + w / 2, 0);
    const wall = WALLS[Math.floor(h.seed * WALLS.length) % WALLS.length];
    wg.addColorStop(0, wall); wg.addColorStop(1, mix(wall, '#c9a45c', 0.28));
    ctx.fillStyle = wg;
    ctx.fillRect(base.x - w / 2, base.y - bh, w, bh);
    // stone footing
    ctx.fillStyle = 'rgba(140,125,105,0.8)';
    ctx.fillRect(base.x - w / 2, base.y - bh * 0.14, w, bh * 0.14);
    // roof: gradient, ridge, tile rows, shaded side slope
    const roof = ROOFS[Math.floor(h.seed2 * ROOFS.length) % ROOFS.length];
    const rh = w * (0.40 + h.seed * 0.14);
    ctx.fillStyle = mix(roof, '#4a2a1a', 0.38);
    poly(ctx, [{ x: base.x + w * 0.62, y: base.y - bh }, { x: base.x + w * 0.62 + dx, y: base.y - bh + dy },
               { x: base.x + dx, y: base.y - bh - rh + dy }, { x: base.x, y: base.y - bh - rh }]);
    ctx.fill();
    const rg = ctx.createLinearGradient(0, base.y - bh - rh, 0, base.y - bh);
    rg.addColorStop(0, mix(roof, '#ffffff', 0.22)); rg.addColorStop(1, roof);
    ctx.fillStyle = rg;
    poly(ctx, [{ x: base.x - w * 0.64, y: base.y - bh }, { x: base.x, y: base.y - bh - rh },
               { x: base.x + w * 0.64, y: base.y - bh }]);
    ctx.fill();
    if (w > 15) {
      ctx.strokeStyle = 'rgba(90,40,25,0.35)'; ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const t = i / 4;
        ctx.beginPath();
        ctx.moveTo(lerp(base.x - w * 0.64, base.x, t), lerp(base.y - bh, base.y - bh - rh, t));
        ctx.lineTo(lerp(base.x + w * 0.64, base.x, t), lerp(base.y - bh, base.y - bh - rh, t));
        ctx.stroke();
      }
      // chimney + curling smoke
      const chx = base.x + w * 0.30, chy = base.y - bh - rh * 0.55;
      ctx.fillStyle = '#9a6a52'; ctx.fillRect(chx, chy - bh * 0.3, w * 0.13, bh * 0.34);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      for (let i = 0; i < 3; i++) {
        const sy = chy - bh * 0.36 - i * bh * 0.22;
        const sx = chx + w * 0.06 + Math.sin(time * 1.6 + h.seed * 9 + i) * w * 0.05 + i * w * 0.05;
        ctx.beginPath(); ctx.arc(sx, sy, w * (0.07 + i * 0.035), 0, TAU); ctx.fill();
      }
    }
    if (w > 12) {
      // door + windows: dark glass before the wake, lamplit after
      ctx.fillStyle = '#6e4a2f';
      ctx.fillRect(base.x - w * 0.09, base.y - bh * 0.52, w * 0.18, bh * 0.52);
      const ww = Math.max(2, w * 0.15);
      for (const wx of [base.x - w * 0.36, base.x + w * 0.21]) {
        ctx.fillStyle = lit ? '#ffd94d' : 'rgba(64,88,110,0.9)';
        ctx.fillRect(wx, base.y - bh * 0.72, ww, ww * 1.25);
        ctx.strokeStyle = 'rgba(110,74,47,0.9)'; ctx.lineWidth = 1;
        ctx.strokeRect(wx, base.y - bh * 0.72, ww, ww * 1.25);
        ctx.beginPath();
        ctx.moveTo(wx + ww / 2, base.y - bh * 0.72); ctx.lineTo(wx + ww / 2, base.y - bh * 0.72 + ww * 1.25);
        ctx.stroke();
      }
      if (lit) {
        const g = ctx.createRadialGradient(base.x, base.y - bh * 0.55, 1, base.x, base.y - bh * 0.55, w * 1.05);
        g.addColorStop(0, 'rgba(255,210,80,0.38)'); g.addColorStop(1, 'rgba(255,210,80,0)');
        ctx.fillStyle = g; ctx.fillRect(base.x - w * 1.1, base.y - bh - w * 0.5, w * 2.2, w * 1.8);
      }
    }
  }

  const labelQueue = [];
  function tower(ctx, proj, v, lit, time) {
    const base = proj.project(v.x, v.y, 0);
    if (!base || base.fwd > 2700) return;
    const w = 17 * base.s, h = 58 * base.s;
    if (w < 3) return;
    ctx.fillStyle = 'rgba(40,70,30,0.28)';
    ctx.beginPath(); ctx.ellipse(base.x + w * 0.25, base.y, w * 0.85, h * 0.07, 0, 0, TAU); ctx.fill();
    // stone shaft with banding + shaded side
    const sg = ctx.createLinearGradient(base.x - w / 2, 0, base.x + w / 2, 0);
    sg.addColorStop(0, '#f7e8c8'); sg.addColorStop(0.65, '#ecd9ae'); sg.addColorStop(1, '#c9ad7c');
    ctx.fillStyle = sg; ctx.fillRect(base.x - w / 2, base.y - h, w, h);
    ctx.strokeStyle = 'rgba(150,120,80,0.55)'; ctx.lineWidth = Math.max(0.7, w * 0.03);
    for (let i = 1; i < 5; i++) {
      ctx.beginPath(); ctx.moveTo(base.x - w / 2, base.y - h * i / 5);
      ctx.lineTo(base.x + w / 2, base.y - h * i / 5); ctx.stroke();
    }
    // arched doorway + slit windows
    if (w > 9) {
      ctx.fillStyle = '#5d4028';
      ctx.beginPath();
      ctx.moveTo(base.x - w * 0.16, base.y); ctx.lineTo(base.x - w * 0.16, base.y - h * 0.16);
      ctx.arc(base.x, base.y - h * 0.16, w * 0.16, Math.PI, 0);
      ctx.lineTo(base.x + w * 0.16, base.y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = lit ? '#ffd94d' : 'rgba(64,88,110,0.9)';
      ctx.fillRect(base.x - w * 0.09, base.y - h * 0.52, w * 0.18, h * 0.11);
    }
    // belfry + spire + weathervane flag
    ctx.fillStyle = '#e2c892'; ctx.fillRect(base.x - w * 0.62, base.y - h * 1.08, w * 1.24, h * 0.10);
    const sp = ctx.createLinearGradient(base.x - w * 0.7, 0, base.x + w * 0.7, 0);
    sp.addColorStop(0, '#d95f43'); sp.addColorStop(1, '#9e3a26');
    ctx.fillStyle = sp;
    poly(ctx, [{ x: base.x - w * 0.72, y: base.y - h * 1.08 }, { x: base.x, y: base.y - h * 1.08 - w * 1.35 },
               { x: base.x + w * 0.72, y: base.y - h * 1.08 }]);
    ctx.fill();
    const tipY = base.y - h * 1.08 - w * 1.35;
    ctx.strokeStyle = '#5b4a33'; ctx.lineWidth = Math.max(1, w * 0.05);
    ctx.beginPath(); ctx.moveTo(base.x, tipY); ctx.lineTo(base.x, tipY - w * 0.5); ctx.stroke();
    const wav = Math.sin(time * 5 + v.x) * w * 0.06;
    ctx.fillStyle = '#ffd23e';
    poly(ctx, [{ x: base.x, y: tipY - w * 0.5 }, { x: base.x + w * 0.62, y: tipY - w * 0.36 + wav },
               { x: base.x, y: tipY - w * 0.2 }]);
    ctx.fill();
    // clock face with hands, lamplit once the village wakes
    const cy = base.y - h * 0.84, cr = Math.max(2.2, w * 0.36);
    if (lit) {
      const g = ctx.createRadialGradient(base.x, cy, 1, base.x, cy, cr * 3.4);
      g.addColorStop(0, 'rgba(255,220,110,0.55)'); g.addColorStop(1, 'rgba(255,220,110,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(base.x, cy, cr * 3.4, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = lit ? '#ffe98a' : '#fffdf4';
    ctx.beginPath(); ctx.arc(base.x, cy, cr, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = Math.max(1, w * 0.055); ctx.stroke();
    if (w > 10) {
      ctx.lineWidth = Math.max(1, w * 0.045);
      ctx.beginPath(); ctx.moveTo(base.x, cy); ctx.lineTo(base.x + cr * 0.45, cy - cr * 0.5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(base.x, cy); ctx.lineTo(base.x - cr * 0.18, cy - cr * 0.78); ctx.stroke();
      ctx.fillStyle = '#6b4a2a'; ctx.beginPath(); ctx.arc(base.x, cy, cr * 0.12, 0, TAU); ctx.fill();
    }
    if (base.fwd < 1600 && w > 10 && base.x > 120 && base.x < 1160) {
      labelQueue.push({ x: base.x, y: base.y + 7, size: clamp(w * 0.6, 13, 19), label: v.name.toUpperCase() });
    }
  }

  // Four tree silhouettes: round oak, pine, poplar, autumn maple.
  function tree(ctx, proj, t) {
    const base = proj.project(t.x, t.y, 0);
    if (!base || base.fwd > 1900 || base.fwd < 62) return;
    if (base.y > 472) return;
    const s = base.s * t.s;
    if (s < 0.32) return;
    ctx.fillStyle = 'rgba(40,70,30,0.30)';
    ctx.beginPath(); ctx.ellipse(base.x + s * 2.4, base.y, s * 6.4, s * 1.7, 0, 0, TAU); ctx.fill();
    const kind = t.seed < 0.45 ? 'oak' : t.seed < 0.68 ? 'pine' : t.seed < 0.86 ? 'poplar' : 'maple';
    ctx.fillStyle = '#6e4a2f';
    ctx.fillRect(base.x - s * 0.75, base.y - s * 5.5, s * 1.5, s * 5.5);
    if (kind === 'pine') {
      const greens = ['#2e7040', '#35804a', '#3f9155'];
      for (let i = 0; i < 3; i++) {
        const wdt = s * (7.4 - i * 1.9), yb = base.y - s * (4.6 + i * 4.4);
        ctx.fillStyle = greens[i];
        poly(ctx, [{ x: base.x - wdt, y: yb }, { x: base.x, y: yb - s * 7.4 }, { x: base.x + wdt, y: yb }]);
        ctx.fill();
      }
    } else if (kind === 'poplar') {
      const g = ctx.createLinearGradient(base.x - s * 3, 0, base.x + s * 3, 0);
      g.addColorStop(0, '#57a24c'); g.addColorStop(1, '#35703a');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(base.x, base.y - s * 12.5, s * 3.1, s * 9.6, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,220,0.35)';
      ctx.beginPath(); ctx.ellipse(base.x - s * 1.1, base.y - s * 14, s * 1.1, s * 6, 0, 0, TAU); ctx.fill();
    } else {
      const cols = kind === 'maple' ? ['#d97c2e', '#e8913c', '#f2a84e'] : ['#35703a', '#42934a', '#5cab58'];
      const blobs = [[0, -11.5, 6.8], [-4.8, -8, 4.8], [4.8, -8, 4.8], [-2.2, -14.5, 4.4], [2.6, -14, 4.2]];
      blobs.forEach(([dx, dy, r], i) => {
        ctx.fillStyle = cols[i % 3];
        ctx.beginPath(); ctx.arc(base.x + dx * s, base.y + dy * s, r * s, 0, TAU); ctx.fill();
      });
      ctx.fillStyle = 'rgba(255,255,220,0.30)';
      ctx.beginPath(); ctx.arc(base.x - s * 2.4, base.y - s * 13.6, s * 2.6, 0, TAU); ctx.fill();
      if (kind === 'oak' && s > 0.9) { // apples
        ctx.fillStyle = '#e8452c';
        for (let i = 0; i < 4; i++) {
          ctx.beginPath();
          ctx.arc(base.x + (hash(t.x, i) - 0.5) * s * 9, base.y - s * (8 + hash(t.y, i) * 6), s * 0.75, 0, TAU);
          ctx.fill();
        }
      }
    }
  }

  // ------------------------------------------------------------ rings
  function ring(ctx, proj, r, kind, time) {
    const c = proj.project(r.x, r.y, r.alt);
    if (!c) return null;
    const rad = r.r * c.s;
    if (rad < 3) return c;
    const pulse = kind === 'active' ? 1 + Math.sin(time * 5) * 0.04 : 1;
    const R = rad * pulse;
    if (kind === 'active') {
      const g = ctx.createRadialGradient(c.x, c.y, R * 0.35, c.x, c.y, R * 1.85);
      g.addColorStop(0, 'rgba(255,200,40,0)');
      g.addColorStop(0.72, 'rgba(255,200,40,0.34)');
      g.addColorStop(1, 'rgba(255,200,40,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, c.y, R * 1.85, 0, TAU); ctx.fill();
      // orbiting sparkles
      for (let i = 0; i < 14; i++) {
        const a = time * 1.5 + i / 14 * TAU;
        const rr = R * (1.08 + Math.sin(time * 3 + i * 2.4) * 0.07);
        const sx = c.x + Math.cos(a) * rr, sy = c.y + Math.sin(a) * rr;
        const ss = clamp(R * 0.045, 1.6, 5) * (0.7 + 0.3 * Math.sin(time * 6 + i));
        ctx.fillStyle = 'rgba(255,240,180,0.95)';
        poly(ctx, [{ x: sx, y: sy - ss * 1.7 }, { x: sx + ss * 0.55, y: sy },
                   { x: sx, y: sy + ss * 1.7 }, { x: sx - ss * 0.55, y: sy }]);
        ctx.fill();
      }
      // inward chevrons top + bottom: "thread me"
      ctx.fillStyle = '#ffb400';
      const ch = clamp(R * 0.16, 6, 22);
      poly(ctx, [{ x: c.x - ch, y: c.y - R - ch * 0.4 }, { x: c.x + ch, y: c.y - R - ch * 0.4 },
                 { x: c.x, y: c.y - R + ch * 0.75 }]); ctx.fill();
      poly(ctx, [{ x: c.x - ch, y: c.y + R + ch * 0.4 }, { x: c.x + ch, y: c.y + R + ch * 0.4 },
                 { x: c.x, y: c.y + R - ch * 0.75 }]); ctx.fill();
    }
    const cols = { active: '#ffb400', next: 'rgba(47,155,232,0.85)',
                   done: 'rgba(90,200,110,0.30)', later: 'rgba(255,255,255,0.34)' };
    ctx.strokeStyle = cols[kind];
    ctx.lineWidth = clamp(rad * (kind === 'active' ? 0.17 : 0.11), 2.4, 16);
    ctx.beginPath(); ctx.arc(c.x, c.y, R, 0, TAU); ctx.stroke();
    if (kind === 'active' || kind === 'next') {
      ctx.strokeStyle = kind === 'active' ? '#fff6d8' : 'rgba(220,242,255,0.8)';
      ctx.lineWidth = clamp(rad * 0.055, 1.4, 5);
      ctx.beginPath(); ctx.arc(c.x, c.y, R, 0, TAU); ctx.stroke();
      ctx.strokeStyle = kind === 'active' ? 'rgba(190,110,0,0.65)' : 'rgba(30,90,150,0.5)';
      ctx.lineWidth = clamp(rad * 0.03, 1, 3);
      ctx.beginPath(); ctx.arc(c.x, c.y, R * 1.09, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.arc(c.x, c.y, R * 0.91, 0, TAU); ctx.stroke();
    }
    if (kind === 'done' && rad > 20) {
      ctx.strokeStyle = 'rgba(70,180,90,0.55)'; ctx.lineWidth = clamp(rad * 0.07, 2, 6);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(c.x - R * 0.34, c.y); ctx.lineTo(c.x - R * 0.08, c.y + R * 0.3);
      ctx.lineTo(c.x + R * 0.4, c.y - R * 0.34); ctx.stroke();
    }
    // pennant flags around the hoop (active + next only, so the
    // course hierarchy reads at a glance)
    if (rad > 24 && (kind === 'active' || kind === 'next')) {
      for (let i = 0; i < 10; i++) {
        const a = i / 10 * TAU + time * (kind === 'active' ? 0.55 : 0.12);
        const fx = c.x + Math.cos(a) * R, fy = c.y + Math.sin(a) * R;
        const fl = R * 0.17, wav = Math.sin(time * 7 + i * 1.9) * R * 0.03;
        ctx.fillStyle = i % 2 ? '#e8452c' : '#fff6dd';
        poly(ctx, [{ x: fx, y: fy },
                   { x: fx + Math.cos(a + 0.55) * fl, y: fy + Math.sin(a + 0.55) * fl + wav },
                   { x: fx + Math.cos(a) * fl * 1.15, y: fy + Math.sin(a) * fl * 1.15 }]);
        ctx.fill();
      }
    }
    return c;
  }

  // ------------------------------------------------------------ plane
  // One detailed wing: gradient canvas, rib shading, aileron split,
  // red tips, concentric roundels, leading-edge highlight.
  function wing(ctx, x, y, w, h) {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#fff6dc'); g.addColorStop(0.55, '#f6e3bb'); g.addColorStop(1, '#dfc491');
    ctx.fillStyle = g; roundRect(ctx, x, y, w, h, h / 2); ctx.fill();
    // rib shading: soft scallops between ribs
    for (let i = 0; i < 16; i++) {
      const rx = x + w * i / 16;
      const rg = ctx.createLinearGradient(rx, 0, rx + w / 16, 0);
      rg.addColorStop(0, 'rgba(150,110,60,0.20)');
      rg.addColorStop(0.5, 'rgba(255,255,255,0.10)');
      rg.addColorStop(1, 'rgba(150,110,60,0.20)');
      ctx.fillStyle = rg; ctx.fillRect(rx, y + 2, w / 16, h - 4);
    }
    // aileron hinge line on the outer panels
    ctx.strokeStyle = 'rgba(140,100,55,0.55)'; ctx.lineWidth = 1.6;
    for (const [ax, aw] of [[x + 46, w * 0.30], [x + w - 46 - w * 0.30, w * 0.30]]) {
      ctx.beginPath(); ctx.moveTo(ax, y + h * 0.68); ctx.lineTo(ax + aw, y + h * 0.68); ctx.stroke();
    }
    // red tips with cream roundels (concentric, like real markings)
    for (const tx of [x, x + w - 46]) {
      const tg = ctx.createLinearGradient(0, y, 0, y + h);
      tg.addColorStop(0, '#e0492f'); tg.addColorStop(1, '#a92e1e');
      ctx.fillStyle = tg; roundRect(ctx, tx, y, 46, h, h / 2); ctx.fill();
      const cxr = tx + 23, cyr = y + h / 2;
      ctx.fillStyle = '#fff1d6'; ctx.beginPath(); ctx.arc(cxr, cyr, h * 0.34, 0, TAU); ctx.fill();
      ctx.fillStyle = '#2f6fb8'; ctx.beginPath(); ctx.arc(cxr, cyr, h * 0.23, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e8452c'; ctx.beginPath(); ctx.arc(cxr, cyr, h * 0.12, 0, TAU); ctx.fill();
    }
    // leading-edge highlight + trailing shadow
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(x + h / 2, y + 2.5); ctx.lineTo(x + w - h / 2, y + 2.5); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,85,45,0.5)';
    ctx.beginPath(); ctx.moveTo(x + h / 2, y + h - 2.5); ctx.lineTo(x + w - h / 2, y + h - 2.5); ctx.stroke();
  }

  // The courier biplane from behind-above, banking: struts, rigging,
  // pilot with streaming scarf, mail sacks, prop disc, nav lights.
  function planeChase(ctx, W, H, p, time, cxFrac = 0.5) {
    const cx = W * cxFrac - p.bank * 44;
    const cy = H * 0.615 - p.pitch * 86 + Math.sin(time * 2.1) * 3;
    const S = H / 480;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-p.bank * 0.72); ctx.scale(S, S);
    // wingtip vortex trails streaming toward the camera
    for (const sx of [-1, 1]) {
      const tg = ctx.createLinearGradient(sx * 168, -40, sx * 196, 128);
      tg.addColorStop(0, 'rgba(255,255,255,0.55)'); tg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = tg; ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        ctx.lineWidth = 3.4 - i;
        ctx.beginPath();
        ctx.moveTo(sx * (166 - i * 7), -42 + i * 5);
        ctx.quadraticCurveTo(sx * (188 - i * 6), 34 + Math.sin(time * 5 + i) * 5, sx * (198 - i * 8), 122);
        ctx.stroke();
      }
    }
    // tailplane + fin with cream stripes and sun disc
    const tailG = ctx.createLinearGradient(0, 56, 0, 90);
    tailG.addColorStop(0, '#e0492f'); tailG.addColorStop(1, '#a92e1e');
    ctx.fillStyle = tailG;
    poly(ctx, [{ x: -70, y: 60 }, { x: 70, y: 60 }, { x: 52, y: 88 }, { x: -52, y: 88 }]); ctx.fill();
    ctx.fillStyle = '#fff1d6'; ctx.fillRect(-70, 60, 140, 7);
    ctx.strokeStyle = 'rgba(120,30,18,0.55)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-58, 76); ctx.lineTo(58, 76); ctx.stroke(); // elevator hinge
    const finG = ctx.createLinearGradient(-9, 0, 9, 0);
    finG.addColorStop(0, '#a92e1e'); finG.addColorStop(0.5, '#e0492f'); finG.addColorStop(1, '#a92e1e');
    ctx.fillStyle = finG;
    poly(ctx, [{ x: -8, y: 88 }, { x: -2, y: 30 }, { x: 4, y: 24 }, { x: 10, y: 88 }]); ctx.fill();
    ctx.fillStyle = '#ffd94d'; ctx.beginPath(); ctx.arc(1, 50, 7.5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff1d6'; ctx.beginPath(); ctx.arc(1, 50, 4, 0, TAU); ctx.fill();
    // lower wing
    wing(ctx, -144, 24, 288, 31);
    // fuselage with panel lines and exhaust stain
    const fg = ctx.createLinearGradient(-27, 0, 27, 0);
    fg.addColorStop(0, '#8f2718'); fg.addColorStop(0.32, '#d63f27');
    fg.addColorStop(0.55, '#ef5a3a'); fg.addColorStop(1, '#8f2718');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(-25, 80); ctx.quadraticCurveTo(-31, 0, -18, -60);
    ctx.quadraticCurveTo(0, -80, 18, -60); ctx.quadraticCurveTo(31, 0, 25, 80);
    ctx.quadraticCurveTo(0, 93, -25, 80); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(110,25,15,0.5)'; ctx.lineWidth = 1.5;
    for (const py of [-34, 18, 62]) {
      ctx.beginPath(); ctx.moveTo(-26, py); ctx.quadraticCurveTo(0, py + 7, 26, py); ctx.stroke();
    }
    ctx.fillStyle = '#fff1d6'; ctx.fillRect(-26, 30, 52, 10); // cream cheatline
    ctx.fillStyle = '#ffd23e'; ctx.fillRect(-26, 40, 52, 3.5);
    // registration letters on the rear fuselage
    ctx.fillStyle = 'rgba(255,241,214,0.92)';
    ctx.font = '900 12px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('DC-24', 0, 73);
    // mail sacks with stitched seams, stamps and straps
    for (const [mx, my, rot] of [[-14, 47, 0.28], [14, 49, -0.28]]) {
      ctx.save(); ctx.translate(mx, my); ctx.rotate(rot);
      const mg = ctx.createRadialGradient(-4, -6, 2, 0, 0, 17);
      mg.addColorStop(0, '#dcb57e'); mg.addColorStop(1, '#b0824a');
      ctx.fillStyle = mg;
      ctx.beginPath(); ctx.ellipse(0, 0, 12.5, 15.5, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(120,85,45,0.7)'; ctx.lineWidth = 1.4; ctx.setLineDash([3, 2.4]);
      ctx.beginPath(); ctx.ellipse(0, 0, 9.5, 12.5, 0, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#fff6dd'; ctx.fillRect(-5, -6, 10, 8);       // address label
      ctx.fillStyle = '#c93a26'; ctx.fillRect(2.5, -5.4, 3.4, 4);   // stamp
      ctx.fillStyle = '#8a6535'; ctx.fillRect(-3.6, -3.4, 5.4, 1.3);
      ctx.fillRect(-3.6, -0.8, 4.2, 1.3);
      ctx.restore();
    }
    ctx.strokeStyle = '#7a5230'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-26, 40); ctx.lineTo(26, 57); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(26, 40); ctx.lineTo(-26, 57); ctx.stroke();
    // cockpit coaming + pilot: helmet, goggles, jacket, streaming scarf
    ctx.fillStyle = '#4a2f1c'; ctx.beginPath(); ctx.ellipse(0, 1, 18.5, 26, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#6e4a2f'; ctx.beginPath(); ctx.ellipse(0, 0, 15.5, 22.5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#7a5230'; // jacket shoulders
    ctx.beginPath(); ctx.ellipse(0, 15, 13.5, 10, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f2c49b'; ctx.beginPath(); ctx.arc(0, -6, 12.8, 0, TAU); ctx.fill(); // face
    ctx.fillStyle = '#e8a87e'; // cheeks
    ctx.beginPath(); ctx.arc(-7, -0.5, 3.4, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(7, -0.5, 3.4, 0, TAU); ctx.fill();
    ctx.fillStyle = '#8a5a33'; // leather helmet cap (top of head only) + ear flaps
    ctx.beginPath(); ctx.ellipse(0, -13.5, 13.2, 8.4, 0, Math.PI, 0); ctx.fill();
    ctx.fillRect(-13.6, -14, 4.8, 13); ctx.fillRect(8.8, -14, 4.8, 13);
    ctx.fillStyle = '#6e4a2f'; ctx.fillRect(-13, -15.4, 26, 3.6); // helmet band
    ctx.fillStyle = '#5d4028'; ctx.fillRect(-13, -10, 26, 4.4); // goggle strap over the eyes
    ctx.fillStyle = '#bfe6f7'; // goggle lenses catching the sky
    ctx.beginPath(); ctx.ellipse(-6.2, -7.8, 5, 3.8, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(6.2, -7.8, 5, 3.8, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#3c2f22'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(-6.2, -7.8, 5, 3.8, 0, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(6.2, -7.8, 5, 3.8, 0, 0, TAU); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(-7.6, -9.2, 1.4, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(4.8, -9.2, 1.4, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#b06a45'; ctx.lineWidth = 1.7; ctx.lineCap = 'round'; // grin
    ctx.beginPath(); ctx.arc(0, 0.5, 4.8, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
    // scarf: two narrow fluttering tails
    for (const [off, col] of [[0, '#ffd23e'], [6, '#ffb400']]) {
      const w1 = Math.sin(time * 9 + off) * 5, w2 = Math.sin(time * 11 + off + 2) * 7;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(7, 5 + off * 0.4);
      ctx.quadraticCurveTo(27, 11 + w1 + off, 43, 27 + w2 + off);
      ctx.quadraticCurveTo(28, 27 + w1, 10, 14 + off * 0.4);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#ffd23e'; ctx.beginPath(); ctx.ellipse(0, 9.5, 10.5, 4.6, 0, 0, TAU); ctx.fill();
    // interplane struts (paired) + rigging wires
    ctx.strokeStyle = 'rgba(70,50,35,0.65)'; ctx.lineWidth = 1.1;
    for (const sx of [-104, -58, 58, 104]) {
      ctx.beginPath(); ctx.moveTo(sx, 28); ctx.lineTo(sx * 1.12 + (sx > 0 ? 16 : -16), -36); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(sx + (sx > 0 ? 14 : -14), 28); ctx.lineTo(sx * 1.12, -36); ctx.stroke();
    }
    ctx.strokeStyle = '#8a5a33'; ctx.lineCap = 'round';
    for (const sx of [-104, -58, 58, 104]) {
      ctx.lineWidth = 4.6;
      ctx.beginPath(); ctx.moveTo(sx, 30); ctx.lineTo(sx * 1.12, -38); ctx.stroke();
      ctx.strokeStyle = '#a8743f'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(sx - 1, 30); ctx.lineTo(sx * 1.12 - 1, -38); ctx.stroke();
      ctx.strokeStyle = '#8a5a33';
    }
    // cabane struts to the fuselage
    ctx.lineWidth = 4;
    for (const sx of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(sx * 13, -28); ctx.lineTo(sx * 34, -50); ctx.stroke();
    }
    // upper wing, widest and sunlit
    wing(ctx, -178, -56, 356, 35);
    // navigation lights: red port, green starboard, blinking tail strobe
    const blink = (time % 1.1) < 0.12;
    for (const [lx, col] of [[-176, '#ff3b26'], [176, '#37e07a']]) {
      const g = ctx.createRadialGradient(lx, -38, 0, lx, -38, 15);
      g.addColorStop(0, col); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.globalAlpha = 0.75; ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(lx, -38, 15, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(lx, -38, 3.6, 0, TAU); ctx.fill();
    }
    if (blink) {
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath(); ctx.arc(0, 90, 4.4, 0, TAU); ctx.fill();
    }
    // nose, exhaust stubs and the spinning prop disc
    ctx.fillStyle = '#7d2113'; ctx.beginPath(); ctx.ellipse(0, -68, 17, 14, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#5d4028';
    ctx.fillRect(-21, -62, 7, 4.4); ctx.fillRect(14, -62, 7, 4.4);
    ctx.save(); ctx.translate(0, -74);
    ctx.fillStyle = 'rgba(120,90,60,0.20)';
    ctx.beginPath(); ctx.ellipse(0, 0, 66, 15, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(120,90,60,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, 66, 15, 0, 0, TAU); ctx.stroke();
    ctx.rotate(time * 38);
    ctx.fillStyle = 'rgba(90,60,35,0.62)';
    ctx.beginPath(); ctx.ellipse(0, 0, 64, 6.4, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,210,62,0.85)';
    ctx.beginPath(); ctx.ellipse(-58, 0, 7, 5.4, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(58, 0, 7, 5.4, 0, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffd23e'; ctx.beginPath(); ctx.arc(0, -74, 6.4, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(-2, -76, 2.4, 0, TAU); ctx.fill();
    ctx.restore();
    return { x: cx, y: cy };
  }

  // ---------------------------------------------------------- cockpit
  function gauge(ctx, x, y, r, label, value, frac, danger) {
    // label plate ABOVE the dial: the needle can never cross the text
    ctx.font = `900 ${Math.max(10, r * 0.34)}px system-ui, sans-serif`;
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = '#2c1e12';
    roundRect(ctx, x - tw / 2 - 8, y - r - Math.max(15, r * 0.52), tw + 16, Math.max(15, r * 0.46), 6);
    ctx.fill();
    ctx.strokeStyle = '#c9a45c'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.fillStyle = '#ffd94d'; ctx.textAlign = 'center';
    ctx.fillText(label, x, y - r - Math.max(15, r * 0.52) + Math.max(15, r * 0.46) - 4);
    // brass bezel + glass face
    const bg = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.2, x, y, r);
    bg.addColorStop(0, '#e8c98a'); bg.addColorStop(0.8, '#b08a4a'); bg.addColorStop(1, '#7d5f30');
    ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    const fg2 = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.15, x, y, r * 0.88);
    fg2.addColorStop(0, '#2b3a4a'); fg2.addColorStop(1, '#141e28');
    ctx.fillStyle = fg2; ctx.beginPath(); ctx.arc(x, y, r * 0.88, 0, TAU); ctx.fill();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
      const major = i % 5 === 0;
      ctx.strokeStyle = danger && i <= 2 ? '#ff6a4a' : '#e8e2d0';
      ctx.lineWidth = major ? 2.6 : 1.4;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * (major ? 0.66 : 0.72), y + Math.sin(a) * r * (major ? 0.66 : 0.72));
      ctx.lineTo(x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82); ctx.stroke();
    }
    // needle with counterweight tail
    const na = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
    ctx.strokeStyle = '#ffb400'; ctx.lineCap = 'round'; ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(na) * r * 0.2, y - Math.sin(na) * r * 0.2);
    ctx.lineTo(x + Math.cos(na) * r * 0.68, y + Math.sin(na) * r * 0.68); ctx.stroke();
    ctx.fillStyle = '#ffd94d'; ctx.beginPath(); ctx.arc(x, y, r * 0.11, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#7d5f30'; ctx.lineWidth = 1.2; ctx.stroke();
    // value readout low in the dial, clear of the needle hub
    ctx.fillStyle = '#ffffff'; ctx.font = `900 ${Math.max(12, r * 0.44)}px system-ui, sans-serif`;
    ctx.fillText(value, x, y + r * 0.72);
    // glass reflection
    ctx.fillStyle = 'rgba(255,255,255,0.13)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.34, y - r * 0.44, r * 0.42, r * 0.2, -0.6, 0, TAU); ctx.fill();
  }

  function cockpit(ctx, W, H, p, time, state) {
    // lower wing roots with ribs and roundel halves
    for (const sx of [-1, 1]) {
      const x0 = sx < 0 ? 0 : W, x1 = W * (sx < 0 ? 0.30 : 0.70);
      const g = ctx.createLinearGradient(0, H * 0.72, 0, H);
      g.addColorStop(0, '#fdf0d2'); g.addColorStop(1, '#dfc491');
      ctx.fillStyle = g;
      poly(ctx, [{ x: x0, y: H * 0.855 }, { x: x1, y: H * 0.715 },
                 { x: x1, y: H * 0.80 }, { x: x0, y: H }]); ctx.fill();
      ctx.strokeStyle = 'rgba(150,110,60,0.45)'; ctx.lineWidth = 1.6;
      for (let i = 1; i < 6; i++) {
        const t = i / 6;
        ctx.beginPath();
        ctx.moveTo(lerp(x0, x1, t), lerp(H * 0.855, H * 0.715, t));
        ctx.lineTo(lerp(x0, x1, t), lerp(H, H * 0.80, t)); ctx.stroke();
      }
      ctx.fillStyle = '#c93a26';
      const tx = sx < 0 ? 0 : W * 0.93;
      poly(ctx, [{ x: tx, y: sx < 0 ? H * 0.855 : H * 0.855 },
                 { x: tx + (sx < 0 ? W * 0.07 : W * 0.07), y: H * 0.822 },
                 { x: tx + (sx < 0 ? W * 0.07 : W * 0.07), y: H * 0.935 },
                 { x: tx, y: H }]); ctx.fill();
    }
    // nose cowling with panel seams + prop disc
    const ng = ctx.createLinearGradient(W * 0.42, 0, W * 0.58, 0);
    ng.addColorStop(0, '#8f2718'); ng.addColorStop(0.5, '#e0492f'); ng.addColorStop(1, '#8f2718');
    ctx.fillStyle = ng;
    ctx.beginPath();
    ctx.moveTo(W * 0.435, H * 0.79); ctx.quadraticCurveTo(W / 2, H * 0.585, W * 0.565, H * 0.79);
    ctx.lineTo(W * 0.585, H * 0.87); ctx.lineTo(W * 0.415, H * 0.87); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(110,25,15,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(W * 0.47, H * 0.86); ctx.quadraticCurveTo(W / 2, H * 0.63, W * 0.53, H * 0.86); ctx.stroke();
    ctx.fillStyle = '#fff1d6'; ctx.fillRect(W * 0.492, H * 0.70, W * 0.016, H * 0.10);
    ctx.save(); ctx.translate(W / 2, H * 0.655);
    ctx.fillStyle = 'rgba(120,90,60,0.16)';
    ctx.beginPath(); ctx.ellipse(0, 0, W * 0.135, H * 0.055, 0, 0, TAU); ctx.fill();
    ctx.rotate(time * 38);
    ctx.fillStyle = 'rgba(90,60,35,0.5)';
    ctx.beginPath(); ctx.ellipse(0, 0, W * 0.13, 7.5, 0, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffd23e'; ctx.beginPath(); ctx.arc(W / 2, H * 0.655, 9.5, 0, TAU); ctx.fill();
    // wooden dashboard: planks, grain, brass rivets, leather coaming
    const dashTop = H * 0.745;
    const dg = ctx.createLinearGradient(0, dashTop, 0, H);
    dg.addColorStop(0, '#6e4a2f'); dg.addColorStop(0.25, '#5d4028'); dg.addColorStop(1, '#3c2a18');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.moveTo(W * 0.135, H); ctx.quadraticCurveTo(W / 2, dashTop - H * 0.075, W * 0.865, H);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(40,26,14,0.55)'; ctx.lineWidth = 1.6;
    for (let i = 0; i < 7; i++) {
      const t = i / 6, x = lerp(W * 0.17, W * 0.83, t);
      ctx.beginPath(); ctx.moveTo(x, H);
      ctx.quadraticCurveTo(x + (W / 2 - x) * 0.12, H * 0.85, x + (W / 2 - x) * 0.05, dashTop + 16);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,220,170,0.20)'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W * 0.15, H * 0.965); ctx.quadraticCurveTo(W / 2, dashTop - H * 0.045, W * 0.85, H * 0.965);
    ctx.stroke();
    ctx.fillStyle = '#c9a45c';
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const x = lerp(W * 0.185, W * 0.815, t);
      const y = H * 0.795 - Math.sin(t * Math.PI) * H * 0.052;
      ctx.beginPath(); ctx.arc(x, y, 2.6, 0, TAU); ctx.fill();
    }
    // gauges: big, labelled above, values clear of needles
    const comp = DCFlight.compass(p.heading);
    gauge(ctx, W * 0.335, H * 0.885, H * 0.082, 'ALT', `${Math.round(p.alt)}m`, clamp(p.alt / 300, 0, 1));
    gauge(ctx, W * 0.50, H * 0.862, H * 0.096, 'SPEED', `${Math.round(p.speed * 3.6)}`, clamp(p.speed / 75, 0, 1));
    gauge(ctx, W * 0.665, H * 0.885, H * 0.082, 'HDG', `${comp.deg}°${comp.name}`, comp.deg / 360);
    gauge(ctx, W * 0.222, H * 0.912, H * 0.058, 'FUEL', `${Math.round(p.fuel)}`,
      clamp(p.fuel / DCFlight.specs(state.tiers).fuelCap, 0, 1), p.fuel < 22);
    gauge(ctx, W * 0.778, H * 0.912, H * 0.058, 'HULL', `${Math.round(100 - p.damage)}`,
      clamp(1 - p.damage / 100, 0, 1), p.damage > 60);
    // yoke between the pilot's hands, tilting with bank
    ctx.save(); ctx.translate(W / 2, H * 1.005); ctx.rotate(-p.bank * 0.55);
    ctx.strokeStyle = '#2c1e12'; ctx.lineWidth = 11; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, H * 0.115, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(0, 0, H * 0.115, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    ctx.fillStyle = '#c9a45c'; ctx.beginPath(); ctx.arc(0, -H * 0.115, 7, 0, TAU); ctx.fill();
    ctx.restore();
    // windshield frame: double posts, centre bar, glass streaks
    ctx.strokeStyle = 'rgba(52,36,22,0.95)'; ctx.lineWidth = 13; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(W * 0.145, H); ctx.lineTo(W * 0.225, H * 0.285);
    ctx.quadraticCurveTo(W / 2, H * 0.145, W * 0.775, H * 0.285); ctx.lineTo(W * 0.855, H); ctx.stroke();
    ctx.strokeStyle = 'rgba(150,110,70,0.8)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(W * 0.158, H); ctx.lineTo(W * 0.236, H * 0.29);
    ctx.quadraticCurveTo(W / 2, H * 0.158, W * 0.764, H * 0.29); ctx.lineTo(W * 0.842, H); ctx.stroke();
    ctx.strokeStyle = 'rgba(52,36,22,0.85)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(W / 2, H * 0.175); ctx.lineTo(W / 2, H * 0.30); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    poly(ctx, [{ x: W * 0.30, y: H * 0.24 }, { x: W * 0.40, y: H * 0.20 },
               { x: W * 0.33, y: H * 0.62 }, { x: W * 0.25, y: H * 0.64 }]); ctx.fill();
    poly(ctx, [{ x: W * 0.66, y: H * 0.20 }, { x: W * 0.71, y: H * 0.21 },
               { x: W * 0.65, y: H * 0.55 }, { x: W * 0.61, y: H * 0.54 }]); ctx.fill();
  }

  // -------------------------------------------------------------- HUD
  // Slim warm-translucent panels: the valley stays the star.
  function panel(ctx, x, y, w, h, r = 12, alpha = 0.66) {
    ctx.fillStyle = `rgba(26,42,38,${alpha})`;
    roundRect(ctx, x, y, w, h, r); ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,200,0.38)'; ctx.lineWidth = 1.4; ctx.stroke();
  }
  function pill(ctx, x, y, lines, align = 'left') {
    ctx.font = '800 17px system-ui, sans-serif';
    const w = Math.max(...lines.map((l) => {
      ctx.font = `${l.bold ? '800' : '600'} ${l.size || 15}px system-ui, sans-serif`;
      return ctx.measureText(l.text).width;
    })) + 24;
    const h = lines.length * 21 + 12;
    const px = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    panel(ctx, px, y, w, h);
    lines.forEach((l, i) => {
      ctx.font = `${l.bold ? '800' : '600'} ${l.size || 15}px system-ui, sans-serif`;
      ctx.fillStyle = l.color || '#fff6dd';
      ctx.textAlign = align === 'center' ? 'center' : 'left';
      ctx.fillText(l.text, align === 'center' ? x : px + 12, y + 23 + i * 21);
    });
    return { x: px, y, w, h };
  }

  function bar(ctx, x, y, w, frac, col, label) {
    panel(ctx, x, y, w, 23, 8);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    roundRect(ctx, x + 48, y + 5.5, w - 56, 12, 6); ctx.fill();
    ctx.fillStyle = col;
    roundRect(ctx, x + 48, y + 5.5, Math.max(6, (w - 56) * clamp(frac, 0, 1)), 12, 6); ctx.fill();
    ctx.fillStyle = '#fff6dd'; ctx.font = '800 12px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(label, x + 8, y + 16);
  }

  // Parchment valley chart: fields, river, lit villages, ring course.
  function minimap(ctx, x, y, w, h, state) {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#f3e6c2'); g.addColorStop(1, '#e4d2a4');
    ctx.fillStyle = g; roundRect(ctx, x, y, w, h, 12); ctx.fill();
    ctx.strokeStyle = '#a8845a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.save(); roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 10); ctx.clip();
    const mx = (wx) => x + 8 + (wx / 4000) * (w - 16);
    const my = (wy) => y + h - 8 - (wy / 4000) * (h - 16);
    // field patchwork
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = ['rgba(140,190,95,0.5)', 'rgba(200,190,105,0.5)', 'rgba(110,175,85,0.5)'][i % 3];
      ctx.fillRect(x + hash(i, 3) * w, y + hash(i, 5) * h, 22 + hash(i, 7) * 30, 13 + hash(i, 9) * 18);
    }
    ctx.strokeStyle = '#3f9fd8'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.beginPath();
    for (let wy = 200; wy <= 3900; wy += 130) {
      const px = mx(DCWorld.riverX(wy)), py = my(wy);
      wy === 200 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.strokeStyle = '#fff8e6'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(mx(2000), my(380)); ctx.lineTo(mx(2000), my(920)); ctx.stroke();
    DCWorld.VILLAGES.forEach((v, i) => {
      if (state.lit[i]) {
        const gg = ctx.createRadialGradient(mx(v.x), my(v.y), 0, mx(v.x), my(v.y), 11);
        gg.addColorStop(0, 'rgba(255,200,60,0.85)'); gg.addColorStop(1, 'rgba(255,200,60,0)');
        ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(mx(v.x), my(v.y), 11, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = state.lit[i] ? '#ffb400' : '#b09a72';
      ctx.beginPath(); ctx.arc(mx(v.x), my(v.y), 3.8, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#7a5f38'; ctx.lineWidth = 1; ctx.stroke();
    });
    state.rings.forEach((r, i) => {
      ctx.strokeStyle = r.lit ? '#4da653' : i === state.activeRing ? '#e08a00' : '#7ab5d8';
      ctx.lineWidth = i === state.activeRing ? 2.6 : 1.8;
      ctx.beginPath(); ctx.arc(mx(r.x), my(r.y), 4.6, 0, TAU); ctx.stroke();
    });
    const p = state.plane;
    ctx.save(); ctx.translate(mx(p.x), my(p.y)); ctx.rotate(p.heading);
    ctx.fillStyle = '#e8452c'; ctx.strokeStyle = '#fff6dd'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, -8.5); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.restore();
    ctx.fillStyle = '#7a5f38'; ctx.font = '900 11px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('VALLEY', x + 10, y + 16);
    // compass rose corner
    ctx.fillStyle = '#a8542f'; ctx.font = '900 12px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('N', x + w - 14, y + 17);
    poly(ctx, [{ x: x + w - 14, y: y + 20 }, { x: x + w - 18, y: y + 30 }, { x: x + w - 10, y: y + 30 }]);
    ctx.fill();
  }

  function hud(ctx, W, H, state, time) {
    const p = state.plane, comp = DCFlight.compass(p.heading);
    pill(ctx, 12, 10, [
      { text: state.sortie.title.toUpperCase(), bold: true, size: 16.5, color: '#ffd94d' },
      { text: state.objectiveText, size: 13.5 },
    ]);
    // DAWN meter: sun dial that rises with every ring
    const dx = W / 2;
    panel(ctx, dx - 96, 10, 192, 50, 13);
    ctx.strokeStyle = '#ffb400'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(dx - 54, 48, 21, Math.PI, 0); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,180,0,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(dx - 79, 48); ctx.lineTo(dx - 29, 48); ctx.stroke();
    const sa = Math.PI + state.dawn * Math.PI;
    const sxp = dx - 54 + Math.cos(sa) * 21, syp = 48 + Math.sin(sa) * 21;
    const sg = ctx.createRadialGradient(sxp, syp, 0, sxp, syp, 15);
    sg.addColorStop(0, 'rgba(255,220,110,0.9)'); sg.addColorStop(1, 'rgba(255,220,110,0)');
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sxp, syp, 15, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffd94d'; ctx.beginPath(); ctx.arc(sxp, syp, 7, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff6dd'; ctx.font = '800 13px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('DAWN', dx - 18, 31);
    ctx.font = '900 19px system-ui, sans-serif'; ctx.fillStyle = '#ffd94d';
    ctx.fillText(`${Math.round(state.dawn * 100)}%`, dx - 18, 53);
    pill(ctx, W - 12, 10, [
      { text: `SCORE ${state.score}`, bold: true, size: 17, color: '#ffd94d' },
      { text: `COMBO ×${state.combo}   ${state.timerText}`, size: 13.5 },
    ], 'right');
    if (state.camera === 'chase') {
      // three instrument chips: label small, number huge
      const chips = [
        ['ALT', `${Math.round(p.alt)} m`, '#fff6dd'],
        ['SPEED', `${Math.round(p.speed * 3.6)}`, '#aee6ff'],
        ['HDG', `${comp.deg}° ${comp.name}`, '#ffd9a0'],
      ];
      chips.forEach(([label, value, col], i) => {
        const x = 12 + i * 122, y = H - 62;
        panel(ctx, x, y, 114, 50, 11);
        ctx.fillStyle = 'rgba(255,246,221,0.75)';
        ctx.font = '800 11px system-ui, sans-serif'; ctx.textAlign = 'left';
        ctx.fillText(label + (label === 'SPEED' ? ' km/h' : ''), x + 11, y + 17);
        ctx.fillStyle = col; ctx.font = '900 23px system-ui, sans-serif';
        ctx.fillText(value, x + 11, y + 42);
      });
    }
    const fuelFrac = p.fuel / DCFlight.specs(state.tiers).fuelCap;
    minimap(ctx, W - 182, H - 168, 170, 104, state);
    bar(ctx, W - 182, H - 58, 170, fuelFrac, fuelFrac < 0.22 ? '#ff5a3c' : '#ffb400', 'FUEL');
    bar(ctx, W - 182, H - 31, 170, 1 - p.damage / 100, p.damage > 60 ? '#ff5a3c' : '#6fe07f', 'HULL');
    if (p.stalled) {
      ctx.fillStyle = Math.sin(time * 10) > 0 ? '#ff3b26' : '#c22a18';
      roundRect(ctx, W / 2 - 92, 72, 184, 40, 12); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = '900 24px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('⚠ STALL', W / 2, 100);
    }
    if (state.message && time < state.messageUntil) {
      ctx.font = '900 27px system-ui, sans-serif'; ctx.textAlign = 'center';
      const tw = ctx.measureText(state.message).width;
      panel(ctx, W / 2 - tw / 2 - 20, H * 0.225, tw + 40, 44, 13);
      ctx.fillStyle = '#ffd94d'; ctx.fillText(state.message, W / 2, H * 0.225 + 31);
    }
    // Throttle rail, inset from the left edge. HUD is drawn last, and
    // these two panels are near-opaque so a foreground tower/house at
    // the frame edge can never bleed through and swallow the THR bar.
    const railX = 20, railW = 30, railY = H * 0.36, railH = H * 0.27;
    panel(ctx, railX - 5, railY - 30, railW + 10, 24, 8, 0.94);
    ctx.fillStyle = '#ffd94d'; ctx.font = '900 13.5px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('THR', railX + railW / 2, railY - 13);
    panel(ctx, railX, railY, railW, railH, 10, 0.94);
    const th = railH - 12;
    const tg = ctx.createLinearGradient(0, railY + railH, 0, railY);
    tg.addColorStop(0, '#ff8a3c'); tg.addColorStop(1, '#ffd94d');
    ctx.fillStyle = tg;
    roundRect(ctx, railX + 6, railY + 6 + th * (1 - p.throttle), railW - 12,
      Math.max(4, th * p.throttle), 7);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,246,221,0.5)'; ctx.lineWidth = 1.4;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(railX + 3, railY + railH * i / 4); ctx.lineTo(railX + 10, railY + railH * i / 4);
      ctx.stroke();
    }
  }

  // Edge arrow + distance toward the active objective.
  function objectiveArrow(ctx, W, H, proj, state) {
    const target = state.objective;
    if (!target) return;
    const p = state.plane;
    const dist = Math.round(Math.hypot(p.x - target.x, p.y - target.y, p.alt - (target.alt || 0)));
    const c = proj.project(target.x, target.y, target.alt || 0);
    const onScreen = c && c.x > 90 && c.x < W - 90 && c.y > 96 && c.y < H - 96;
    if (onScreen) {
      const below = c.y + (target.r ? target.r * c.s : 26) + 12;
      // The runway pill steps right of the strip centre so it never
      // sits on the chase plane's wing on final approach.
      const pillX = c.x + (target.label === 'RUNWAY' ? 92 : 0);
      pill(ctx, clamp(pillX, 110, W - 110), clamp(below, 76, H - 74),
        [{ text: `${target.label} ${dist} m`, bold: true, size: 15, color: '#ffd94d' }], 'center');
      return;
    }
    const bearing = Math.atan2(target.x - p.x, target.y - p.y);
    let rel = bearing - p.heading;
    while (rel > Math.PI) rel -= TAU;
    while (rel < -Math.PI) rel += TAU;
    const ax = W / 2 + Math.sin(rel) * W * 0.35;
    const ay = Math.abs(rel) > 2.2 ? H - 140 : 122;
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(rel);
    ctx.fillStyle = '#ffb400'; ctx.strokeStyle = 'rgba(120,70,0,0.7)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -21); ctx.lineTo(15, 13); ctx.lineTo(0, 4); ctx.lineTo(-15, 13);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    pill(ctx, ax, ay + 22, [{ text: `${target.label} ${dist} m`, bold: true, size: 15, color: '#ffd94d' }], 'center');
  }

  // ---------------------------------------------------- mission board
  // A clean full-screen board: no flight HUD, no scenery bleeding in.
  // Upgrade cards sit at x=28+i*206, y=372, 198x76 (main.js clicks).
  function board(ctx, W, H, state, time) {
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#fdf3d8'); bg.addColorStop(1, '#f3dfae');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // dawn arcs decoration, top-right
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = `rgba(232,144,60,${0.30 - i * 0.06})`;
      ctx.lineWidth = 10;
      ctx.beginPath(); ctx.arc(W - 60, 30, 70 + i * 34, Math.PI * 0.35, Math.PI * 0.95); ctx.stroke();
    }
    ctx.strokeStyle = '#c93a26'; ctx.lineWidth = 4;
    roundRect(ctx, 10, 10, W - 20, H - 20, 20); ctx.stroke();
    ctx.strokeStyle = 'rgba(201,58,38,0.35)'; ctx.lineWidth = 1.6;
    roundRect(ctx, 17, 17, W - 34, H - 34, 16); ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#8f2718'; ctx.font = '900 33px system-ui, sans-serif';
    ctx.fillText('DAWNLIGHT COURIER', 34, 56);
    ctx.fillStyle = '#5b4a33'; ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillText('Thread the sky-rings — every ring wakes a village', 34, 80);
    // stamps + dawn pills, top right
    const doneCount = Object.keys(state.completed).filter((k) => state.completed[k]).length;
    for (const [label, value, x] of [['STAMPS', `${state.stamps}`, W - 330],
                                     ['DAWN', `${Math.round(state.dawn * 100)}%`, W - 205],
                                     ['SORTIES', `${doneCount}/24`, W - 92]]) {
      ctx.fillStyle = '#fff8e6'; roundRect(ctx, x, 30, 108, 48, 12); ctx.fill();
      ctx.strokeStyle = '#d8b98a'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = '#8a6a45'; ctx.font = '800 11px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(label, x + 54, 48);
      ctx.fillStyle = '#8f2718'; ctx.font = '900 21px system-ui, sans-serif';
      ctx.fillText(value, x + 54, 71);
    }
    ctx.textAlign = 'left';

    // left column: valley chart with lit villages + progress
    const lx = 34, ly = 100, lw = 300, lh = 178;
    const cg = ctx.createLinearGradient(0, ly, 0, ly + lh);
    cg.addColorStop(0, '#bfe3f2'); cg.addColorStop(0.4, '#e9efc8'); cg.addColorStop(1, '#a9cf7e');
    ctx.fillStyle = cg; roundRect(ctx, lx, ly, lw, lh, 14); ctx.fill();
    ctx.strokeStyle = '#a8845a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.save(); roundRect(ctx, lx + 2, ly + 2, lw - 4, lh - 4, 12); ctx.clip();
    const mx = (wx) => lx + 14 + (wx / 4000) * (lw - 28);
    const my = (wy) => ly + lh - 14 - (wy / 4000) * (lh - 28);
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = ['rgba(140,190,95,0.55)', 'rgba(215,200,110,0.55)', 'rgba(110,175,85,0.55)'][i % 3];
      ctx.fillRect(lx + hash(i, 21) * lw, ly + hash(i, 23) * lh, 30 + hash(i, 25) * 44, 16 + hash(i, 27) * 24);
    }
    ctx.strokeStyle = '#3f9fd8'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.beginPath();
    for (let wy = 200; wy <= 3900; wy += 130) {
      const px = mx(DCWorld.riverX(wy)), py = my(wy);
      wy === 200 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.strokeStyle = '#fff8e6'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(mx(2000), my(380)); ctx.lineTo(mx(2000), my(920)); ctx.stroke();
    DCWorld.VILLAGES.forEach((v, i) => {
      if (state.lit[i]) {
        const gg = ctx.createRadialGradient(mx(v.x), my(v.y), 0, mx(v.x), my(v.y), 20);
        gg.addColorStop(0, 'rgba(255,200,60,0.9)'); gg.addColorStop(1, 'rgba(255,200,60,0)');
        ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(mx(v.x), my(v.y), 20, 0, TAU); ctx.fill();
      }
      // tiny house glyph: roof + walls
      ctx.fillStyle = state.lit[i] ? '#ffd94d' : '#e8dcc0';
      ctx.fillRect(mx(v.x) - 5, my(v.y) - 2, 10, 8);
      ctx.fillStyle = '#c94f38';
      poly(ctx, [{ x: mx(v.x) - 7, y: my(v.y) - 2 }, { x: mx(v.x), y: my(v.y) - 10 },
                 { x: mx(v.x) + 7, y: my(v.y) - 2 }]); ctx.fill();
      // Labels alternate sides of the glyph (west-bank villages label
      // left, east-bank right) so neighbouring names never stack, and
      // each sits on a cream backing so the river/fields can't strike
      // through the text.
      const west = ['Emberford', 'Millow', 'Larkspur', 'Quillhaven'].includes(v.name);
      ctx.font = '800 11px system-ui, sans-serif';
      const tw = ctx.measureText(v.name).width;
      const tx = west ? mx(v.x) - 11 - tw : mx(v.x) + 11;
      ctx.fillStyle = 'rgba(253,243,216,0.88)';
      roundRect(ctx, tx - 3, my(v.y) - 8, tw + 6, 15, 4); ctx.fill();
      ctx.fillStyle = '#5b4a33'; ctx.textAlign = 'left';
      ctx.fillText(v.name, tx, my(v.y) + 4);
    });
    ctx.restore();
    ctx.fillStyle = '#7a5f38'; ctx.font = '900 12px system-ui, sans-serif';
    ctx.fillText('THE VALLEY AT DAWN', lx + 12, ly + 20);
    // progress bar under the chart
    ctx.fillStyle = '#5b4a33'; ctx.font = '800 13px system-ui, sans-serif';
    ctx.fillText(`24 sorties · 8 villages · 18 upgrades`, lx, ly + lh + 24);
    ctx.fillStyle = 'rgba(140,110,70,0.3)'; roundRect(ctx, lx, ly + lh + 32, lw, 13, 7); ctx.fill();
    const pg = ctx.createLinearGradient(lx, 0, lx + lw, 0);
    pg.addColorStop(0, '#ffb400'); pg.addColorStop(1, '#ff8a3c');
    ctx.fillStyle = pg;
    roundRect(ctx, lx, ly + lh + 32, Math.max(13, lw * doneCount / 24), 13, 7); ctx.fill();
    ctx.fillStyle = '#5b4a33'; ctx.font = '700 12.5px system-ui, sans-serif';
    ctx.fillText('Keys 1–3 pick mission · Enter fly · C camera', lx, ly + lh + 62);

    // right: sortie grid, 8 village rows x 3 mission columns
    const gx = 356, gy = 100, colW = 256, rowH = 29.5;
    DCWorld.MISSION_TYPES.forEach((m, i) => {
      const x = gx + 108 + i * colW;
      ctx.fillStyle = i === 0 ? '#c93a26' : i === 1 ? '#2f7fb8' : '#4da653';
      roundRect(ctx, x, gy, colW - 14, 26, 9); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = '900 14px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(m.label.toUpperCase(), x + (colW - 14) / 2, gy + 18);
    });
    ctx.textAlign = 'left';
    DCWorld.VILLAGES.forEach((v, vi) => {
      const y = gy + 34 + vi * rowH;
      if (vi % 2 === 0) {
        ctx.fillStyle = 'rgba(255,248,230,0.65)';
        roundRect(ctx, gx - 6, y - 3, 108 + colW * 3 - 8, rowH - 3, 8); ctx.fill();
      }
      ctx.fillStyle = state.lit[vi] ? '#ffb400' : '#c8b490';
      ctx.beginPath(); ctx.arc(gx + 7, y + 11, 5.5, 0, TAU); ctx.fill();
      ctx.fillStyle = '#3c2f22'; ctx.font = '800 14.5px system-ui, sans-serif';
      ctx.fillText(v.name, gx + 19, y + 17);
      for (let mi = 0; mi < 3; mi++) {
        const idx = vi * 3 + mi, x = gx + 108 + mi * colW;
        const done = state.completed[idx], open = idx <= state.unlocked;
        const current = idx === state.sortie.index;
        ctx.fillStyle = done ? '#dff2d8' : open ? '#fff3d9' : 'rgba(216,203,178,0.5)';
        roundRect(ctx, x, y, colW - 14, 24, 8); ctx.fill();
        ctx.strokeStyle = current ? '#c93a26' : done ? '#57b84e' : open ? '#ffb400' : '#c8b490';
        ctx.lineWidth = current ? 2.6 : 1.6; ctx.stroke();
        ctx.fillStyle = done ? '#57b84e' : open ? '#ffb400' : '#c8b490';
        ctx.beginPath(); ctx.arc(x + 15, y + 12, 8.5, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.font = '900 11px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(done ? '✓' : open ? '▶' : '·', x + 15, y + 16);
        ctx.textAlign = 'left';
        ctx.fillStyle = open || done ? '#3c2f22' : '#9a8a72';
        ctx.font = '700 13px system-ui, sans-serif';
        const s = DCWorld.SORTIES[idx];
        ctx.fillText(done ? 'Delivered' : open ? (current ? 'Flying now' : 'Ready') : 'Locked', x + 30, y + 17);
        ctx.fillStyle = '#8a6a45'; ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'right';
        ctx.fillText(s.type === 'mail' ? 'beacon drop' : `${s.ringCount} rings`, x + colW - 26, y + 17);
        ctx.textAlign = 'left';
      }
    });

    // upgrades: six part cards across the bottom
    const uy = 372;
    ctx.fillStyle = '#8f2718'; ctx.font = '900 15px system-ui, sans-serif';
    ctx.fillText('UPGRADES — click to fit next tier', 34, uy - 12);
    const glyphs = { engine: ['E', '#c93a26'], wing: ['W', '#2f7fb8'], tank: ['F', '#e08a00'],
                     armor: ['H', '#4da653'], rudder: ['R', '#8a5a8e'], lamp: ['L', '#d9a400'] };
    DCWorld.PARTS.forEach((part, i) => {
      const x = 28 + i * 206, y = uy, w = 198, h = 76;
      const tier = state.tiers[part.id] || 0;
      ctx.fillStyle = '#fff8e6'; roundRect(ctx, x, y, w, h, 12); ctx.fill();
      ctx.strokeStyle = tier >= 3 ? '#57b84e' : '#d8b98a'; ctx.lineWidth = 2; ctx.stroke();
      const [letter, col] = glyphs[part.id] || ['•', '#8a6a45'];
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x + 24, y + 24, 13, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = '900 14px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(letter, x + 24, y + 29);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#3c2f22'; ctx.font = '900 15.5px system-ui, sans-serif';
      ctx.fillText(part.label, x + 42, y + 28);
      for (let d = 0; d < 3; d++) {
        ctx.fillStyle = d < tier ? '#ffb400' : 'rgba(180,155,115,0.45)';
        ctx.beginPath(); ctx.arc(x + 48 + d * 17, y + 42, 6, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#a8845a'; ctx.lineWidth = 1.2; ctx.stroke();
      }
      ctx.fillStyle = '#8a6a45'; ctx.font = '700 12.5px system-ui, sans-serif';
      ctx.fillText(tier >= 3 ? `${part.tiers[2]} · fitted` : `${part.tiers[tier]} · ${120 * (tier + 1)} stamps`,
        x + 12, y + 66);
    });
  }

  function endCard(ctx, W, H, state) {
    ctx.fillStyle = 'rgba(20,30,28,0.45)'; ctx.fillRect(0, 0, W, H);
    const cw = 480, ch = 256, cx = W / 2 - cw / 2, cy = H / 2 - ch / 2;
    ctx.fillStyle = 'rgba(255,248,230,0.98)'; roundRect(ctx, cx, cy, cw, ch, 20); ctx.fill();
    ctx.strokeStyle = state.plane.crashed ? '#c22a18' : '#57b84e'; ctx.lineWidth = 4; ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8f2718'; ctx.font = '900 34px system-ui, sans-serif';
    ctx.fillText(state.endTitle, W / 2, cy + 56);
    ctx.fillStyle = '#5b4a33'; ctx.font = '700 18px system-ui, sans-serif';
    state.endLines.forEach((l, i) => ctx.fillText(l, W / 2, cy + 98 + i * 31));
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
      ctx.fillStyle = 'rgba(22,34,26,0.85)';
      roundRect(ctx, px, py, pw, ph, 9); ctx.fill();
      ctx.strokeStyle = 'rgba(255,240,200,0.45)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#fff6dd'; ctx.fillText(L.label, px + pw / 2, py + L.size + 2);
    }
  }

  function draw(ctx, W, H, state, time) {
    if (state.mode === 'board') { board(ctx, W, H, state, time); return; }
    const p = state.plane;
    sky(ctx, W, H, state.dawn, p.heading, time);
    const proj = projector(W, H, p);
    mountains(ctx, W, H, proj.horizon, p.heading);
    terrain(ctx, W, H, proj, p, state.dawn, time);
    bridge(ctx, proj, time);
    const glide = state.objective && state.objective.label === 'RUNWAY';
    runway(ctx, proj, time, glide);
    // scenery far-to-near
    const items = [];
    for (const h of state.scenery.houses) items.push({ d: Math.hypot(h.x - p.x, h.y - p.y), kind: 'house', o: h });
    for (const t of state.scenery.trees) items.push({ d: Math.hypot(t.x - p.x, t.y - p.y), kind: 'tree', o: t });
    DCWorld.VILLAGES.forEach((v, i) => items.push({ d: Math.hypot(v.x - p.x, v.y - p.y), kind: 'tower', o: v, i }));
    items.sort((a, b) => b.d - a.d);
    for (const it of items) {
      if (it.d > 2700) continue;
      if (it.kind === 'house') house(ctx, proj, it.o, state.lit[it.o.village], time);
      else if (it.kind === 'tree') tree(ctx, proj, it.o);
      else tower(ctx, proj, it.o, state.lit[it.i], time);
    }
    // mail beacon pillar with pulsing target rings
    if (state.objective && state.objective.beacon) {
      const b = state.objective;
      const base = proj.project(b.x, b.y, 0), top = proj.project(b.x, b.y, 140);
      if (base && top) {
        const g = ctx.createLinearGradient(0, top.y, 0, base.y);
        g.addColorStop(0, 'rgba(255,180,0,0)'); g.addColorStop(1, 'rgba(255,180,0,0.5)');
        ctx.fillStyle = g;
        ctx.fillRect(base.x - 16 * base.s, top.y, 32 * base.s, base.y - top.y);
        for (let i = 0; i < 3; i++) {
          const rr = (18 + i * 16 + Math.sin(time * 3 - i) * 3) * base.s;
          ctx.strokeStyle = `rgba(255,180,0,${0.85 - i * 0.22})`; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.ellipse(base.x, base.y, rr, rr * 0.3, 0, 0, TAU); ctx.stroke();
        }
      }
    }
    // parcels in flight, parachute canopy striped
    for (const parcel of state.parcels) {
      const c = proj.project(parcel.x, parcel.y, parcel.alt);
      if (!c) continue;
      const s = Math.max(4, 3.4 * c.s);
      ctx.strokeStyle = 'rgba(90,70,50,0.8)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(c.x - s * 0.85, c.y - s * 0.8); ctx.lineTo(c.x, c.y);
      ctx.moveTo(c.x + s * 0.85, c.y - s * 0.8); ctx.lineTo(c.x, c.y); ctx.stroke();
      ctx.fillStyle = '#c99a5b'; ctx.fillRect(c.x - s / 2, c.y - s * 0.1, s, s * 0.85);
      ctx.fillStyle = '#fff1d6';
      ctx.beginPath(); ctx.arc(c.x, c.y - s * 0.75, s * 0.9, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#e8452c';
      ctx.beginPath(); ctx.arc(c.x, c.y - s * 0.75, s * 0.45, Math.PI, 0); ctx.fill();
    }
    // rings, far first
    const ringOrder = state.rings.map((r, i) => ({ r, i, d: Math.hypot(r.x - p.x, r.y - p.y) }))
      .sort((a, b) => b.d - a.d);
    for (const { r, i } of ringOrder) {
      const kind = r.lit ? 'done' : i === state.activeRing ? 'active' : i === state.activeRing + 1 ? 'next' : 'later';
      ring(ctx, proj, r, kind, time);
    }
    // world clouds: shaded bellies, lit tops
    for (const c of state.scenery.clouds) {
      const s = proj.project(c.x, c.y, c.alt);
      if (!s || s.fwd > 3300) continue;
      const r = c.s * s.s * 0.5;
      if (r < 6) continue;
      ctx.fillStyle = 'rgba(200,218,235,0.75)';
      for (const [dx, dy, rr] of [[0, 0.12, 1], [-0.8, 0.28, 0.7], [0.8, 0.25, 0.75]]) {
        ctx.beginPath(); ctx.arc(s.x + dx * r, s.y + dy * r, rr * r * 0.55, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      for (const [dx, dy, rr] of [[0, 0, 1], [-0.8, 0.16, 0.7], [0.8, 0.13, 0.75], [0.2, -0.32, 0.65]]) {
        ctx.beginPath(); ctx.arc(s.x + dx * r, s.y + dy * r, rr * r * 0.55, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,236,200,0.55)';
      ctx.beginPath(); ctx.arc(s.x + r * 0.25, s.y - r * 0.3, r * 0.34, 0, TAU); ctx.fill();
    }
    // plane shadow: a real biplane silhouette on the grass
    const sh = proj.project(p.x, p.y, 0);
    if (sh && p.alt < 280 && state.camera !== 'cockpit') {
      ctx.save(); ctx.translate(sh.x, sh.y); ctx.rotate(-p.bank * 0.5);
      ctx.fillStyle = `rgba(35,65,28,${0.36 * (1 - p.alt / 320)})`;
      const sw = 30 * sh.s;
      ctx.beginPath(); ctx.ellipse(0, 0, sw, sw * 0.16, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, sw * 0.22, sw * 0.55, sw * 0.12, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, sw * 0.05, sw * 0.14, sw * 0.42, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    if (state.camera === 'cockpit') cockpit(ctx, W, H, p, time, state);
    else planeChase(ctx, W, H, p, time, 0.5);
    villageLabels(ctx, W, H); // last terrain pass, above every entity
    hud(ctx, W, H, state, time);
    if (state.mode === 'fly') objectiveArrow(ctx, W, H, proj, state);
    if (state.mode === 'done' || state.mode === 'crash') endCard(ctx, W, H, state);
  }

  return { draw, projector, roundRect };
})();
if (typeof module !== 'undefined') module.exports = DCRender;
