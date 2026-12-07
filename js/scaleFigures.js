import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';

const PAPER_FILL = '#faf9f6';
const INK_STROKE = '#1b1b1b';
const INK_SOFT = 'rgba(27, 27, 27, 0.72)';

// Deterministic pseudo-random helper for repeatable organic hand-drawn wobble
function hash11(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Draws an architectural hand-sketched ink stroke along a polyline/curve with
 * organic micro-wobble, subtle pressure-based width variation, and optional delicate line breaks.
 */
function inkStrokePoints(ctx, pts, {
  width = 2.6,
  wobble = 1.35,
  seed = 1,
  breakProb = 0.08,
  color = INK_STROKE,
  doublePass = true,
} = {}) {
  if (!pts || pts.length < 2) return;

  const drawPass = (passSeed, passWidth, passWobble, passColor, allowBreaks) => {
    ctx.strokeStyle = passColor;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const segLen = Math.hypot(x1 - x0, y1 - y0);
      if (segLen < 0.5) continue;

      const steps = Math.max(2, Math.ceil(segLen / 16));
      let penDown = false;
      ctx.beginPath();

      for (let s = 0; s <= steps; s += 1) {
        const t = s / steps;
        const hIdx = passSeed * 97 + i * 19 + s * 7;

        // Occasional delicate fountain-pen lift/break in long strokes
        if (allowBreaks && s > 0 && s < steps && hash11(hIdx + 3.1) < breakProb) {
          if (penDown) {
            ctx.stroke();
            penDown = false;
          }
          continue;
        }

        const nx = (hash11(hIdx) - 0.5) * 2 * passWobble;
        const ny = (hash11(hIdx + 11.7) - 0.5) * 2 * passWobble;
        const px = x0 + (x1 - x0) * t + nx;
        const py = y0 + (y1 - y0) * t + ny;

        if (!penDown) {
          ctx.beginPath();
          ctx.lineWidth = Math.max(1.1, passWidth * (0.76 + hash11(hIdx + 5.3) * 0.48));
          ctx.moveTo(px, py);
          penDown = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      if (penDown) ctx.stroke();
    }
  };

  drawPass(seed, width, wobble, color, true);
  if (doublePass) {
    // Subtle secondary gestural ink pass (lighter, thinner) gives authentic architectural croqui character
    drawPass(seed + 41.3, width * 0.58, wobble * 1.45, INK_SOFT, true);
  }
}

/**
 * Samples a smooth Catmull-Rom-like quadratic polyline through control points.
 */
function smoothPolyline(pts, subdivisions = 4, closed = false) {
  if (pts.length < 3) return pts;
  const out = [];
  const n = pts.length;
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i += 1) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i % n];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const a = !closed && i === 0 ? p1 : p0;
    const d = !closed && i === count - 1 ? p2 : p3;
    for (let s = 0; s < subdivisions; s += 1) {
      const t = s / subdivisions;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1[0] +
          (-a[0] + p2[0]) * t +
          (2 * a[0] - 5 * p1[0] + 4 * p2[0] - d[0]) * t2 +
          (-a[0] + 3 * p1[0] - 3 * p2[0] + d[0]) * t3);
      const y =
        0.5 *
        (2 * p1[1] +
          (-a[1] + p2[1]) * t +
          (2 * a[1] - 5 * p1[1] + 4 * p2[1] - d[1]) * t2 +
          (-a[1] + 3 * p1[1] - 3 * p2[1] + d[1]) * t3);
      out.push([x, y]);
    }
  }
  if (!closed) out.push(pts[n - 1]);
  else out.push(out[0]);
  return out;
}

function fillClosedShape(ctx, pts, fillStyle = PAPER_FILL) {
  if (!pts || pts.length < 3) return;
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
  ctx.fill();
}

function drawInkEllipse(ctx, cx, cy, rx, ry, rot = 0, opts = {}) {
  const segs = opts.segments || 20;
  const pts = [];
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  for (let i = 0; i <= segs; i += 1) {
    const a = (i / segs) * Math.PI * 2;
    const lx = Math.cos(a) * rx;
    const ly = Math.sin(a) * ry;
    pts.push([cx + lx * cosR - ly * sinR, cy + lx * sinR + ly * cosR]);
  }
  if (opts.fill !== false) {
    fillClosedShape(ctx, pts, opts.fillColor || PAPER_FILL);
  }
  inkStrokePoints(ctx, pts, {
    width: opts.width ?? 2.4,
    wobble: opts.wobble ?? 1.1,
    seed: opts.seed ?? 1,
    breakProb: opts.breakProb ?? 0.08,
    doublePass: opts.doublePass ?? true,
  });
}

function drawInkPolygon(ctx, rawPts, opts = {}) {
  const pts = opts.smooth ? smoothPolyline(rawPts, opts.subdivisions || 4, true) : [...rawPts, rawPts[0]];
  if (opts.fill !== false) {
    fillClosedShape(ctx, pts, opts.fillColor || PAPER_FILL);
  }
  inkStrokePoints(ctx, pts, {
    width: opts.width ?? 2.7,
    wobble: opts.wobble ?? 1.4,
    seed: opts.seed ?? 1,
    breakProb: opts.breakProb ?? 0.07,
    doublePass: opts.doublePass ?? true,
  });
}

/**
 * Draws a slender elongated architectural human figure (feet strictly on baselineY, head near topY).
 * Matches the minimalist hand-drawn architectural croqui aesthetic from the reference sheet.
 */
function drawArchitecturalPerson(ctx, {
  cx,
  baseY,
  height,
  style = 'coat',
  lean = 0,
  stride = 1,
  hat = false,
  hairBun = false,
  hairFlow = false,
  bag = false,
  seed = 1,
  armOut = null, // optional [targetX, targetY] for hand holding leash / child
}) {
  const s = height / 680; // canonical design space = 680px tall
  const X = (u) => cx + (u + lean * 12) * s;
  const Y = (v) => baseY - v * s; // v = 0 at feet, v = 680 at crown of head

  // 1. Elongated slender legs (fill paper white + expressive tapered ink strokes down to ankles/feet)
  const legSpread = 22 * stride;
  const backLeg = [
    [X(-18 - legSpread * 0.25), Y(320)],
    [X(-22 - legSpread * 0.65), Y(165)],
    [X(-16 - legSpread), Y(4)],
    [X(-2 - legSpread), Y(4)],
    [X(-3 - legSpread * 0.35), Y(170)],
    [X(4), Y(320)],
  ];
  const frontLeg = [
    [X(2), Y(320)],
    [X(16 + legSpread * 0.45), Y(160)],
    [X(12 + legSpread * 0.85), Y(4)],
    [X(26 + legSpread * 0.85), Y(4)],
    [X(28 + legSpread * 0.35), Y(168)],
    [X(22), Y(320)],
  ];

  drawInkPolygon(ctx, backLeg, { smooth: false, width: 2.5 * s, wobble: 1.3 * s, seed: seed + 2.1, breakProb: 0.06 });
  drawInkPolygon(ctx, frontLeg, { smooth: false, width: 2.6 * s, wobble: 1.3 * s, seed: seed + 4.3, breakProb: 0.06 });

  // Expressive small ankle/shoe ink ticks anchoring feet visually on ground
  inkStrokePoints(ctx, [[X(-20 - legSpread), Y(5)], [X(2 - legSpread), Y(3)]], {
    width: 3.1 * s, wobble: 0.9 * s, seed: seed + 5.1, doublePass: false, breakProb: 0,
  });
  inkStrokePoints(ctx, [[X(10 + legSpread * 0.85), Y(5)], [X(32 + legSpread * 0.85), Y(3)]], {
    width: 3.1 * s, wobble: 0.9 * s, seed: seed + 5.9, doublePass: false, breakProb: 0,
  });

  // 2. Torso / Garment silhouette (filled warm paper white #faf9f6 + crisp gestural ink line)
  let garmentPts;
  let foldStrokes = [];

  if (style === 'coat') {
    // Tall sleek architectural overcoat
    garmentPts = [
      [X(-42), Y(545)],
      [X(-54), Y(420)],
      [X(-48), Y(215)],
      [X(-14), Y(205)],
      [X(42), Y(222)],
      [X(56), Y(410)],
      [X(44), Y(542)],
      [X(14), Y(572)],
      [X(-14), Y(572)],
    ];
    foldStrokes = [
      [[X(-16), Y(562)], [X(-6), Y(385)], [X(-10), Y(225)]],
      [[X(30), Y(525)], [X(36), Y(395)]],
    ];
  } else if (style === 'dress') {
    // Graceful narrow-waisted midi dress
    garmentPts = [
      [X(-34), Y(542)],
      [X(-26), Y(448)],
      [X(-46), Y(248)],
      [X(0), Y(232)],
      [X(48), Y(252)],
      [X(28), Y(448)],
      [X(34), Y(540)],
      [X(10), Y(570)],
      [X(-10), Y(570)],
    ];
    foldStrokes = [
      [[X(-22), Y(446)], [X(22), Y(442)]],
      [[X(-6), Y(425)], [X(-14), Y(255)]],
    ];
  } else if (style === 'trench') {
    // Belted flowing trench coat in brisk stride
    garmentPts = [
      [X(-38), Y(544)],
      [X(-46), Y(430)],
      [X(-62), Y(230)],
      [X(-12), Y(238)],
      [X(36), Y(218)],
      [X(44), Y(420)],
      [X(40), Y(540)],
      [X(12), Y(568)],
      [X(-12), Y(568)],
    ];
    foldStrokes = [
      [[X(-36), Y(435)], [X(32), Y(430)]],
      [[X(6), Y(548)], [X(2), Y(250)]],
    ];
  } else if (style === 'poncho') {
    // Architectural draped cape / shawl silhouette
    garmentPts = [
      [X(-32), Y(552)],
      [X(-60), Y(415)],
      [X(-46), Y(275)],
      [X(4), Y(255)],
      [X(52), Y(295)],
      [X(58), Y(422)],
      [X(34), Y(550)],
      [X(10), Y(574)],
      [X(-10), Y(574)],
    ];
    foldStrokes = [
      [[X(-20), Y(535)], [X(-32), Y(315)]],
      [[X(14), Y(520)], [X(28), Y(325)]],
    ];
  } else if (style === 'blazer') {
    // Tailored jacket + slim trousers
    garmentPts = [
      [X(-40), Y(546)],
      [X(-48), Y(420)],
      [X(-40), Y(310)],
      [X(38), Y(312)],
      [X(46), Y(420)],
      [X(40), Y(544)],
      [X(12), Y(572)],
      [X(-12), Y(572)],
    ];
    foldStrokes = [
      [[X(0), Y(560)], [X(2), Y(325)]],
      [[X(-32), Y(518)], [X(-34), Y(365)]],
    ];
  } else {
    // Minimalist casual jacket / slender standing figure
    garmentPts = [
      [X(-36), Y(544)],
      [X(-44), Y(425)],
      [X(-34), Y(290)],
      [X(34), Y(294)],
      [X(44), Y(428)],
      [X(36), Y(544)],
      [X(11), Y(570)],
      [X(-11), Y(570)],
    ];
    foldStrokes = [
      [[X(-12), Y(540)], [X(-16), Y(315)]],
    ];
  }

  drawInkPolygon(ctx, garmentPts, {
    smooth: true,
    subdivisions: 4,
    width: 2.9 * s,
    wobble: 1.5 * s,
    seed: seed + 10.5,
    breakProb: 0.08,
  });

  for (let f = 0; f < foldStrokes.length; f += 1) {
    inkStrokePoints(ctx, foldStrokes[f], {
      width: 1.75 * s,
      wobble: 1.2 * s,
      seed: seed + 22 + f * 5,
      breakProb: 0.14,
      doublePass: false,
      color: INK_SOFT,
    });
  }

  // Optional slim architectural tote / briefcase
  if (bag) {
    const bagPts = [
      [X(38), Y(335)],
      [X(68), Y(330)],
      [X(64), Y(250)],
      [X(35), Y(256)],
    ];
    drawInkPolygon(ctx, bagPts, { smooth: false, width: 2.1 * s, wobble: 1.0 * s, seed: seed + 33, breakProb: 0.05 });
  }

  // Optional extended arm (e.g., holding leash or child's hand)
  if (armOut) {
    const shoulder = [X(32), Y(520)];
    const elbow = [
      shoulder[0] * 0.52 + armOut[0] * 0.48,
      shoulder[1] * 0.48 + armOut[1] * 0.52 + 12 * s,
    ];
    inkStrokePoints(ctx, [shoulder, elbow, armOut], {
      width: 2.5 * s,
      wobble: 1.1 * s,
      seed: seed + 39,
      breakProb: 0.04,
      doublePass: true,
    });
  }

  // 3. Delicate neck & small expressive architectural head (classic 1:8.5–1:9 elongated proportion)
  inkStrokePoints(ctx, [[X(-4), Y(566)], [X(-2), Y(592)]], {
    width: 2.2 * s, wobble: 0.7 * s, seed: seed + 45, doublePass: false, breakProb: 0,
  });
  inkStrokePoints(ctx, [[X(6), Y(566)], [X(5), Y(592)]], {
    width: 2.0 * s, wobble: 0.7 * s, seed: seed + 47, doublePass: false, breakProb: 0,
  });

  // Optional wide sun hat brim behind head
  if (hat) {
    drawInkEllipse(ctx, X(2), Y(638), 36 * s, 14 * s, -0.14, {
      width: 2.4 * s, wobble: 1.2 * s, seed: seed + 51, breakProb: 0.08,
    });
  }

  // Optional flowing hair silhouette behind head
  if (hairFlow) {
    const hairPts = [
      [X(-18), Y(650)],
      [X(-34), Y(610)],
      [X(-26), Y(552)],
      [X(6), Y(566)],
      [X(18), Y(636)],
    ];
    drawInkPolygon(ctx, hairPts, { smooth: true, width: 2.2 * s, wobble: 1.2 * s, seed: seed + 54, breakProb: 0.08 });
  }

  // Head oval
  drawInkEllipse(ctx, X(2), Y(624), 17 * s, 26 * s, lean * 0.12, {
    width: 2.6 * s, wobble: 1.0 * s, seed: seed + 60, breakProb: 0.06,
  });

  // Optional top hair bun (signature reference motif)
  if (hairBun) {
    drawInkEllipse(ctx, X(-14), Y(650), 12 * s, 11 * s, -0.3, {
      width: 2.2 * s, wobble: 0.9 * s, seed: seed + 65, breakProb: 0.06,
    });
  }
}

/**
 * Draws an ink-sketched architectural dog (feet strictly at baseY, collar near [cx+..., baseY-...]).
 * Returns collar anchor point for leash connection.
 */
function drawArchitecturalDog(ctx, { cx, baseY, height, breed = 'medium', seed = 100 }) {
  const s = height / 220;
  const X = (u) => cx + u * s;
  const Y = (v) => baseY - v * s;

  // Back & front slender trotting legs
  const legDefs = [
    [[X(-66), Y(108)], [X(-78), Y(52)], [X(-86), Y(4)], [X(-74), Y(4)], [X(-62), Y(55)], [X(-50), Y(108)]],
    [[X(-46), Y(106)], [X(-44), Y(50)], [X(-36), Y(4)], [X(-24), Y(4)], [X(-30), Y(52)], [X(-32), Y(106)]],
    [[X(36), Y(112)], [X(30), Y(54)], [X(20), Y(4)], [X(32), Y(4)], [X(42), Y(56)], [X(50), Y(112)]],
    [[X(54), Y(114)], [X(66), Y(56)], [X(78), Y(4)], [X(88), Y(4)], [X(76), Y(58)], [X(66), Y(114)]],
  ];
  for (let l = 0; l < legDefs.length; l += 1) {
    drawInkPolygon(ctx, legDefs[l], { smooth: false, width: 2.2 * s, wobble: 0.9 * s, seed: seed + l * 3, breakProb: 0.05 });
  }

  // Expressive curled/raised tail
  const tailPts = breed === 'small'
    ? [[X(-72), Y(142)], [X(-98), Y(176)], [X(-88), Y(200)]]
    : [[X(-76), Y(140)], [X(-114), Y(172)], [X(-124), Y(194)]];
  inkStrokePoints(ctx, smoothPolyline(tailPts, 4, false), {
    width: 2.6 * s, wobble: 1.0 * s, seed: seed + 19, breakProb: 0.04,
  });

  // Body + chest + neck + head silhouette
  const bodyPts = breed === 'small'
    ? [
      [X(-74), Y(138)],
      [X(-48), Y(152)],
      [X(22), Y(156)],
      [X(62), Y(188)],
      [X(72), Y(214)], // ear
      [X(88), Y(192)],
      [X(116), Y(184)], // snout
      [X(112), Y(166)],
      [X(86), Y(156)],
      [X(76), Y(114)],
      [X(42), Y(98)],
      [X(-38), Y(102)],
      [X(-74), Y(112)],
    ]
    : [
      [X(-80), Y(142)],
      [X(-42), Y(156)],
      [X(34), Y(162)],
      [X(72), Y(202)],
      [X(82), Y(222)], // ear
      [X(98), Y(198)],
      [X(132), Y(186)], // snout
      [X(126), Y(168)],
      [X(96), Y(158)],
      [X(80), Y(112)],
      [X(44), Y(96)],
      [X(-42), Y(104)],
      [X(-82), Y(114)],
    ];

  drawInkPolygon(ctx, bodyPts, {
    smooth: true,
    subdivisions: 3,
    width: 2.6 * s,
    wobble: 1.1 * s,
    seed: seed + 28,
    breakProb: 0.06,
  });

  // Subtle neck/shoulder sketch accent
  inkStrokePoints(ctx, [[X(44), Y(156)], [X(68), Y(130)]], {
    width: 1.8 * s, wobble: 0.8 * s, seed: seed + 37, doublePass: false, breakProb: 0.08,
  });

  return [X(64), Y(168)];
}

/**
 * Draws an ink-sketched architectural cat (paws strictly at baseY).
 */
function drawArchitecturalCat(ctx, { cx, baseY, height, variant = 0, seed = 200 }) {
  const s = height / 260;
  const X = (u) => cx + u * s;
  const Y = (v) => baseY - v * s;

  // Slender nimble feline legs
  const legs = variant === 0
    ? [
      [[X(-70), Y(105)], [X(-78), Y(50)], [X(-84), Y(4)], [X(-72), Y(4)], [X(-64), Y(54)], [X(-54), Y(105)]],
      [[X(-46), Y(102)], [X(-40), Y(48)], [X(-30), Y(4)], [X(-18), Y(4)], [X(-26), Y(50)], [X(-32), Y(102)]],
      [[X(36), Y(106)], [X(30), Y(50)], [X(20), Y(4)], [X(32), Y(4)], [X(42), Y(54)], [X(50), Y(106)]],
      [[X(56), Y(108)], [X(70), Y(54)], [X(82), Y(4)], [X(92), Y(4)], [X(78), Y(56)], [X(68), Y(108)]],
    ]
    : [
      [[X(-66), Y(104)], [X(-62), Y(50)], [X(-56), Y(4)], [X(-44), Y(4)], [X(-48), Y(52)], [X(-50), Y(104)]],
      [[X(-36), Y(102)], [X(-48), Y(48)], [X(-66), Y(4)], [X(-54), Y(4)], [X(-34), Y(50)], [X(-24), Y(102)]],
      [[X(38), Y(108)], [X(46), Y(52)], [X(56), Y(4)], [X(68), Y(4)], [X(58), Y(54)], [X(50), Y(108)]],
      [[X(56), Y(106)], [X(44), Y(50)], [X(32), Y(4)], [X(44), Y(4)], [X(56), Y(52)], [X(66), Y(106)]],
    ];

  for (let i = 0; i < legs.length; i += 1) {
    drawInkPolygon(ctx, legs[i], { smooth: false, width: 2.6 * s, wobble: 0.9 * s, seed: seed + i * 4, breakProb: 0.04 });
  }

  // Characteristic upright S-curved architectural feline tail
  const tailPts = variant === 0
    ? [[X(-78), Y(136)], [X(-104), Y(172)], [X(-98), Y(226)], [X(-74), Y(250)]]
    : [[X(-76), Y(134)], [X(-114), Y(160)], [X(-118), Y(216)], [X(-96), Y(246)]];
  inkStrokePoints(ctx, smoothPolyline(tailPts, 5, false), {
    width: 3.4 * s, wobble: 1.0 * s, seed: seed + 17, breakProb: 0.03,
  });

  // Sleek arched cat body + pointed ears
  const bodyPts = variant === 0
    ? [
      [X(-80), Y(134)],
      [X(-36), Y(152)],
      [X(28), Y(154)],
      [X(66), Y(180)],
      [X(74), Y(214)], // back ear
      [X(88), Y(192)],
      [X(100), Y(216)], // front ear
      [X(112), Y(184)],
      [X(122), Y(166)], // nose
      [X(106), Y(148)],
      [X(82), Y(142)],
      [X(74), Y(102)],
      [X(34), Y(94)],
      [X(-40), Y(98)],
      [X(-78), Y(108)],
    ]
    : [
      [X(-78), Y(136)],
      [X(-28), Y(158)],
      [X(34), Y(152)],
      [X(68), Y(176)],
      [X(76), Y(208)],
      [X(90), Y(188)],
      [X(104), Y(210)],
      [X(114), Y(178)],
      [X(120), Y(160)],
      [X(102), Y(144)],
      [X(80), Y(136)],
      [X(72), Y(102)],
      [X(30), Y(92)],
      [X(-42), Y(98)],
      [X(-76), Y(110)],
    ];

  drawInkPolygon(ctx, bodyPts, {
    smooth: true,
    subdivisions: 3,
    width: 3.0 * s,
    wobble: 1.0 * s,
    seed: seed + 29,
    breakProb: 0.05,
  });

  // Delicate feline whisker & flank strokes
  inkStrokePoints(ctx, [[X(114), Y(166)], [X(138), Y(170)]], {
    width: 1.5 * s, wobble: 0.6 * s, seed: seed + 41, doublePass: false, breakProb: 0,
  });
  inkStrokePoints(ctx, [[X(114), Y(160)], [X(136), Y(154)]], {
    width: 1.5 * s, wobble: 0.6 * s, seed: seed + 43, doublePass: false, breakProb: 0,
  });
}

/**
 * Draws an architectural ink-sketch cyclist in SIDE PROFILE (facing right, tires strictly touching baseY).
 */
function drawCyclistSide(ctx, { cx, baseY, height, style = 0, seed = 300 }) {
  const s = height / 600;
  const X = (u) => cx + u * s;
  const Y = (v) => baseY - v * s;

  const wheelR = 108 * s;
  const rearWheel = [X(-168), Y(112)];
  const frontWheel = [X(166), Y(112)];
  const bottomBracket = [X(-24), Y(118)];
  const seatPostTop = [X(-68), Y(282)];
  const headTubeTop = [X(102), Y(308)];
  const handlebar = [X(112), Y(336)];

  // 1. Hand-sketched circular wheels (transparent inside, crisp double-pass ink rims + light hub)
  drawInkEllipse(ctx, rearWheel[0], rearWheel[1], wheelR, wheelR, 0, {
    fill: false, width: 3.1 * s, wobble: 1.7 * s, seed: seed + 2, breakProb: 0.05, segments: 28,
  });
  drawInkEllipse(ctx, frontWheel[0], frontWheel[1], wheelR, wheelR, 0, {
    fill: false, width: 3.1 * s, wobble: 1.7 * s, seed: seed + 5, breakProb: 0.05, segments: 28,
  });
  // Delicate minimal hub ticks (keeps architectural sketch airiness)
  drawInkEllipse(ctx, rearWheel[0], rearWheel[1], 7 * s, 7 * s, 0, {
    fill: true, width: 2.0 * s, wobble: 0.5 * s, seed: seed + 7, doublePass: false, segments: 10,
  });
  drawInkEllipse(ctx, frontWheel[0], frontWheel[1], 7 * s, 7 * s, 0, {
    fill: true, width: 2.0 * s, wobble: 0.5 * s, seed: seed + 9, doublePass: false, segments: 10,
  });

  // 2. Classic bicycle diamond frame in clean ink strokes
  const frameStrokes = [
    [rearWheel, bottomBracket],
    [rearWheel, seatPostTop],
    [bottomBracket, seatPostTop],
    [bottomBracket, headTubeTop],
    [seatPostTop, headTubeTop],
    [frontWheel, headTubeTop, handlebar],
    [[handlebar[0] - 18 * s, handlebar[1] + 2 * s], [handlebar[0] + 18 * s, handlebar[1] - 4 * s]],
    [[seatPostTop[0] - 24 * s, seatPostTop[1] - 4 * s], [seatPostTop[0] + 22 * s, seatPostTop[1] + 2 * s]],
  ];
  for (let i = 0; i < frameStrokes.length; i += 1) {
    inkStrokePoints(ctx, frameStrokes[i], {
      width: 2.9 * s, wobble: 1.2 * s, seed: seed + 15 + i * 3, breakProb: 0.03,
    });
  }

  // 3. Rider legs (warm paper white fill + ink outline, bent at knee to pedal)
  const backLeg = [
    [X(-74), Y(304)],
    [X(-14), Y(214)],
    [X(-26), Y(112)],
    [X(-42), Y(116)],
    [X(-34), Y(210)],
    [X(-92), Y(294)],
  ];
  const frontLeg = [
    [X(-56), Y(308)],
    [X(22), Y(246)],
    [X(4), Y(146)],
    [X(-12), Y(150)],
    [X(0), Y(236)],
    [X(-76), Y(294)],
  ];
  drawInkPolygon(ctx, backLeg, { smooth: false, width: 2.4 * s, wobble: 1.1 * s, seed: seed + 40, breakProb: 0.05 });
  drawInkPolygon(ctx, frontLeg, { smooth: false, width: 2.6 * s, wobble: 1.1 * s, seed: seed + 44, breakProb: 0.05 });

  // 4. Rider leaning torso silhouette (matches reference right-hand cyclists!)
  const torsoPts = style === 0
    ? [
      [X(-92), Y(304)],
      [X(-52), Y(426)],
      [X(4), Y(482)],
      [X(34), Y(468)],
      [X(12), Y(390)],
      [X(-42), Y(298)],
    ]
    : [
      [X(-94), Y(306)],
      [X(-60), Y(384)],
      [X(-18), Y(486)],
      [X(14), Y(482)],
      [X(-6), Y(396)],
      [X(-38), Y(296)],
    ];
  drawInkPolygon(ctx, torsoPts, { smooth: true, width: 2.9 * s, wobble: 1.3 * s, seed: seed + 52, breakProb: 0.06 });

  // 5. Reaching arm from shoulder to handlebar
  const shoulder = style === 0 ? [X(12), Y(462)] : [X(-2), Y(466)];
  const elbow = [
    shoulder[0] * 0.48 + handlebar[0] * 0.52,
    shoulder[1] * 0.46 + handlebar[1] * 0.54 + 8 * s,
  ];
  const armPoly = [
    [shoulder[0] - 8 * s, shoulder[1] + 6 * s],
    [elbow[0] - 6 * s, elbow[1] + 6 * s],
    [handlebar[0] - 6 * s, handlebar[1] + 4 * s],
    [handlebar[0] + 6 * s, handlebar[1] - 4 * s],
    [elbow[0] + 7 * s, elbow[1] - 6 * s],
    [shoulder[0] + 10 * s, shoulder[1] - 8 * s],
  ];
  drawInkPolygon(ctx, armPoly, { smooth: false, width: 2.4 * s, wobble: 1.0 * s, seed: seed + 60, breakProb: 0.05 });

  // 6. Rider head (and flowing hair/bun on style === 1, matching reference top-right)
  const headPos = style === 0 ? [X(22), Y(532)] : [X(6), Y(540)];
  if (style === 1) {
    const hairPts = [
      [headPos[0] - 8 * s, headPos[1] + 24 * s],
      [headPos[0] - 46 * s, headPos[1] + 14 * s],
      [headPos[0] - 58 * s, headPos[1] - 16 * s],
      [headPos[0] - 18 * s, headPos[1] - 20 * s],
      [headPos[0] + 8 * s, headPos[1] + 6 * s],
    ];
    drawInkPolygon(ctx, hairPts, { smooth: true, width: 2.4 * s, wobble: 1.2 * s, seed: seed + 67, breakProb: 0.06 });
  }
  drawInkEllipse(ctx, headPos[0], headPos[1], 19 * s, 26 * s, 0.28, {
    width: 2.7 * s, wobble: 1.0 * s, seed: seed + 72, breakProb: 0.06,
  });
}

/**
 * Draws an architectural ink-sketch cyclist in FRONT / REAR VIEW
 * (narrow vertical tire, horizontal handlebar bar, leaning shoulders — matching middle-right column of reference).
 */
function drawCyclistFront(ctx, { cx, baseY, height, style = 0, seed = 400 }) {
  const s = height / 600;
  const X = (u) => cx + u * s;
  const Y = (v) => baseY - v * s;

  // 1. Narrow front tire & fork touching ground strictly at y = baseY
  const wheelPts = [
    [X(-11), Y(225)],
    [X(11), Y(225)],
    [X(9), Y(4)],
    [X(-9), Y(4)],
  ];
  drawInkPolygon(ctx, wheelPts, { smooth: false, width: 2.8 * s, wobble: 1.1 * s, seed: seed + 2, breakProb: 0.04 });
  inkStrokePoints(ctx, [[X(0), Y(322)], [X(0), Y(108)]], {
    width: 2.4 * s, wobble: 0.9 * s, seed: seed + 5, doublePass: false, breakProb: 0.05,
  });

  // 2. Rider knees/legs flanking the frame
  const leftLeg = [
    [X(-42), Y(320)],
    [X(-52), Y(215)],
    [X(-28), Y(112)],
    [X(-14), Y(116)],
    [X(-26), Y(215)],
    [X(-18), Y(320)],
  ];
  const rightLeg = [
    [X(18), Y(320)],
    [X(28), Y(235)],
    [X(18), Y(148)],
    [X(34), Y(152)],
    [X(50), Y(238)],
    [X(42), Y(320)],
  ];
  drawInkPolygon(ctx, leftLeg, { smooth: false, width: 2.5 * s, wobble: 1.1 * s, seed: seed + 12, breakProb: 0.05 });
  drawInkPolygon(ctx, rightLeg, { smooth: false, width: 2.5 * s, wobble: 1.1 * s, seed: seed + 16, breakProb: 0.05 });

  // 3. Horizontal handlebar bar across front
  inkStrokePoints(ctx, [[X(-92), Y(326)], [X(92), Y(324)]], {
    width: 3.1 * s, wobble: 1.1 * s, seed: seed + 22, breakProb: 0.03,
  });

  // 4. Compact seated torso + angled arms holding handlebar ends
  const bodyPts = [
    [X(-56), Y(468)],
    [X(-76), Y(336)],
    [X(-48), Y(320)],
    [X(-32), Y(416)],
    [X(-36), Y(316)],
    [X(36), Y(316)],
    [X(32), Y(416)],
    [X(48), Y(320)],
    [X(76), Y(336)],
    [X(56), Y(468)],
    [X(16), Y(492)],
    [X(-16), Y(492)],
  ];
  drawInkPolygon(ctx, bodyPts, { smooth: true, subdivisions: 3, width: 2.8 * s, wobble: 1.3 * s, seed: seed + 30, breakProb: 0.06 });

  // 5. Head (+ hair bun/volume on style 1)
  if (style === 1) {
    drawInkEllipse(ctx, X(14), Y(548), 16 * s, 14 * s, 0.25, {
      width: 2.2 * s, wobble: 0.9 * s, seed: seed + 39, breakProb: 0.06,
    });
  }
  drawInkEllipse(ctx, X(0), Y(530), 21 * s, 27 * s, 0.04, {
    width: 2.7 * s, wobble: 1.0 * s, seed: seed + 44, breakProb: 0.06,
  });
}

// ----------------------------------------------------------------------------
// Park Leisure Architectural Ink-Sketch Archetypes (MAT_GRAMA_PARQUE)
// ----------------------------------------------------------------------------

function drawGroundMatLine(ctx, x0, x1, baseY, thickness = 14, seed = 600) {
  const matPts = [
    [x0, baseY - 2],
    [x0 + 18, baseY - thickness],
    [x1 - 18, baseY - thickness],
    [x1, baseY - 2],
  ];
  drawInkPolygon(ctx, matPts, {
    smooth: false,
    width: 2.3,
    wobble: 1.1,
    seed,
    breakProb: 0.05,
  });
  inkStrokePoints(ctx, [[x0 + 16, baseY - thickness * 0.52], [x1 - 16, baseY - thickness * 0.52]], {
    width: 1.4,
    wobble: 0.9,
    seed: seed + 5,
    breakProb: 0.14,
    doublePass: false,
    color: INK_SOFT,
  });
}

/**
 * Seated architectural figure reading a book on a discreet ground blanket/mat.
 */
function drawParkReading(ctx, { cx, baseY, height, seed = 610 }) {
  const s = height / 440;
  const X = (u) => cx + u * s;
  const Y = (v) => baseY - v * s;

  // Discreet blanket/mat anchored strictly at baseY
  drawGroundMatLine(ctx, X(-145), X(148), baseY, 15 * s, seed + 1);

  // Bent/crossed seated legs resting on blanket
  const legsPts = [
    [X(-88), Y(16)],
    [X(-64), Y(98)],
    [X(12), Y(112)],
    [X(98), Y(76)],
    [X(118), Y(16)],
    [X(38), Y(14)],
    [X(-32), Y(14)],
  ];
  drawInkPolygon(ctx, legsPts, { smooth: true, subdivisions: 3, width: 2.7 * s, wobble: 1.2 * s, seed: seed + 11, breakProb: 0.06 });

  // Slightly reclined slender torso in loose sweater/shirt
  const torsoPts = [
    [X(-74), Y(92)],
    [X(-84), Y(222)],
    [X(-54), Y(308)],
    [X(-10), Y(312)],
    [X(14), Y(215)],
    [X(-6), Y(102)],
  ];
  drawInkPolygon(ctx, torsoPts, { smooth: true, subdivisions: 3, width: 2.9 * s, wobble: 1.3 * s, seed: seed + 21, breakProb: 0.07 });

  // Arms holding an open sketched book gently tilted upward
  const armPts = [
    [X(-42), Y(278)],
    [X(8), Y(210)],
    [X(64), Y(218)],
    [X(62), Y(192)],
    [X(-4), Y(182)],
    [X(-58), Y(250)],
  ];
  drawInkPolygon(ctx, armPts, { smooth: false, width: 2.4 * s, wobble: 1.1 * s, seed: seed + 31, breakProb: 0.05 });

  // Open book V-silhouette in crisp India ink
  const bookPts = [
    [X(48), Y(198)],
    [X(78), Y(246)],
    [X(116), Y(236)],
    [X(86), Y(188)],
  ];
  drawInkPolygon(ctx, bookPts, { smooth: false, width: 2.5 * s, wobble: 0.9 * s, seed: seed + 41, breakProb: 0.04 });
  inkStrokePoints(ctx, [[X(66), Y(194)], [X(95), Y(241)]], {
    width: 1.8 * s, wobble: 0.7 * s, seed: seed + 44, doublePass: false, breakProb: 0.05,
  });

  // Head tilted softly downward toward book + small hair bun
  drawInkEllipse(ctx, X(-44), Y(368), 12 * s, 11 * s, -0.3, {
    width: 2.1 * s, wobble: 0.8 * s, seed: seed + 51, breakProb: 0.06,
  });
  drawInkEllipse(ctx, X(-24), Y(350), 19 * s, 26 * s, 0.34, {
    width: 2.7 * s, wobble: 1.0 * s, seed: seed + 55, breakProb: 0.06,
  });
}

/**
 * Couple / two friends sitting on a picnic blanket chatting with a small basket between them.
 */
function drawParkPicnicCouple(ctx, { cx, baseY, height, seed = 660 }) {
  const s = height / 440;
  const X = (u) => cx + u * s;
  const Y = (v) => baseY - v * s;

  // Wide low picnic blanket strictly anchored on ground
  drawGroundMatLine(ctx, X(-230), X(230), baseY, 16 * s, seed + 1);

  // Small minimalist picnic basket + cup between the two figures
  const basketPts = [
    [X(-26), Y(16)],
    [X(-32), Y(74)],
    [X(28), Y(74)],
    [X(22), Y(16)],
  ];
  drawInkPolygon(ctx, basketPts, { smooth: false, width: 2.2 * s, wobble: 0.9 * s, seed: seed + 9, breakProb: 0.06 });
  inkStrokePoints(ctx, smoothPolyline([[X(-24), Y(74)], [X(-2), Y(108)], [X(22), Y(74)]], 4, false), {
    width: 2.0 * s, wobble: 0.8 * s, seed: seed + 13, doublePass: false, breakProb: 0.05,
  });

  // Left figure (seated leaning slightly forward with drawn-up knee)
  const leftBody = [
    [X(-196), Y(18)],
    [X(-176), Y(146)],
    [X(-154), Y(294)],
    [X(-106), Y(302)],
    [X(-88), Y(180)],
    [X(-44), Y(152)],
    [X(-56), Y(18)],
  ];
  drawInkPolygon(ctx, leftBody, { smooth: true, subdivisions: 3, width: 2.8 * s, wobble: 1.3 * s, seed: seed + 22, breakProb: 0.07 });
  inkStrokePoints(ctx, [[X(-132), Y(265)], [X(-82), Y(175)], [X(-48), Y(152)]], {
    width: 2.0 * s, wobble: 0.9 * s, seed: seed + 27, doublePass: false, breakProb: 0.1, color: INK_SOFT,
  });
  drawInkEllipse(ctx, X(-126), Y(346), 18 * s, 25 * s, 0.16, {
    width: 2.6 * s, wobble: 1.0 * s, seed: seed + 33, breakProb: 0.06,
  });

  // Right figure (seated cross-legged with sun hat, gesturing calmly)
  const rightBody = [
    [X(56), Y(18)],
    [X(68), Y(112)],
    [X(108), Y(188)],
    [X(118), Y(296)],
    [X(166), Y(292)],
    [X(182), Y(140)],
    [X(198), Y(18)],
  ];
  drawInkPolygon(ctx, rightBody, { smooth: true, subdivisions: 3, width: 2.8 * s, wobble: 1.3 * s, seed: seed + 42, breakProb: 0.07 });
  inkStrokePoints(ctx, [[X(124), Y(252)], [X(74), Y(186)], [X(42), Y(172)]], {
    width: 2.2 * s, wobble: 1.0 * s, seed: seed + 47, doublePass: false, breakProb: 0.06,
  });
  drawInkEllipse(ctx, X(142), Y(364), 38 * s, 13 * s, 0.12, {
    width: 2.3 * s, wobble: 1.1 * s, seed: seed + 51, breakProb: 0.08,
  });
  drawInkEllipse(ctx, X(140), Y(344), 18 * s, 24 * s, -0.14, {
    width: 2.6 * s, wobble: 1.0 * s, seed: seed + 55, breakProb: 0.06,
  });
}

/**
 * Relaxed reclining / seated pair on lawn mat.
 */
function drawParkPicnicRelax(ctx, { cx, baseY, height, seed = 710 }) {
  const s = height / 440;
  const X = (u) => cx + u * s;
  const Y = (v) => baseY - v * s;

  drawGroundMatLine(ctx, X(-225), X(225), baseY, 15 * s, seed + 1);

  // Semi-reclined figure leaning back on arm
  const reclinePts = [
    [X(-186), Y(18)],
    [X(-196), Y(112)],
    [X(-138), Y(214)],
    [X(-92), Y(216)],
    [X(-64), Y(120)],
    [X(26), Y(116)],
    [X(42), Y(18)],
  ];
  drawInkPolygon(ctx, reclinePts, { smooth: true, subdivisions: 3, width: 2.8 * s, wobble: 1.3 * s, seed: seed + 14, breakProb: 0.07 });
  // Supporting back arm
  inkStrokePoints(ctx, [[X(-146), Y(188)], [X(-192), Y(18)]], {
    width: 2.5 * s, wobble: 1.0 * s, seed: seed + 19, breakProb: 0.04,
  });
  drawInkEllipse(ctx, X(-116), Y(262), 18 * s, 24 * s, -0.22, {
    width: 2.6 * s, wobble: 1.0 * s, seed: seed + 25, breakProb: 0.06,
  });

  // Companion sitting upright hugging knees
  const sitPts = [
    [X(66), Y(18)],
    [X(56), Y(152)],
    [X(98), Y(186)],
    [X(118), Y(294)],
    [X(166), Y(288)],
    [X(176), Y(120)],
    [X(168), Y(18)],
  ];
  drawInkPolygon(ctx, sitPts, { smooth: true, subdivisions: 3, width: 2.8 * s, wobble: 1.3 * s, seed: seed + 34, breakProb: 0.07 });
  drawInkEllipse(ctx, X(138), Y(336), 18 * s, 25 * s, -0.1, {
    width: 2.6 * s, wobble: 1.0 * s, seed: seed + 41, breakProb: 0.06,
  });
}

/**
 * Person practicing yoga / graceful side-stretch on a thin mat.
 */
function drawParkYoga(ctx, { cx, baseY, height, seed = 760 }) {
  const s = height / 480;
  const X = (u) => cx + u * s;
  const Y = (v) => baseY - v * s;

  // Slim yoga mat strictly on ground
  drawGroundMatLine(ctx, X(-176), X(176), baseY, 12 * s, seed + 1);

  // Seated lotus/cross-legged base
  const legsPts = [
    [X(-106), Y(14)],
    [X(-88), Y(82)],
    [X(0), Y(94)],
    [X(90), Y(82)],
    [X(108), Y(14)],
  ];
  drawInkPolygon(ctx, legsPts, { smooth: true, subdivisions: 3, width: 2.7 * s, wobble: 1.2 * s, seed: seed + 11, breakProb: 0.06 });

  // Slender torso arching gracefully in a side stretch
  const torsoPts = [
    [X(-36), Y(86)],
    [X(-42), Y(198)],
    [X(-14), Y(312)],
    [X(34), Y(302)],
    [X(34), Y(188)],
    [X(38), Y(86)],
  ];
  drawInkPolygon(ctx, torsoPts, { smooth: true, subdivisions: 3, width: 2.8 * s, wobble: 1.2 * s, seed: seed + 21, breakProb: 0.06 });

  // One arm resting on mat, opposite arm sweeping gracefully overhead in stretch arc
  const lowArm = [[X(26), Y(274)], [X(86), Y(148)], [X(128), Y(16)]];
  const highArm = smoothPolyline([[X(-24), Y(292)], [X(-62), Y(372)], [X(22), Y(436)], [X(84), Y(422)]], 4, false);
  inkStrokePoints(ctx, lowArm, { width: 2.9 * s, wobble: 1.1 * s, seed: seed + 31, breakProb: 0.04 });
  inkStrokePoints(ctx, highArm, { width: 2.9 * s, wobble: 1.1 * s, seed: seed + 37, breakProb: 0.04 });

  // Head + high bun tilted softly with the stretch
  drawInkEllipse(ctx, X(2), Y(378), 11 * s, 10 * s, 0.2, {
    width: 2.1 * s, wobble: 0.8 * s, seed: seed + 43, breakProb: 0.06,
  });
  drawInkEllipse(ctx, X(18), Y(352), 18 * s, 25 * s, 0.24, {
    width: 2.7 * s, wobble: 1.0 * s, seed: seed + 47, breakProb: 0.06,
  });
}

/**
 * Two lively children playing with a ball on the park lawn.
 */
function drawParkKidsBall(ctx, { cx, baseY, height, seed = 810 }) {
  const s = height / 460;
  const X = (u) => cx + u * s;
  const Y = (v) => baseY - v * s;

  // Child 1 running/kicking from left
  const hand1 = [X(-48), Y(246)];
  drawArchitecturalPerson(ctx, {
    cx: X(-118),
    baseY,
    height: 365 * s,
    style: 'casual',
    stride: 1.35,
    lean: 0.55,
    seed: seed + 7,
    armOut: hand1,
  });

  // Small sketched ball bouncing lightly in the air between the two kids
  drawInkEllipse(ctx, X(-6), Y(112), 20 * s, 20 * s, 0, {
    width: 2.5 * s, wobble: 1.0 * s, seed: seed + 25, breakProb: 0.05, segments: 16,
  });
  // Delicate motion arc ticks under ball
  inkStrokePoints(ctx, smoothPolyline([[X(-44), Y(44)], [X(-24), Y(76)], [X(-14), Y(88)]], 3, false), {
    width: 1.5 * s, wobble: 0.7 * s, seed: seed + 29, doublePass: false, breakProb: 0.25, color: INK_SOFT,
  });

  // Child 2 reaching forward joyfully from right
  const hand2 = [X(58), Y(236)];
  drawArchitecturalPerson(ctx, {
    cx: X(124),
    baseY,
    height: 345 * s,
    style: 'dress',
    stride: 1.25,
    lean: -0.45,
    hairBun: true,
    seed: seed + 41,
    armOut: hand2,
  });
}

/**
 * Person interacting/playing joyfully with a dog on the park lawn.
 */
function drawParkPlayDog(ctx, { cx, baseY, height, seed = 860 }) {
  const s = height / 620;
  const X = (u) => cx + u * s;
  const Y = (v) => baseY - v * s;

  // Person leaning forward playfully tossing a small ball toward dog
  const handPt = [X(-24), Y(322)];
  drawArchitecturalPerson(ctx, {
    cx: X(-116),
    baseY,
    height: 580 * s,
    style: 'blazer',
    stride: 1.1,
    lean: 0.55,
    seed: seed + 9,
    armOut: handPt,
  });

  // Small tossed ball in mid-air
  drawInkEllipse(ctx, X(24), Y(282), 11 * s, 11 * s, 0, {
    width: 2.1 * s, wobble: 0.7 * s, seed: seed + 27, breakProb: 0.04, segments: 12,
  });

  // Excited ink-sketched dog bounding toward the person/ball (drawn facing left via ctx scale)
  ctx.save();
  ctx.translate(X(122), 0);
  ctx.scale(-1, 1);
  drawArchitecturalDog(ctx, {
    cx: 0,
    baseY,
    height: 192 * s,
    breed: 'medium',
    seed: seed + 37,
  });
  ctx.restore();
}

function createCanvasTextureFromDraw(width, height, drawFn, maxAnisotropy = 4) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  drawFn(ctx, width, height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates a reusable library of architectural ink-sketch scale figure textures & helpers
 * with cylindrical Y-billboarding, dual-angle cyclist view switching, subtle walk bobbing,
 * real cutout shadows, and smooth 6% endpoint fade.
 */
export function createScaleFiguresSystem({
  maxAnisotropy = 4,
  registerSharedTexture = null,
} = {}) {
  const ownedTextures = [];

  const registerTex = (tex) => {
    ownedTextures.push(tex);
    if (registerSharedTexture) registerSharedTexture(tex);
    return tex;
  };

  function createAnchoredPlaneGeometry(aspect) {
    const geo = new THREE.PlaneGeometry(aspect, 1.0);
    // Pivot strictly at y = 0 (feet / paws / tires touch surface cleanly at any scale!)
    geo.translate(0, 0.5, 0);
    return geo;
  }

  // 1. Individual Pedestrians (7 distinct hand-drawn architectural croquis, 512x768)
  const pedSpecs = [
    { id: 'ped_coat_walk', style: 'coat', stride: 1.0, lean: 0.2, seed: 11 },
    { id: 'ped_dress_hat', style: 'dress', stride: 0.75, lean: -0.1, hat: true, seed: 23 },
    { id: 'ped_trench_stride', style: 'trench', stride: 1.15, lean: 0.35, bag: true, seed: 37 },
    { id: 'ped_skirt_bun', style: 'dress', stride: 0.85, lean: 0.05, hairBun: true, seed: 51 },
    { id: 'ped_casual_tall', style: 'casual', stride: 0.65, lean: -0.15, seed: 67 },
    { id: 'ped_poncho_drape', style: 'poncho', stride: 0.9, lean: 0.15, hairFlow: true, seed: 83 },
    { id: 'ped_blazer_profile', style: 'blazer', stride: 1.05, lean: 0.3, bag: true, seed: 97 },
  ];

  const pedestrians = pedSpecs.map((spec) => {
    const w = 512;
    const h = 768;
    const tex = registerTex(
      createCanvasTextureFromDraw(w, h, (ctx, cw, ch) => {
        drawArchitecturalPerson(ctx, {
          cx: cw * 0.5,
          baseY: ch - 4,
          height: ch - 28,
          ...spec,
        });
      }, maxAnisotropy)
    );
    return {
      id: spec.id,
      kind: 'pedestrian',
      texture: tex,
      aspect: w / h,
      heightRatio: 1.0,
      directional: false,
    };
  });

  // 2. Small Architectural Groups (3 variations, 640x768)
  const groups = [
    {
      id: 'group_couple_walk',
      draw: (ctx, cw, ch) => {
        drawArchitecturalPerson(ctx, {
          cx: cw * 0.38, baseY: ch - 4, height: ch - 24,
          style: 'coat', stride: 0.85, lean: 0.1, seed: 111,
        });
        drawArchitecturalPerson(ctx, {
          cx: cw * 0.64, baseY: ch - 4, height: (ch - 24) * 0.93,
          style: 'dress', stride: 0.8, lean: -0.1, hat: true, seed: 127,
        });
      },
    },
    {
      id: 'group_parent_child',
      draw: (ctx, cw, ch) => {
        const handTarget = [cw * 0.57, ch - 4 - (ch - 24) * 0.44];
        drawArchitecturalPerson(ctx, {
          cx: cw * 0.38, baseY: ch - 4, height: ch - 24,
          style: 'trench', stride: 0.8, lean: 0.08, hairBun: true, seed: 141, armOut: handTarget,
        });
        drawArchitecturalPerson(ctx, {
          cx: cw * 0.69, baseY: ch - 4, height: (ch - 24) * 0.54,
          style: 'casual', stride: 0.9, lean: -0.15, seed: 157, armOut: handTarget,
        });
      },
    },
    {
      id: 'group_friends_chat',
      draw: (ctx, cw, ch) => {
        drawArchitecturalPerson(ctx, {
          cx: cw * 0.36, baseY: ch - 4, height: (ch - 24) * 0.97,
          style: 'poncho', stride: 0.75, lean: 0.18, hairFlow: true, seed: 173,
        });
        drawArchitecturalPerson(ctx, {
          cx: cw * 0.64, baseY: ch - 4, height: ch - 24,
          style: 'blazer', stride: 0.9, lean: -0.12, seed: 189,
        });
      },
    },
  ].map((g) => {
    const w = 640;
    const h = 768;
    const tex = registerTex(createCanvasTextureFromDraw(w, h, g.draw, maxAnisotropy));
    return {
      id: g.id,
      kind: 'group',
      texture: tex,
      aspect: w / h,
      heightRatio: 1.0,
      directional: false,
    };
  });

  // 3. Person Walking Dog with Ink Leash (2 variations, 640x768, directional left/right flip)
  const dogWalkers = [
    {
      id: 'dog_walker_1',
      personOpts: { style: 'coat', stride: 0.95, lean: 0.22, seed: 211 },
      dogBreed: 'medium',
      dogHeightRatio: 0.30,
      dogSeed: 223,
    },
    {
      id: 'dog_walker_2',
      personOpts: { style: 'dress', stride: 0.85, lean: 0.15, hat: true, seed: 237 },
      dogBreed: 'small',
      dogHeightRatio: 0.25,
      dogSeed: 249,
    },
  ].map((dw) => {
    const w = 640;
    const h = 768;
    const tex = registerTex(
      createCanvasTextureFromDraw(w, h, (ctx, cw, ch) => {
        const figH = ch - 28;
        const handPt = [cw * 0.44, ch - 4 - figH * 0.50];
        drawArchitecturalPerson(ctx, {
          cx: cw * 0.30,
          baseY: ch - 4,
          height: figH,
          ...dw.personOpts,
          armOut: handPt,
        });
        const collarPt = drawArchitecturalDog(ctx, {
          cx: cw * 0.72,
          baseY: ch - 4,
          height: figH * dw.dogHeightRatio,
          breed: dw.dogBreed,
          seed: dw.dogSeed,
        });
        // Delicate curved India-ink leash line linking hand to dog collar
        const midPt = [
          handPt[0] * 0.45 + collarPt[0] * 0.55,
          Math.max(handPt[1], collarPt[1]) - 18,
        ];
        inkStrokePoints(ctx, smoothPolyline([handPt, midPt, collarPt], 5, false), {
          width: 2.1,
          wobble: 0.9,
          seed: dw.dogSeed + 9,
          breakProb: 0.04,
          doublePass: false,
        });
      }, maxAnisotropy)
    );
    return {
      id: dw.id,
      kind: 'dog_walker',
      texture: tex,
      aspect: w / h,
      heightRatio: 1.0,
      directional: true,
    };
  });

  // 4. Ink-Sketched Architectural Cats (2 variations, 512x512, directional left/right flip)
  const cats = [0, 1].map((variant) => {
    const w = 512;
    const h = 512;
    const tex = registerTex(
      createCanvasTextureFromDraw(w, h, (ctx, cw, ch) => {
        drawArchitecturalCat(ctx, {
          cx: cw * 0.48,
          baseY: ch - 6,
          height: ch - 28,
          variant,
          seed: 311 + variant * 29,
        });
      }, maxAnisotropy)
    );
    return {
      id: `cat_sketch_${variant + 1}`,
      kind: 'cat',
      texture: tex,
      aspect: w / h,
      heightRatio: 0.28,
      directional: true,
    };
  });

  // 5. Dual-Angle Architectural Cyclists (2 styles × side + front/rear views, 640x640)
  const cyclists = [0, 1].map((style) => {
    const wSide = 640;
    const hSide = 640;
    const sideTex = registerTex(
      createCanvasTextureFromDraw(wSide, hSide, (ctx, cw, ch) => {
        drawCyclistSide(ctx, {
          cx: cw * 0.5,
          baseY: ch - 6,
          height: ch - 28,
          style,
          seed: 401 + style * 47,
        });
      }, maxAnisotropy)
    );

    const wFront = 384;
    const hFront = 640;
    const frontTex = registerTex(
      createCanvasTextureFromDraw(wFront, hFront, (ctx, cw, ch) => {
        drawCyclistFront(ctx, {
          cx: cw * 0.5,
          baseY: ch - 6,
          height: ch - 28,
          style,
          seed: 501 + style * 47,
        });
      }, maxAnisotropy)
    );

    return {
      id: `cyclist_sketch_${style + 1}`,
      kind: 'cyclist',
      sideTexture: sideTex,
      frontTexture: frontTex,
      sideAspect: wSide / hSide,
      frontAspect: wFront / hFront,
      heightRatio: 0.96,
      directional: true,
    };
  });

  // 6. Park Leisure Archetypes (MAT_GRAMA_PARQUE only — seated/picnic, yoga, kids playing & dog play)
  const parkLeisureSpecs = [
    {
      id: 'park_reading',
      w: 512,
      h: 512,
      heightRatio: 0.64,
      isSeated: true,
      prefersShade: true,
      motionKind: 'calm',
      clearRadiusMult: 0.72,
      draw: (ctx, cw, ch) => drawParkReading(ctx, { cx: cw * 0.5, baseY: ch - 4, height: ch - 28, seed: 611 }),
    },
    {
      id: 'park_picnic_couple',
      w: 640,
      h: 512,
      heightRatio: 0.66,
      isSeated: true,
      prefersShade: true,
      motionKind: 'calm',
      clearRadiusMult: 0.96,
      draw: (ctx, cw, ch) => drawParkPicnicCouple(ctx, { cx: cw * 0.5, baseY: ch - 4, height: ch - 28, seed: 661 }),
    },
    {
      id: 'park_picnic_relax',
      w: 640,
      h: 512,
      heightRatio: 0.64,
      isSeated: true,
      prefersShade: true,
      motionKind: 'calm',
      clearRadiusMult: 0.94,
      draw: (ctx, cw, ch) => drawParkPicnicRelax(ctx, { cx: cw * 0.5, baseY: ch - 4, height: ch - 28, seed: 711 }),
    },
    {
      id: 'park_yoga',
      w: 512,
      h: 512,
      heightRatio: 0.72,
      isSeated: true,
      prefersShade: false,
      motionKind: 'stretch',
      clearRadiusMult: 0.78,
      draw: (ctx, cw, ch) => drawParkYoga(ctx, { cx: cw * 0.5, baseY: ch - 4, height: ch - 28, seed: 761 }),
    },
    {
      id: 'park_kids_ball',
      w: 640,
      h: 512,
      heightRatio: 0.74,
      isSeated: false,
      prefersShade: false,
      motionKind: 'play',
      clearRadiusMult: 0.0,
      draw: (ctx, cw, ch) => drawParkKidsBall(ctx, { cx: cw * 0.5, baseY: ch - 4, height: ch - 28, seed: 811 }),
    },
    {
      id: 'park_play_dog',
      w: 640,
      h: 640,
      heightRatio: 0.96,
      isSeated: false,
      prefersShade: false,
      motionKind: 'dogplay',
      clearRadiusMult: 0.0,
      draw: (ctx, cw, ch) => drawParkPlayDog(ctx, { cx: cw * 0.5, baseY: ch - 4, height: ch - 28, seed: 861 }),
    },
  ];

  const parkLeisure = parkLeisureSpecs.map((spec) => {
    const tex = registerTex(createCanvasTextureFromDraw(spec.w, spec.h, spec.draw, maxAnisotropy));
    return {
      id: spec.id,
      kind: 'park_leisure',
      texture: tex,
      aspect: spec.w / spec.h,
      heightRatio: spec.heightRatio,
      directional: false,
      isSeated: spec.isSeated,
      prefersShade: spec.prefersShade,
      motionKind: spec.motionKind,
      clearRadiusMult: spec.clearRadiusMult,
    };
  });

  function createCutoutMaterial(texture) {
    return new THREE.MeshStandardMaterial({
      map: texture,
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.0,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      envMapIntensity: 0.22,
    });
  }

  /**
   * Builds a single billboarded scale-figure instance (feet/wheels strictly at y = 0).
   */
  function createFigureInstance(archetype, { name = 'ScaleFigure', isPedestrian = true } = {}) {
    const rootGroup = new THREE.Group();
    rootGroup.name = name;

    const motionPivot = new THREE.Group();
    rootGroup.add(motionPivot);

    const fadeMaterials = [];
    const meshes = [];
    let sideMesh = null;
    let frontMesh = null;
    let primaryMesh = null;

    const configureMesh = (mesh) => {
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.userData.isPedestrian = isPedestrian;
      mesh.userData.isScaleBillboard = true;
      mesh.userData.originalMaterial = mesh.material;
      meshes.push(mesh);
      return mesh;
    };

    if (archetype.kind === 'cyclist') {
      const sideMat = createCutoutMaterial(archetype.sideTexture);
      const frontMat = createCutoutMaterial(archetype.frontTexture);
      fadeMaterials.push(sideMat, frontMat);

      sideMesh = configureMesh(new THREE.Mesh(createAnchoredPlaneGeometry(archetype.sideAspect), sideMat));
      sideMesh.name = `${name}_Side`;
      frontMesh = configureMesh(new THREE.Mesh(createAnchoredPlaneGeometry(archetype.frontAspect), frontMat));
      frontMesh.name = `${name}_Front`;
      frontMesh.visible = false;

      motionPivot.add(sideMesh);
      motionPivot.add(frontMesh);
      primaryMesh = sideMesh;
    } else {
      const mat = createCutoutMaterial(archetype.texture);
      fadeMaterials.push(mat);

      primaryMesh = configureMesh(new THREE.Mesh(createAnchoredPlaneGeometry(archetype.aspect), mat));
      primaryMesh.name = `${name}_Plane`;
      motionPivot.add(primaryMesh);
    }

    return {
      group: rootGroup,
      motionPivot,
      primaryMesh,
      sideMesh,
      frontMesh,
      archetype,
      fadeMaterials,
      meshes,
    };
  }

  /**
   * Applies cylindrical Y-billboarding toward camera, directional left/right mirroring,
   * automatic side vs front/rear switching for cyclists, subtle gait motion, and
   * artifact-free 6% endpoint fade (preserving alphaTest = 0.45 during normal travel).
   */
  function updateFigurePresentation(fig, {
    worldPos,
    travelDir,
    cameraPos,
    worldHeight,
    walkPhase,
    edgeFade = 1.0,
    isMoving = true,
  }) {
    const dx = cameraPos.x - worldPos.x;
    const dz = cameraPos.z - worldPos.z;
    const horizDistSq = dx * dx + dz * dz;
    const yaw = horizDistSq > 1e-8 ? Math.atan2(dx, dz) : 0;

    fig.group.position.copy(worldPos);
    fig.group.rotation.set(0, yaw, 0);
    fig.group.scale.setScalar(worldHeight * fig.archetype.heightRatio);

    // Subtle organic walk/ride motion so figures feel alive without sliding like statues
    if (isMoving) {
      const isCyclist = fig.archetype.kind === 'cyclist';
      const isCat = fig.archetype.kind === 'cat';
      const bobAmp = isCyclist ? 0.008 : isCat ? 0.014 : 0.016;
      const swayAmp = isCyclist ? 0.020 : isCat ? 0.028 : 0.026;
      const s = Math.sin(walkPhase);
      fig.motionPivot.position.y = Math.abs(s) * bobAmp;
      fig.motionPivot.rotation.z = s * swayAmp;
    } else {
      fig.motionPivot.position.y = 0;
      fig.motionPivot.rotation.z = 0;
    }

    // Horizontal screen-right direction of billboard plane: (cos(yaw), 0, -sin(yaw))
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const screenDirDot = travelDir.x * rightX + travelDir.z * rightZ;
    const flipX = screenDirDot >= 0 ? 1 : -1;

    if (fig.archetype.kind === 'cyclist') {
      const invLen = horizDistSq > 1e-8 ? 1 / Math.sqrt(horizDistSq) : 0;
      const toCamX = dx * invLen;
      const toCamZ = dz * invLen;
      const frontBackAlignment = Math.abs(travelDir.x * toCamX + travelDir.z * toCamZ);
      const showFront = frontBackAlignment > 0.68;

      if (fig.sideMesh && fig.frontMesh) {
        fig.sideMesh.visible = !showFront;
        fig.frontMesh.visible = showFront;
        fig.sideMesh.scale.x = flipX;
        fig.frontMesh.scale.x = 1;
      }
    } else if (fig.archetype.directional && fig.primaryMesh) {
      fig.primaryMesh.scale.x = flipX;
    }

    const isVisible = edgeFade > 0.015;
    fig.group.visible = isVisible;

    const needsFade = edgeFade < 0.992;
    const allowShadow = isVisible && edgeFade > 0.35;
    for (let i = 0; i < fig.meshes.length; i += 1) {
      fig.meshes[i].castShadow = allowShadow;
    }
    for (let i = 0; i < fig.fadeMaterials.length; i += 1) {
      const m = fig.fadeMaterials[i];
      const targetAlphaTest = needsFade ? 0.02 : 0.45;
      if (m.transparent !== needsFade || m.alphaTest !== targetAlphaTest) {
        m.transparent = needsFade;
        m.depthWrite = !needsFade;
        m.alphaTest = targetAlphaTest;
        m.needsUpdate = true;
      }
      m.opacity = edgeFade;
    }
  }

  /**
   * Builds an optional park leisure population strictly on MAT_GRAMA_PARQUE meshes:
   * - Samples flat/gentle spots (normal.y > 0.88), clear of water, roads, paths, sidewalks & trunks.
   * - Prefers tree-canopy shade zones for seated/picnic figures and open sunny lawn for active play.
   * - Cylindrical Y-billboarding, pose-specific micro-animations, real cutout shadows & real-time
   *   grass-flattening zones beneath active seated/picnic spots.
   */
  function createParkLeisureSystem({
    parkGrassMeshes = [],
    hydrology = null,
    waterBankData = null,
    pathData = null,
    treeSoilData = null,
    hardscapeBoxes = [],
    modelRoot,
    baseUnitHeight = 0.22,
    getCamera,
    onClearZonesChanged = null,
  }) {
    if (!parkGrassMeshes || parkGrassMeshes.length === 0 || !modelRoot) return null;

    const MAX_PARK_SPOTS = 30;
    const parkGroup = new THREE.Group();
    parkGroup.name = 'ProceduralParkLeisureFigures';
    modelRoot.add(parkGroup);

    // Prepare MeshSurfaceSamplers exclusively for MAT_GRAMA_PARQUE
    const meshEntries = [];
    let totalArea = 0;
    for (const mesh of parkGrassMeshes) {
      if (!mesh?.geometry?.attributes?.position) continue;
      let sampler;
      try {
        sampler = new MeshSurfaceSampler(mesh).build();
      } catch {
        continue;
      }
      mesh.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(mesh);
      const sz = b.getSize(new THREE.Vector3());
      const area = Math.max(sz.x * sz.z, 0.12);
      totalArea += area;
      meshEntries.push({ mesh, sampler, area });
    }
    if (meshEntries.length === 0) {
      modelRoot.remove(parkGroup);
      return null;
    }

    const treeBases = treeSoilData?.hasTrees && Array.isArray(treeSoilData.bases) ? treeSoilData.bases : [];

    // Helper: distance from (x, z) to any expanded hardscape Box2D (asphalt/sidewalk clearance)
    const isNearHardscape = (wx, wz, margin) => {
      for (let i = 0; i < hardscapeBoxes.length; i += 1) {
        const hb = hardscapeBoxes[i];
        if (
          wx >= hb.min.x - margin &&
          wx <= hb.max.x + margin &&
          wz >= hb.min.z - margin &&
          wz <= hb.max.z + margin
        ) {
          return true;
        }
      }
      return false;
    };

    const evaluateCandidate = (wx, wy, wz) => {
      // 1. Water clearance
      if (hydrology?.hasWater) {
        const lh = hydrology.sampleWaterLevelAt(wx, wz);
        if (lh.hasLocalWater && wy <= lh.waterY + 0.08) return null;
      }
      if (waterBankData?.hasBanks && typeof waterBankData.sampleBankDistAt === 'function') {
        if (waterBankData.sampleBankDistAt(wx, wz) < 0.42) return null;
      }

      // 2. Dirt path clearance (MAT_CAMINHO)
      if (pathData?.hasPath) {
        const pInfo = pathData.sampleAt(wx, wz);
        if (pInfo.inPath || pInfo.outsideDist < 0.32) return null;
      }

      // 3. Hardscape clearance (MAT_ASFALTO / MAT_CALCADA)
      if (hardscapeBoxes.length > 0 && isNearHardscape(wx, wz, 0.34)) return null;

      // 4. Tree trunk clearance + canopy shade scoring
      let shadeScore = 0;
      for (let i = 0; i < treeBases.length; i += 1) {
        const tb = treeBases[i];
        const d = Math.hypot(wx - tb.x, wz - tb.z);
        const minTrunkClear = Math.max(tb.trunkRadius * 1.75 + 0.10, 0.18);
        if (d < minTrunkClear) return null; // Never clip through trunk wood!
        const outerShadeR = Math.max(tb.radius * 2.45, 0.85);
        if (d <= outerShadeR) {
          // Sweet spot under canopy shade just outside trunk soil core
          const idealR = minTrunkClear + (outerShadeR - minTrunkClear) * 0.45;
          const localScore = 1.0 - Math.min(1, Math.abs(d - idealR) / Math.max(outerShadeR - minTrunkClear, 0.25));
          shadeScore = Math.max(shadeScore, 0.35 + localScore * 0.65);
        }
      }

      return { pos: new THREE.Vector3(wx, wy, wz), shadeScore };
    };

    // Sample candidate pool of valid flat points (normal.y > 0.88) on MAT_GRAMA_PARQUE
    const candidates = [];
    const maxCandidates = 280;
    const tempPos = new THREE.Vector3();
    const tempNorm = new THREE.Vector3();
    const worldPos = new THREE.Vector3();
    const worldNorm = new THREE.Vector3();
    const normalMatrix = new THREE.Matrix3();

    for (const { mesh, sampler, area } of meshEntries) {
      const share = totalArea > 0 ? area / totalArea : 1 / meshEntries.length;
      const quota = Math.max(30, Math.round(maxCandidates * share));
      const maxAttempts = quota * 14;
      normalMatrix.getNormalMatrix(mesh.matrixWorld);
      let found = 0;

      for (let a = 0; a < maxAttempts && found < quota && candidates.length < maxCandidates; a += 1) {
        sampler.sample(tempPos, tempNorm);
        worldPos.copy(tempPos).applyMatrix4(mesh.matrixWorld);
        worldNorm.copy(tempNorm).applyMatrix3(normalMatrix).normalize();

        // Only flat / gentle park turf (normal.y > 0.88)
        if (worldNorm.y <= 0.88) continue;

        const cand = evaluateCandidate(worldPos.x, worldPos.y, worldPos.z);
        if (!cand) continue;
        candidates.push(cand);
        found += 1;
      }
    }

    if (candidates.length === 0) {
      modelRoot.remove(parkGroup);
      return null;
    }

    // Separate tree-shaded candidates (sorted by best shade) & open sunny candidates
    const shadedPool = candidates
      .filter((c) => c.shadeScore > 0.15)
      .sort((a, b) => b.shadeScore - a.shadeScore);
    const openPool = candidates.filter((c) => c.shadeScore <= 0.15);

    // Balanced curated archetype sequence so even small counts (e.g. 6-12) show every park activity!
    const spotArchetypeOrder = [
      'park_picnic_couple',
      'park_reading',
      'park_kids_ball',
      'park_yoga',
      'park_play_dog',
      'park_picnic_relax',
    ];
    const archetypeById = new Map(parkLeisure.map((a) => [a.id, a]));

    const minSeparation = Math.max(baseUnitHeight * 2.25, 0.44);
    const spots = [];

    const pickSpotPosition = (prefersShade) => {
      const primary = prefersShade ? shadedPool : openPool;
      const secondary = prefersShade ? openPool : shadedPool;
      const pools = [primary, secondary];

      for (const relax of [1.0, 0.72]) {
        const minSepSq = (minSeparation * relax) * (minSeparation * relax);
        for (const pool of pools) {
          for (let i = 0; i < pool.length; i += 1) {
            const c = pool[i];
            let ok = true;
            for (let j = 0; j < spots.length; j += 1) {
              const dx = spots[j].basePos.x - c.pos.x;
              const dz = spots[j].basePos.z - c.pos.z;
              if (dx * dx + dz * dz < minSepSq) {
                ok = false;
                break;
              }
            }
            if (ok) {
              pool.splice(i, 1);
              return c;
            }
          }
        }
      }
      return null;
    };

    for (let i = 0; i < MAX_PARK_SPOTS; i += 1) {
      const archId = spotArchetypeOrder[i % spotArchetypeOrder.length];
      const archetype = archetypeById.get(archId) || parkLeisure[i % parkLeisure.length];
      const picked = pickSpotPosition(archetype.prefersShade);
      if (!picked) break;

      const figure = createFigureInstance(archetype, {
        name: `ParkFigure_${archetype.id}_${i + 1}`,
        isPedestrian: true,
      });

      // Slight random horizontal flip for organic variety
      const flipX = (i % 2 === 0 ? 1 : -1);
      if (figure.primaryMesh) figure.primaryMesh.scale.x = flipX;

      parkGroup.add(figure.group);

      const heightJitter = 0.95 + ((i * 29) % 11) * 0.01;
      spots.push({
        figure,
        archetype,
        basePos: picked.pos.clone(),
        inShade: picked.shadeScore > 0.15,
        baseHeight: baseUnitHeight * heightJitter,
        phase: i * 1.47 + Math.random() * 2.0,
        flipX,
        playAxisAngle: (i * 1.93) % (Math.PI * 2),
      });
    }

    if (spots.length === 0) {
      modelRoot.remove(parkGroup);
      return null;
    }

    let lastEnabled = false;
    let lastCount = -1;
    let lastScale = -1;
    const _livePos = new THREE.Vector3();

    function notifyClearZones(enabled, activeCount, scaleFactor) {
      if (!onClearZonesChanged) return;
      if (!enabled) {
        onClearZonesChanged([]);
        return;
      }
      const zones = [];
      for (let i = 0; i < spots.length && i < activeCount; i += 1) {
        const s = spots[i];
        if (!s.archetype.isSeated || s.archetype.clearRadiusMult <= 0) continue;
        const r = s.baseHeight * scaleFactor * s.archetype.clearRadiusMult;
        zones.push({ x: s.basePos.x, z: s.basePos.z, radius: Math.max(r, 0.12) });
      }
      onClearZonesChanged(zones);
    }

    function applyClayMode(clayActive) {
      for (const s of spots) {
        applyClayModeToFigure(s.figure, clayActive);
      }
    }

    function update(dt, enabled, scaleMult = 1.0, activeCount = 12) {
      const isEnabled = Boolean(enabled);
      const count = THREE.MathUtils.clamp(Math.round(activeCount ?? 12), 4, spots.length);
      const scaleFactor = THREE.MathUtils.clamp(Number(scaleMult) || 1.0, 0.25, 3.0);

      parkGroup.visible = isEnabled;

      if (isEnabled !== lastEnabled || count !== lastCount || Math.abs(scaleFactor - lastScale) > 0.01) {
        lastEnabled = isEnabled;
        lastCount = count;
        lastScale = scaleFactor;
        notifyClearZones(isEnabled, count, scaleFactor);
      }

      if (!isEnabled) return;

      const cam = getCamera ? getCamera() : null;
      const camPos = cam ? cam.position : { x: 0, y: 5, z: 10 };

      for (let i = 0; i < spots.length; i += 1) {
        const s = spots[i];
        if (i >= count) {
          s.figure.group.visible = false;
          continue;
        }
        s.figure.group.visible = true;

        const worldHeight = s.baseHeight * scaleFactor;
        const kind = s.archetype.motionKind;
        const speed = kind === 'play' ? 3.8 : kind === 'dogplay' ? 4.4 : kind === 'stretch' ? 1.05 : 1.35;
        s.phase += dt * speed;

        _livePos.copy(s.basePos);
        // Slightly raise seated blanket baseline (+0.010) so ground mat sits crisply atop flattened grass
        if (s.archetype.isSeated) {
          _livePos.y += 0.010;
        }

        // Subtle organic play micro-drift for kids playing with ball
        if (kind === 'play') {
          const drift = Math.sin(s.phase * 0.45) * 0.026 * scaleFactor;
          _livePos.x += Math.cos(s.playAxisAngle) * drift;
          _livePos.z += Math.sin(s.playAxisAngle) * drift;
        }

        const dx = camPos.x - _livePos.x;
        const dz = camPos.z - _livePos.z;
        const yaw = dx * dx + dz * dz > 1e-8 ? Math.atan2(dx, dz) : 0;

        s.figure.group.position.copy(_livePos);
        s.figure.group.rotation.set(0, yaw, 0);
        s.figure.group.scale.setScalar(worldHeight * s.archetype.heightRatio);

        // Pose-appropriate organic micro-animation (feet/blanket remain anchored at y = 0)
        const wave = Math.sin(s.phase);
        if (kind === 'calm') {
          // Gentle breathing & relaxed seated presence
          s.figure.motionPivot.position.y = 0;
          s.figure.motionPivot.scale.set(1, 1 + wave * 0.012, 1);
          s.figure.motionPivot.rotation.z = Math.sin(s.phase * 0.6) * 0.012;
        } else if (kind === 'stretch') {
          // Slow rhythmic yoga/stretching side-lean
          s.figure.motionPivot.position.y = 0;
          s.figure.motionPivot.scale.set(1, 1 + wave * 0.016, 1);
          s.figure.motionPivot.rotation.z = wave * 0.032;
        } else if (kind === 'play') {
          // Lively rhythmic hop for children playing with ball
          s.figure.motionPivot.position.y = Math.abs(wave) * 0.024;
          s.figure.motionPivot.scale.set(1, 1, 1);
          s.figure.motionPivot.rotation.z = wave * 0.042;
        } else {
          // Energetic dog-play bounce & excited wiggle
          s.figure.motionPivot.position.y = Math.abs(wave) * 0.016;
          s.figure.motionPivot.scale.set(1, 1 + Math.abs(wave) * 0.012, 1);
          s.figure.motionPivot.rotation.z = Math.sin(s.phase * 1.45) * 0.034;
        }
      }
    }

    return {
      group: parkGroup,
      spotCount: spots.length,
      shadedSpotCount: spots.filter((s) => s.inShade).length,
      applyClayMode,
      update,
    };
  }

  function applyClayModeToFigure(fig, clayActive) {
    const tintHex = clayActive ? 0xd8d5ce : 0xffffff;
    for (let i = 0; i < fig.fadeMaterials.length; i += 1) {
      fig.fadeMaterials[i].color.setHex(tintHex);
    }
  }

  function dispose() {
    for (const tex of ownedTextures) {
      tex.dispose();
    }
    ownedTextures.length = 0;
  }

  return {
    pedestrians,
    groups,
    dogWalkers,
    cats,
    cyclists,
    parkLeisure,
    createFigureInstance,
    createParkLeisureSystem,
    updateFigurePresentation,
    applyClayModeToFigure,
    dispose,
  };
}
