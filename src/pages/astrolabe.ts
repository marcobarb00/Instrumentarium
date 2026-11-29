// Astrolabe page: take a star's altitude with the alidade on the back, set the
// rete on the front from it, and read the hour with the rule.
import '../styles/atlas.css';
import * as THREE from 'three';
import { D2R, directionFromHorizontal, R2D, wrap180 } from '../core/astro';
import { displayName, type Star } from '../core/catalogue';
import { Observer } from '../core/observer';
import { apparentSolarTime, equationOfTime, zodiacPlace } from '../core/sun';
import { hhmm, zoneOffsetMinutes } from '../core/time';
import { CENTER_Y, AstrolabeModel } from '../instruments/astrolabe/model';
import { Stage, WebGLUnavailableError, type SightHooks } from '../three/stage';
import { standingViewToward } from '../three/views';
import { MeasurementCheck } from '../ui/check';
import { button, checkbox, h, numberField, selectField, slider } from '../ui/dom';
import { observerControls } from '../ui/observer-controls';
import { nudgePad } from '../ui/nudge-pad';
import { instrumentShell } from '../ui/shell';
import { astrolabeExplanation } from './explain/astrolabe';

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const V = () => new THREE.Vector3();

const shell = instrumentShell({
  id: 'astrolabe',
  kicker: 'Plate II',
  title: 'Astrolabe',
  lead: 'Hanging from its ring, the astrolabe measures a star’s altitude with the sighting rule on its back. On the front, the rete, a pierced map of the stars, turns over a plate engraved for your latitude. Set the star on its altitude circle and the rule, laid across the sun’s place, shows the hour.',
});

let stage: Stage;
try {
  stage = new Stage({
    container: shell.stage,
    labelLayer: shell.labels,
    sky: { compass: true },
    cameraPosition: new THREE.Vector3(-2.2, 1.5, -2.2),
    cameraTarget: new THREE.Vector3(0, CENTER_Y, 0),
    minDistance: 0.2,
  });
} catch (e) {
  if (e instanceof WebGLUnavailableError) shell.showError('This instrument needs WebGL, which isn’t available in this browser.');
  throw e;
}
shell.onInsetChange((left, bottom) => stage.setViewInset(left, bottom));

// A lantern carried by the observer, so whichever face is turned toward you can be read.
const handLamp = new THREE.PointLight(0xffd6a0, 1.6, 5, 1.2);
handLamp.position.set(0.25, 0.3, 0);
stage.camera.add(handLamp);
stage.scene.add(stage.camera);

const obs = new Observer();
const astro = new AstrolabeModel();
stage.scene.add(astro.root);
stage.sky.setOccluders([astro.root]);
let target: Star | null = null;
const noValue = () => '';

// ---- 1 · pick a star ----
const s1 = shell.section('1 · Pick a star', { why: 'rete' });
const pick = selectField('Star');
const where = h('div', { class: 'hint' });
s1.append(h('p', {}, 'Only stars with a pointer on the rete can be used.'), pick.el, where);

function refreshTargets(): void {
  const keep = pick.select.value, onRete = astro.reteStarIds();
  const vis = stage.sky.visibleNamed(6).filter(s => onRete.has(s.id));
  pick.select.replaceChildren(...vis.map(s => h('option', { value: s.name }, `${displayName(s)} · mag ${s.mag.toFixed(1)}`)));
  const next = vis.find(s => s.name === keep) ?? vis.find(s => s.name === 'Vega') ?? vis[0];
  if (next) pick.select.value = next.name;
  pickTarget();
}
function pickTarget(): void {
  target = stage.sky.visibleNamed(-90).find(s => s.name === pick.select.value) ?? null;
  stage.sky.setTarget(target);
  updateMarker();
  updateTexts();
}
pick.select.addEventListener('change', () => { pickTarget(); stage.goHome(); });

// Home view: standing behind the instrument, looking at the chosen star (due south, 30° up if none).
const centre = new THREE.Vector3(0, CENTER_Y, 0);
stage.setHomeView(() => {
  const p = target ? stage.sky.placeOf(target) : { alt: 30, az: 180 };
  return standingViewToward(centre, new THREE.Vector3(...directionFromHorizontal(p.alt, p.az)), { back: 1.8, side: -0.55, keep: centre });
});

// ---- camera helpers ----
/**
 * Look square-on at a face: the whole instrument, or a detail at `at` from
 * `dist` (desktop distance; moved back on small screens so as much shows).
 */
function viewFace(front: boolean, at?: THREE.Vector3, dist?: number): void {
  const whole = stage.fitDistance(0.5);
  dist = dist === undefined ? whole : dist * Math.max(1, whole / 1.2);
  astro.pose();
  const n = astro.frontNormal(V()).multiplyScalar(front ? 1 : -1);
  const tgt = at ?? astro.centre(V());
  stage.flyTo(tgt.clone().addScaledVector(n, dist).add(new THREE.Vector3(0, at ? 0 : 0.04, 0)), tgt);
}

// ---- the part being worked: the arrow keys move it ----
type Part = 'sight' | 'alidade' | 'rete' | 'rule';
/** The end of the alidade last moved on the calendar (1 = the star end). */
let aliEnd: 1 | -1 = 1;
const PAD_LABEL: Record<Part, NonNullable<SightHooks['pad']>> = {
  sight: { label: '◀ ▶ stand · ▲ ▼ alidade' },
  alidade: { label: 'Alidade', oneAxis: true },
  rete: { label: 'Rete', oneAxis: true },
  rule: { label: 'Rule', oneAxis: true },
};
const partHooks = (p: Part): SightHooks => ({
  ...sight,
  pad: PAD_LABEL[p],
  nudge: p === 'sight' ? sight.nudge : (right, up) => {
    const d = right + up;
    if (p === 'rete') setRete(astro.reteAngle + d);
    else if (p === 'rule') setRule(astro.ruleAngle + d);
    else setAlidade(astro.alt + d);
  },
});
/** Make `p` the part the arrow keys move. */
function focus(p: Part, end: 1 | -1 = aliEnd): void {
  aliEnd = end;
  stage.setAimHooks(partHooks(p));
}

// ---- 2 · altitude ----
const s2 = shell.section('2 · Take its altitude', { why: 'altitude' });
s2.append(h('p', {}, 'Turn the stand until the star is in the instrument’s plane, then raise the alidade until the star shows through both sights. Its end then points to the altitude on the scale round the back.'));
const turnS = slider({ label: 'Turn the stand', min: 0, max: 360, step: 0.05, value: astro.az, format: noValue, onInput: v => { setAim(v, astro.alt); focus('sight'); } });
const aliS = slider({ label: 'Raise the alidade', min: 0, max: 90, step: 0.05, value: astro.alt, format: noValue, onInput: v => { setAim(astro.az, v); focus('sight'); } });
const status = h('div', { class: 'status', role: 'status' }, 'Off target');
const facing = h('div', { class: 'status' });
const sightFacing = h('div', { class: 'facing' });
document.body.append(sightFacing);
const sightBtn = button('Look through the sights', () => (stage.inSight ? stage.exitSight() : stage.enterSight(sight)), 'primary');
const zoomAli = button('Zoom to the alidade’s end', () => { astro.pose(); viewFace(false, astro.alidadeTip(), 0.3); focus('sight'); });
const readAlt = numberField('Altitude you read °', { step: 0.5, placeholder: 'e.g. 21.5', min: 0, max: 90 });
s2.append(turnS.el, aliS.el, status, facing, sightBtn, zoomAli, readAlt.el);

function setAim(az: number, alt: number): void {
  astro.setAim(az, Math.max(0, Math.min(90, alt)));
  turnS.set(astro.az); aliS.set(astro.alt); dateS.set(((astro.alt % 360) + 360) % 360);
}
/** Turn the alidade anywhere round the back (setting the date). */
function setAlidade(a: number): void {
  astro.setAim(astro.az, a);
  aliS.set(Math.max(0, Math.min(90, astro.alt))); dateS.set(((astro.alt % 360) + 360) % 360);
}
const sight: SightHooks = {
  eye: out => astro.eye(out),
  aim: out => astro.sightDirection(out),
  nudge: (right, up) => setAim(astro.az + right / Math.max(0.2, Math.cos(astro.alt * D2R)), astro.alt + up),
  fov: 9,
  // Start well behind the pierced vanes, so they and the disc's edge look small in the wide view.
  wideBack: 0.7,
  pad: { label: '◀ ▶ stand · ▲ ▼ alidade' },
};
stage.setAimHooks(sight);
nudgePad(stage, { closeUps: true });
stage.onSightChange(on => {
  sightBtn.textContent = on ? 'Step back from the instrument' : 'Look through the sights';
  shell.showSight(on, { exit: () => stage.exitSight(), zoom: d => stage.zoomSight(d) });
  if (on) stage.setAimHooks(sight);
});

// ---- 3 · rete ----
const s3 = shell.section('3 · Set the rete', { why: 'setting' });
const reteHint = h('p', {});
const sideNote = h('p', { class: 'note' });
const reteS = slider({ label: 'Turn the rete', min: 0, max: 360, step: 0.05, value: astro.reteAngle, format: noValue, onInput: v => { setRete(v); focus('rete'); } });
const showFront = button('Show the front', () => viewFace(true));
const zoomPointer = button('Zoom to the star’s pointer', () => {
  astro.pose();
  const p = target && astro.pointerTip(target.id);
  if (p) viewFace(true, p, 0.42);
  focus('rete');
});
const mark = checkbox('Mark the star’s pointer', () => updateMarker());
mark.input.checked = true;
const sideStatus = h('div', { class: 'status', role: 'status' });
s3.append(reteHint, showFront, zoomPointer, reteS.el, sideStatus, mark.el, h('p', { class: 'note' }, 'You can also drag the rete, the rule or the alidade on the instrument. Arrow keys move whichever part you used last (Shift = fine).'), sideNote);

function setRete(psi: number): void { astro.setRete(psi); reteS.set(astro.reteAngle); }
function updateMarker(): void { astro.setMarker(mark.input.checked && target ? target.id : -1); }

// ---- 4 · sun's place ----
const s4 = shell.section('4 · Find the sun’s place', { why: 'sun' });
const dateText = h('p', {});
const dateS = slider({ label: 'Turn the alidade', min: 0, max: 360, step: 0.05, value: ((astro.alt % 360) + 360) % 360, format: noValue, onInput: v => { setAlidade(v); focus('alidade', 1); } });
const showBack = button('Show the back', () => { viewFace(false); focus('alidade'); });
// Close up on the calendar where the alidade's edge crosses it, a little to the open side of the edge.
const zoomCal = button('Zoom to the alidade on the calendar', () => {
  astro.pose();
  viewFace(false, astro.alidadeEnd(aliEnd, 0.68).addScaledVector(astro.alidadeOpenSide(V()), 0.02), 0.3);
  focus('alidade');
});
const sunAnswer = h('p', {});
const sunReveal = h('details', { class: 'reveal' }, h('summary', {}, 'Check the sun’s place'), sunAnswer);
s4.append(dateText, showBack, dateS.el, zoomCal, sunReveal);

// ---- 5 · hour ----
const s5 = shell.section('5 · Read the hour', { why: 'hour' });
s5.append(h('p', {}, 'On the front, find the sun’s degree on the rete’s ecliptic ring. Turn the rule until its edge crosses it, then read the hour where the same end of the rule crosses the rim. Each small division is 4 minutes.'));
const ruleS = slider({ label: 'Turn the rule', min: 0, max: 360, step: 0.05, value: astro.ruleAngle, format: noValue, onInput: v => { setRule(v); focus('rule'); } });
const zoomSun = button('Zoom to the sun’s place', () => { astro.pose(); viewFace(true, astro.sunPoint(), 0.42); focus('rule'); });
const zoomRim = button('Zoom to the rim under the rule', () => { astro.pose(); viewFace(true, astro.ruleTip(astro.ruleEndOverSun()), 0.32); focus('rule'); });
const backToSky = button('Back to the sky view (Esc)', () => stage.goHome());
const timeId = 'astro-time';
const timeIn = h('input', { type: 'time', id: timeId, step: '60' });
const timeField = h('div', { class: 'field' }, h('label', { for: timeId, class: 'field-row' }, h('span', {}, 'Hour you read')), timeIn);
const check = new MeasurementCheck();
const checkBtn = button('Check my measurement', checkMeasurement, 'primary');
s5.append(zoomSun, ruleS.el, zoomRim, backToSky, timeField, checkBtn, check.el);

function setRule(psi: number): void { astro.setRule(psi); ruleS.set(astro.ruleAngle); }

const fmtMin = (m: number) => hhmm(((Math.round(m) % 1440) + 1440) % 1440);
const signedMin = (e: number) => { const r = Math.round(e); return `${r >= 0 ? '+' : '−'}${Math.abs(r)} min`; };

function checkMeasurement(): void {
  if (!target) return;
  const [hh, mm] = timeIn.value.split(':').map(Number);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) { check.message('Type the hour you read where the rule crosses the rim.'); return; }
  const solar = apparentSolarTime(obs.utc, obs.lon) * 60;
  const p = stage.sky.placeOf(target);
  const readings = [{ quantity: 'Hour', yours: hh * 60 + mm, truth: solar, circular: true, period: 1440, format: fmtMin, formatError: signedMin }];
  const a = parseFloat(readAlt.input.value);
  if (!Number.isNaN(a)) readings.push({ quantity: 'Altitude', yours: a, truth: p.alt } as typeof readings[number]);

  // Sundial time vs clock time: the equation of time, and the distance from the zone's meridian.
  const zoneMin = zoneOffsetMinutes(obs.zone, obs.utc), eot = equationOfTime(obs.utc), lonMin = obs.lon * 4 - zoneMin;
  const clockMin = (obs.utc.getTime() / 60000 + zoneMin) % 1440;
  const dLon = obs.lon - zoneMin / 4;
  const foot = `An astrolabe tells local sundial time. The clock read ${fmtMin(clockMin)} (${obs.zoneLabel}); sundial time differs by ${signedMin(eot + lonMin)}: `
    + `${signedMin(eot)} from the equation of time (the sun’s uneven pace through the year) and ${signedMin(lonMin)} because ${obs.place.name === 'Custom place' ? 'this place' : obs.place.name} lies `
    + `${Math.abs(dLon).toFixed(1)}° ${dLon < 0 ? 'west' : 'east'} of the meridian its clocks keep.`;
  check.show(displayName(target), readings, {
    fine: 6, close: 20,
    fineText: 'Excellent: within the few minutes an astrolabe can show.',
    closeText: 'Close. Check the altitude, the side of the meridian, and where the rule crosses the rim.',
    farText: 'Quite far off. Is the pointer on the correct side of the meridian, and the rule on the sun’s place?',
  }, foot);
}

// ---- how it works ----
shell.explain(astrolabeExplanation({
  plate: () => { viewFace(true); stage.highlight([astro.plate]); },
  rete: () => { viewFace(true); stage.highlight([astro.rete]); },
  back: () => { viewFace(false); stage.highlight([astro.alidade, astro.back]); },
  pointer: () => {
    astro.pose();
    const p = target && astro.pointerTip(target.id);
    if (p) viewFace(true, p, 0.42); else viewFace(true);
    stage.highlight([astro.rete]);
  },
  hour: () => { viewFace(true); stage.highlight([astro.ruleMesh, astro.limb]); },
}));

// ---- the sky ----
const sSky = shell.section('The sky');
const exact = h('div', { class: 'exact' });
const cheat = checkbox('Show exact instrument readings');
sSky.append(observerControls(obs), cheat.el, exact);

function updateTexts(): void {
  const [y, m, d] = obs.localDate.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  dateText.textContent = `On the back, turn the alidade until one end lies on today’s date, ${day}, on the calendar: the innermost ring, with a mark for every day. Beside it, the zodiac ring gives the sun’s place, a sign and a degree. Late in the evening the sun is about half a day past the date’s mark.`;
  sunAnswer.textContent = `At ${obs.clockLabel} the sun stands at ${zodiacPlace(astro.sunLon)}.`;
  if (!target) {
    where.textContent = 'No star with a pointer is up. Try a later hour.';
    reteHint.textContent = ''; sideNote.textContent = '';
    return;
  }
  const p = stage.sky.placeOf(target);
  const dir = COMPASS[Math.round(p.az / 45) % 8], high = p.alt < 25 ? 'low' : p.alt < 55 ? 'midway up' : 'high';
  where.textContent = `Look ${high} in the ${dir}.`;
  reteHint.textContent = `Turn the rete until the tip of ${displayName(target)}’s pointer lies on the altitude circle of your reading. Each circle crosses both halves of the plate, so choose by the way you faced to sight the star. Facing anywhere from north through east to south (azimuth 0° to 180°), use the left half, marked ORIENS, east. Facing from south through west to north (180° to 360°), use the right half, marked OCCIDENS, west. The circles are 2° apart, numbered every 10° down the meridian.`;
  const ha = Math.abs(wrap180(obs.lst - p.ra));
  sideNote.textContent = ha < 20 || ha > 160
    ? `${displayName(target)} is close to the meridian, where its altitude hardly changes, so the hour you find will be uncertain. A star further east or west gives a sharper answer.`
    : '';
}

function updateSky(): void {
  stage.updateSky(obs);
  astro.configure(obs.lat, obs.utc);
  refreshTargets();
}
obs.onChange(updateSky);
updateSky();
stage.goHome(0);

// ---- dragging the rete and rule on the front, and the alidade on the back ----
{
  const el = stage.renderer.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const plane = new THREE.Plane(), hit = V();
  let grab: { part: 'rete' | 'rule' | 'alidade'; last: number; id: number } | null = null;
  const cast = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, stage.camera);
  };
  /** Angle of the pointer about the centre, on the front (clockwise) or the back (the alidade's sense). */
  const angleAt = (e: PointerEvent, back: boolean): number | null => {
    cast(e);
    astro.pose();
    plane.setFromNormalAndCoplanarPoint(astro.frontNormal(V()), astro.centre(V()));
    if (!ray.ray.intersectPlane(plane, hit)) return null;
    return back ? astro.backAngleOf(hit) : astro.frontAngleOf(hit);
  };
  const isAlidade = (o: THREE.Object3D | null): boolean => !!o && (o === astro.alidade || isAlidade(o.parent));
  // Capture phase: runs before the orbit controls, which are disabled while dragging a part.
  el.addEventListener('pointerdown', e => {
    if (stage.inSight || grab) return;
    cast(e);
    astro.pose();
    const first = ray.intersectObject(astro.root, true)[0];
    if (!first) return;
    const o = first.object;
    const which = o.parent === astro.ruleGroup ? 'rule' : (o === astro.rete || o === astro.plate) ? 'rete'
      : (isAlidade(o) || o === astro.back) ? 'alidade' : null;
    if (!which) return;
    const a = angleAt(e, which === 'alidade');
    if (a === null) return;
    grab = { part: which, last: a, id: e.pointerId };
    stage.controls.enabled = false;
    el.setPointerCapture(e.pointerId);
    // Remember which end of the alidade was grabbed, for the calendar close-up.
    focus(which, Math.cos((a - astro.alt) * D2R) >= 0 ? 1 : -1);
  }, { capture: true });
  el.addEventListener('pointermove', e => {
    if (!grab || e.pointerId !== grab.id) return;
    const a = angleAt(e, grab.part === 'alidade');
    if (a === null) return;
    const d = wrap180(a - grab.last) * (e.shiftKey ? 0.2 : 1);
    grab.last = a;
    if (grab.part === 'rete') setRete(astro.reteAngle + d);
    else if (grab.part === 'rule') setRule(astro.ruleAngle + d);
    else setAlidade(astro.alt + d);
  });
  const end = (e: PointerEvent) => {
    if (!grab || e.pointerId !== grab.id) return;
    grab = null;
    if (!stage.inSight) stage.controls.enabled = true;
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

// ---- per frame ----
const aim = V(), tdir = V(), tip = V();
const WINDS = ['north', 'north-north-east', 'north-east', 'east-north-east', 'east', 'east-south-east', 'south-east', 'south-south-east',
  'south', 'south-south-west', 'south-west', 'west-south-west', 'west', 'west-north-west', 'north-west', 'north-north-west'];
const sideLabels = ([[-1, 'East'], [1, 'West']] as const).map(([side, name]) => {
  const el = h('div', { class: 'slabel compass cardinal plate-side' }, name);
  shell.labels.append(el);
  return { side, el };
});
const sideP = V(), toCam = V(), frontN = V();
/** While the front faces the observer, name the plate's two halves beside the rim. */
function placeSideLabels(): void {
  const w = shell.stage.clientWidth, ht = shell.stage.clientHeight;
  astro.frontNormal(frontN); toCam.subVectors(stage.camera.position, astro.centre(sideP)).normalize();
  const show = !stage.inSight && frontN.dot(toCam) > 0.5;
  for (const { side, el } of sideLabels) {
    el.style.display = show ? 'block' : 'none';
    if (!show) continue;
    astro.besideRim(side, sideP).project(stage.camera);
    el.style.left = `${((sideP.x + 1) / 2) * w}px`; el.style.top = `${((1 - sideP.y) / 2) * ht}px`;
  }
}
stage.onFrame(() => {
  astro.pose();
  placeSideLabels();
  const faced = `Facing ${WINDS[Math.round(astro.az / 22.5) % 16]} · azimuth ${Math.round(astro.az) % 360}°`;
  facing.textContent = faced; sightFacing.textContent = faced;
  if (target) {
    const p = stage.sky.placeOf(target);
    // Where the pointer lies now: a plain fact about the instrument, for the observer to compare.
    const ha = wrap180(astro.reteAngle - p.ra);
    sideStatus.textContent = `${displayName(target)}’s pointer is on the ${ha < 0 ? 'left half of the plate (east)' : 'right half of the plate (west)'}.`;
    astro.sightDirection(aim);
    tdir.set(...directionFromHorizontal(p.alt, p.az));
    const off = aim.angleTo(tdir) * R2D;
    const on = off < 0.35;
    status.classList.toggle('on', on);
    status.textContent = on ? `On target (${off.toFixed(2)}° off): now read the alidade` : `Off target by ${off.toFixed(1)}°`;
  }
  if (cheat.input.checked) {
    let s = `Alidade reads ${astro.readAlidade().toFixed(2)}°, and ${zodiacPlace(astro.readZodiac(aliEnd))} on the zodiac · rule reads ${fmtMin(astro.readRule(astro.ruleEndOverSun()) * 60)} · sundial time ${fmtMin(apparentSolarTime(obs.utc, obs.lon) * 60)}`;
    const t = target && astro.pointerTip(target.id, tip);
    const r = t && astro.plateReadingAt(t);
    if (target && r) s += ` · ${displayName(target)}’s pointer is on the ${r.alt.toFixed(2)}° circle, ${r.az < 180 ? 'east' : 'west'}`;
    exact.textContent = s;
  } else exact.textContent = '';
});
stage.start();

if (import.meta.env.DEV) Object.assign(window, { __instrument: { stage, astro, obs } });
