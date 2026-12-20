// DAWNLIGHT COURIER — verification: counts from code, physics simulation,
// dossier determinism, headless-browser input + screenshot regeneration.
// Run: node verify.mjs
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const world = require(join(here, 'game/src/world.js'));
const flight = require(join(here, 'game/src/flight.js'));
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
};

// JPEG dimensions from the SOF0/SOF1/SOF2 marker (no image library needed).
function jpegSize(buf) {
  for (let i = 2; i + 9 < buf.length;) {
    if (buf[i] !== 0xff) break;
    const marker = buf[i + 1];
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return { width: 0, height: 0 };
}

// 1. Honest counts, straight from the data tables.
check('8 villages', world.counts.villages === 8, `${world.counts.villages}`);
check('24 sorties (8x3)', world.counts.sorties === 24, `${world.counts.sorties}`);
check('18 upgrades (6x3)', world.counts.upgrades === 18, `${world.counts.upgrades}`);
check('116 sky-rings across all sorties', world.SORTIES.reduce((a, s) => a + s.ringCount, 0) === 116,
  `${world.SORTIES.reduce((a, s) => a + s.ringCount, 0)}`);
check('every sortie has a ring course', world.SORTIES.every((s) => world.ringCourse(s).length === s.ringCount));

// 2. Physics: throttle raises speed.
{
  const p = flight.newPlane({}); p.speed = 20; p.throttle = 0;
  for (let i = 0; i < 300; i++) flight.step(p, { throttleDelta: 0.55 }, 1 / 60, {}, {}, i / 60);
  check('throttle raises speed', p.speed > 45, `${p.speed.toFixed(1)} m/s at throttle ${p.throttle.toFixed(2)}`);
}
// 3. Physics: bank turns the heading.
{
  const p = flight.newPlane({}); const h0 = p.heading;
  for (let i = 0; i < 180; i++) flight.step(p, { roll: 1 }, 1 / 60, {}, {}, i / 60);
  check('bank changes heading', Math.abs(p.heading - h0) > 0.5, `heading ${p.heading.toFixed(2)} rad`);
}
// 4. Physics: slow flight stalls and sinks.
{
  const p = flight.newPlane({}); p.speed = 14; p.throttle = 0; p.alt = 120;
  let sawStall = false;
  for (let i = 0; i < 120; i++) { flight.step(p, { pitch: 0.6 }, 1 / 60, {}, {}, i / 60); sawStall ||= p.stalled; }
  check('stall below stall speed', sawStall && p.alt < 120, `alt ${p.alt.toFixed(0)} m`);
}
// 5. Ring pass detection + rim clip.
{
  const ring = { x: 2000, y: 1500, alt: 90, r: 24 };
  const p = flight.newPlane({}); Object.assign(p, { x: 2005, y: 1495, alt: 94 });
  check('ring pass detected', flight.ringCheck(p, ring) === 'through');
  Object.assign(p, { x: 2028, y: 1500, alt: 90 });
  check('ring rim clip detected', flight.ringCheck(p, ring) === 'clip');
}
// 6. Landing grade: centred + soft beats fast + off-line; crash rules.
{
  const good = flight.newPlane({}); Object.assign(good, { x: 2003, y: 650, alt: 0, speed: 26, vspeed: -1.2 });
  const g = flight.landingGrade(good, world.RUNWAY);
  check('soft centred landing grades S/A', g.onStrip && (g.grade === 'S' || g.grade === 'A'), `grade ${g.grade} score ${g.score}`);
  const fast = flight.newPlane({}); Object.assign(fast, { x: 2000, y: 650, alt: 0, speed: 60, vspeed: -3 });
  flight.touchdown(fast, world.RUNWAY, {});
  check('too-fast touchdown crashes', fast.crashed, fast.crashReason);
}
// 7. Upgrades bend real numbers.
{
  const stock = flight.specs({}), tuned = flight.specs({ engine: 3, wing: 3, tank: 3, rudder: 3 });
  check('upgrades change physics', tuned.maxSpeed > stock.maxSpeed && tuned.stallSpeed < stock.stallSpeed
    && tuned.fuelCap > stock.fuelCap && tuned.turnRate > stock.turnRate);
}
// 8. No network references anywhere in game/.
{
  const files = [];
  const walk = (d) => readdirSync(d, { withFileTypes: true }).forEach((e) =>
    e.isDirectory() ? walk(join(d, e.name)) : files.push(join(d, e.name)));
  walk(join(here, 'game'));
  const dirty = files.filter((f) => /https?:\/\//.test(readFileSync(f, 'utf8')));
  check('game/ has zero network references', dirty.length === 0, dirty.join(','));
}
// 9. main.ts dossier is byte-identical across two runs (after the
//    screenshots exist — the dossier seals them as the cover).
function checkDossier() {
  const run = () => {
    const out = mkdtempSync(join(tmpdir(), 'dawnlight-'));
    execFileSync('node', [join(here, 'main.ts')], { env: { ...process.env, MAKEFUN_OUTPUT_DIR: out }, stdio: 'pipe' });
    return readFileSync(join(out, 'dossier.json'));
  };
  const a = run(), b = run();
  check('dossier byte-identical x2', a.equals(b), `${a.length} bytes`);
}

// 10. Headless browser: zero console errors, real keyboard+mouse input
//     moves the plane, and the four screenshots regenerate from the game.
const puppeteer = (await import('/home/hatch/workspace/learning/game-visual-test/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default;
const browser = await puppeteer.launch({
  executablePath: '/home/hatch/.cache/puppeteer/chrome-headless-shell/linux-158.0.8127.88/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-gpu'],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 560 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('file://' + join(here, 'game/index.html'), { waitUntil: 'load' });
  await new Promise((r) => setTimeout(r, 600));
  const before = await page.evaluate(() => ({ ...window.__dawnlight.state.plane }));
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyD');
  await page.mouse.move(980, 200);
  await new Promise((r) => setTimeout(r, 1400));
  await page.keyboard.up('KeyW'); await page.keyboard.up('KeyD');
  await page.keyboard.press('KeyC');
  await new Promise((r) => setTimeout(r, 300));
  const after = await page.evaluate(() => ({
    plane: { ...window.__dawnlight.state.plane },
    camera: window.__dawnlight.state.camera,
    counts: window.__dawnlight.counts,
  }));
  check('browser: keyboard+mouse changed flight state',
    after.plane.speed !== before.speed && Math.abs(after.plane.heading - before.heading) > 0.05,
    `speed ${before.speed.toFixed(0)}->${after.plane.speed.toFixed(0)} heading ${before.heading.toFixed(2)}->${after.plane.heading.toFixed(2)}`);
  check('browser: C toggles cockpit camera', after.camera === 'cockpit');
  check('browser: counts 8/24/18 live', after.counts.villages === 8 && after.counts.sorties === 24 && after.counts.upgrades === 18);
  // Mail drop end-to-end: start a Mail Drop sortie, drop with Space;
  // a parcel must be falling under its parachute (altitude dropping).
  await page.evaluate(() => window.__dawnlight.startSortie(1, performance.now() / 1000));
  await page.keyboard.press('Space');
  await new Promise((r) => setTimeout(r, 500));
  const mail = await page.evaluate(() => ({
    parcels: window.__dawnlight.state.parcels.length,
    dropped: window.__dawnlight.state.mailDropped,
    parcelAlt: Math.round(window.__dawnlight.state.parcels[0]?.alt ?? -1),
    planeAlt: Math.round(window.__dawnlight.state.plane.alt),
  }));
  check('browser: mail drop releases a falling parcel',
    mail.parcels === 1 && mail.dropped && mail.parcelAlt < mail.planeAlt, JSON.stringify(mail));
  // Mission board: B opens the full-screen board; clicking the Engine
  // card (28,372,198x76 in game coordinates) fits its next tier.
  await page.evaluate(() => {
    const d = window.__dawnlight;
    d.save.stamps = 900; d.state.stamps = 900; d.state.mode = 'board';
  });
  const box = await (await page.$('#game')).boundingBox();
  const tierBefore = await page.evaluate(() => window.__dawnlight.save.tiers.engine || 0);
  await page.mouse.click(box.x + (28 + 99) / 1280 * box.width, box.y + (372 + 38) / 480 * box.height);
  await new Promise((r) => setTimeout(r, 250));
  const tierAfter = await page.evaluate(() => window.__dawnlight.save.tiers.engine || 0);
  check('browser: board card click fits upgrade tier', tierAfter === tierBefore + 1,
    `engine tier ${tierBefore}->${tierAfter}`);
  check('browser: zero console errors', errors.length === 0, errors.join(' | '));

  const names = ['1-cover.jpg', '2-cockpit.jpg', '3-landing.jpg', '4-board.jpg'];
  for (let shot = 1; shot <= 4; shot++) {
    const sp = await browser.newPage();
    // Canvas CSS is min(1280px, 98vw) with aspect 1280/480, so the capture
    // viewport must exceed 1280/0.98 = 1307px wide for the canvas to render
    // at its native 1280x480; at a 1280 viewport it shrank to 1254x471,
    // below the official >=480 short-side screenshot gate.
    await sp.setViewport({ width: 1320, height: 560, deviceScaleFactor: 1 });
    await sp.goto('file://' + join(here, 'game/index.html') + `?shot=${shot}`, { waitUntil: 'load' });
    await new Promise((r) => setTimeout(r, 700));
    const el = await sp.$('#game');
    await el.screenshot({ path: join(here, 'screenshots', names[shot - 1]), type: 'jpeg', quality: 88 });
    await sp.close();
    const size = statSync(join(here, 'screenshots', names[shot - 1])).size;
    check(`screenshot ${names[shot - 1]} <= 256KiB`, size <= 262144, `${size} bytes`);
    const dims = jpegSize(readFileSync(join(here, 'screenshots', names[shot - 1])));
    check(`screenshot ${names[shot - 1]} exactly 1280x480 (gate: short side >=480, long side <=1280)`,
      dims.width === 1280 && dims.height === 480, `${dims.width}x${dims.height}`);
  }
} finally {
  await browser.close();
}
checkDossier();

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
