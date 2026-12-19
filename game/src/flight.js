// DAWNLIGHT COURIER — flight model: throttle, lift, stall, bank-to-turn,
// wind gusts, fuel, damage, ring passes and graded landings.
// Pure functions over a plain state object, so verify.mjs can fly the
// exact same physics headlessly that the browser flies.
const DCFlight = (() => {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // Upgrade tiers (0 = stock) bend real numbers, never just labels.
  function specs(tiers) {
    const t = (id) => tiers[id] || 0;
    return {
      maxSpeed: 62 + t('engine') * 7,          // m/s
      accel: 9 + t('engine') * 2.2,
      stallSpeed: 21 - t('wing') * 2.4,        // bigger wings fly slower
      lift: 1 + t('wing') * 0.14,
      fuelCap: 100 + t('tank') * 45,
      armor: 1 - t('armor') * 0.22,            // damage multiplier
      turnRate: 0.62 + t('rudder') * 0.13,     // rad/s at full bank
      lamp: t('lamp'),                          // beacon glow + score bonus
    };
  }

  function newPlane(tiers) {
    const sp = specs(tiers);
    return { x: 2000, y: 700, alt: 95, heading: 0, speed: 38, throttle: 0.62,
             bank: 0, pitch: 0, vspeed: 0, fuel: sp.fuelCap, damage: 0,
             stalled: false, crashed: false, landed: false, crashReason: '' };
  }

  // input: {roll -1..1, pitch -1..1, throttleDelta, brake}
  // env:   {windX, windY, gust} in m/s, time in seconds for gust phase.
  function step(p, input, dt, tiers, env, time) {
    if (p.crashed || p.landed) return p;
    const sp = specs(tiers);
    p.throttle = clamp(p.throttle + (input.throttleDelta || 0) * dt, 0, 1);
    const target = 8 + p.throttle * (sp.maxSpeed - 8);
    const rate = target > p.speed ? sp.accel : sp.accel * 1.7;
    p.speed += clamp(target - p.speed, -rate * dt, rate * dt);
    if (input.brake) p.speed = Math.max(6, p.speed - 16 * dt);
    p.speed -= Math.sin(p.pitch) * 14 * dt; // climbing bleeds speed

    // Bank-to-turn: roll sets bank, bank turns the nose.
    const wantBank = clamp(input.roll || 0, -1, 1) * 0.95;
    p.bank += clamp(wantBank - p.bank, -2.4 * dt, 2.4 * dt);
    const authority = clamp(p.speed / 34, 0.35, 1.25);
    p.heading += Math.sin(p.bank) * sp.turnRate * authority * dt;

    // Pitch and lift; below stall speed the nose drops on its own.
    const wantPitch = clamp(input.pitch || 0, -1, 1) * 0.42;
    p.pitch += clamp(wantPitch - p.pitch, -1.8 * dt, 1.8 * dt);
    p.stalled = p.speed < sp.stallSpeed && p.alt > 4;
    if (p.stalled) p.pitch = Math.max(-0.5, p.pitch - 0.9 * dt);
    const liftSink = (p.speed - sp.stallSpeed * 1.25) * 0.16 * sp.lift;
    p.vspeed = Math.sin(p.pitch) * p.speed * 0.62 + clamp(liftSink, -9, 4);
    if (p.stalled) p.vspeed -= 7;
    p.alt += p.vspeed * dt;

    const gust = Math.sin(time * 0.9 + p.y * 0.002) * (env.gust || 0);
    p.x += (Math.sin(p.heading) * p.speed + (env.windX || 0) + gust) * dt;
    p.y += (Math.cos(p.heading) * p.speed + (env.windY || 0)) * dt;
    p.x = clamp(p.x, 60, 3940); p.y = clamp(p.y, 60, 3940);
    p.alt = Math.min(p.alt, 420);

    p.fuel = Math.max(0, p.fuel - dt * (0.55 + p.throttle * 1.15));
    if (p.fuel <= 0) p.throttle = Math.max(0, p.throttle - dt * 0.5);
    return p;
  }

  function hurt(p, amount, tiers) {
    p.damage = clamp(p.damage + amount * specs(tiers).armor, 0, 100);
    if (p.damage >= 100 && !p.crashed) { p.crashed = true; p.crashReason = 'Hull gave out'; }
    return p;
  }

  // A ring counts when the plane's 3D distance to its centre is inside
  // the hoop; clipping the rim (just outside) costs a little hull.
  function ringCheck(p, ring) {
    const d = Math.hypot(p.x - ring.x, p.y - ring.y, p.alt - ring.alt);
    if (d < ring.r) return 'through';
    if (d < ring.r + 7) return 'clip';
    return 'miss';
  }

  // Touchdown judgement: glide slope, centreline and softness -> grade.
  function landingGrade(p, runway) {
    const lateral = Math.abs(p.x - runway.x);
    const onStrip = lateral <= runway.halfWidth && p.y >= runway.y0 && p.y <= runway.y1;
    const softness = clamp(1 - Math.abs(p.vspeed) / 9, 0, 1);
    const centre = clamp(1 - lateral / runway.halfWidth, 0, 1);
    const pace = clamp(1 - Math.abs(p.speed - 26) / 30, 0, 1);
    const score = Math.round((softness * 0.45 + centre * 0.35 + pace * 0.2) * 100);
    const grade = !onStrip ? '—' : score >= 88 ? 'S' : score >= 72 ? 'A' : score >= 52 ? 'B' : 'C';
    return { onStrip, lateral, softness, centre, pace, score, grade };
  }

  // Ground contact resolution, called when alt reaches the grass.
  function touchdown(p, runway, tiers) {
    const g = landingGrade(p, runway);
    if (p.speed > 52 || p.vspeed < -11) {
      p.crashed = true; p.crashReason = p.vspeed < -11 ? 'Slammed into the valley floor' : 'Too fast at touchdown';
    } else if (!g.onStrip && p.speed > 38) {
      p.crashed = true; p.crashReason = 'Cartwheeled through the terraces';
    } else {
      p.landed = true; p.alt = 0;
      if (!g.onStrip) hurt(p, 18, tiers);
    }
    return g;
  }

  const compass = (heading) => {
    const deg = ((heading * 180 / Math.PI) % 360 + 360) % 360;
    const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    return { deg: Math.round(deg), name: names[Math.round(deg / 45) % 8] };
  };

  return { specs, newPlane, step, hurt, ringCheck, landingGrade, touchdown, compass, clamp };
})();
if (typeof module !== 'undefined') module.exports = DCFlight;
