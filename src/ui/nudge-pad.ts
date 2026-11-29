// On-screen arrow keys: a small pad beside the view that moves whatever the
// arrow keys move (the sight view's aim, or the part last used), one step per
// tap and continuously while held. "Fine" is the Shift-arrow step.
import type { Stage } from '../three/stage';
import { h, repeatButton } from './dom';

export function nudgePad(stage: Stage, o: { closeUps?: boolean } = {}): HTMLElement {
  let fine = false;
  const fineBtn = h('button', { type: 'button', class: 'btn pad-fine', 'aria-pressed': 'false', title: 'Small steps' }, 'Fine');
  fineBtn.addEventListener('click', () => {
    fine = !fine;
    fineBtn.setAttribute('aria-pressed', String(fine));
    fineBtn.classList.toggle('on', fine);
  });
  const caption = h('div', { class: 'pad-label' });
  const step = (dx: number, dy: number) => () => stage.nudgeAim(dx, dy, fine);
  const up = repeatButton('▲', 'Up', step(0, 1));
  const down = repeatButton('▼', 'Down', step(0, -1));
  const left = repeatButton('◀', 'Left', step(-1, 0));
  const right = repeatButton('▶', 'Right', step(1, 0));
  for (const [b, cls] of [[up, 'up'], [down, 'down'], [left, 'left'], [right, 'right']] as const) b.classList.add('pad-' + cls);
  const grid = h('div', { class: 'pad-grid' }, up, left, fineBtn, right, down);
  const pad = h('div', { class: 'nudge-pad', role: 'group', 'aria-label': 'Fine positioning' }, caption, grid);
  document.body.append(pad);

  let shown = false, label = '', one = false;
  stage.onFrame(() => {
    const aim = stage.activeAim;
    const show = !!aim && (stage.inSight || (!!o.closeUps && stage.closeUp));
    if (show !== shown) { shown = show; pad.classList.toggle('on', show); }
    if (!show || !aim) return;
    const l = aim.pad?.label ?? 'Aim', a = !!aim.pad?.oneAxis;
    if (l !== label) { label = l; caption.textContent = l; pad.setAttribute('aria-label', `Fine positioning: ${l}`); }
    if (a !== one) { one = a; pad.classList.toggle('one-axis', a); }
  });
  return pad;
}
