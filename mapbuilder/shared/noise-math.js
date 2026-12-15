/* ============================================================================
 * MapBuilder Suite — Procedural Noise, Voronoi & Curve Geometry (noise-math.js)
 * Global Namespace: window.MapShared.NoiseMath
 * Offline file:// safe (no ES Module import/export)
 * ============================================================================ */
(function (global) {
  'use strict';

  var MapShared = (global.MapShared = global.MapShared || {});

  /* --------------------------------------------------------------------------
   * 1. Deterministic Seed Hashing & PRNG (Mulberry32)
   * -------------------------------------------------------------------------- */
  function hashSeed(seed) {
    if (typeof seed === 'number' && isFinite(seed)) {
      var n = Math.floor(seed) >>> 0;
      n = ((n >> 16) ^ n) * 0x45d9f3b;
      n = ((n >> 16) ^ n) * 0x45d9f3b;
      return ((n >> 16) ^ n) >>> 0;
    }
    var str = String(seed == null ? 1337 : seed);
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function createRNG(seed) {
    var state = hashSeed(seed) || 1;
    return function nextRandom() {
      state = (state + 0x6d2b79f5) >>> 0;
      var t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash2D(ix, iy, seed) {
    var h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  /* --------------------------------------------------------------------------
   * 2. Basic Scalar Utilities
   * -------------------------------------------------------------------------- */
  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(edge0, edge1, x) {
    if (edge0 === edge1) return x < edge0 ? 0 : 1;
    var t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function fade(t) {
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  /* --------------------------------------------------------------------------
   * 3. Cached 2D Simplex & Perlin Noise Engine
   * -------------------------------------------------------------------------- */
  var F2 = 0.5 * (Math.sqrt(3.0) - 1.0);
  var G2 = (3.0 - Math.sqrt(3.0)) / 6.0;

  var GRAD2 = [
    [1, 1], [-1, 1], [1, -1], [-1, -1],
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [1, 1], [-1, 1], [0, -1], [0, 1]
  ];

  var _noiseCache = new Map();
  var MAX_NOISE_CACHE = 24;

  function buildNoiseTables(seed) {
    var s = hashSeed(seed);
    if (_noiseCache.has(s)) {
      return _noiseCache.get(s);
    }
    if (_noiseCache.size >= MAX_NOISE_CACHE) {
      var firstKey = _noiseCache.keys().next().value;
      _noiseCache.delete(firstKey);
    }

    var rng = createRNG(s);
    var p = new Uint8Array(256);
    for (var i = 0; i < 256; i++) p[i] = i;
    for (var j = 255; j > 0; j--) {
      var r = Math.floor(rng() * (j + 1));
      var tmp = p[j];
      p[j] = p[r];
      p[r] = tmp;
    }

    var perm = new Uint8Array(512);
    var permMod12 = new Uint8Array(512);
    for (var k = 0; k < 512; k++) {
      perm[k] = p[k & 255];
      permMod12[k] = perm[k] % 12;
    }

    var tables = { seed: s, perm: perm, permMod12: permMod12 };
    _noiseCache.set(s, tables);
    return tables;
  }

  /**
   * 2D Simplex Noise in range [-1, 1]
   */
  function simplex2D(x, y, seed) {
    var tables = buildNoiseTables(seed === undefined ? 1024 : seed);
    var perm = tables.perm;
    var permMod12 = tables.permMod12;

    var n0 = 0, n1 = 0, n2 = 0;

    var s = (x + y) * F2;
    var i = Math.floor(x + s);
    var j = Math.floor(y + s);
    var t = (i + j) * G2;
    var X0 = i - t;
    var Y0 = j - t;
    var x0 = x - X0;
    var y0 = y - Y0;

    var i1, j1;
    if (x0 > y0) {
      i1 = 1; j1 = 0;
    } else {
      i1 = 0; j1 = 1;
    }

    var x1 = x0 - i1 + G2;
    var y1 = y0 - j1 + G2;
    var x2 = x0 - 1.0 + 2.0 * G2;
    var y2 = y0 - 1.0 + 2.0 * G2;

    var ii = i & 255;
    var jj = j & 255;

    var t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 >= 0) {
      var gi0 = permMod12[ii + perm[jj]];
      t0 *= t0;
      n0 = t0 * t0 * (GRAD2[gi0][0] * x0 + GRAD2[gi0][1] * y0);
    }

    var t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 >= 0) {
      var gi1 = permMod12[ii + i1 + perm[jj + j1]];
      t1 *= t1;
      n1 = t1 * t1 * (GRAD2[gi1][0] * x1 + GRAD2[gi1][1] * y1);
    }

    var t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 >= 0) {
      var gi2 = permMod12[ii + 1 + perm[jj + 1]];
      t2 *= t2;
      n2 = t2 * t2 * (GRAD2[gi2][0] * x2 + GRAD2[gi2][1] * y2);
    }

    return 70.0 * (n0 + n1 + n2);
  }

  /**
   * 2D Classic Perlin Gradient Noise in range [-1, 1]
   */
  function perlin2D(x, y, seed) {
    var tables = buildNoiseTables(seed === undefined ? 1024 : seed);
    var perm = tables.perm;
    var permMod12 = tables.permMod12;

    var X = Math.floor(x) & 255;
    var Y = Math.floor(y) & 255;
    var xf = x - Math.floor(x);
    var yf = y - Math.floor(y);

    var u = fade(xf);
    var v = fade(yf);

    var aa = permMod12[X + perm[Y]];
    var ab = permMod12[X + perm[Y + 1]];
    var ba = permMod12[X + 1 + perm[Y]];
    var bb = permMod12[X + 1 + perm[Y + 1]];

    var x1 = lerp(
      GRAD2[aa][0] * xf + GRAD2[aa][1] * yf,
      GRAD2[ba][0] * (xf - 1) + GRAD2[ba][1] * yf,
      u
    );
    var x2 = lerp(
      GRAD2[ab][0] * xf + GRAD2[ab][1] * (yf - 1),
      GRAD2[bb][0] * (xf - 1) + GRAD2[bb][1] * (yf - 1),
      u
    );

    return clamp(lerp(x1, x2, v) * 1.4142, -1, 1);
  }

  /* --------------------------------------------------------------------------
   * 4. Fractal Brownian Motion (fBm), Ridged Multifractal & Domain Warping
   * -------------------------------------------------------------------------- */
  function fbm2D(x, y, opts) {
    opts = opts || {};
    var seed = opts.seed !== undefined ? opts.seed : 1024;
    var octaves = clamp(opts.octaves || 5, 1, 12);
    var frequency = opts.frequency !== undefined ? opts.frequency : 1.0;
    var lacunarity = opts.lacunarity !== undefined ? opts.lacunarity : 2.05;
    var persistence = opts.persistence !== undefined ? opts.persistence : 0.5;
    var usePerlin = opts.type === 'perlin';

    var total = 0;
    var amplitude = 1.0;
    var maxAmplitude = 0;
    var freq = frequency;

    for (var o = 0; o < octaves; o++) {
      var octaveSeed = (hashSeed(seed) + o * 1013) >>> 0;
      var n = usePerlin
        ? perlin2D(x * freq + o * 17.3, y * freq - o * 11.7, octaveSeed)
        : simplex2D(x * freq + o * 17.3, y * freq - o * 11.7, octaveSeed);
      total += n * amplitude;
      maxAmplitude += amplitude;
      amplitude *= persistence;
      freq *= lacunarity;
    }

    return maxAmplitude > 0 ? total / maxAmplitude : 0; // [-1, 1]
  }

  /**
   * Ridged Multifractal Noise in range [0, 1] — sharp mountain ridges & tectonic chains
   */
  function ridged2D(x, y, opts) {
    opts = opts || {};
    var seed = opts.seed !== undefined ? opts.seed : 2048;
    var octaves = clamp(opts.octaves || 4, 1, 10);
    var frequency = opts.frequency !== undefined ? opts.frequency : 1.0;
    var lacunarity = opts.lacunarity !== undefined ? opts.lacunarity : 2.1;
    var gain = opts.gain !== undefined ? opts.gain : 0.52;

    var sum = 0;
    var amp = 0.5;
    var maxAmp = 0;
    var freq = frequency;
    var prev = 1.0;

    for (var o = 0; o < octaves; o++) {
      var n = simplex2D(x * freq + o * 31.1, y * freq + o * 19.7, seed + o * 733);
      n = 1.0 - Math.abs(n);
      n = n * n;
      sum += n * amp * prev;
      maxAmp += amp;
      prev = clamp(n * 1.35, 0.15, 1.0);
      freq *= lacunarity;
      amp *= gain;
    }

    return clamp(maxAmp > 0 ? sum / maxAmp : 0, 0, 1);
  }

  /**
   * Domain-warped fBm in range [0, 1] — produces realistic rias coastlines, archipelagos & inland seas
   */
  function continentalHeight2D(nx, ny, opts) {
    opts = opts || {};
    var seed = opts.seed !== undefined ? opts.seed : 1024;
    var freq = opts.frequency !== undefined ? opts.frequency : 2.4;
    var octaves = opts.octaves !== undefined ? opts.octaves : 6;
    var warpStrength = opts.warp !== undefined ? opts.warp : 0.32;

    var wx = fbm2D(nx + 3.1, ny + 7.4, {
      seed: seed + 101,
      frequency: freq * 0.85,
      octaves: Math.max(2, octaves - 2)
    });
    var wy = fbm2D(nx - 5.8, ny + 2.3, {
      seed: seed + 202,
      frequency: freq * 0.85,
      octaves: Math.max(2, octaves - 2)
    });

    var px = nx + wx * warpStrength;
    var py = ny + wy * warpStrength;

    var base = fbm2D(px, py, {
      seed: seed,
      frequency: freq,
      octaves: octaves,
      persistence: 0.52,
      lacunarity: 2.08
    });

    var detailRidge = ridged2D(px, py, {
      seed: seed + 505,
      frequency: freq * 1.7,
      octaves: Math.max(2, octaves - 2)
    });

    var h = (base * 0.5 + 0.5) * 0.78 + detailRidge * 0.22;
    return clamp(h, 0, 1);
  }

  /* --------------------------------------------------------------------------
   * 5. Voronoi / Cellular Partitioning
   * -------------------------------------------------------------------------- */
  /**
   * Grid-based 2D Voronoi query at (x, y)
   * Returns { f1, f2, edgeDist, cellX, cellY, cellValue }
   */
  function voronoi2D(x, y, opts) {
    opts = opts || {};
    var seed = hashSeed(opts.seed !== undefined ? opts.seed : 4096);
    var jitter = opts.jitter !== undefined ? clamp(opts.jitter, 0, 1) : 0.88;

    var ix = Math.floor(x);
    var iy = Math.floor(y);

    var d1 = 1e9;
    var d2 = 1e9;
    var bestCx = 0;
    var bestCy = 0;
    var bestVal = 0;

    for (var dy = -1; dy <= 1; dy++) {
      for (var dx = -1; dx <= 1; dx++) {
        var gx = ix + dx;
        var gy = iy + dy;
        var rx = hash2D(gx, gy, seed);
        var ry = hash2D(gx, gy, seed ^ 0x9e3779b9);

        var px = gx + 0.5 + (rx - 0.5) * jitter;
        var py = gy + 0.5 + (ry - 0.5) * jitter;

        var distSq = (px - x) * (px - x) + (py - y) * (py - y);
        if (distSq < d1) {
          d2 = d1;
          d1 = distSq;
          bestCx = px;
          bestCy = py;
          bestVal = hash2D(gx, gy, seed ^ 0x517cc1b7);
        } else if (distSq < d2) {
          d2 = distSq;
        }
      }
    }

    var f1 = Math.sqrt(d1);
    var f2 = Math.sqrt(d2);
    return {
      f1: f1,
      f2: f2,
      edgeDist: f2 - f1,
      cellX: bestCx,
      cellY: bestCy,
      cellValue: bestVal
    };
  }

  function generateVoronoiSeeds(count, width, height, seed, margin) {
    var rng = createRNG(seed === undefined ? 777 : seed);
    var pad = margin || 0;
    var pts = [];
    for (var i = 0; i < count; i++) {
      pts.push({
        id: i,
        x: pad + rng() * Math.max(1, width - pad * 2),
        y: pad + rng() * Math.max(1, height - pad * 2),
        weight: rng()
      });
    }
    return pts;
  }

  /* --------------------------------------------------------------------------
   * 6. Polyline, Bezier, Catmull-Rom Spline & Arc-Length Resampling
   * -------------------------------------------------------------------------- */
  function distToSegment(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1;
    var dy = y2 - y1;
    var lenSq = dx * dx + dy * dy;
    var t = 0;
    if (lenSq > 1e-10) {
      t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
    }
    var projX = x1 + t * dx;
    var projY = y1 + t * dy;
    var ex = px - projX;
    var ey = py - projY;
    return {
      distance: Math.sqrt(ex * ex + ey * ey),
      t: t,
      projX: projX,
      projY: projY,
      angle: Math.atan2(dy, dx)
    };
  }

  function distToPolyline(px, py, points, closed) {
    if (!points || points.length === 0) {
      return { distance: Infinity, projX: px, projY: py, angle: 0, segmentIndex: -1 };
    }
    if (points.length === 1) {
      var d0 = Math.hypot(px - points[0].x, py - points[0].y);
      return { distance: d0, projX: points[0].x, projY: points[0].y, angle: 0, segmentIndex: 0 };
    }

    var best = { distance: Infinity, projX: px, projY: py, angle: 0, segmentIndex: 0 };
    var segCount = closed ? points.length : points.length - 1;

    for (var i = 0; i < segCount; i++) {
      var a = points[i];
      var b = points[(i + 1) % points.length];
      var res = distToSegment(px, py, a.x, a.y, b.x, b.y);
      if (res.distance < best.distance) {
        best = {
          distance: res.distance,
          projX: res.projX,
          projY: res.projY,
          angle: res.angle,
          segmentIndex: i,
          t: res.t
        };
      }
    }
    return best;
  }

  function quadBezierPoint(p0, p1, p2, t) {
    var u = 1 - t;
    return {
      x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y
    };
  }

  function quadBezierTangent(p0, p1, p2, t) {
    var dx = 2 * (1 - t) * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
    var dy = 2 * (1 - t) * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
    return { dx: dx, dy: dy, angle: Math.atan2(dy, dx) };
  }

  function cubicBezierPoint(p0, p1, p2, p3, t) {
    var u = 1 - t;
    var u2 = u * u;
    var t2 = t * t;
    return {
      x: u2 * u * p0.x + 3 * u2 * t * p1.x + 3 * u * t2 * p2.x + t2 * t * p3.x,
      y: u2 * u * p0.y + 3 * u2 * t * p1.y + 3 * u * t2 * p2.y + t2 * t * p3.y
    };
  }

  function cubicBezierTangent(p0, p1, p2, p3, t) {
    var u = 1 - t;
    var dx = 3 * u * u * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x);
    var dy = 3 * u * u * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y);
    return { dx: dx, dy: dy, angle: Math.atan2(dy, dx) };
  }

  /**
   * Smooth Catmull-Rom Spline through control points [{x, y}, ...]
   */
  function catmullRomSpline(points, segmentsPerSpan, closed) {
    if (!points || points.length < 2) return points ? points.slice() : [];
    var segs = Math.max(2, segmentsPerSpan || 12);
    var out = [];
    var n = points.length;
    var count = closed ? n : n - 1;

    for (var i = 0; i < count; i++) {
      var p0 = closed ? points[(i - 1 + n) % n] : points[Math.max(0, i - 1)];
      var p1 = points[i];
      var p2 = points[(i + 1) % n];
      var p3 = closed ? points[(i + 2) % n] : points[Math.min(n - 1, i + 2)];

      for (var s = 0; s < segs; s++) {
        var t = s / segs;
        var t2 = t * t;
        var t3 = t2 * t;

        var x = 0.5 * (
          (2 * p1.x) +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3
        );
        var y = 0.5 * (
          (2 * p1.y) +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3
        );
        out.push({ x: x, y: y });
      }
    }

    if (!closed) {
      out.push({ x: points[n - 1].x, y: points[n - 1].y });
    } else if (out.length > 0) {
      out.push({ x: out[0].x, y: out[0].y });
    }
    return out;
  }

  /**
   * Computes cumulative arc-length table for a polyline
   */
  function buildArcLengthTable(points, closed) {
    if (!points || points.length === 0) return { points: [], lengths: [], totalLength: 0 };
    var pts = points.slice();
    if (closed && pts.length > 2) {
      var first = pts[0];
      var last = pts[pts.length - 1];
      if (Math.hypot(first.x - last.x, first.y - last.y) > 0.001) {
        pts.push({ x: first.x, y: first.y });
      }
    }

    var lengths = [0];
    var total = 0;
    for (var i = 1; i < pts.length; i++) {
      total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      lengths.push(total);
    }
    return { points: pts, lengths: lengths, totalLength: total };
  }

  function sampleAtArcDistance(arcTable, dist) {
    var pts = arcTable.points;
    var lens = arcTable.lengths;
    if (pts.length === 0) return { x: 0, y: 0, angle: 0, nx: 0, ny: -1 };
    if (pts.length === 1 || arcTable.totalLength <= 1e-6) {
      return { x: pts[0].x, y: pts[0].y, angle: 0, nx: 0, ny: -1 };
    }

    var d = clamp(dist, 0, arcTable.totalLength);
    var lo = 0;
    var hi = lens.length - 1;
    while (lo < hi - 1) {
      var mid = (lo + hi) >> 1;
      if (lens[mid] <= d) lo = mid;
      else hi = mid;
    }

    var segLen = lens[hi] - lens[lo];
    var t = segLen > 1e-6 ? (d - lens[lo]) / segLen : 0;
    var a = pts[lo];
    var b = pts[hi];
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var angle = Math.atan2(dy, dx);
    return {
      x: lerp(a.x, b.x, t),
      y: lerp(a.y, b.y, t),
      angle: angle,
      nx: -Math.sin(angle),
      ny: Math.cos(angle),
      distance: d
    };
  }

  /**
   * Resamples a path at uniform spacing — ideal for Path Tool tiles & Curved Text
   */
  function resamplePathByArcLength(points, spacing, closed) {
    var step = Math.max(1, spacing || 16);
    var table = buildArcLengthTable(points, closed);
    if (table.totalLength <= 0.01) return [];
    var samples = [];
    for (var d = 0; d <= table.totalLength; d += step) {
      samples.push(sampleAtArcDistance(table, d));
    }
    return samples;
  }

  /**
   * Renders curved cartographic text along a smooth curve on a 2D Canvas
   */
  function drawCurvedText(ctx, text, controlPoints, options) {
    if (!text || !controlPoints || controlPoints.length < 2) return;
    options = options || {};
    var fontSize = options.fontSize || 20;
    var fontFamily = options.fontFamily || 'serif';
    var fontWeight = options.fontWeight || '700';
    var letterSpacing = options.letterSpacing !== undefined ? options.letterSpacing : 2;
    var fillStyle = options.fillStyle || '#f8fafc';
    var strokeStyle = options.strokeStyle || 'rgba(9, 13, 20, 0.88)';
    var lineWidth = options.lineWidth !== undefined ? options.lineWidth : 4;

    var smoothPts = controlPoints.length >= 3
      ? catmullRomSpline(controlPoints, 16, false)
      : controlPoints;
    var table = buildArcLengthTable(smoothPts, false);
    if (table.totalLength < 4) return;

    ctx.save();
    ctx.font = fontWeight + ' ' + fontSize + 'px ' + fontFamily;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';

    var chars = Array.from(text);
    var widths = chars.map(function (ch) {
      return ctx.measureText(ch).width + letterSpacing;
    });
    var totalTextWidth = widths.reduce(function (a, b) { return a + b; }, 0) - letterSpacing;
    var startDist = Math.max(0, (table.totalLength - totalTextWidth) * 0.5);

    var cursor = startDist;
    for (var i = 0; i < chars.length; i++) {
      var halfW = (widths[i] - letterSpacing) * 0.5;
      var sample = sampleAtArcDistance(table, cursor + halfW);
      ctx.save();
      ctx.translate(sample.x, sample.y);
      ctx.rotate(sample.angle);
      if (lineWidth > 0 && strokeStyle) {
        ctx.lineJoin = 'round';
        ctx.lineWidth = lineWidth;
        ctx.strokeStyle = strokeStyle;
        ctx.strokeText(chars[i], 0, 0);
      }
      ctx.fillStyle = fillStyle;
      ctx.fillText(chars[i], 0, 0);
      ctx.restore();
      cursor += widths[i];
      if (cursor > table.totalLength + fontSize) break;
    }

    ctx.restore();
  }

  /* --------------------------------------------------------------------------
   * 7. Grid Snapping, Gradient Field & Polygon Collision Math (M1~M4 Ready)
   * -------------------------------------------------------------------------- */
  function snapToGrid(x, y, gridSize) {
    var g = Math.max(1, gridSize || 16);
    return {
      x: Math.round(x / g) * g,
      y: Math.round(y / g) * g
    };
  }

  function computeGridGradient(grid, width, height, gx, gy) {
    var x = clamp(Math.floor(gx), 1, width - 2);
    var y = clamp(Math.floor(gy), 1, height - 2);
    var dzdx = (grid[y * width + (x + 1)] - grid[y * width + (x - 1)]) * 0.5;
    var dzdy = (grid[(y + 1) * width + x] - grid[(y - 1) * width + x]) * 0.5;
    return {
      dx: dzdx,
      dy: dzdy,
      slope: Math.hypot(dzdx, dzdy)
    };
  }

  function rectToPolygon(cx, cy, width, height, rotationRad) {
    var hw = width * 0.5;
    var hh = height * 0.5;
    var cos = Math.cos(rotationRad || 0);
    var sin = Math.sin(rotationRad || 0);
    var corners = [
      [-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]
    ];
    return corners.map(function (c) {
      return {
        x: cx + c[0] * cos - c[1] * sin,
        y: cy + c[0] * sin + c[1] * cos
      };
    });
  }

  function pointInPolygon(px, py, polygon) {
    var inside = false;
    for (var i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      var xi = polygon[i].x, yi = polygon[i].y;
      var xj = polygon[j].x, yj = polygon[j].y;
      var intersect = ((yi > py) !== (yj > py)) &&
        (px < (xj - xi) * (py - yi) / ((yj - yi) || 1e-9) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  /**
   * Separating Axis Theorem (SAT) convex polygon intersection test (for M4 Collision Check)
   */
  function polygonsIntersectSAT(polyA, polyB, padding) {
    if (!polyA || !polyB || polyA.length < 3 || polyB.length < 3) return false;
    var pad = padding || 0;
    var polygons = [polyA, polyB];

    for (var p = 0; p < 2; p++) {
      var poly = polygons[p];
      for (var i = 0; i < poly.length; i++) {
        var next = poly[(i + 1) % poly.length];
        var axisX = -(next.y - poly[i].y);
        var axisY = next.x - poly[i].x;
        var len = Math.hypot(axisX, axisY);
        if (len < 1e-8) continue;
        axisX /= len;
        axisY /= len;

        var minA = Infinity, maxA = -Infinity;
        for (var a = 0; a < polyA.length; a++) {
          var projA = polyA[a].x * axisX + polyA[a].y * axisY;
          if (projA < minA) minA = projA;
          if (projA > maxA) maxA = projA;
        }

        var minB = Infinity, maxB = -Infinity;
        for (var b = 0; b < polyB.length; b++) {
          var projB = polyB[b].x * axisX + polyB[b].y * axisY;
          if (projB < minB) minB = projB;
          if (projB > maxB) maxB = projB;
        }

        if (maxA + pad < minB || maxB + pad < minA) {
          return false;
        }
      }
    }
    return true;
  }

  /* --------------------------------------------------------------------------
   * Export to window.MapShared.NoiseMath
   * -------------------------------------------------------------------------- */
  MapShared.NoiseMath = {
    hashSeed: hashSeed,
    createRNG: createRNG,
    hash2D: hash2D,
    clamp: clamp,
    lerp: lerp,
    smoothstep: smoothstep,
    simplex2D: simplex2D,
    perlin2D: perlin2D,
    fbm2D: fbm2D,
    ridged2D: ridged2D,
    continentalHeight2D: continentalHeight2D,
    voronoi2D: voronoi2D,
    generateVoronoiSeeds: generateVoronoiSeeds,
    distToSegment: distToSegment,
    distToPolyline: distToPolyline,
    quadBezierPoint: quadBezierPoint,
    quadBezierTangent: quadBezierTangent,
    cubicBezierPoint: cubicBezierPoint,
    cubicBezierTangent: cubicBezierTangent,
    catmullRomSpline: catmullRomSpline,
    buildArcLengthTable: buildArcLengthTable,
    sampleAtArcDistance: sampleAtArcDistance,
    resamplePathByArcLength: resamplePathByArcLength,
    drawCurvedText: drawCurvedText,
    snapToGrid: snapToGrid,
    computeGridGradient: computeGridGradient,
    rectToPolygon: rectToPolygon,
    pointInPolygon: pointInPolygon,
    polygonsIntersectSAT: polygonsIntersectSAT
  };
})(window);
