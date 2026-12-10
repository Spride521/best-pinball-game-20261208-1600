// main.js — boots the game: input bindings, the animation loop, and the
// ?demo= states (title / play / multiball / gameover) used for screenshots.

import { Game } from './game.js';
import { drawGame } from './render.js';

const canvas = document.getElementById('table');
const panel = {
  score: document.getElementById('score'),
  high: document.getElementById('high'),
  mult: document.getElementById('mult'),
  balls: document.getElementById('balls'),
  message: document.getElementById('message'),
  lanterns: document.getElementById('lanterns'),
};

const game = new Game(canvas, panel);
window.PINBALL = game; // debug / test hook: PINBALL.score, PINBALL.state, …

const params = new URLSearchParams(location.search);
const demo = params.get('demo');
if (demo) game.applyDemo(demo);

// Keyboard.
window.addEventListener('keydown', (e) => {
  if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowDown'].includes(e.code)) e.preventDefault();
  if (!e.repeat) game.keyDown(e.code);
});
window.addEventListener('keyup', (e) => game.keyUp(e.code));

// Mouse: left half = left flipper, right half = right flipper;
// holding on the plunger lane charges the plunger.
let mouseSide = null;
canvas.addEventListener('mousedown', (e) => {
  game.sfx.ensure();
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width;
  if (game.state === 'plunger' && x > 0.9) { game.pressPlunger(true); mouseSide = 'plunger'; return; }
  if (game.state === 'title' || game.state === 'gameover') { game.startGame(); return; }
  mouseSide = x < 0.5 ? 'left' : 'right';
  if (mouseSide === 'left') game.pressLeft(true); else game.pressRight(true);
});
window.addEventListener('mouseup', () => {
  if (mouseSide === 'left') game.pressLeft(false);
  if (mouseSide === 'right') game.pressRight(false);
  if (mouseSide === 'plunger') game.pressPlunger(false);
  mouseSide = null;
});

// Buttons.
const startBtn = document.getElementById('startBtn');
startBtn.addEventListener('click', () => game.startGame());
const launchBtn = document.getElementById('launchBtn');
launchBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); game.sfx.ensure(); game.pressPlunger(true); });
launchBtn.addEventListener('pointerup', () => game.pressPlunger(false));
launchBtn.addEventListener('pointerleave', () => game.pressPlunger(false));
const muteBtn = document.getElementById('muteBtn');
muteBtn.addEventListener('click', () => {
  const muted = game.toggleMute();
  muteBtn.textContent = muted ? '🔇 SOUND OFF' : '🔊 SOUND ON';
  muteBtn.classList.toggle('secondary', muted);
});

// Main loop: fixed-step updates, render every frame.
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  game.update(dt);
  drawGame(game);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
