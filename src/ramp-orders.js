// ramp-orders.js — the "night market order" chain: complete one ramp and the
// opposite ramp lights up for 8 seconds; hitting the lit ramp pays a 2,000
// base bonus (before the combo / multiball multiplier). Pure state, no DOM:
// Game owns one instance, render reads status() to draw the next stop.

export const ORDER_WINDOW = 8; // seconds the opposite ramp stays lit
export const ORDER_BONUS = 2000; // base points for completing a lit ramp

export function oppositeRamp(key) {
  return key === 'rampL' ? 'rampR' : 'rampL';
}

export function createRampOrders() {
  let target = null; // {key, until} — the lit ramp and when it goes dark

  return {
    get target() {
      return target;
    },

    // Called when a ramp ride starts (rampL / rampR only — the launch orbit
    // never opens an order). Returns {bonus, lit}: bonus is 2000 when the
    // completed ramp was the lit one, otherwise 0 and the opposite ramp
    // lights up for ORDER_WINDOW seconds. Repeating the same side only ever
    // pays the ordinary 500 and refreshes the opposite lamp.
    completeRamp(key, now) {
      if (target && target.key === key && now < target.until) {
        target = null;
        return { bonus: ORDER_BONUS, lit: null };
      }
      target = { key: oppositeRamp(key), until: now + ORDER_WINDOW };
      return { bonus: 0, lit: target.key };
    },

    // Drop an expired order. Called from Game.update, so the window freezes
    // while paused (game time does not advance) and never outlives a ball.
    update(now) {
      if (target && now >= target.until) target = null;
    },

    clear() {
      target = null;
    },

    status(now) {
      if (!target) return null;
      return { key: target.key, remaining: Math.max(0, target.until - now) };
    },
  };
}
