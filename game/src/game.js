// game.js — Neon Night Market pinball: game state, scoring, lanterns,
// multiball, ramp rides, plunger, input and the demo states used for shots.

import { Ball, Flipper, collideSegment, clamp } from './physics.js';
import { buildTable, W, H } from './table.js';
import { SoundFX } from './audio.js';

export const STATES = ['title', 'plunger', 'playing', 'gameover'];

export class Game {
  constructor(canvas, panel) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.panel = panel; // {score, high, mult, balls, message, lanterns}
    this.sfx = new SoundFX();
    this.table = buildTable();
    this.flipperL = new Flipper(this.table.flipperL.x, this.table.flipperL.y, 'left');
    this.flipperR = new Flipper(this.table.flipperR.x, this.table.flipperR.y, 'right');
    this.high = Number(localStorage.getItem('neon-night-market-high') || 0);
    this.reset(false);
    this.banner = null;      // {text, sub, until}
    this.bannerUntil = 0;
    this.time = 0;
    this.paused = false;
    this.charge = 0;         // plunger charge 0..1
    this.charging = false;
    this.launchTimer = 0;    // window for the skill shot
    this.ride = null;        // {ramp, t, dur, ball}
    this.stuckTimer = 0;
    this.stuckNudges = 0;
    this.combo = 0;
    this.comboUntil = 0;
    this.multiballUntil = 0;
    this.extraBallAwarded = false;
    this.demo = null;
  }

  reset(startPlaying) {
    this.score = 0;
    this.ballsLeft = 3;
    this.ballNumber = 1;
    this.balls = [];
    this.lanterns = [false, false, false, false, false];
    this.multiplier = 1;
    this.combo = 0;
    this.multiballUntil = 0;
    this.extraBallAwarded = false;
    this.state = startPlaying ? 'plunger' : 'title';
    this.charge = 0;
    this.ride = null;
    if (startPlaying) this.serveBall();
    this.syncPanel();
    this.setMessage(startPlaying ? 'Hold SPACE to charge, release to launch!' : 'Press SPACE to start');
  }

  serveBall() {
    const p = this.table.plunger;
    const b = new Ball(p.x, p.y);
    this.balls = [b];
    this.state = 'plunger';
    this.charge = 0;
    this.stuckNudges = 0;
    this.stuckTimer = 0;
  }

  startGame() {
    this.sfx.ensure();
    this.reset(true);
    this.showBanner('BALL 1', 'Light all 5 lanterns for MULTIBALL');
  }

  // ---- scoring ------------------------------------------------------------
  addPoints(base, label) {
    const mult = this.multiplier * (this.time < this.multiballUntil ? 2 : 1);
    const pts = base * mult;
    this.score += pts;
    if (label) this.showBanner(`+${pts.toLocaleString()}`, label);
    if (this.score > this.high) {
      this.high = this.score;
      localStorage.setItem('neon-night-market-high', String(this.high));
    }
    if (!this.extraBallAwarded && this.score >= 25000) {
      this.extraBallAwarded = true;
      this.ballsLeft += 1;
      this.sfx.extraBall();
      this.showBanner('EXTRA BALL!', '25,000 points — one more ball');
      this.setMessage('EXTRA BALL earned!');
    }
    this.syncPanel();
    return pts;
  }

  bumpCombo() {
    if (this.time < this.comboUntil) this.combo = Math.min(this.combo + 1, 5);
    else this.combo = 1;
    this.comboUntil = this.time + 1.4;
    this.multiplier = this.combo;
    this.syncPanel();
  }

  lightLantern(i) {
    if (this.lanterns[i]) return;
    this.lanterns[i] = true;
    this.syncPanel();
    if (this.lanterns.every(Boolean)) this.startMultiball();
  }

  startMultiball() {
    this.lanterns = [false, false, false, false, false];
    this.multiballUntil = this.time + 30;
    this.sfx.multiball();
    this.showBanner('🌟 MULTIBALL! 🌟', '3 balls · 2× points for 30 seconds');
    this.setMessage('MULTIBALL! Keep all three balls alive!');
    const p = this.table.plunger;
    for (let k = 0; k < 2; k++) {
      const b = new Ball(p.x - 14 + k * 28, p.y - 30 - k * 40);
      b.vx = (k === 0 ? -260 : 260);
      b.vy = -900;
      this.balls.push(b);
    }
    this.syncPanel();
  }

  showBanner(text, sub = '') {
    this.banner = { text, sub };
    this.bannerUntil = this.time + 1.6;
  }

  setMessage(text) {
    if (this.panel.message) this.panel.message.textContent = text;
  }

  syncPanel() {
    if (!this.panel.score) return;
    this.panel.score.textContent = this.score.toLocaleString();
    this.panel.high.textContent = this.high.toLocaleString();
    const mult = this.multiplier * (this.time < this.multiballUntil ? 2 : 1);
    this.panel.mult.textContent = 'x' + mult;
    this.panel.balls.textContent = String(this.ballsLeft);
    if (this.panel.lanterns) {
      [...this.panel.lanterns.children].forEach((el, i) => {
        el.classList.toggle('lit', !!this.lanterns[i]);
      });
    }
  }

  // ---- input --------------------------------------------------------------
  pressLeft(down) { this.flipperL.pressed = down; if (down) this.sfx.flipper(); }
  pressRight(down) { this.flipperR.pressed = down; if (down) this.sfx.flipper(); }

  pressPlunger(down) {
    if (this.state !== 'plunger') return;
    if (down) { this.charging = true; this.sfx.ensure(); }
    else if (this.charging) { this.charging = false; this.launch(); }
  }

  launch() {
    const b = this.balls[0];
    if (!b) return;
    const power = 0.35 + 0.65 * this.charge;
    b.vy = -(620 + 980 * power);
    b.vx = 0;
    b.x = this.table.plunger.x;
    b.launchPower = power;
    this.state = 'playing';
    this.launchTimer = this.time + 3.5;
    this.charge = 0;
    this.sfx.launch();
    this.setMessage('Ball in play — keep it alive!');
  }

  keyDown(code) {
    this.sfx.ensure();
    if (code === 'ArrowLeft' || code === 'KeyZ' || code === 'KeyA') { this.pressLeft(true); return; }
    if (code === 'ArrowRight' || code === 'KeyM' || code === 'Slash') { this.pressRight(true); return; }
    if (code === 'Space' || code === 'ArrowDown') {
      if (this.state === 'title') { this.startGame(); return; }
      if (this.state === 'gameover') { this.startGame(); return; }
      this.pressPlunger(true);
      return;
    }
    if (code === 'KeyP') { this.paused = !this.paused; this.setMessage(this.paused ? 'Paused — press P to resume' : 'Ball in play'); return; }
    if (code === 'KeyR') { this.startGame(); return; }
  }
  keyUp(code) {
    if (code === 'ArrowLeft' || code === 'KeyZ' || code === 'KeyA') this.pressLeft(false);
    if (code === 'ArrowRight' || code === 'KeyM' || code === 'Slash') this.pressRight(false);
    if (code === 'Space' || code === 'ArrowDown') this.pressPlunger(false);
  }

  toggleMute() {
    this.sfx.muted = !this.sfx.muted;
    return this.sfx.muted;
  }

  // ---- update -------------------------------------------------------------
  update(dt) {
    this.time += dt;
    if (this.paused) return;
    this.flipperL.update(dt);
    this.flipperR.update(dt);

    if (this.state === 'plunger' && this.charging) {
      this.charge = Math.min(1, this.charge + dt / 1.1);
    }
    // Pin the ball on the plunger until it is launched.
    if (this.state === 'plunger' && this.balls.length > 0) {
      const pb = this.balls[0];
      pb.x = this.table.plunger.x; pb.y = this.table.plunger.y;
      pb.vx = 0; pb.vy = 0;
    }
    if (this.state !== 'playing' && this.state !== 'plunger') return;

    // Ramp ride: the ball follows the tube, physics paused for it.
    if (this.ride) {
      const r = this.ride;
      r.t += dt / r.dur;
      const pts = r.ramp.path;
      const f = clamp(r.t, 0, 1) * (pts.length - 1);
      const i = Math.min(Math.floor(f), pts.length - 2);
      const fr = f - i;
      r.ball.x = pts[i].x + (pts[i + 1].x - pts[i].x) * fr;
      r.ball.y = pts[i].y + (pts[i + 1].y - pts[i].y) * fr;
      if (r.t >= 1) {
        if (r.exitVx !== undefined) {
          r.ball.vx = r.exitVx;
          r.ball.vy = r.exitVy;
        } else {
          const last = pts[pts.length - 1], prev = pts[pts.length - 2];
          const dx = last.x - prev.x, dy = last.y - prev.y;
          const len = Math.hypot(dx, dy) || 1;
          r.ball.vx = (dx / len) * 520;
          r.ball.vy = Math.abs(dy / len) * 520 + 200;
        }
        this.ride = null;
      }
      return;
    }

    const sub = 4;
    const sdt = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (const b of this.balls) {
        b.step(sdt);
        this.collideBall(b);
        // Safety net: a ball must never leave the table shell.
        if (b.x < 41) { b.x = 41; b.vx = Math.abs(b.vx); }
        if (b.x > 679) { b.x = 679; b.vx = -Math.abs(b.vx); }
        if (b.y < 91) { b.y = 91; b.vy = Math.abs(b.vy); }
      }
      for (const b of this.balls) {
        this.flipperL.collide(b);
        this.flipperR.collide(b);
      }
    }

    this.checkScoring();
    this.checkDrain();
    this.checkStuck(dt);
    if (this.time > this.comboUntil && this.combo !== 0) { this.combo = 0; this.multiplier = 1; this.syncPanel(); }
    if (this.table.spinner.cooldown > 0) this.table.spinner.cooldown -= dt;
    if (Math.abs(this.table.spinner.spin) > 0.1) {
      this.table.spinner.angle += this.table.spinner.spin * dt;
      this.table.spinner.spin *= 0.92;
    }
    for (const t of this.table.targets) if (t.flash > 0) t.flash -= dt;
  }

  collideBall(b) {
    for (const seg of this.table.walls) collideSegment(b, seg);
    // Bumpers.
    for (const bp of this.table.bumpers) {
      const dx = b.x - bp.x, dy = b.y - bp.y;
      const d = Math.hypot(dx, dy);
      if (d < b.r + bp.r && d > 0.001) {
        const nx = dx / d, ny = dy / d;
        b.x = bp.x + nx * (b.r + bp.r);
        b.y = bp.y + ny * (b.r + bp.r);
        const speed = Math.max(720, Math.hypot(b.vx, b.vy) * 0.9);
        b.vx = nx * speed; b.vy = ny * speed;
        bp.flash = 1;
        this.bumpCombo();
        this.addPoints(100);
        this.sfx.bumper();
      }
    }
    // Rollover lanes.
    for (const ro of this.table.rollovers) {
      if (!ro.litOnce && Math.hypot(b.x - ro.x, b.y - ro.y) < b.r + ro.r + 4) {
        ro.litOnce = true;
        this.lightLantern(ro.key);
        this.addPoints(200, 'ROLLOVER +200');
        this.sfx.rollover();
        if (this.time < this.launchTimer && ro.key === 1) {
          this.addPoints(1000, 'SKILL SHOT +1000!');
          this.sfx.skill();
        }
        setTimeout(() => { ro.litOnce = false; }, 600);
      }
    }
    // Standup targets.
    for (const t of this.table.targets) {
      if (Math.hypot(b.x - t.x, b.y - t.y) < b.r + t.r && t.flash <= 0) {
        t.flash = 0.6;
        const nx = (b.x - t.x) / (Math.hypot(b.x - t.x, b.y - t.y) || 1);
        b.vx = Math.abs(nx) < 0.2 ? 260 : nx * 420;
        b.vy = -260;
        this.lightLantern(t.key);
        this.addPoints(250, 'TARGET +250');
        this.sfx.target();
      }
    }
    // Slingshots: kick the ball when its centre enters the triangle.
    for (const s of this.table.slings) {
      if (this.pointInTriangle(b, s.pts)) {
        const cx = (s.pts[0].x + s.pts[1].x + s.pts[2].x) / 3;
        const cy = (s.pts[0].y + s.pts[1].y + s.pts[2].y) / 3;
        const dx = b.x - cx, dy = b.y - cy;
        const len = Math.hypot(dx, dy) || 1;
        b.vx = (dx / len) * 560;
        b.vy = (dy / len) * 560 - 120;
        s.flash = 1;
        this.addPoints(50);
        this.sfx.sling();
        setTimeout(() => { s.flash = 0; }, 200);
      }
      if (s.flash > 0) s.flash -= 0.016;
    }
    // Spinner.
    const sp = this.table.spinner;
    if (sp.cooldown <= 0 && Math.hypot(b.x - sp.x, b.y - sp.y) < b.r + sp.len / 2 + 6) {
      sp.cooldown = 0.5;
      sp.spin = (b.vx > 0 ? 1 : -1) * 14;
      b.vx *= 1.05; b.vy *= 1.02;
      this.addPoints(100, 'SPINNER +100');
      this.sfx.target();
    }
    // Ramp entrances: ball moving up through the mouth rides the tube.
    if (!this.ride) {
      for (const ramp of this.table.ramps) {
        if (b.vy < -120 && Math.hypot(b.x - ramp.enter.x, b.y - ramp.enter.y) < ramp.enter.r) {
          this.ride = { ramp, t: 0, dur: 0.95, ball: b };
          this.addPoints(500, 'RAMP +500');
          this.sfx.ramp();
          break;
        }
      }
    }
    // Orbit: a ball racing up the plunger lane rides the top arc into play.
    // Full power stops at the top and drops through the centre lane.
    // Triggered well before the ball can touch the arc's chords.
    if (!this.ride && b.x > 655 && b.y < 430 && b.vy < -100) {
      const full = (b.launchPower ?? 1) >= 0.8;
      this.ride = full
        ? { ramp: { path: this.table.orbitTopPath, key: 'orbit-top' }, t: 0, dur: 0.5, ball: b, exitVx: 0, exitVy: 160 }
        : { ramp: { path: this.table.orbitPath, key: 'orbit' }, t: 0, dur: 0.95, ball: b };
    }
  }

  pointInTriangle(p, tri) {
    const [a, b, c] = tri;
    const d = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    const w1 = ((b.y - c.y) * (p.x - c.x) + (c.x - b.x) * (p.y - c.y)) / d;
    const w2 = ((c.y - a.y) * (p.x - c.x) + (a.x - c.x) * (p.y - c.y)) / d;
    const w3 = 1 - w1 - w2;
    return w1 >= 0 && w2 >= 0 && w3 >= 0;
  }

  checkScoring() {
    // Rollover / bumper flashes decay.
    for (const bp of this.table.bumpers) if (bp.flash > 0) bp.flash -= 0.02;
  }

  checkDrain() {
    const alive = [];
    for (const b of this.balls) {
      if (b.y > this.table.drainY || b.y > H + 40 || b.x < -40 || b.x > W + 40) {
        // Ball drained (only counts while playing, not on the plunger lane).
        if (this.state === 'playing') {
          this.sfx.drain();
          this.showBanner('BALL DRAINED', this.ballsLeft > 1 ? `${this.ballsLeft - 1} ball${this.ballsLeft - 1 === 1 ? '' : 's'} left` : 'Last ball!');
        }
      } else alive.push(b);
    }
    if (alive.length !== this.balls.length) {
      this.balls = alive;
      if (this.balls.length === 0) this.nextBall();
    }
  }

  nextBall() {
    this.ballsLeft -= 1;
    this.ballNumber += 1;
    this.combo = 0; this.multiplier = 1;
    this.syncPanel();
    if (this.ballsLeft <= 0) {
      this.state = 'gameover';
      this.sfx.gameOver();
      this.setMessage(`Game over — ${this.score.toLocaleString()} points. Press SPACE to play again!`);
    } else {
      this.serveBall();
      this.showBanner(`BALL ${4 - this.ballsLeft}`, 'Hold SPACE to launch');
      this.setMessage('Hold SPACE to charge, release to launch!');
    }
  }

  checkStuck(dt) {
    if (this.state !== 'playing' || this.balls.length === 0 || this.ride) return;
    const b = this.balls[0];
    const slow = b.speed() < 25 && b.y < 900;
    if (slow) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 2.5) {
        this.stuckTimer = 0;
        this.stuckNudges += 1;
        if (this.stuckNudges >= 2) {
          this.stuckNudges = 0;
          b.x = this.table.plunger.x; b.y = this.table.plunger.y - 60;
          b.vx = 0; b.vy = -500;
          this.showBanner('BALL SAVED', 'Back to the plunger lane');
        } else {
          b.vy = -420; b.vx = (Math.random() - 0.5) * 300;
          this.showBanner('NUDGE!', 'The table gives the ball a shake');
        }
      }
    } else this.stuckTimer = 0;
  }

  // ---- demo states (for screenshots / testing) -----------------------------
  applyDemo(kind) {
    this.demo = kind;
    if (kind === 'title') { this.reset(false); return; }
    if (kind === 'gameover') {
      this.reset(true);
      this.score = 86200;
      this.high = Math.max(this.high, 86200);
      this.ballsLeft = 0;
      this.ballNumber = 3;
      this.state = 'gameover';
      this.syncPanel();
      this.setMessage('Game over — 86,200 points. Press SPACE to play again!');
      return;
    }
    // play / multiball: a live game with balls on the table.
    this.reset(true);
    this.state = 'playing';
    this.score = kind === 'multiball' ? 48300 : 12450;
    this.combo = 3; this.multiplier = 3; this.comboUntil = this.time + 10;
    this.lanterns = kind === 'multiball' ? [true, true, true, true, true] : [true, false, true, false, false];
    const b1 = new Ball(360, 620); b1.vx = 320; b1.vy = -640;
    const b2 = new Ball(300, 500); b2.vx = -240; b2.vy = 420;
    this.balls = kind === 'multiball' ? [b1, b2, new Ball(430, 420)] : [b1];
    if (kind === 'multiball') {
      this.balls[2].vx = 180; this.balls[2].vy = -520;
      this.multiballUntil = this.time + 22;
      this.showBanner('🌟 MULTIBALL! 🌟', '3 balls · 2× points');
    } else {
      this.showBanner('COMBO x3', 'Keep the bumpers ringing!');
    }
    this.syncPanel();
  }
}
