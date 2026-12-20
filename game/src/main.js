// DAWNLIGHT COURIER — game state, input, mission flow, shot staging.
// Progress (unlocked sorties, stamps, upgrades, best score) persists in
// localStorage and never resets between visits.
(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = 1280, H = 480;
  const clamp = DCFlight.clamp;
  const params = new URLSearchParams(location.search);
  const shot = params.get('shot');

  // ---- persistent progress ----
  const SAVE_KEY = 'dawnlight-courier-v1';
  let save = { unlocked: 2, completed: {}, stamps: 240, tiers: {}, best: 0 };
  try { save = Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { /* fresh */ }
  const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* private mode */ } };

  const scenery = DCWorld.buildScenery();
  const state = {
    mode: 'fly', camera: 'chase', paused: false,
    plane: DCFlight.newPlane(save.tiers), rings: [], activeRing: 0,
    sortie: DCWorld.SORTIES[0], objective: null, objectiveText: '',
    score: 0, combo: 1, comboTimer: 0, dawn: 0.3, lit: DCWorld.VILLAGES.map(() => false),
    parcels: [], mailDropped: false, timer: 0, timerText: '0:00',
    message: '', messageUntil: 0, endTitle: '', endLines: [],
    scenery, tiers: save.tiers, stamps: save.stamps,
    unlocked: save.unlocked, completed: save.completed,
    wind: { windX: 1.6, windY: -0.8, gust: 2.2 },
  };
  let selectedMission = 0; // 0 rings, 1 mail, 2 landing (keys 1-3)
  let stallBeep = 0, clipCooldown = 0;

  function say(text, now, secs = 2.2) { state.message = text; state.messageUntil = now + secs; }

  function startSortie(index, now) {
    const sortie = DCWorld.SORTIES[clamp(index, 0, DCWorld.SORTIES.length - 1)];
    state.sortie = sortie;
    state.plane = DCFlight.newPlane(save.tiers);
    state.rings = DCWorld.ringCourse(sortie);
    state.activeRing = 0;
    state.score = 0; state.combo = 1; state.comboTimer = 0;
    state.parcels = []; state.mailDropped = false;
    state.timer = 0; state.mode = 'fly'; state.paused = false;
    state.lit = DCWorld.VILLAGES.map((_, i) => i < sortie.village);
    state.dawn = 0.28 + sortie.village * 0.07;
    updateObjective();
    say(`${sortie.title} — ${sortie.objective}`, now, 3);
  }

  function villageBeacon() {
    const v = DCWorld.VILLAGES[state.sortie.village];
    return { x: v.x, y: v.y, alt: 0, label: 'MAIL BEACON', beacon: true };
  }
  function runwayObjective() {
    const R = DCWorld.RUNWAY;
    return { x: R.x, y: (R.y0 + R.y1) / 2, alt: 12, label: 'RUNWAY', r: 30 };
  }

  function updateObjective() {
    const s = state.sortie;
    if (state.activeRing < state.rings.length) {
      const r = state.rings[state.activeRing];
      state.objective = { x: r.x, y: r.y, alt: r.alt, label: `RING ${state.activeRing + 1}/${state.rings.length}`, r: r.r };
      state.objectiveText = `${s.objective} · ring ${state.activeRing + 1} of ${state.rings.length}`;
    } else if (s.type === 'mail' && !state.mailDropped) {
      state.objective = villageBeacon();
      state.objectiveText = `Drop the mail over ${DCWorld.VILLAGES[s.village].name} — SPACE`;
    } else if (s.type === 'mail') {
      state.objective = runwayObjective();
      state.objectiveText = 'Mail away! Land on the home runway';
    } else {
      state.objective = runwayObjective();
      state.objectiveText = s.type === 'landing' ? 'Now land soft on the home runway' : 'Course clear! Land on the home runway';
    }
  }

  function finishSortie(now, grade) {
    const s = state.sortie;
    const timeBonus = Math.max(0, Math.round((s.par - state.timer) * 4));
    state.score += 300 + timeBonus;
    save.completed[s.index] = true;
    save.unlocked = Math.max(save.unlocked, Math.min(DCWorld.SORTIES.length - 1, s.index + 1));
    save.stamps += Math.round(state.score / 6);
    save.best = Math.max(save.best, state.score);
    state.stamps = save.stamps; state.unlocked = save.unlocked; state.completed = save.completed;
    persist();
    state.mode = 'done';
    state.endTitle = grade ? `LANDED — GRADE ${grade.grade}` : 'SORTIE COMPLETE';
    state.endLines = [
      `${s.title} · score ${state.score} · best ${save.best}`,
      grade ? `Glide ${Math.round(grade.softness * 100)} · centreline ${Math.round(grade.centre * 100)} · pace ${Math.round(grade.pace * 100)}` : `${DCWorld.VILLAGES[s.village].name} is awake`,
      `+${Math.round(state.score / 6)} stamps · dawn ${Math.round(state.dawn * 100)}%`,
    ];
    DCAudio.delivered();
  }

  function crash(now) {
    state.mode = 'crash';
    state.endTitle = 'DOWN IN THE VALLEY';
    state.endLines = [state.plane.crashReason || 'The courier came down hard',
      `Score ${state.score} · rings ${state.rings.filter((r) => r.lit).length}/${state.rings.length}`,
      'The villages keep their lamps lit for you'];
    DCAudio.crash();
  }

  // ---- input: keyboard + mouse ----
  const keys = {};
  const mouse = { x: W / 2, y: H / 2, active: false, down: false };
  addEventListener('keydown', (e) => {
    keys[e.code] = true;
    DCAudio.unlock();
    const now = performance.now() / 1000;
    if (e.code === 'Space') { e.preventDefault(); dropMail(now); }
    if (e.code === 'KeyC') state.camera = state.camera === 'chase' ? 'cockpit' : 'chase';
    if (e.code === 'KeyP') state.paused = !state.paused;
    if (e.code === 'KeyM') say(DCAudio.toggleMute() ? 'Sound off' : 'Sound on', now, 1.2);
    if (e.code === 'KeyR') startSortie(state.sortie.index, now);
    if (e.code === 'KeyB') state.mode = state.mode === 'board' ? 'fly' : 'board';
    if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
      selectedMission = Number(e.code.slice(-1)) - 1;
      const village = Math.floor(state.sortie.index / 3);
      const idx = Math.min(village * 3 + selectedMission, save.unlocked);
      startSortie(idx, now);
    }
    if (e.code === 'Enter') {
      if (state.mode === 'board') { state.mode = 'fly'; }
      else if (state.mode === 'done' || state.mode === 'crash') startSortie(Math.min(state.sortie.index + 1, save.unlocked), now);
    }
  });
  addEventListener('keyup', (e) => { keys[e.code] = false; });
  canvas.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    mouse.x = (e.clientX - r.left) / r.width * W;
    mouse.y = (e.clientY - r.top) / r.height * H;
    mouse.active = true;
  });
  canvas.addEventListener('mousedown', (e) => {
    DCAudio.unlock(); mouse.down = true;
    if (state.mode === 'board') boardClick(e);
  });
  addEventListener('mouseup', () => { mouse.down = false; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    state.plane.throttle = clamp(state.plane.throttle - Math.sign(e.deltaY) * 0.06, 0, 1);
  }, { passive: false });

  // Clicking a part card on the full-screen mission board fits its
  // next tier. Card geometry matches render.js board(): six cards at
  // x=28+i*206, y=372, 198x76.
  function boardClick(e) {
    const r = canvas.getBoundingClientRect();
    const mx = (e.clientX - r.left) / r.width * W, my = (e.clientY - r.top) / r.height * H;
    DCWorld.PARTS.forEach((part, i) => {
      const x = 28 + i * 206, y = 372;
      if (mx >= x && mx <= x + 198 && my >= y && my <= y + 76) {
        const tier = save.tiers[part.id] || 0;
        const cost = 120 * (tier + 1);
        if (tier < 3 && save.stamps >= cost) {
          save.stamps -= cost; save.tiers[part.id] = tier + 1;
          state.stamps = save.stamps; state.tiers = save.tiers; persist();
          say(`${part.tiers[tier]} fitted`, performance.now() / 1000, 1.6);
        }
      }
    });
  }

  function dropMail(now) {
    if (state.mode !== 'fly' || state.mailDropped) return;
    const p = state.plane;
    state.parcels.push({ x: p.x, y: p.y, alt: p.alt - 3, vx: Math.sin(p.heading) * p.speed * 0.55,
                         vy: Math.cos(p.heading) * p.speed * 0.55, vs: 0 });
    state.mailDropped = true;
    DCAudio.drop();
    say('Mail away!', now, 1.4);
    updateObjective();
  }

  function readInput() {
    let roll = 0, pitch = 0, throttleDelta = 0;
    if (keys.KeyA || keys.ArrowLeft) roll -= 1;
    if (keys.KeyD || keys.ArrowRight) roll += 1;
    if (keys.ArrowUp) pitch -= 1;
    if (keys.ArrowDown) pitch += 1;
    if (mouse.active && roll === 0 && pitch === 0) {
      roll = clamp((mouse.x - W / 2) / (W * 0.28), -1, 1);
      pitch = clamp((H * 0.52 - mouse.y) / (H * 0.34), -1, 1);
    }
    if (keys.KeyW || keys.ShiftLeft || keys.ShiftRight) throttleDelta += 0.55;
    if (keys.KeyS || keys.ControlLeft || keys.ControlRight) throttleDelta -= 0.55;
    return { roll, pitch, throttleDelta, brake: !!keys.Space && state.mailDropped };
  }

  // ---- simulation ----
  function simulate(dt, now) {
    const p = state.plane;
    state.timer += dt;
    const mm = Math.floor(state.timer / 60), ss = Math.floor(state.timer % 60);
    state.timerText = `${mm}:${String(ss).padStart(2, '0')}`;
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) state.combo = 1;
    clipCooldown -= dt;

    DCFlight.step(p, readInput(), dt, save.tiers, state.wind, now);
    DCAudio.setEngine(p.throttle, p.speed);
    if (p.stalled && now - stallBeep > 0.55) { stallBeep = now; DCAudio.stall(); }

    // ring pass / rim clip
    const ring = state.rings[state.activeRing];
    if (ring && !ring.lit) {
      const verdict = DCFlight.ringCheck(p, ring);
      if (verdict === 'through') {
        ring.lit = true;
        state.combo = clamp(state.combo + (state.comboTimer > 0 ? 1 : 0), 1, 5);
        state.comboTimer = 9;
        const gained = 100 * state.combo + (save.tiers.lamp || 0) * 15;
        state.score += gained;
        state.activeRing += 1;
        // the mechanic: each ring wakes the village a little more
        state.dawn = clamp(state.dawn + 0.55 / state.rings.length, 0, 1);
        if (state.activeRing >= state.rings.length) {
          state.lit[state.sortie.village] = true;
          say(`${DCWorld.VILLAGES[state.sortie.village].name} wakes! +${gained}`, now, 2.6);
        } else say(`Ring! +${gained} · combo ×${state.combo}`, now, 1.5);
        DCAudio.ring(state.combo);
        updateObjective();
      } else if (verdict === 'clip' && clipCooldown <= 0) {
        clipCooldown = 1.2;
        DCFlight.hurt(p, 7, save.tiers);
        state.combo = 1;
        say('Clipped the hoop!', now, 1.4);
        DCAudio.clip();
      }
    }

    // mail parcel physics + delivery judgement
    for (const parcel of state.parcels) {
      if (parcel.alt <= 0) continue;
      parcel.vs = Math.min(parcel.vs + 9 * dt, 11); // parachute caps the fall
      parcel.alt -= parcel.vs * dt;
      parcel.x += (parcel.vx + state.wind.windX) * dt;
      parcel.y += (parcel.vy + state.wind.windY) * dt;
      parcel.vx *= (1 - 0.7 * dt); parcel.vy *= (1 - 0.7 * dt);
      if (parcel.alt <= 0 && !parcel.judged) {
        parcel.judged = true; parcel.alt = 0;
        const v = DCWorld.VILLAGES[state.sortie.village];
        const dist = Math.hypot(parcel.x - v.x, parcel.y - v.y);
        const gained = dist < 60 ? 400 : dist < 140 ? 250 : dist < 260 ? 120 : 40;
        state.score += gained;
        state.lit[state.sortie.village] = true;
        state.dawn = clamp(state.dawn + 0.25, 0, 1);
        say(dist < 140 ? `Mail delivered to ${v.name}! +${gained}` : `Mail down ${Math.round(dist)} m out +${gained}`, now, 2.6);
        DCAudio.delivered();
      }
    }

    // scenery collision at rooftop height
    if (p.alt < 16 && p.alt > 0) {
      for (const h of scenery.houses) {
        if (Math.abs(h.x - p.x) < 13 && Math.abs(h.y - p.y) < 13 && p.alt < h.h) {
          DCFlight.hurt(p, 26, save.tiers);
          p.alt = h.h + 6; p.vspeed = 4;
          say('Rooftop scrape!', now, 1.6);
          DCAudio.clip();
          break;
        }
      }
    }

    // ground contact
    if (p.alt <= 0 && !p.landed && !p.crashed) {
      p.alt = 0;
      const grade = DCFlight.touchdown(p, DCWorld.RUNWAY, save.tiers);
      DCAudio.thud();
      if (p.crashed) crash(now);
      else if (grade.onStrip && state.activeRing >= state.rings.length &&
               (state.sortie.type !== 'mail' || state.mailDropped)) {
        state.score += grade.score * 3;
        finishSortie(now, grade);
      } else if (grade.onStrip) {
        say('Touchdown — but the sortie is not done. Throttle up!', now, 2.4);
        p.landed = false; p.alt = 2; p.speed = Math.max(p.speed, 24);
      } else {
        state.endTitle = 'DOWN IN THE TERRACES';
        state.endLines = ['A rough field landing — hull bent, mail safe',
          `Score ${state.score} · the runway was the goal`, 'R to fly the sortie again'];
        state.mode = 'crash';
      }
    }
    if (p.crashed && state.mode === 'fly') crash(now);
    if (p.fuel <= 0 && p.alt <= 1 && state.mode === 'fly') crash(now);
  }

  // ---- deterministic screenshot staging (?shot=1..4), real renders ----
  function stageShot(n) {
    const now = 12.5;
    if (n === 1) { // cover: nose into the giant active ring, the
      // course ribbon and two smaller rings receding past it, river
      // converging below, Ternwick lit under the beam
      startSortie(9, now); // Saffronby Ring Run
      const ring = state.rings[1];
      state.rings[0].lit = true;
      state.activeRing = 1; state.score = 740; state.combo = 3; state.comboTimer = 8;
      state.dawn = 0.72; state.lit = [true, true, false, false, false, false, false, false];
      Object.assign(state.plane, { x: ring.x - 62, y: ring.y - 110, alt: ring.alt + 6,
        heading: 0.51, speed: 44, throttle: 0.78, bank: 0.22, pitch: 0.04, fuel: 82, damage: 6 });
      state.timer = 47; state.timerText = '0:47';
      say('Ring! +300 · combo ×3', now, 99);
      updateObjective();
    } else if (n === 2) { // cockpit: lit gauges, ring + runway ahead
      startSortie(2, now); // Emberford Dawn Landing
      const ring = state.rings[1];
      state.rings[0].lit = true; state.activeRing = 1;
      state.score = 420; state.combo = 2; state.dawn = 0.58;
      state.lit = [true, false, false, false, false, false, false, false];
      state.camera = 'cockpit';
      Object.assign(state.plane, { x: ring.x + 118, y: ring.y - 128, alt: ring.alt + 5,
        heading: -0.745, speed: 41, throttle: 0.7, bank: 0.14, pitch: 0.02, fuel: 74, damage: 4 });
      state.timer = 63; state.timerText = '1:03'; state.message = '';
      updateObjective();
    } else if (n === 3) { // landing approach: big runway, glide path
      startSortie(2, now);
      state.rings.forEach((r) => { r.lit = true; });
      state.activeRing = state.rings.length;
      state.score = 1180; state.combo = 4; state.dawn = 0.9;
      state.lit = [true, true, true, true, false, false, false, false];
      // On final, low and close: the strip fills the centre-front
      // as a big perspective trapezoid (threshold keys, painted 24,
      // touchdown bars, PAPI, approach lights), plane raked across
      // the lower-left, hangar and Emberford flanking the strip.
      Object.assign(state.plane, { x: 1986, y: 262, alt: 27, heading: 0.03,
        speed: 29, throttle: 0.34, bank: 0.08, pitch: -0.07, fuel: 46, damage: 8 });
      state.timer = 96; state.timerText = '1:36';
      say('Glide slope good — flare gently', now, 99);
      updateObjective();
    } else if (n === 4) { // mission board over the living valley
      startSortie(9, now); // Saffronby Ring Run
      save.completed = { 0: true, 1: true, 2: true, 3: true, 4: true, 5: true, 6: true, 7: true };
      state.completed = save.completed; state.unlocked = 10; state.stamps = 860;
      state.tiers = { engine: 2, wing: 1, tank: 1, armor: 0, rudder: 2, lamp: 1 };
      state.dawn = 0.8; state.lit = [true, true, true, true, false, false, false, false];
      state.rings[0].lit = true; state.activeRing = 1; state.score = 560; state.combo = 2;
      const ring = state.rings[1];
      Object.assign(state.plane, { x: ring.x - 320, y: ring.y - 260, alt: 120,
        heading: 0.5, speed: 43, throttle: 0.72, bank: 0.42, pitch: 0.04, fuel: 88, damage: 0 });
      state.mode = 'board';
      state.timer = 38; state.timerText = '0:38'; state.message = '';
      updateObjective();
    }
    state.messageUntil = 9999;
    return now;
  }

  // ---- main loop ----
  let last = performance.now() / 1000;
  const frozenAt = shot ? stageShot(Number(shot)) : null;
  if (!shot) startSortie(Math.min(save.unlocked, 0), last);
  function frame() {
    const now = performance.now() / 1000;
    const dt = clamp(now - last, 0, 0.05);
    last = now;
    if (frozenAt !== null) {
      DCRender.draw(ctx, W, H, state, frozenAt);
    } else {
      if (state.mode === 'fly' && !state.paused) simulate(dt, now);
      DCRender.draw(ctx, W, H, state, now);
      if (state.paused) {
        ctx.fillStyle = 'rgba(20,30,28,0.45)'; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#fff6dd'; ctx.font = '900 40px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('PAUSED — P to resume', W / 2, H / 2);
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Hooks for verify.mjs: real state, real input path.
  window.__dawnlight = { state, startSortie, dropMail, save,
    counts: DCWorld.counts, version: 'dawnlight-courier-24' };
})();
