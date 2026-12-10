// table.js — the Neon Night Market table: every wall, bumper, ramp, lane,
// target and slingshot, in the 720 x 1080 playfield coordinate space.
// The top 80 px are the backglass strip; the playfield runs below it.

export const W = 720;
export const H = 1080;

function arcSegments(cx, cy, r, a0, a1, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (a1 - a0) * (i / n);
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

function polyToSegments(pts, rest = 0.35) {
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    segs.push({ ax: pts[i].x, ay: pts[i].y, bx: pts[i + 1].x, by: pts[i + 1].y, rest });
  }
  return segs;
}

/** Sample a quadratic bezier into points (used for the two ramp rides). */
export function quadPoints(p0, p1, p2, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push({
      x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
    });
  }
  return pts;
}

export function buildTable() {
  const walls = [];

  // Outer shell: left wall up, big top arc, right wall down to the plunger lane.
  // Arc centre (360, 410), radius 330: top of the arc is y = 80, just under the backglass.
  const arc = arcSegments(360, 410, 330, Math.PI, 2 * Math.PI, 60);
  walls.push(...polyToSegments([{ x: 30, y: 1010 }, { x: 30, y: 410 }, ...arc, { x: 690, y: 410 }, { x: 690, y: 1010 }], 0.4));

  // Plunger lane divider (x = 660) and one-way gate at its top: balls in the
  // playfield bounce off the gate, balls launched up the lane pass through.
  walls.push({ ax: 660, ay: 930, bx: 660, by: 273, rest: 0.35 });
  walls.push({
    ax: 655, ay: 262, bx: 690, by: 322, rest: 0.3,
    oneWay: { x: -0.55, y: -0.83 }, // collides only from the playfield side
  });
  // Plunger floor.
  walls.push({ ax: 660, ay: 1010, bx: 690, by: 1010, rest: 0.2 });
  // Playfield floor under the flippers (outer corners only — the drain is open).
  // Both floors slope gently toward the central drain so a ball that leaks
  // past a flipper rolls out instead of stalling on flat ground.
  walls.push({ ax: 30, ay: 1000, bx: 250, by: 1010, rest: 0.3 });
  walls.push({ ax: 470, ay: 1010, bx: 660, by: 1000, rest: 0.3 });

  // Lower funnels: left and right outlane guides. The right funnel meets
  // the plunger-lane divider (x = 660), never the lane's outer wall, so a
  // launched ball never hits it.
  walls.push({ ax: 30, ay: 880, bx: 150, by: 962, rest: 0.35 });
  walls.push({ ax: 660, ay: 880, bx: 570, by: 962, rest: 0.35 });
  // Outlane / inlane divider posts.
  walls.push({ ax: 168, ay: 892, bx: 186, by: 972, rest: 0.35 });
  walls.push({ ax: 552, ay: 892, bx: 534, by: 972, rest: 0.35 });
  // Inlane guides down to the flipper pivots.
  walls.push({ ax: 186, ay: 972, bx: 246, by: 986, rest: 0.35 });
  walls.push({ ax: 534, ay: 972, bx: 474, by: 986, rest: 0.35 });

  // Upper side guides that funnel the ball back toward the bumpers.
  // The right one used to run (660,700) -> (628,640): high on the playfield
  // side, low against the lane divider — a radius-11 ball wedged between
  // the guide and the divider at (649,656) and never rolled out. It is now
  // a return slope, high at the divider and low toward the playfield, so a
  // slow ball rolls down-left by gravity. The left mirror guide slopes
  // down toward the outer wall, with no divider to wedge against, and is
  // unchanged.
  walls.push({ ax: 30, ay: 700, bx: 92, by: 640, rest: 0.35 });
  walls.push({ ax: 660, ay: 640, bx: 610, by: 700, rest: 0.35 });

  // Pop bumpers: three glowing lanterns.
  const bumpers = [
    { x: 258, y: 470, r: 33, key: 'b0' },
    { x: 360, y: 408, r: 33, key: 'b1' },
    { x: 462, y: 470, r: 33, key: 'b2' },
  ];

  // Rollover lanes (lanterns 1-3): pass through to light them.
  const rollovers = [
    { x: 255, y: 318, r: 15, key: 0, label: 'L' },
    { x: 360, y: 282, r: 15, key: 1, label: 'A' },
    { x: 465, y: 318, r: 15, key: 2, label: 'N' },
  ];

  // Standup targets on the left wall (lanterns 4-5). E used to sit at
  // (58,640): the (30,700)->(92,640) guide passes 23.6 px from its
  // centre — inside its 30 px hit zone — and a real left-flipper shot
  // aimed at it from below grazes the guide first (min 12 px) and never
  // reaches it (0/3 on every cradle/roll-back line in the sim). E now
  // sits at (58,780): the guide is 84.8 px away, and three repeatable
  // left-flipper shots hit it 3/3 — cradled tip shot, roll-back shot,
  // and the same lines' return down the left wall.
  const targets = [
    { x: 58, y: 560, r: 19, key: 3, label: 'T', lit: false, flash: 0 },
    { x: 58, y: 780, r: 19, key: 4, label: 'E', lit: false, flash: 0 },
  ];

  // Slingshots: triangles above the inlanes that kick the ball away.
  const slings = [
    { pts: [{ x: 158, y: 838 }, { x: 246, y: 872 }, { x: 178, y: 936 }], key: 'sL' },
    { pts: [{ x: 562, y: 838 }, { x: 474, y: 872 }, { x: 542, y: 936 }], key: 'sR' },
  ];

  // Spinner: a small bar the ball spins when it passes through.
  const spinner = { x: 586, y: 556, len: 34, angle: 0, spin: 0, cooldown: 0 };

  // Ramps: glowing tubes the ball rides when it enters them moving upward.
  // Left ramp: enters low-left, sweeps over the top, drops onto the right
  // flipper. The tube used to end at (556,872), right on top of the right
  // slingshot — the exiting ball was kicked sideways and stalled on the
  // floor instead of reaching a flipper. The tail now bends inward and ends
  // at (435,905), clear of the sling and above the right flipper, with a
  // gentle downward exit speed so the ball drops onto the bat and can be
  // caught and shot. The exit sits far enough toward the pivot that the
  // ball lands inside the flipper's clean launch zone (the bat throws a
  // ball sitting near its tip downward instead of up — see Flipper).
  const rampL = {
    key: 'rampL',
    stall: '茶摊',
    enter: { x: 148, y: 452, r: 46 },
    exit: { x: 435, y: 905 },
    exitV: { x: 0, y: 300 },
    path: quadPoints({ x: 148, y: 452 }, { x: 120, y: 150 }, { x: 420, y: 170 }, 26)
      .concat(quadPoints({ x: 420, y: 170 }, { x: 520, y: 300 }, { x: 435, y: 905 }, 22).slice(1)),
  };
  // Right ramp: mirror image, drops onto the left flipper.
  const rampR = {
    key: 'rampR',
    stall: '面摊',
    enter: { x: 572, y: 452, r: 46 },
    exit: { x: 285, y: 905 },
    exitV: { x: 0, y: 300 },
    path: quadPoints({ x: 572, y: 452 }, { x: 600, y: 150 }, { x: 300, y: 170 }, 26)
      .concat(quadPoints({ x: 300, y: 170 }, { x: 200, y: 300 }, { x: 285, y: 905 }, 22).slice(1)),
  };

  // Orbit: the lane over the top of the table. A ball launched hard up the
  // plunger lane rides this arc and drops in on the left side — following the
  // true curve, so it can never slip through the chord approximation.
  const orbitPath = [{ x: 675, y: 430 }, { x: 675, y: 360 }];
  for (let i = 0; i <= 40; i++) {
    const a = 5.97 - (5.97 - 3.30) * (i / 40);
    orbitPath.push({ x: 360 + Math.cos(a) * 319, y: 410 + Math.sin(a) * 319 });
  }
  // Orbit-top: a full-power launch stops at the top and drops straight down
  // through the centre rollover lane — the skill shot.
  const orbitTopPath = [{ x: 675, y: 430 }, { x: 675, y: 360 }];
  for (let i = 0; i <= 24; i++) {
    const a = 5.97 - (5.97 - 4.71) * (i / 24);
    orbitTopPath.push({ x: 360 + Math.cos(a) * 319, y: 410 + Math.sin(a) * 319 });
  }

  return {
    walls, bumpers, rollovers, targets, slings, spinner,
    ramps: [rampL, rampR],
    orbitPath,
    orbitTopPath,
    plunger: { x: 675, y: 982 },
    flipperL: { x: 250, y: 985 },
    flipperR: { x: 470, y: 985 },
    drainY: 1052,
  };
}
