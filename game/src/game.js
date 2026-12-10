// game.js — Neon Night Market pinball: game state, scoring, lanterns,
// multiball, ramp rides, plunger, input and the demo states used for shots.

import { Ball, Flipper, collideSegment, closestOnSegment, clamp } from './physics.js';
import { buildTable, W, H } from './table.js';
import { createRampOrders } from './ramp-orders.js';
import { SoundFX } from './audio.js';

export const STATES = ['title', 'plunger', 'playing', 'gameover'];

// ---- arc-length ride helpers (scoring ramps only) -------------------------
// The old ride stepped through path points by index, so the ball teleported
// from its real entry point to the mouth on the first frame and ran at
// uneven speed (the path's bezier samples are not evenly spaced). These
// helpers let a ramp ride advance by cumulative arc length instead, along
// an entry path that starts at the ball's true entry point and joins the
// tube just past the mouth, at one steady speed.
function arcTable(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  }
  return { cum, total: cum[cum.length - 1] };
}

function pointAtArc(pts, table, s) {
  s = clamp(s, 0, table.total);
  let lo = 0, hi = table.cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (table.cum[mid] <= s) lo = mid; else hi = mid - 1;
  }
  const i = Math.min(lo, pts.length - 2);
  const segLen = table.cum[i + 1] - table.cum[i] || 1;
  const f = (s - table.cum[i]) / segLen;
  return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * f, y: pts[i].y + (pts[i + 1].y - pts[i].y) * f };
}

// Arc length of the point on the path nearest (x, y).
function nearestArc(pts, table, x, y) {
  let bestD2 = Infinity, bestS = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const c = closestOnSegment(x, y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
    const d2 = (x - c.x) * (x - c.x) + (y - c.y) * (y - c.y);
    if (d2 < bestD2) {
      bestD2 = d2;
      bestS = table.cum[i] + c.t * (table.cum[i + 1] - table.cum[i]);
    }
  }
  return bestS;
}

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
    this.stuckMap = new Map(); // ball -> {x, y, t} last seen slow spot
    this.orders = createRampOrders(); // night-market order chain (ramp-orders.js)
    this.reset(false);
    this.banner = null;      // {text, sub, until}
    this.bannerUntil = 0;
    this.time = 0;
    this.paused = false;
    this.charge = 0;         // plunger charge 0..1
    this.charging = false;
    this.launchTimer = 0;    // window for the skill shot
    this.ride = null;        // {ramp, t, dur, ball} (+arc fields on ramp rides)
    this.lowBall = null;
    this.lowTimer = 0;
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
    // A fresh game is never paused and never half-charged: restarting with
    // R or Start while paused used to open a frozen game (paused survived).
    this.paused = false;
    this.charging = false;
    this.stuckMap.clear();
    this.orders.clear();
    this.lowBall = null;
    this.lowTimer = 0;
    if (startPlaying) this.serveBall();
    // Title screen: the ball waits on the plunger so the first frame already
    // reads as a playable table — ball, lane, flippers, drain — instead of
    // an empty playfield under an instruction card.
    else this.balls = [new Ball(this.table.plunger.x, this.table.plunger.y)];
    this.syncPanel();
    this.setMessage(startPlaying ? 'Hold SPACE to charge, release to launch!' : 'Press SPACE to start');
  }

  serveBall() {
    const p = this.table.plunger;
    const b = new Ball(p.x, p.y);
    this.balls = [b];
    this.state = 'plunger';
    this.charge = 0;
    this.stuckMap.clear();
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
    // Spawn the two extra balls inside the main playfield, clear of every
    // wall and of the plunger lane, with diverging upward trajectories so
    // the flippers can meet them. (They used to spawn in the lane, one of
    // them embedded in the outer wall, and could never reach the orbit.)
    const spawns = [
      { x: 290, y: 300, vx: -240, vy: -260 },
      { x: 430, y: 300, vx: 240, vy: -260 },
    ];
    for (const s of spawns) {
      const b = new Ball(s.x, s.y);
      b.vx = s.vx;
      b.vy = s.vy;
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
  pressLeft(down) { this.flipperL.pressed = down; if (down) { this.sfx.flipper(); this.heelKick(this.flipperL); } }
  pressRight(down) { this.flipperR.pressed = down; if (down) { this.sfx.flipper(); this.heelKick(this.flipperR); } }

  // A slow ball resting behind a flipper pivot — in the heel pocket between
  // the pivot cap and the inlane guide — sits at the rotation centre, so
  // the bat can never hit it: the player would be soft-locked holding a
  // dead ball. A press feeds it out with a short up-and-along kick (mostly
  // upward, so it clears the rising bat instead of being shoved under it),
  // and the flip that follows can then play it. Only fires for a nearly
  // still ball that is actually on the flipper behind the pivot and above
  // its height, never for a ball already on the bat, moving through the
  // lane, or down on the floor below the pivot.
  heelKick(f) {
    if (this.state !== 'playing') return;
    for (const b of this.balls) {
      if (this.ride && b === this.ride.ball) continue;
      if (!this.onFlipper(b) || b.speed() > 25) continue;
      const dx = b.x - f.px, dy = b.y - f.py;
      if (dy > 0 || Math.hypot(dx, dy) > 30) continue;
      const dirx = Math.cos(f.angle), diry = Math.sin(f.angle);
      if (dx * dirx + dy * diry > 6) continue;
      b.vx = dirx * 600;
      b.vy = diry * 600 - 1200;
    }
  }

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
    // Skill shot: only a launch released inside the visible gold charge
    // window (72%-88%) can earn it. Holding to full power used to be the
    // winning move (power >= 0.8); now 90%+ overshoots the window and
    // earns nothing, so the first ball is a timing shot. The window still
    // rides the orbit-top into the centre lane (power 0.818-0.922 >= 0.8),
    // and the bonus still only pays when the ball really passes the
    // centre rollover below.
    b.skillEligible = this.charge >= 0.72 && this.charge <= 0.88;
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
    if (this.paused) return;
    this.time += dt;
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

    // Ramp / orbit ride: only the riding ball follows the tube; every other
    // ball keeps its physics step and drain check below (a ride used to
    // freeze the whole table, multiball included).
    const rideBall = this.ride ? this.ride.ball : null;
    if (this.ride) {
      const r = this.ride;
      r.t += dt / r.dur;
      const pts = r.ramp.path;
      if (r.arc) {
        // Scoring-ramp ride (v4): advance by arc length along the entry
        // path built at trigger time — true entry point first, then the
        // tube — at one steady speed. The orbit rides keep the old index
        // interpolation below; they share `ride` but are not scoring
        // ramps and are left untouched.
        const s = r.table.total * clamp(r.t, 0, 1);
        const p = pointAtArc(r.pts, r.table, s);
        r.ball.x = p.x;
        r.ball.y = p.y;
        // Tangent velocity, so the ball's speed reads true mid-ride.
        const p2 = pointAtArc(r.pts, r.table, Math.min(s + 2, r.table.total));
        const tl = Math.hypot(p2.x - p.x, p2.y - p.y) || 1;
        const speed = r.table.total / r.dur;
        r.ball.vx = ((p2.x - p.x) / tl) * speed;
        r.ball.vy = ((p2.y - p.y) / tl) * speed;
        // Trail: Ball.step() is skipped for the riding ball, which used to
        // freeze a stale trail behind it. Write one trail point per
        // physics substep, as step() does, spread along this frame's move.
        for (let k = 1; k <= 4; k++) {
          const f = k / 4;
          r.ball.trail.push({ x: r.px + (r.ball.x - r.px) * f, y: r.py + (r.ball.y - r.py) * f });
          if (r.ball.trail.length > 14) r.ball.trail.shift();
        }
        r.px = r.ball.x; r.py = r.ball.y;
      } else {
        const f = clamp(r.t, 0, 1) * (pts.length - 1);
        const i = Math.min(Math.floor(f), pts.length - 2);
        const fr = f - i;
        r.ball.x = pts[i].x + (pts[i + 1].x - pts[i].x) * fr;
        r.ball.y = pts[i].y + (pts[i + 1].y - pts[i].y) * fr;
      }
      if (r.t >= 1) {
        if (r.exitVx !== undefined) {
          r.ball.vx = r.exitVx;
          r.ball.vy = r.exitVy;
        } else if (r.ramp.exitV) {
          // Ramps define their own gentle exit: the ball drops onto the
          // opposite flipper instead of being fired down the tube's tangent
          // (which used to slam it into the slingshot below the exit).
          r.ball.vx = r.ramp.exitV.x;
          r.ball.vy = r.ramp.exitV.y;
        } else {
          const last = pts[pts.length - 1], prev = pts[pts.length - 2];
          const dx = last.x - prev.x, dy = last.y - prev.y;
          const len = Math.hypot(dx, dy) || 1;
          r.ball.vx = (dx / len) * 520;
          r.ball.vy = Math.abs(dy / len) * 520 + 200;
        }
        this.ride = null;
      }
    }

    const sub = 4;
    const sdt = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (const b of this.balls) {
        if (b === rideBall && this.ride) continue;
        b.step(sdt);
        this.collideBall(b);
        // Safety net: a ball must never leave the table shell.
        if (b.x < 41) { b.x = 41; b.vx = Math.abs(b.vx); }
        if (b.x > 679) { b.x = 679; b.vx = -Math.abs(b.vx); }
        if (b.y < 91) { b.y = 91; b.vy = Math.abs(b.vy); }
      }
      for (const b of this.balls) {
        if (b === rideBall && this.ride) continue;
        this.flipperL.collide(b);
        this.flipperR.collide(b);
      }
    }

    this.checkScoring();
    this.checkLaneReturn();
    this.checkDrain();
    this.checkStuck(dt);
    this.checkLowZone(dt);
    this.orders.update(this.time);
    if (this.time > this.comboUntil && this.combo !== 0) { this.combo = 0; this.multiplier = 1; this.syncPanel(); }
    // The 2x multiball window can expire with no other panel refresh, which
    // used to leave the old multiplier on the side panel.
    if (this.multiballUntil !== 0 && this.time > this.multiballUntil) { this.multiballUntil = 0; this.syncPanel(); }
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
        // SKILL SHOT: only the ball that was launched inside the 72%-88%
        // charge window, inside the launch window, through the centre
        // rollover. A 90%+ launch still rides the orbit-top through here
        // but is not eligible, so it scores the plain rollover only.
        if (b.skillEligible && this.time < this.launchTimer && ro.key === 1) {
          b.skillEligible = false;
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
    // 150 ms cooldown per sling: collideBall runs 4 substeps per frame, so
    // without it one entry would pay 50 points on every substep it lingers.
    for (const s of this.table.slings) {
      if (this.pointInTriangle(b, s.pts) && this.time - (s.lastHit ?? -1e9) >= 0.15) {
        s.lastHit = this.time;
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
    // v4: the ride follows an entry path that starts at the ball's true
    // position and joins the tube just past the entry point, advanced by
    // arc length at one steady speed — no jump at the mouth, no surge
    // while merging in. Only the two scoring ramps get this — the orbit
    // ride below keeps the old index interpolation.
    if (!this.ride) {
      for (const ramp of this.table.ramps) {
        if (b.vy < -120 && Math.hypot(b.x - ramp.enter.x, b.y - ramp.enter.y) < ramp.enter.r) {
          const table = arcTable(ramp.path);
          const s0 = Math.min(nearestArc(ramp.path, table, b.x, b.y), table.total - 1);
          const pts = [{ x: b.x, y: b.y }];
          for (let i = 0; i < ramp.path.length; i++) {
            if (table.cum[i] >= s0 + 15) pts.push(ramp.path[i]);
          }
          if (pts.length < 2) pts.push(...ramp.path);
          this.ride = {
            ramp, t: 0, dur: 0.95, ball: b, arc: true,
            pts, table: arcTable(pts), px: b.x, py: b.y,
          };
          this.addPoints(500, 'RAMP +500');
          // Night-market order: completing one ramp lights the opposite
          // ramp for 8 s; hitting the lit ramp pays a 2,000 base bonus.
          const order = this.orders.completeRamp(ramp.key, this.time);
          if (order.bonus > 0) this.addPoints(order.bonus, 'NIGHT MARKET ORDER');
          this.sfx.ramp();
          break;
        }
      }
    }
    // Orbit: a ball racing up the plunger lane rides the top arc into play.
    // Full power stops at the top and drops through the centre lane.
    // Triggered well before the ball can touch the arc's chords.
    if (!this.ride && b.x > 655 && b.y < 430 && b.vy < -100) {
      const full = (b.launchPower ?? 0) >= 0.8;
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
    let drained = 0;
    for (const b of this.balls) {
      if (b.y > this.table.drainY || b.y > H + 40 || b.x < -40 || b.x > W + 40) drained++;
      else alive.push(b);
    }
    if (drained === 0) return;
    if (this.state === 'playing') {
      this.sfx.drain();
      // Reserves only drop when the last active ball drains (nextBall), so
      // while balls are still in play the forecast is the balls still alive.
      if (alive.length > 0) {
        this.showBanner('BALL DRAINED', `${alive.length} ball${alive.length === 1 ? '' : 's'} still in play`);
      } else {
        this.showBanner('BALL DRAINED', this.ballsLeft > 1 ? `${this.ballsLeft - 1} ball${this.ballsLeft - 1 === 1 ? '' : 's'} left` : 'Last ball!');
      }
    }
    this.balls = alive;
    if (this.balls.length === 0) this.nextBall();
  }

  nextBall() {
    this.ballsLeft -= 1;
    this.ballNumber += 1;
    this.combo = 0; this.multiplier = 1;
    this.orders.clear();
    this.syncPanel();
    if (this.ballsLeft <= 0) {
      this.state = 'gameover';
      this.sfx.gameOver();
      this.setMessage(`Game over — ${this.score.toLocaleString()} points. Press SPACE to play again!`);
    } else {
      this.serveBall();
      this.showBanner(`BALL ${this.ballNumber}`, 'Hold SPACE to launch');
      this.setMessage('Hold SPACE to charge, release to launch!');
    }
  }

  // A ball that settles on the plunger-lane floor after a weak launch (or
  // rolls in from the playfield floor) can never drain, so send it back to
  // the plunger for another charge instead of leaving the game soft-locked.
  checkLaneReturn() {
    if (this.state !== 'playing') return;
    for (const b of [...this.balls]) {
      if (this.ride && b === this.ride.ball) continue;
      if (b.x > 662 && b.y > 990 && b.speed() < 40) this.returnBallToPlunger(b);
    }
  }

  returnBallToPlunger(b, bannerText = 'WEAK LAUNCH', bannerSub = 'Hold SPACE to charge and try again') {
    if (this.balls.length > 1) {
      // Multiball: just drop the stranded spare, the rest stay in play.
      this.balls = this.balls.filter((x) => x !== b);
      this.showBanner('BALL SAVED', 'Stranded ball returned');
      return;
    }
    this.balls = [];
    this.serveBall();
    this.showBanner(bannerText, bannerSub);
    this.setMessage('Hold SPACE to charge, release to launch!');
  }

  // True when the ball is resting on a flipper capsule: a cradled ball is
  // playable, not stuck, and must not be nudged away.
  onFlipper(b) {
    for (const f of [this.flipperL, this.flipperR]) {
      const tip = f.tip();
      const c = closestOnSegment(b.x, b.y, f.px, f.py, tip.x, tip.y);
      if (Math.hypot(b.x - c.x, b.y - c.y) < b.r + f.thick + 4) return true;
    }
    return false;
  }

  // A ball that lingers in the bottom 200 px without draining or being
  // flipped back up is stalled: the flat floor has no friction, so a slow
  // ball can roll along it for a minute and never reach the drain gap.
  // (checkStuck alone misses it — a rolling ball is never "slow" enough.)
  // Eight seconds down low with no progress is a stall, not a cradle — but
  // a ball resting on a flipper is playable, not stalled, and must never
  // be taken away however long the player holds it.
  checkLowZone(dt) {
    if (this.state !== 'playing') { this.lowTimer = 0; this.lowBall = null; return; }
    let low = null;
    for (const b of this.balls) {
      if (this.ride && b === this.ride.ball) continue;
      if (this.onFlipper(b)) continue;
      if (b.y > 880) { low = b; break; }
    }
    if (!low) { this.lowTimer = 0; this.lowBall = null; return; }
    if (this.lowBall !== low) { this.lowBall = low; this.lowTimer = 0; }
    this.lowTimer += dt;
    if (this.lowTimer > 8) {
      this.lowTimer = 0;
      this.lowBall = null;
      this.returnBallToPlunger(low, 'BALL SAVED', 'Stuck down low — back to the plunger');
    }
  }

  // A ball is stuck when it stays slow inside one ball radius for ~1.5 s.
  // Tracked per ball (stuckMap), so in multiball only the stranded ball is
  // rescued and the others keep playing. The rescue is a fixed-direction
  // shove toward a verified open exit — down-left out of the right pocket,
  // up toward the centre anywhere else — never a random push that can
  // re-wedge the ball. The plunger lane keeps its old rule (back to the
  // plunger, not a nudge). Cradled balls are exempt: onFlipper() clears
  // them before they can ever count as stuck.
  checkStuck(dt) {
    if (this.state !== 'playing' || this.balls.length === 0) { this.stuckMap.clear(); return; }
    for (const b of [...this.stuckMap.keys()]) {
      if (!this.balls.includes(b)) this.stuckMap.delete(b);
    }
    for (const b of this.balls) {
      if (this.ride && b === this.ride.ball) continue;
      if (this.onFlipper(b)) { this.stuckMap.delete(b); continue; }
      if (b.speed() >= 25) { this.stuckMap.delete(b); continue; }
      let rec = this.stuckMap.get(b);
      if (!rec) { this.stuckMap.set(b, { x: b.x, y: b.y, t: 0 }); continue; }
      if (Math.hypot(b.x - rec.x, b.y - rec.y) > b.r) { rec.x = b.x; rec.y = b.y; rec.t = 0; continue; }
      rec.t += dt;
      if (rec.t > 1.5) {
        this.stuckMap.delete(b);
        if (b.x > 660) {
          // Stranded in the plunger lane: back to the plunger, not a nudge.
          this.returnBallToPlunger(b);
        } else if (b.x > 600 && b.y < 760) {
          // Right-pocket region: shove down-left, along the return slope
          // and away from the lane divider.
          b.vx = -380; b.vy = 140;
          this.showBanner('NUDGE!', 'The table gives the ball a shake');
        } else {
          b.vx = (360 - b.x >= 0 ? 1 : -1) * 260;
          b.vy = -420;
          this.showBanner('NUDGE!', 'The table gives the ball a shake');
        }
      }
    }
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
    this.high = Math.max(this.high, this.score);
    this.combo = 3; this.multiplier = 3; this.comboUntil = this.time + 10;
    this.lanterns = kind === 'multiball' ? [true, true, true, true, true] : [true, false, true, false, false];
    // Play demo: one ball fired up-field so the shot shows live action.
    // Multiball demo: gentle velocities so no ball reaches a scorer in the
    // first second and overwrites the MULTIBALL banner before the shot.
    const b1 = new Ball(360, 620);
    const b2 = new Ball(300, 500);
    if (kind === 'multiball') {
      b1.vx = 0; b1.vy = -150;
      b2.vx = -100; b2.vy = 0;
    } else {
      b1.vx = 320; b1.vy = -640;
      b2.vx = -240; b2.vy = 420;
    }
    this.balls = kind === 'multiball' ? [b1, b2, new Ball(430, 420)] : [b1];
    if (kind === 'multiball') {
      this.balls[2].vx = 0; this.balls[2].vy = -150;
      this.multiballUntil = this.time + 22;
      // The seed score is already past 25,000: without this the first
      // scoring event would fire the EXTRA BALL banner over the MULTIBALL
      // banner in the demo shot.
      this.extraBallAwarded = true;
      this.showBanner('🌟 MULTIBALL! 🌟', '3 balls · 2× points');
      this.setMessage('MULTIBALL! Keep all three balls alive!');
    } else {
      this.showBanner('COMBO x3', 'Keep the bumpers ringing!');
      this.setMessage('Ball in play — keep it alive!');
    }
    this.syncPanel();
  }
}
