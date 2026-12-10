// physics.js — tiny 2D circle physics for the pinball table.
// No libraries: plain segment / circle collision with substeps, plus flippers
// whose moving contact point throws the ball.

export const GRAVITY = 1500;
export const MAX_SPEED = 1500;

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function dist2(ax, ay, bx, by) { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }

/** Closest point on segment AB to point P; returns {x, y, t}. */
export function closestOnSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = clamp(t, 0, 1);
  return { x: ax + dx * t, y: ay + dy * t, t };
}

/**
 * Push a ball out of a wall segment and reflect its velocity.
 * `seg` = {ax, ay, bx, by, rest (restitution), oneWay (optional unit normal
 * pointing at the side that MAY collide; the other side passes through)}.
 * Returns true when a collision happened.
 */
export function collideSegment(ball, seg) {
  const c = closestOnSegment(ball.x, ball.y, seg.ax, seg.ay, seg.bx, seg.by);
  let dx = ball.x - c.x, dy = ball.y - c.y;
  let d = Math.hypot(dx, dy);
  if (seg.oneWay) {
    // One-way gate: only collide when the ball is on the blocked side.
    const side = (ball.x - seg.ax) * seg.oneWay.x + (ball.y - seg.ay) * seg.oneWay.y;
    if (side <= 0) return false;
  }
  if (d >= ball.r) return false;
  if (d < 0.001) { dx = 0; dy = -1; d = 1; }
  const nx = dx / d, ny = dy / d;
  ball.x = c.x + nx * ball.r;
  ball.y = c.y + ny * ball.r;
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    const e = seg.rest ?? 0.35;
    ball.vx -= (1 + e) * vn * nx;
    ball.vy -= (1 + e) * vn * ny;
  }
  return true;
}

/** A ball: position, velocity, radius. */
export class Ball {
  constructor(x, y) {
    this.x = x; this.y = y;
    this.vx = 0; this.vy = 0;
    this.r = 11;
    this.trail = [];
  }
  speed() { return Math.hypot(this.vx, this.vy); }
  clampSpeed() {
    const s = this.speed();
    if (s > MAX_SPEED) { this.vx *= MAX_SPEED / s; this.vy *= MAX_SPEED / s; }
  }
  step(dt) {
    this.vy += GRAVITY * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.clampSpeed();
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 14) this.trail.shift();
  }
}

/**
 * A flipper: a rotating capsule around a pivot. `side` is 'left' or 'right'.
 * Angles are radians, 0 = pointing east, positive = clockwise (y is down).
 */
export class Flipper {
  constructor(px, py, side) {
    this.px = px; this.py = py;
    this.side = side;
    this.len = 86;
    this.thick = 9;
    // At rest the tips sit just below the pivots, so a ball cradles toward
    // the centre instead of rolling outward off the flipper (tips used to
    // sit ~41 px above the pivots).
    if (side === 'left') {
      this.rest = 0.10; this.active = -1.12;
    } else {
      this.rest = Math.PI - 0.10; this.active = Math.PI + 1.12;
    }
    this.angle = this.rest;
    this.omega = 0;       // rad/s, current angular velocity
    this.pressed = false;
  }
  tip() {
    return { x: this.px + Math.cos(this.angle) * this.len, y: this.py + Math.sin(this.angle) * this.len };
  }
  update(dt) {
    const speed = 22; // rad/s snap
    const prev = this.angle;
    if (this.pressed) {
      this.angle += (this.side === 'left' ? -1 : 1) * speed * dt;
      // left flipper swings from rest (-0.50) toward active (-1.12): decreasing
      if (this.side === 'left' && this.angle < this.active) this.angle = this.active;
      if (this.side === 'right' && this.angle > this.active) this.angle = this.active;
    } else {
      this.angle += (this.side === 'left' ? 1 : -1) * speed * 0.55 * dt;
      if (this.side === 'left' && this.angle > this.rest) this.angle = this.rest;
      if (this.side === 'right' && this.angle < this.rest) this.angle = this.rest;
    }
    this.omega = (this.angle - prev) / Math.max(dt, 1e-6);
  }
  /** Collide a ball with the flipper capsule; returns impact speed (0 = none). */
  collide(ball) {
    const t = this.tip();
    const c = closestOnSegment(ball.x, ball.y, this.px, this.py, t.x, t.y);
    const rr = ball.r + this.thick;
    let dx = ball.x - c.x, dy = ball.y - c.y;
    let d = Math.hypot(dx, dy);
    if (d >= rr) return 0;
    if (d < 0.001) { dx = 0; dy = -1; d = 1; }
    const nx = dx / d, ny = dy / d;
    ball.x = c.x + nx * rr;
    ball.y = c.y + ny * rr;
    // Contact-point velocity from the flipper's rotation: v = omega x r.
    const rx = c.x - this.px, ry = c.y - this.py;
    const cvx = -this.omega * ry, cvy = this.omega * rx;
    const rvx = ball.vx - cvx, rvy = ball.vy - cvy;
    const vn = rvx * nx + rvy * ny;
    let impact = 0;
    if (vn < 0) {
      const e = 0.25;
      const j = -(1 + e) * vn;
      ball.vx += j * nx;
      ball.vy += j * ny;
      impact = -vn;
    }
    // When the flipper is snapping up, drag the ball along with the tip.
    if (this.pressed && Math.abs(this.omega) > 4) {
      ball.vx += cvx * 0.35;
      ball.vy += cvy * 0.35;
    }
    // Rubber friction on the bat: while the flipper is still (held up or at
    // rest), a slow ball sticks where it lands instead of rolling all the
    // way to the pivot — where it wedges behind the pivot cap and can never
    // be hit — or off the tip into the drain. Skipped while the flipper is
    // snapping, so launches are unaffected.
    if (Math.abs(this.omega) < 4) {
      const tx = -ny, ty = nx;
      const vt = ball.vx * tx + ball.vy * ty;
      if (Math.abs(vt) < 40) {
        ball.vx -= vt * tx; ball.vy -= vt * ty;
      } else {
        ball.vx -= vt * tx * 0.25; ball.vy -= vt * ty * 0.25;
      }
    }
    return impact;
  }
}
