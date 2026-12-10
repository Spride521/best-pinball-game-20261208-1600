// render.js — draws the whole Neon Night Market table on one canvas:
// backglass strip, glowing rails, lantern bumpers, ramps, flippers, the ball
// with its trail, and the title / pause / game-over overlays.

import { W, H } from './table.js';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawGame(game) {
  const ctx = game.ctx;
  const t = game.table;
  ctx.clearRect(0, 0, W, H);

  drawBackdrop(ctx);
  drawBackglass(ctx, game);
  drawRamps(ctx, t, game);
  drawRails(ctx, t);
  drawRollovers(ctx, t, game);
  drawTargets(ctx, t, game);
  drawSpinner(ctx, t);
  drawBumpers(ctx, t);
  drawSlings(ctx, t);
  drawFlippers(ctx, game);
  drawPlunger(ctx, game);
  drawBalls(ctx, game);
  drawBanner(ctx, game);
  if (game.state === 'title') drawTitle(ctx, game);
  if (game.state === 'gameover') drawGameOver(ctx, game);
  if (game.paused) drawPaused(ctx);
}

function drawBackdrop(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#1c0b3d');
  g.addColorStop(0.55, '#150830');
  g.addColorStop(1, '#0c0420');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Faint night-market string lights across the top of the playfield.
  ctx.fillStyle = 'rgba(255, 209, 102, 0.10)';
  for (let i = 0; i < 26; i++) {
    const x = 40 + i * 26;
    const y = 96 + Math.sin(i * 0.9) * 10;
    ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
  }
  // Low-contrast stall-awning texture across the mid-lower field: faint
  // scalloped rows along the side margins only (x 36-140 and 580-652),
  // so the ball lanes, the flipper zone and the drain stay clear.
  ctx.fillStyle = 'rgba(255, 209, 102, 0.045)';
  for (const [x0, x1] of [[36, 140], [580, 652]]) {
    for (let y = 814; y <= 950; y += 34) {
      for (let x = x0; x < x1; x += 26) {
        ctx.beginPath(); ctx.arc(x + 13, y, 12, 0, Math.PI); ctx.fill();
      }
    }
  }
  ctx.fillStyle = 'rgba(139, 92, 246, 0.04)';
  for (const [x0, x1] of [[36, 140], [580, 652]]) {
    for (let y = 831; y <= 950; y += 34) {
      for (let x = x0; x < x1; x += 26) {
        ctx.beginPath(); ctx.arc(x + 13, y, 12, 0, Math.PI); ctx.fill();
      }
    }
  }
}

function drawBackglass(ctx, game) {
  ctx.fillStyle = '#0d0620';
  ctx.fillRect(0, 0, W, 80);
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 26px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('霓虹夜市 · NEON NIGHT MARKET', 18, 34);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px "Segoe UI", sans-serif';
  ctx.fillText(game.score.toLocaleString(), W - 18, 36);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7ee7ff';
  ctx.font = 'bold 15px "Segoe UI", sans-serif';
  const mult = game.multiplier * (game.time < game.multiballUntil ? 2 : 1);
  ctx.fillText(`SCORE   MULT x${mult}   BALL ${game.ballNumber}   HIGH ${game.high.toLocaleString()}`, 18, 62);
  // Lantern progress, centred on the score line between the score block
  // and the order readout: the five targets share one numbered set, and
  // the table itself shows how far the multiball goal is (n/5). Only
  // during a game: on the title screen the right side carries
  // "PRESS SPACE TO START" and the two would run together.
  const litCount = game.lanterns.filter(Boolean).length;
  if (game.state === 'playing' || game.state === 'plunger') {
    ctx.textAlign = 'center';
    ctx.fillStyle = litCount === 5 ? '#ffd166' : '#ffe9a8';
    ctx.font = 'bold 15px "Segoe UI", sans-serif';
    ctx.fillText(`🏮 ${litCount}/5 → MULTIBALL`, 440, 62);
  }
  // Right side of the score line: the night-market order (next stop, time
  // left, bonus) while one is lit, or the start hint on the title screen.
  const order = game.orders ? game.orders.status(game.time) : null;
  ctx.textAlign = 'right';
  ctx.font = 'bold 15px "Segoe UI", sans-serif';
  if (order) {
    const stall = game.table.ramps.find((r) => r.key === order.key)?.stall ?? '';
    ctx.fillStyle = '#ffd166';
    ctx.fillText(`下一站：${stall} · ${Math.ceil(order.remaining)}s · 2,000`, W - 18, 62);
  } else if (game.state === 'title') {
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText('PRESS SPACE TO START', W - 18, 62);
  }
  ctx.strokeStyle = '#4a2f86';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, 80); ctx.lineTo(W, 80); ctx.stroke();
}

function drawRamps(ctx, t, game) {
  // The two ramps are drawn as raised bridges, not flat tubes: a dark
  // drop shadow, gold side rails, and a muted bronze deck (kept darker
  // than the ball so the steel ball keeps its contrast). rampL is drawn
  // first and rampR second, so at the top crossing (~340,170) the upper
  // bridge deck stays continuous and its shadow falls on the lower deck.
  const trace = (pts) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  };
  for (const ramp of t.ramps) {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Drop shadow, offset down-right: the bridge floats above the table.
    ctx.save();
    ctx.translate(5, 7);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.lineWidth = 22;
    trace(ramp.path);
    ctx.stroke();
    ctx.restore();
    // Side rails: a wide gold stroke whose edges peek out past the deck.
    ctx.strokeStyle = '#ffd166';
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 21;
    trace(ramp.path);
    ctx.stroke();
    // Bridge deck: muted bronze, deliberately darker than the old glowing
    // tube so the ball (white steel) still reads first at thumbnail size.
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#8a6d2f';
    ctx.lineWidth = 15;
    trace(ramp.path);
    ctx.stroke();
    // Faint centre sheen, so the deck reads as a surface, not a flat bar.
    ctx.strokeStyle = 'rgba(255, 233, 168, 0.35)';
    ctx.lineWidth = 2;
    trace(ramp.path);
    ctx.stroke();
    ctx.restore();
    // Exit nozzle over the opposite flipper: a short downward funnel and
    // a chevron, so the ball visibly drops out of the bridge onto the bat.
    const ex = ramp.exit;
    ctx.save();
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex.x - 10, ex.y - 4); ctx.lineTo(ex.x - 5, ex.y + 16);
    ctx.moveTo(ex.x + 10, ex.y - 4); ctx.lineTo(ex.x + 5, ex.y + 16);
    ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(ex.x, ex.y + 26); ctx.lineTo(ex.x - 6, ex.y + 14); ctx.lineTo(ex.x + 6, ex.y + 14);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    // Stall doorway over the mouth: an arch with an upward arrow and the
    // stall sign on the lintel, so the ramp reads as a place with a price,
    // not a bare tube. A lit order ramp glows gold and shows its bonus.
    const e = ramp.enter;
    const lit = !!(game && game.orders && game.orders.target && game.orders.target.key === ramp.key);
    ctx.save();
    ctx.strokeStyle = lit ? '#ffd166' : '#ffb347';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    if (lit) { ctx.shadowColor = '#ffd166'; ctx.shadowBlur = 18; }
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 8, Math.PI, 0); ctx.stroke();
    ctx.shadowBlur = lit ? 18 : 0;
    ctx.fillStyle = lit ? '#fff3c4' : '#ffe9a8';
    const ay = e.y - e.r - 12;
    ctx.beginPath();
    ctx.moveTo(e.x, ay - 8); ctx.lineTo(e.x - 7, ay + 4); ctx.lineTo(e.x + 7, ay + 4);
    ctx.closePath(); ctx.fill();
    const label = `${ramp.stall} · 500`;
    ctx.font = 'bold 13px "Segoe UI", sans-serif';
    const w = Math.max(68, ctx.measureText(label).width + 18);
    const sx = e.x - w / 2, sy = e.y - e.r - 56;
    ctx.fillStyle = lit ? '#ffd166' : '#3d0f2e';
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2;
    roundRect(ctx, sx, sy, w, 24, 7);
    ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = lit ? '#4a2400' : '#ffe9a8';
    ctx.textAlign = 'center';
    ctx.fillText(label, e.x, sy + 17);
    if (lit) {
      ctx.fillStyle = '#ffd166';
      ctx.font = 'bold 14px "Segoe UI", sans-serif';
      ctx.fillText('★ 2,000', e.x, e.y + e.r + 20);
    }
    ctx.restore();
  }
}

function drawRails(ctx, t) {
  ctx.save();
  ctx.strokeStyle = '#8b5cf6';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.shadowColor = '#a78bfa';
  ctx.shadowBlur = 12;
  for (const s of t.walls) {
    ctx.beginPath();
    ctx.moveTo(s.ax, s.ay);
    ctx.lineTo(s.bx, s.by);
    ctx.stroke();
  }
  ctx.restore();
  // Drain slot: a dark recessed channel between the flipper pivots, with
  // a red upper lip and a violet lower lip, so the drain reads as a hole
  // even with the DRAIN label covered.
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  roundRect(ctx, 258, 1004, 204, 26, 9);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 93, 115, 0.75)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(262, 1006); ctx.lineTo(458, 1006); ctx.stroke();
  ctx.strokeStyle = 'rgba(139, 92, 246, 0.55)';
  ctx.beginPath(); ctx.moveTo(262, 1028); ctx.lineTo(458, 1028); ctx.stroke();
  ctx.restore();
  // Drain label.
  ctx.fillStyle = '#ff5d73';
  ctx.font = 'bold 15px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('▼ DRAIN ▼', 360, 1042);
}

function drawRollovers(ctx, t, game) {
  for (const ro of t.rollovers) {
    const lit = game.lanterns[ro.key];
    ctx.save();
    if (lit) { ctx.shadowColor = '#ffd166'; ctx.shadowBlur = 18; }
    ctx.fillStyle = lit ? '#ffd166' : '#2a1650';
    ctx.strokeStyle = lit ? '#fff3c4' : '#6b4fa8';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(ro.x, ro.y, ro.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = lit ? '#4a2400' : '#c9b8f0';
    ctx.font = 'bold 15px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ro.label, ro.x, ro.y + 5);
    // Numbered lamp badge (1-3 of the shared 1-5 set): the rollovers and
    // the two standup targets share one numbering, matched by the n/5
    // progress in the backglass.
    ctx.save();
    ctx.fillStyle = lit ? '#ffd166' : '#2a1650';
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(ro.x + 12, ro.y - 12, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = lit ? '#4a2400' : '#ffe9a8';
    ctx.font = 'bold 10px "Segoe UI", sans-serif';
    ctx.fillText(String(ro.key + 1), ro.x + 12, ro.y - 8.5);
    ctx.restore();
  }
}

function drawTargets(ctx, t, game) {
  for (const tg of t.targets) {
    // A hit target stays visibly lit (its lantern is on) instead of
    // flashing for 0.6 s and then looking unplayed.
    const lit = !!(game && game.lanterns[tg.key]);
    ctx.save();
    if (tg.flash > 0) { ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 20; }
    else if (lit) { ctx.shadowColor = '#ffd166'; ctx.shadowBlur = 16; }
    ctx.fillStyle = tg.flash > 0 ? '#ffffff' : lit ? '#ffd166' : '#ff5d73';
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2;
    roundRect(ctx, tg.x - 14, tg.y - 22, 28, 44, 8);
    ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = lit && tg.flash <= 0 ? '#4a2400' : '#fff';
    ctx.font = 'bold 16px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(tg.label, tg.x, tg.y + 6);
    // Numbered lamp badge (4-5 of the shared 1-5 set), top-right of the
    // target, gold when its lantern is lit.
    ctx.save();
    ctx.fillStyle = lit ? '#ffd166' : '#2a1650';
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(tg.x + 13, tg.y - 24, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = lit ? '#4a2400' : '#ffe9a8';
    ctx.font = 'bold 10px "Segoe UI", sans-serif';
    ctx.fillText(String(tg.key + 1), tg.x + 13, tg.y - 20.5);
    ctx.restore();
  }
}

function drawSpinner(ctx, t) {
  const sp = t.spinner;
  ctx.save();
  ctx.translate(sp.x, sp.y);
  ctx.rotate(sp.angle);
  ctx.strokeStyle = '#7ee7ff';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.shadowColor = '#7ee7ff';
  ctx.shadowBlur = 10;
  ctx.beginPath(); ctx.moveTo(0, -sp.len / 2); ctx.lineTo(0, sp.len / 2); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#7ee7ff';
  ctx.beginPath(); ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2); ctx.fill();
}

function drawBumpers(ctx, t) {
  for (const bp of t.bumpers) {
    const flash = bp.flash > 0 ? bp.flash : 0;
    ctx.save();
    ctx.shadowColor = '#ff4040';
    ctx.shadowBlur = 16 + flash * 26;
    const g = ctx.createRadialGradient(bp.x - 8, bp.y - 10, 4, bp.x, bp.y, bp.r);
    g.addColorStop(0, flash > 0.4 ? '#ffffff' : '#ffe9a8');
    g.addColorStop(0.45, '#ff7a3c');
    g.addColorStop(1, '#d21f3c');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(bp.x, bp.y, bp.r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(bp.x, bp.y, bp.r - 2, 0, Math.PI * 2); ctx.stroke();
    // Lantern skeleton on the existing round collision face: a gold cap,
    // curved ribs and a tassel, so the bumper reads as a paper lantern.
    ctx.fillStyle = '#ffd166';
    roundRect(ctx, bp.x - 12, bp.y - bp.r - 6, 24, 7, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.55)';
    ctx.lineWidth = 2;
    for (const off of [-13, 13]) {
      ctx.beginPath();
      ctx.moveTo(bp.x + off * 0.7, bp.y - bp.r + 4);
      ctx.quadraticCurveTo(bp.x + off, bp.y, bp.x + off * 0.7, bp.y + bp.r - 4);
      ctx.stroke();
    }
    ctx.strokeStyle = '#ff7a3c';
    for (const off of [-6, 0, 6]) {
      ctx.beginPath(); ctx.moveTo(bp.x + off, bp.y + bp.r + 2); ctx.lineTo(bp.x + off, bp.y + bp.r + 10); ctx.stroke();
    }
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(bp.x, bp.y + bp.r + 13, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff3c4';
    ctx.font = 'bold 12px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('100', bp.x, bp.y + 4);
  }
}

function drawSlings(ctx, t) {
  for (const s of t.slings) {
    ctx.save();
    if (s.flash) { ctx.shadowColor = '#7CFC9a'; ctx.shadowBlur = 18; }
    ctx.fillStyle = s.flash ? '#b8ffce' : '#1d9e6c';
    ctx.strokeStyle = '#7ee7ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    s.pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }
}

function drawFlippers(ctx, game) {
  // A flipper is a solid bat, not a flat line: a short drop shadow, a
  // dark rubber edge wider than the body, a green body with a top
  // highlight, and a silver metal pivot cap with a rim and a glint.
  for (const f of [game.flipperL, game.flipperR]) {
    const tip = f.tip();
    ctx.save();
    ctx.lineCap = 'round';
    // Drop shadow, offset down-right.
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 19;
    ctx.beginPath(); ctx.moveTo(f.px + 4, f.py + 5); ctx.lineTo(tip.x + 4, tip.y + 5); ctx.stroke();
    // Rubber edge.
    ctx.strokeStyle = '#0b2e24';
    ctx.lineWidth = 21;
    ctx.beginPath(); ctx.moveTo(f.px, f.py); ctx.lineTo(tip.x, tip.y); ctx.stroke();
    // Body.
    ctx.strokeStyle = '#2ee6a8';
    ctx.lineWidth = 15;
    ctx.shadowColor = '#2ee6a8';
    ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.moveTo(f.px, f.py); ctx.lineTo(tip.x, tip.y); ctx.stroke();
    ctx.shadowBlur = 0;
    // Top highlight, shifted 4 px up from the centre line.
    ctx.strokeStyle = 'rgba(234, 255, 245, 0.9)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(f.px, f.py - 4); ctx.lineTo(tip.x, tip.y - 4); ctx.stroke();
    // Metal pivot cap.
    const cap = ctx.createRadialGradient(f.px - 3, f.py - 4, 1, f.px, f.py, 11);
    cap.addColorStop(0, '#ffffff');
    cap.addColorStop(0.5, '#c9ccd6');
    cap.addColorStop(1, '#6a6e7e');
    ctx.fillStyle = cap;
    ctx.beginPath(); ctx.arc(f.px, f.py, 11, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#3a3d4a';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(f.px, f.py, 11, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.beginPath(); ctx.arc(f.px - 3, f.py - 4, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

function drawPlunger(ctx, game) {
  const p = game.table.plunger;
  ctx.save();
  ctx.strokeStyle = '#6b4fa8';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(660, 930); ctx.lineTo(660, 1010); ctx.stroke();
  // Charge meter. The skill-shot window (72%-88% charge) is a gold zone
  // on the track: y 910.8-925.2 of the 900-990 meter. The fill is coloured
  // by zone — green below, bright gold inside, red above — so a glance
  // says whether the release was early, in the window, or late.
  const h = 90 * game.charge;
  ctx.fillStyle = '#2a1650';
  roundRect(ctx, 668, 900, 14, 90, 7);
  ctx.fill();
  // Gold zone wash (visible while the charge is still below the window).
  ctx.fillStyle = 'rgba(255, 209, 102, 0.20)';
  ctx.fillRect(668, 910.8, 14, 14.4);
  if (game.charge > 0) {
    ctx.fillStyle = game.charge > 0.88 ? '#ff4040'
      : game.charge >= 0.72 ? '#ffd166'
      : game.charge > 0.4 ? '#d9a441' : '#2ee6a8';
    if (game.charge >= 0.72 && game.charge <= 0.88) {
      ctx.shadowColor = '#ffd166'; ctx.shadowBlur = 10;
    }
    roundRect(ctx, 668, 990 - h, 14, h, 7);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  // Gold zone bracket: outline + end ticks, drawn last so it stays
  // visible over the fill at any charge.
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 2;
  ctx.strokeRect(668, 910.8, 14, 14.4);
  ctx.beginPath();
  ctx.moveTo(682, 910.8); ctx.lineTo(689, 910.8);
  ctx.moveTo(682, 925.2); ctx.lineTo(689, 925.2);
  ctx.stroke();
  if (game.state === 'plunger') {
    ctx.fillStyle = '#ffe9a8';
    ctx.font = 'bold 13px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('HOLD SPACE', 675, 880);
    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 11px "Segoe UI", sans-serif';
    ctx.fillText('GOLD = SKILL', 675, 864);
  }
  ctx.restore();
}

function drawBalls(ctx, game) {
  for (const b of game.balls) {
    // Trail.
    ctx.save();
    b.trail.forEach((pt, i) => {
      ctx.globalAlpha = (i / b.trail.length) * 0.25;
      ctx.fillStyle = '#c9b8f0';
      ctx.beginPath(); ctx.arc(pt.x, pt.y, b.r * (0.4 + 0.6 * (i / b.trail.length)), 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();
    const g = ctx.createRadialGradient(b.x - 4, b.y - 5, 2, b.x, b.y, b.r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.4, '#d9d9e8');
    g.addColorStop(1, '#7a7a9e');
    ctx.save();
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 8;
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#4a4a6e';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawBanner(ctx, game) {
  if (!game.banner || game.time > game.bannerUntil) return;
  const fade = Math.min(1, (game.bannerUntil - game.time) / 0.4);
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.textAlign = 'center';
  ctx.shadowColor = '#ff40aa';
  ctx.shadowBlur = 24;
  ctx.fillStyle = '#ffd166';
  // Score popups live just under the backglass now, so the middle of the
  // table — where the ball, the ramps and the flippers are — stays clear.
  ctx.font = 'bold 30px "Segoe UI", sans-serif';
  ctx.fillText(game.banner.text, W / 2, 122);
  if (game.banner.sub) {
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px "Segoe UI", sans-serif';
    ctx.fillText(game.banner.sub, W / 2, 148);
  }
  ctx.restore();
}

function overlay(ctx, alpha) {
  ctx.fillStyle = `rgba(8, 3, 24, ${alpha})`;
  ctx.fillRect(0, 80, W, H - 80);
}

function drawTitle(ctx, game) {
  // Lighter veil than before, and the controls / score table no longer
  // cover the table: the start hint lives in the backglass strip and the
  // full how-to list lives in the side panel. The title frame now shows
  // the table itself — ball on the plunger, ramps, lanterns, flippers.
  overlay(ctx, 0.32);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.shadowColor = '#ff40aa';
  ctx.shadowBlur = 30;
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 64px "Segoe UI", sans-serif';
  ctx.fillText('霓虹夜市', W / 2, 330);
  ctx.shadowColor = '#7ee7ff';
  ctx.fillStyle = '#7ee7ff';
  ctx.font = 'bold 34px "Segoe UI", sans-serif';
  ctx.fillText('NEON NIGHT MARKET', W / 2, 382);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffffff';
  ctx.font = '24px "Segoe UI", sans-serif';
  ctx.fillText('🏮 Light all 5 lanterns → MULTIBALL 🏮', W / 2, 460);
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 26px "Segoe UI", sans-serif';
  const blink = Math.sin(game.time * 5) > -0.2;
  if (blink) ctx.fillText('— PRESS SPACE TO START —', W / 2, 540);
  if (game.high > 0) {
    ctx.fillStyle = '#b9a5e8';
    ctx.font = '18px "Segoe UI", sans-serif';
    ctx.fillText(`HIGH SCORE  ${game.high.toLocaleString()}`, W / 2, 590);
  }
  ctx.restore();
}

function drawGameOver(ctx, game) {
  overlay(ctx, 0.62);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.shadowColor = '#ff40aa';
  ctx.shadowBlur = 26;
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 52px "Segoe UI", sans-serif';
  ctx.fillText('GAME OVER', W / 2, 380);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px "Segoe UI", sans-serif';
  ctx.fillText(`SCORE  ${game.score.toLocaleString()}`, W / 2, 450);
  ctx.fillStyle = '#7ee7ff';
  ctx.font = '22px "Segoe UI", sans-serif';
  ctx.fillText(`HIGH SCORE  ${game.high.toLocaleString()}`, W / 2, 496);
  ctx.fillStyle = '#d9ccf5';
  ctx.font = '19px "Segoe UI", sans-serif';
  ctx.fillText('Thanks for playing the night market!', W / 2, 556);
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 24px "Segoe UI", sans-serif';
  if (Math.sin(game.time * 5) > -0.2) ctx.fillText('— PRESS SPACE TO PLAY AGAIN —', W / 2, 620);
  ctx.restore();
}

function drawPaused(ctx) {
  ctx.fillStyle = 'rgba(8, 3, 24, 0.6)';
  ctx.fillRect(0, 80, W, H - 80);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px "Segoe UI", sans-serif';
  ctx.fillText('PAUSED', W / 2, 540);
  ctx.restore();
}
