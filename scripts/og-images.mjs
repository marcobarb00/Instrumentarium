// Makes the link-preview images (public/og/*.png, 1200 × 630) from the running site.
//
//   npm run dev                  (in another terminal)
//   node scripts/og-images.mjs   [base URL, default http://localhost:5173/]
//
// Needs Playwright with Chromium, which is not one of the site's dependencies:
//   npm install --no-save playwright && npx playwright install chromium
//
// Each instrument card is the page's own 3D view with the panel and header hidden,
// and a title label in the site's style. The home card shows the five plate drawings.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] ?? 'http://localhost:5173/';
const out = new URL('../public/og/', import.meta.url);
mkdirSync(out, { recursive: true });

const PAGES = [
  { id: 'quadrant', plate: 'Plate I', title: 'Quadrant', line: 'Sight a real star and read its altitude from the plumb line' },
  { id: 'astrolabe', plate: 'Plate II', title: 'Astrolabe', line: 'Take a star’s altitude, then turn the rete to find the hour' },
  { id: 'sextant', plate: 'Plate III', title: 'Sextant', line: 'Bring a real star down to the sea horizon' },
  { id: 'armillary', plate: 'Plate IV', title: 'Ptolemy’s armillary', line: 'Read a star’s ecliptic longitude and latitude from the rings',
    // From a little below the rings, so they stand against the stars.
    view: ({ stage, armillary }) => {
      const c = armillary.centre(), d = stage.fitDistance(0.38) * 1.05;
      const dir = c.clone().set(-Math.sin(3.58), -0.12, Math.cos(3.58)).normalize();
      return [c.clone().addScaledVector(dir, d), c.clone().setY(c.y + 0.06)];
    } },
  { id: 'cross-staff', plate: 'Plate V', title: 'Cross-staff', line: 'Measure the angle between two real stars',
    // Just behind the observer's eye, looking along the staff past the transom.
    view: ({ crossStaff: xs }) => {
      xs.setTransom(1); xs.setRoll(0); xs.setDistance(0.42); xs.pose(); // the 18 cm transom, level, partway along
      const eye = xs.eye(), left = eye.clone().set(xs.aim.z, 0, -xs.aim.x).normalize();
      return [eye.clone().addScaledVector(xs.aim, -0.3).addScaledVector(left, 0.16).setY(eye.y + 0.07), eye.clone().addScaledVector(xs.aim, 0.9)];
    } },
];

// Fixed sky for every card, so they can be remade and come out the same:
// Rome, the evening of 1 October 2026 at 22:00.
const SKY = { place: 'rome', when: { date: '2026-10-01', minutes: 22 * 60 } };

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await context.addInitScript(sky => {
  try {
    localStorage.setItem('instrumentarium.place', JSON.stringify({ id: sky.place }));
    sessionStorage.setItem('instrumentarium.when', JSON.stringify(sky.when));
  } catch { /* the cards then show tonight's sky */ }
}, SKY);

const LABEL_CSS = `
  .og-label { position: fixed; left: 44px; top: 50%; transform: translateY(-50%); box-sizing: border-box; width: 350px; padding: 24px 28px 26px;
    background: #f4efe3; color: #1b2a45; border: 1px solid #1b2a45; outline: 6px double #1b2a45; outline-offset: 4px; }
  .og-label .k { font: 600 17px 'Cormorant SC', serif; letter-spacing: .22em; color: #7a5a1e; }
  .og-label h1 { margin: 2px 0 6px; font: 500 54px/1.02 'Cormorant Garamond', serif; }
  .og-label p { margin: 0; font: italic 400 21px/1.3 Spectral, serif; color: #3a3f4a; }
  .og-label .site { margin-top: 12px; font: 600 15px 'Cormorant SC', serif; letter-spacing: .3em; }`;

for (const p of PAGES) {
  const page = await context.newPage();
  page.on('pageerror', e => console.error(p.id, e.message));
  await page.goto(`${base}${p.id}/`, { waitUntil: 'networkidle' });
  // The panel stays in the layout but invisible, so the 3D view keeps its usual framing to the
  // right of it, and the title label takes the panel's place.
  await page.addStyleTag({ content: `.panel { visibility: hidden !important; } .site-header, .sight-tip, .sky-labels, .part-bar { display: none !important; } ${LABEL_CSS}` });
  await page.evaluate(p => {
    const el = document.createElement('div');
    el.className = 'og-label';
    el.innerHTML = `<div class="k"></div><h1></h1><p></p><div class="site">Instrumentarium</div>`;
    el.querySelector('.k').textContent = p.plate;
    el.querySelector('h1').textContent = p.title;
    el.querySelector('p').textContent = p.line;
    document.body.append(el);
  }, { plate: p.plate, title: p.title, line: p.line });
  // A view chosen for the card (dev server only: it uses the page's window.__instrument).
  if (p.view) {
    await page.evaluate(src => {
      const [pos, target] = (0, eval)(`(${src})`)(window.__instrument);
      window.__instrument.stage.flyTo(pos, target, 0);
    }, p.view.toString());
  }
  await page.waitForTimeout(3500);
  await page.screenshot({ path: new URL(`${p.id}.png`, out).pathname });
  await page.close();
  console.log('wrote', `public/og/${p.id}.png`);
}

// Home: the five plate drawings under the title.
const home = await context.newPage();
await home.goto(base, { waitUntil: 'networkidle' });
await home.evaluate(() => {
  const art = [...document.querySelectorAll('.plate svg')].map(s => s.outerHTML).join('');
  document.body.innerHTML = `
    <div style="width:1200px;height:630px;box-sizing:border-box;padding:52px 64px 40px;background:#f4efe3;color:#1b2a45;display:flex;flex-direction:column">
      <div style="font:600 19px 'Cormorant SC',serif;letter-spacing:.3em;color:#7a5a1e">A cabinet of the heavens</div>
      <div style="font:500 104px/1 'Cormorant Garamond',serif;margin:8px 0 10px">Instrumentarium</div>
      <div style="font:italic 400 29px/1.3 Spectral,serif;color:#3a3f4a">Measure the real night sky with five historical instruments, in 3D, in the browser</div>
      <div style="border-top:4px double #1b2a45;margin:30px 0 10px"></div>
      <div class="art" style="display:flex;gap:18px;flex:1;align-items:center">${art}</div>
    </div>`;
  document.body.style.margin = '0';
  for (const s of document.querySelectorAll('.art svg')) Object.assign(s.style, { flex: '1', height: '230px' });
});
await home.waitForTimeout(500);
await home.screenshot({ path: new URL('home.png', out).pathname });
console.log('wrote public/og/home.png');

await browser.close();
