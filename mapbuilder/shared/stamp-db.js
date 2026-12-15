/* ============================================================================
 * MapBuilder Suite — Custom Stamp IndexedDB & Procedural Vector Presets (stamp-db.js)
 * Global Namespace: window.MapShared.StampDB
 * Offline file:// safe (IndexedDB primary + automatic fallback)
 * ============================================================================ */
(function (global) {
  'use strict';

  var MapShared = (global.MapShared = global.MapShared || {});

  var DB_NAME = 'MapBuilderStampDB';
  var DB_VERSION = 1;
  var STORE_NAME = 'customStamps';
  var LS_FALLBACK_KEY = 'MapBuilderSuite_CustomStamps_v1';

  var STAMP_CATEGORIES = [
    { id: 'mountain', label: '산 · 협곡 · 화산', shortLabel: '산·협곡', icon: '' },
    { id: 'tree', label: '나무 · 식생 · 지면', shortLabel: '나무·지면', icon: '' },
    { id: 'roof', label: '도시 · 건물 · 지붕', shortLabel: '도시·건물', icon: '' },
    { id: 'path', label: '절벽 · 폭포 · 길', shortLabel: '절벽·길', icon: '' },
    { id: 'prop', label: '거점 심볼 · 나침반', shortLabel: '심볼·소품', icon: '' }
  ];

  /* --------------------------------------------------------------------------
   * 1. Built-in Procedural Cartographic Vector Presets
   *    Works immediately with zero external image assets; supports 'color' & 'ink'
   * -------------------------------------------------------------------------- */
  var BUILTIN_DEFINITIONS = [
    {
      id: 'builtin-mountain-peak',
      name: '험준한 산봉우리',
      category: 'mountain',
      builderHint: 'terrain',
      width: 84,
      height: 68,
      upright: true,
      draw: function (ctx, w, h, ink) {
        var hw = w * 0.46;
        var hh = h * 0.44;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        // Left shadow slope
        ctx.beginPath();
        ctx.moveTo(0, -hh);
        ctx.lineTo(-hw, hh);
        ctx.lineTo(hw * 0.06, hh * 0.88);
        ctx.closePath();
        ctx.fillStyle = ink ? '#d4d4d8' : '#57534e';
        ctx.fill();

        // Right sunlit & snow slope
        ctx.beginPath();
        ctx.moveTo(0, -hh);
        ctx.lineTo(hw * 0.06, hh * 0.88);
        ctx.lineTo(hw, hh);
        ctx.closePath();
        ctx.fillStyle = ink ? '#ffffff' : '#a8a29e';
        ctx.fill();

        // Snow cap
        ctx.beginPath();
        ctx.moveTo(0, -hh);
        ctx.lineTo(-hw * 0.34, -hh * 0.22);
        ctx.lineTo(-hw * 0.08, -hh * 0.08);
        ctx.lineTo(hw * 0.12, -hh * 0.25);
        ctx.lineTo(hw * 0.36, -hh * 0.18);
        ctx.closePath();
        ctx.fillStyle = ink ? '#ffffff' : '#f1f5f9';
        ctx.fill();

        // Ridge & contour strokes
        ctx.strokeStyle = ink ? '#111827' : '#1c1917';
        ctx.lineWidth = Math.max(1.5, w * 0.026);
        ctx.beginPath();
        ctx.moveTo(-hw, hh);
        ctx.lineTo(0, -hh);
        ctx.lineTo(hw, hh);
        ctx.moveTo(0, -hh);
        ctx.lineTo(hw * 0.05, hh * 0.3);
        ctx.lineTo(-hw * 0.08, hh * 0.65);
        ctx.stroke();

        // Hatching lines on shadow face
        ctx.lineWidth = Math.max(1, w * 0.015);
        for (var i = 1; i <= 4; i++) {
          var t = i / 5;
          var rx = -hw * 0.04 * i;
          var ry = -hh + (hh * 1.7) * t;
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - hw * 0.32, ry + hh * 0.22);
          ctx.stroke();
        }
      }
    },
    {
      id: 'builtin-mountain-ridge',
      name: '연봉 산맥 군집',
      category: 'mountain',
      builderHint: 'terrain',
      width: 108,
      height: 66,
      upright: true,
      draw: function (ctx, w, h, ink) {
        var peaks = [
          { cx: -w * 0.24, cy: h * 0.06, pw: w * 0.44, ph: h * 0.66 },
          { cx: w * 0.24, cy: h * 0.08, pw: w * 0.42, ph: h * 0.62 },
          { cx: 0, cy: -h * 0.04, pw: w * 0.56, ph: h * 0.84 }
        ];
        ctx.lineJoin = 'round';
        peaks.forEach(function (p) {
          var topY = p.cy - p.ph * 0.5;
          var botY = p.cy + p.ph * 0.5;
          var leftX = p.cx - p.pw * 0.5;
          var rightX = p.cx + p.pw * 0.5;

          ctx.beginPath();
          ctx.moveTo(p.cx, topY);
          ctx.lineTo(leftX, botY);
          ctx.lineTo(p.cx, botY * 0.96);
          ctx.closePath();
          ctx.fillStyle = ink ? '#d1d5db' : '#645c53';
          ctx.fill();

          ctx.beginPath();
          ctx.moveTo(p.cx, topY);
          ctx.lineTo(p.cx, botY * 0.96);
          ctx.lineTo(rightX, botY);
          ctx.closePath();
          ctx.fillStyle = ink ? '#ffffff' : '#b8b0a4';
          ctx.fill();

          ctx.strokeStyle = ink ? '#0f172a' : '#292524';
          ctx.lineWidth = Math.max(1.4, w * 0.02);
          ctx.beginPath();
          ctx.moveTo(leftX, botY);
          ctx.lineTo(p.cx, topY);
          ctx.lineTo(rightX, botY);
          ctx.moveTo(p.cx, topY);
          ctx.lineTo(p.cx + p.pw * 0.04, botY * 0.72);
          ctx.stroke();
        });
      }
    },
    {
      id: 'builtin-pine-cluster',
      name: '침엽수림 군집',
      category: 'tree',
      builderHint: 'both',
      width: 72,
      height: 76,
      upright: true,
      draw: function (ctx, w, h, ink) {
        var trees = [
          { x: -w * 0.22, y: h * 0.06, s: 0.72 },
          { x: w * 0.22, y: h * 0.08, s: 0.76 },
          { x: 0, y: -h * 0.04, s: 0.95 }
        ];
        trees.forEach(function (t) {
          var tw = w * 0.42 * t.s;
          var th = h * 0.68 * t.s;
          ctx.save();
          ctx.translate(t.x, t.y);

          // Trunk
          ctx.fillStyle = ink ? '#374151' : '#5c3a21';
          ctx.fillRect(-tw * 0.1, th * 0.26, tw * 0.2, th * 0.22);

          // 3 layered pine cones
          for (var tier = 0; tier < 3; tier++) {
            var yTop = -th * 0.5 + tier * (th * 0.22);
            var yBot = yTop + th * 0.36;
            var halfSpan = tw * (0.34 + tier * 0.12);
            ctx.beginPath();
            ctx.moveTo(0, yTop);
            ctx.lineTo(-halfSpan, yBot);
            ctx.lineTo(halfSpan, yBot);
            ctx.closePath();
            ctx.fillStyle = ink
              ? (tier === 0 ? '#f9fafb' : '#e5e7eb')
              : (tier === 0 ? '#2d6a4f' : tier === 1 ? '#1b4332' : '#143628');
            ctx.fill();
            ctx.strokeStyle = ink ? '#111827' : '#0b2218';
            ctx.lineWidth = Math.max(1.2, w * 0.02);
            ctx.stroke();
          }
          ctx.restore();
        });
      }
    },
    {
      id: 'builtin-deciduous-cluster',
      name: '활엽수림 수관',
      category: 'tree',
      builderHint: 'both',
      width: 72,
      height: 68,
      upright: false,
      draw: function (ctx, w, h, ink) {
        var r = Math.min(w, h) * 0.24;
        var lobes = [
          { x: -r * 0.7, y: r * 0.25, rad: r * 0.85, c: '#3f7d20' },
          { x: r * 0.72, y: r * 0.22, rad: r * 0.82, c: '#4d9028' },
          { x: -r * 0.35, y: -r * 0.45, rad: r * 0.88, c: '#55a630' },
          { x: r * 0.38, y: -r * 0.38, rad: r * 0.84, c: '#67b93e' },
          { x: 0, y: 0, rad: r * 1.02, c: '#70c143' }
        ];
        lobes.forEach(function (lb) {
          ctx.beginPath();
          ctx.arc(lb.x, lb.y, lb.rad, 0, Math.PI * 2);
          ctx.fillStyle = ink ? '#f3f4f6' : lb.c;
          ctx.fill();
          ctx.strokeStyle = ink ? '#111827' : '#1e3f14';
          ctx.lineWidth = Math.max(1.3, w * 0.022);
          ctx.stroke();
        });
      }
    },
    {
      id: 'builtin-coral-kelp',
      name: '발광 산호 · 해조류',
      category: 'tree',
      builderHint: 'both',
      width: 68,
      height: 68,
      upright: false,
      draw: function (ctx, w, h, ink) {
        var r = Math.min(w, h) * 0.38;
        ctx.lineCap = 'round';
        var branches = [-0.9, -0.45, 0, 0.48, 0.92];
        branches.forEach(function (ang, idx) {
          ctx.save();
          ctx.rotate(ang * 0.55);
          ctx.beginPath();
          ctx.moveTo(0, r * 0.75);
          ctx.quadraticCurveTo((idx % 2 === 0 ? -1 : 1) * r * 0.25, 0, 0, -r * 0.65);
          ctx.strokeStyle = ink ? '#111827' : (idx % 2 === 0 ? '#2dd4bf' : '#fb7185');
          ctx.lineWidth = Math.max(3, w * 0.065);
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(0, -r * 0.68, Math.max(2.5, w * 0.055), 0, Math.PI * 2);
          ctx.fillStyle = ink ? '#ffffff' : '#67e8f9';
          ctx.fill();
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.restore();
        });
      }
    },
    {
      id: 'builtin-roof-gable',
      name: '사각 박공 지붕 가옥',
      category: 'roof',
      builderHint: 'town',
      width: 84,
      height: 60,
      upright: false,
      draw: function (ctx, w, h, ink) {
        var rw = w * 0.84;
        var rh = h * 0.78;
        var x0 = -rw * 0.5;
        var y0 = -rh * 0.5;

        // Upper slope
        ctx.fillStyle = ink ? '#ffffff' : '#b45309';
        ctx.fillRect(x0, y0, rw, rh * 0.5);

        // Lower shaded slope
        ctx.fillStyle = ink ? '#d1d5db' : '#92400e';
        ctx.fillRect(x0, 0, rw, rh * 0.5);

        // Shingle lines
        ctx.strokeStyle = ink ? '#374151' : 'rgba(41, 20, 6, 0.45)';
        ctx.lineWidth = 1;
        for (var sx = x0 + rw * 0.14; sx < x0 + rw; sx += rw * 0.14) {
          ctx.beginPath();
          ctx.moveTo(sx, y0);
          ctx.lineTo(sx, y0 + rh);
          ctx.stroke();
        }

        // Outer frame & central ridge beam
        ctx.strokeStyle = ink ? '#0f172a' : '#291507';
        ctx.lineWidth = Math.max(1.8, w * 0.025);
        ctx.strokeRect(x0, y0, rw, rh);
        ctx.beginPath();
        ctx.moveTo(x0, 0);
        ctx.lineTo(x0 + rw, 0);
        ctx.stroke();
      }
    },
    {
      id: 'builtin-roof-round',
      name: '원형 성탑 · 돔 지붕',
      category: 'roof',
      builderHint: 'town',
      width: 68,
      height: 68,
      upright: false,
      draw: function (ctx, w, h, ink) {
        var r = Math.min(w, h) * 0.42;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fillStyle = ink ? '#e5e7eb' : '#475569';
        ctx.fill();

        // Sunlit upper-left arc highlight
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, r, -Math.PI * 0.9, Math.PI * 0.1);
        ctx.closePath();
        ctx.fillStyle = ink ? '#ffffff' : '#64748b';
        ctx.fill();

        // Radial roof ribs
        ctx.strokeStyle = ink ? '#111827' : '#1e293b';
        ctx.lineWidth = Math.max(1.3, w * 0.022);
        for (var i = 0; i < 8; i++) {
          var a = (i * Math.PI) / 4;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.lineWidth = Math.max(2, w * 0.03);
        ctx.stroke();

        // Finial cap
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
        ctx.fillStyle = ink ? '#ffffff' : '#cbd5e1';
        ctx.fill();
        ctx.stroke();
      }
    },
    {
      id: 'builtin-wall-segment',
      name: '석조 성벽 타일',
      category: 'path',
      builderHint: 'town',
      width: 80,
      height: 36,
      upright: false,
      draw: function (ctx, w, h, ink) {
        var rw = w * 0.92;
        var rh = h * 0.66;
        ctx.fillStyle = ink ? '#e5e7eb' : '#94a3b8';
        ctx.strokeStyle = ink ? '#0f172a' : '#1e293b';
        ctx.lineWidth = 1.8;
        ctx.fillRect(-rw * 0.5, -rh * 0.5, rw, rh);
        ctx.strokeRect(-rw * 0.5, -rh * 0.5, rw, rh);

        // Walkway core
        ctx.fillStyle = ink ? '#ffffff' : '#cbd5e1';
        ctx.fillRect(-rw * 0.5, -rh * 0.24, rw, rh * 0.48);

        // Battlement merlons
        var merlons = 4;
        var mw = rw / (merlons * 1.5);
        for (var i = 0; i < merlons; i++) {
          var mx = -rw * 0.45 + i * (rw / merlons);
          ctx.fillStyle = ink ? '#d1d5db' : '#64748b';
          ctx.fillRect(mx, -rh * 0.58, mw, rh * 0.26);
          ctx.strokeRect(mx, -rh * 0.58, mw, rh * 0.26);
          ctx.fillRect(mx, rh * 0.32, mw, rh * 0.26);
          ctx.strokeRect(mx, rh * 0.32, mw, rh * 0.26);
        }
      }
    },
    {
      id: 'builtin-stone-bridge',
      name: '석조 아치 교량',
      category: 'path',
      builderHint: 'town',
      width: 96,
      height: 46,
      upright: false,
      draw: function (ctx, w, h, ink) {
        var rw = w * 0.9;
        var rh = h * 0.68;
        ctx.fillStyle = ink ? '#f3f4f6' : '#a8a29e';
        ctx.strokeStyle = ink ? '#0f172a' : '#292524';
        ctx.lineWidth = 1.8;
        ctx.fillRect(-rw * 0.5, -rh * 0.5, rw, rh);
        ctx.strokeRect(-rw * 0.5, -rh * 0.5, rw, rh);

        // Parapet rails + buttresses
        ctx.fillStyle = ink ? '#d1d5db' : '#78716c';
        ctx.fillRect(-rw * 0.5, -rh * 0.5, rw, rh * 0.18);
        ctx.fillRect(-rw * 0.5, rh * 0.32, rw, rh * 0.18);

        [-rw * 0.25, rw * 0.25].forEach(function (bx) {
          ctx.beginPath();
          ctx.moveTo(bx - 6, -rh * 0.5);
          ctx.lineTo(bx, -rh * 0.72);
          ctx.lineTo(bx + 6, -rh * 0.5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(bx - 6, rh * 0.5);
          ctx.lineTo(bx, rh * 0.72);
          ctx.lineTo(bx + 6, rh * 0.5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        });
      }
    },
    {
      id: 'builtin-wood-pier',
      name: '나무 선착장 잔교',
      category: 'path',
      builderHint: 'town',
      width: 88,
      height: 44,
      upright: false,
      draw: function (ctx, w, h, ink) {
        var rw = w * 0.88;
        var rh = h * 0.62;
        var plankCount = 7;
        var pw = rw / plankCount;

        // Side beams
        ctx.fillStyle = ink ? '#d1d5db' : '#5c3a21';
        ctx.fillRect(-rw * 0.5, -rh * 0.42, rw, rh * 0.14);
        ctx.fillRect(-rw * 0.5, rh * 0.28, rw, rh * 0.14);

        // Planks
        for (var i = 0; i < plankCount; i++) {
          var px = -rw * 0.5 + i * pw + 1;
          ctx.fillStyle = ink ? '#ffffff' : (i % 2 === 0 ? '#8b5a2b' : '#7c4d23');
          ctx.strokeStyle = ink ? '#111827' : '#3b2311';
          ctx.lineWidth = 1.2;
          ctx.fillRect(px, -rh * 0.48, pw - 2, rh * 0.96);
          ctx.strokeRect(px, -rh * 0.48, pw - 2, rh * 0.96);
        }

        // Mooring posts
        [-rw * 0.42, rw * 0.42].forEach(function (mx) {
          [-rh * 0.5, rh * 0.5].forEach(function (my) {
            ctx.beginPath();
            ctx.arc(mx, my, 3.6, 0, Math.PI * 2);
            ctx.fillStyle = ink ? '#9ca3af' : '#d6a86c';
            ctx.fill();
            ctx.stroke();
          });
        });
      }
    },
    {
      id: 'builtin-citadel',
      name: '성채 · 수도 거점',
      category: 'prop',
      builderHint: 'terrain',
      width: 72,
      height: 72,
      upright: true,
      draw: function (ctx, w, h, ink) {
        var s = Math.min(w, h) * 0.72;
        ctx.strokeStyle = ink ? '#0f172a' : '#1e293b';
        ctx.lineWidth = 2;

        // Main keep
        ctx.fillStyle = ink ? '#ffffff' : '#e2e8f0';
        ctx.fillRect(-s * 0.36, -s * 0.1, s * 0.72, s * 0.52);
        ctx.strokeRect(-s * 0.36, -s * 0.1, s * 0.72, s * 0.52);

        // Side turrets + central spire
        var towers = [
          { x: -s * 0.42, y: -s * 0.22, tw: s * 0.22, th: s * 0.64 },
          { x: s * 0.2, y: -s * 0.22, tw: s * 0.22, th: s * 0.64 },
          { x: -s * 0.13, y: -s * 0.34, tw: s * 0.26, th: s * 0.76 }
        ];
        towers.forEach(function (t) {
          ctx.fillStyle = ink ? '#f3f4f6' : '#cbd5e1';
          ctx.fillRect(t.x, t.y, t.tw, t.th);
          ctx.strokeRect(t.x, t.y, t.tw, t.th);

          ctx.beginPath();
          ctx.moveTo(t.x - 3, t.y);
          ctx.lineTo(t.x + t.tw * 0.5, t.y - s * 0.22);
          ctx.lineTo(t.x + t.tw + 3, t.y);
          ctx.closePath();
          ctx.fillStyle = ink ? '#9ca3af' : '#dc2626';
          ctx.fill();
          ctx.stroke();
        });

        // Gate arch
        ctx.beginPath();
        ctx.arc(0, s * 0.42, s * 0.11, Math.PI, 0);
        ctx.closePath();
        ctx.fillStyle = '#0f172a';
        ctx.fill();
      }
    },
    {
      id: 'builtin-watchtower',
      name: '감시탑 · 등대 아이콘',
      category: 'prop',
      builderHint: 'both',
      width: 58,
      height: 76,
      upright: true,
      draw: function (ctx, w, h, ink) {
        var tw = w * 0.44;
        var th = h * 0.74;
        ctx.strokeStyle = ink ? '#0f172a' : '#1e293b';
        ctx.lineWidth = 2;

        ctx.beginPath();
        ctx.moveTo(-tw * 0.36, -th * 0.22);
        ctx.lineTo(tw * 0.36, -th * 0.22);
        ctx.lineTo(tw * 0.5, th * 0.46);
        ctx.lineTo(-tw * 0.5, th * 0.46);
        ctx.closePath();
        ctx.fillStyle = ink ? '#ffffff' : '#cbd5e1';
        ctx.fill();
        ctx.stroke();

        // Spire roof
        ctx.beginPath();
        ctx.moveTo(-tw * 0.48, -th * 0.22);
        ctx.lineTo(0, -th * 0.54);
        ctx.lineTo(tw * 0.48, -th * 0.22);
        ctx.closePath();
        ctx.fillStyle = ink ? '#d1d5db' : '#2563eb';
        ctx.fill();
        ctx.stroke();
      }
    },
    {
      id: 'builtin-faction-banner',
      name: '세력 배너 · 깃발',
      category: 'prop',
      builderHint: 'terrain',
      width: 64,
      height: 76,
      upright: true,
      draw: function (ctx, w, h, ink) {
        var bw = w * 0.52;
        var bh = h * 0.62;
        ctx.strokeStyle = ink ? '#0f172a' : '#1c1917';
        ctx.lineWidth = 2;

        // Crossbar & pole
        ctx.beginPath();
        ctx.moveTo(0, -h * 0.44);
        ctx.lineTo(0, h * 0.44);
        ctx.moveTo(-bw * 0.62, -h * 0.34);
        ctx.lineTo(bw * 0.62, -h * 0.34);
        ctx.stroke();

        // Swallowtail banner cloth
        ctx.beginPath();
        ctx.moveTo(-bw * 0.5, -h * 0.34);
        ctx.lineTo(bw * 0.5, -h * 0.34);
        ctx.lineTo(bw * 0.5, bh * 0.32);
        ctx.lineTo(0, bh * 0.14);
        ctx.lineTo(-bw * 0.5, bh * 0.32);
        ctx.closePath();
        ctx.fillStyle = ink ? '#ffffff' : '#b91c1c';
        ctx.fill();
        ctx.stroke();

        // Emblem star/diamond
        ctx.beginPath();
        ctx.moveTo(0, -h * 0.2);
        ctx.lineTo(bw * 0.2, -h * 0.06);
        ctx.lineTo(0, h * 0.08);
        ctx.lineTo(-bw * 0.2, -h * 0.06);
        ctx.closePath();
        ctx.fillStyle = ink ? '#111827' : '#fbbf24';
        ctx.fill();
      }
    },
    {
      id: 'builtin-sailing-ship',
      name: '범선 · 선박 소품',
      category: 'prop',
      builderHint: 'both',
      width: 76,
      height: 46,
      upright: false,
      draw: function (ctx, w, h, ink) {
        var lw = w * 0.8;
        var lh = h * 0.54;
        ctx.strokeStyle = ink ? '#0f172a' : '#291507';
        ctx.lineWidth = 1.8;

        // Hull
        ctx.beginPath();
        ctx.moveTo(-lw * 0.48, 0);
        ctx.quadraticCurveTo(-lw * 0.2, -lh * 0.5, lw * 0.5, 0);
        ctx.quadraticCurveTo(-lw * 0.2, lh * 0.5, -lw * 0.48, 0);
        ctx.closePath();
        ctx.fillStyle = ink ? '#e5e7eb' : '#78350f';
        ctx.fill();
        ctx.stroke();

        // Billowing sails
        [-lw * 0.12, lw * 0.16].forEach(function (sx) {
          ctx.beginPath();
          ctx.moveTo(sx, -lh * 0.56);
          ctx.quadraticCurveTo(sx + lw * 0.14, 0, sx, lh * 0.56);
          ctx.strokeStyle = ink ? '#0f172a' : '#fef3c7';
          ctx.lineWidth = 3.2;
          ctx.stroke();
        });
      }
    },
    {
      id: 'builtin-boulder-cluster',
      name: '바위 · 암초 군집',
      category: 'mountain',
      builderHint: 'both',
      width: 64,
      height: 54,
      upright: false,
      draw: function (ctx, w, h, ink) {
        var rocks = [
          { x: -w * 0.16, y: h * 0.08, rx: w * 0.22, ry: h * 0.2 },
          { x: w * 0.18, y: h * 0.1, rx: w * 0.18, ry: h * 0.17 },
          { x: 0.02 * w, y: -h * 0.06, rx: w * 0.26, ry: h * 0.23 }
        ];
        rocks.forEach(function (rk) {
          ctx.beginPath();
          ctx.ellipse(rk.x, rk.y, rk.rx, rk.ry, -0.2, 0, Math.PI * 2);
          ctx.fillStyle = ink ? '#e5e7eb' : '#78716c';
          ctx.fill();
          ctx.strokeStyle = ink ? '#111827' : '#292524';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        });
      }
    }
  ];

  /* --------------------------------------------------------------------------
   * 2. Internal State & Cache
   * -------------------------------------------------------------------------- */
  var _db = null;
  var _storageMode = 'uninitialized'; // 'indexeddb' | 'localstorage' | 'memory'
  var _builtinMap = new Map();
  var _packMap = new Map();   // id -> bundled high-res raster asset stamp
  var _groupMap = new Map();  // groupId -> { id: 'group:'+groupId, groupId, name, category, pack, variants: [] }
  var _lastPickedByGroup = new Map();
  var _customMap = new Map(); // id -> { id, name, category, dataUrl, width, height, createdAt, isCustom: true, img, inkCanvas }
  var _initPromise = null;
  var _changeListeners = [];
  var _packHydrated = false;

  function generateThumbnailForBuiltin(def) {
    var c = document.createElement('canvas');
    c.width = 96;
    c.height = 96;
    var ctx = c.getContext('2d');
    ctx.translate(48, 48);
    var scale = Math.min(82 / def.width, 82 / def.height);
    ctx.scale(scale, scale);
    def.draw(ctx, def.width, def.height, false);
    return c.toDataURL('image/png');
  }

  function hydratePackAssets() {
    if (_packHydrated) return;
    _packHydrated = true;
    var raw = MapShared.AssetPackStamps;
    if (!Array.isArray(raw) || raw.length === 0) return;

    raw.forEach(function (def) {
      if (!def || !def.id || !def.dataUrl) return;
      var img = new Image();
      img.src = def.dataUrl;
      var entry = {
        id: def.id,
        name: def.name || def.id,
        groupId: def.groupId || '',
        groupName: def.groupName || def.name || def.id,
        category: def.category || 'prop',
        pack: def.pack || 'Pack',
        builderHint: def.builderHint || 'both',
        width: def.width || 96,
        height: def.height || 96,
        upright: !!def.upright,
        isCustom: false,
        isPack: true,
        dataUrl: def.dataUrl,
        thumbUrl: def.dataUrl,
        img: img,
        inkCanvas: null
      };
      _packMap.set(entry.id, entry);

      if (entry.groupId) {
        var grp = _groupMap.get(entry.groupId);
        if (!grp) {
          grp = {
            id: 'group:' + entry.groupId,
            groupId: entry.groupId,
            name: entry.groupName,
            category: entry.category,
            pack: entry.pack,
            builderHint: entry.builderHint,
            upright: entry.upright,
            isGroup: true,
            isPack: true,
            isCustom: false,
            thumbUrl: entry.thumbUrl,
            width: entry.width,
            height: entry.height,
            variants: []
          };
          _groupMap.set(entry.groupId, grp);
        }
        grp.variants.push(entry);
      }
    });
  }

  function hydrateBuiltins() {
    hydratePackAssets();
    if (_builtinMap.size > 0) return;
    BUILTIN_DEFINITIONS.forEach(function (def) {
      _builtinMap.set(def.id, {
        id: def.id,
        name: def.name,
        category: def.category,
        builderHint: def.builderHint || 'both',
        width: def.width,
        height: def.height,
        upright: !!def.upright,
        isCustom: false,
        isPack: false,
        isVector: true,
        thumbUrl: generateThumbnailForBuiltin(def),
        draw: def.draw
      });
    });
  }

  function loadImageFromDataUrl(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function (err) { reject(err || new Error('이미지 디코딩 실패')); };
      img.src = dataUrl;
    });
  }

  function buildInkVersionCanvas(img) {
    var c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width || 64;
    c.height = img.naturalHeight || img.height || 64;
    var ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    try {
      var imgData = ctx.getImageData(0, 0, c.width, c.height);
      var d = imgData.data;
      for (var i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 12) continue;
        var lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        var bw = lum < 118 ? 18 : lum > 205 ? 250 : Math.round(lum);
        d[i] = bw;
        d[i + 1] = bw;
        d[i + 2] = bw;
      }
      ctx.putImageData(imgData, 0, 0);
    } catch (e) {
      // Safe fallback if browser restricts getImageData
    }
    return c;
  }

  async function hydrateCustomRecord(record) {
    var img = await loadImageFromDataUrl(record.dataUrl);
    var entry = {
      id: record.id,
      name: record.name,
      category: record.category || 'prop',
      width: record.width || img.naturalWidth || 64,
      height: record.height || img.naturalHeight || 64,
      upright: false,
      isCustom: true,
      createdAt: record.createdAt || Date.now(),
      dataUrl: record.dataUrl,
      thumbUrl: record.dataUrl,
      img: img,
      inkCanvas: buildInkVersionCanvas(img)
    };
    _customMap.set(entry.id, entry);
    return entry;
  }

  function notifyListeners() {
    var snapshot = getAllStamps();
    _changeListeners.forEach(function (fn) {
      try { fn(snapshot); } catch (e) { console.error(e); }
    });
  }

  /* --------------------------------------------------------------------------
   * 3. IndexedDB Open & Persistence Helpers (with Fallback)
   * -------------------------------------------------------------------------- */
  function openIndexedDB() {
    return new Promise(function (resolve, reject) {
      if (!global.indexedDB) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      var req;
      try {
        req = global.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }
      req.onupgradeneeded = function (ev) {
        var db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          var store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('category', 'category', { unique: false });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      req.onsuccess = function (ev) {
        resolve(ev.target.result);
      };
      req.onerror = function () {
        reject(req.error || new Error('IndexedDB open failed'));
      };
    });
  }

  function idbGetAll(db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE_NAME, 'readonly');
      var store = tx.objectStore(STORE_NAME);
      var req = store.getAll();
      req.onsuccess = function () { resolve(req.result || []); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function idbPut(db, record) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE_NAME, 'readwrite');
      var store = tx.objectStore(STORE_NAME);
      var req = store.put(record);
      req.onsuccess = function () { resolve(record); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function idbDelete(db, id) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE_NAME, 'readwrite');
      var store = tx.objectStore(STORE_NAME);
      var req = store.delete(id);
      req.onsuccess = function () { resolve(true); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function saveFallbackToLocalStorage() {
    if (_storageMode === 'indexeddb') return;
    try {
      var serializable = [];
      _customMap.forEach(function (v) {
        serializable.push({
          id: v.id,
          name: v.name,
          category: v.category,
          width: v.width,
          height: v.height,
          createdAt: v.createdAt,
          dataUrl: v.dataUrl
        });
      });
      global.localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(serializable));
      _storageMode = 'localstorage';
    } catch (e) {
      _storageMode = 'memory';
    }
  }

  /* --------------------------------------------------------------------------
   * 4. Public Lifecycle & Stamp Management API
   * -------------------------------------------------------------------------- */
  function waitForPackImages() {
    var tasks = [];
    _packMap.forEach(function (entry) {
      if (!entry.img || (entry.img.complete && entry.img.naturalWidth > 0)) return;
      tasks.push(new Promise(function (resolve) {
        var done = false;
        function finish() { if (!done) { done = true; resolve(); } }
        entry.img.addEventListener('load', finish, { once: true });
        entry.img.addEventListener('error', finish, { once: true });
        setTimeout(finish, 1500);
      }));
    });
    return Promise.all(tasks);
  }

  function init() {
    if (_initPromise) return _initPromise;
    hydrateBuiltins();

    _initPromise = (async function () {
      var packReady = waitForPackImages();
      try {
        _db = await openIndexedDB();
        _storageMode = 'indexeddb';
        var records = await idbGetAll(_db);
        records.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
        for (var i = 0; i < records.length; i++) {
          try {
            await hydrateCustomRecord(records[i]);
          } catch (imgErr) {
            console.warn('스탬프 이미지 복원 건너뜀:', records[i].name, imgErr);
          }
        }
      } catch (err) {
        console.warn('IndexedDB 접근 제한 감지 — 로컬 폴백 저장소로 전환합니다:', err);
        try {
          var raw = global.localStorage.getItem(LS_FALLBACK_KEY);
          var parsed = raw ? JSON.parse(raw) : [];
          _storageMode = 'localstorage';
          for (var j = 0; j < parsed.length; j++) {
            await hydrateCustomRecord(parsed[j]);
          }
        } catch (lsErr) {
          _storageMode = 'memory';
        }
      }
      await packReady;
      await syncWithServer();
      notifyListeners();
      return {
        storageMode: _storageMode,
        packCount: _packMap.size,
        groupCount: _groupMap.size,
        builtinCount: _builtinMap.size,
        customCount: _customMap.size
      };
    })();

    return _initPromise;
  }

  function readFileAsDataURL(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(reader.error || new Error('파일 읽기 오류')); };
      reader.readAsDataURL(file);
    });
  }

  async function pushCustomStampToServer(record) {
    var lan = MapShared.LanSync;
    if (!lan) return;
    await lan.init();
    if (!lan.isActive()) return;
    try {
      await global.fetch(lan.getApiBase() + '/api/stamps/' + encodeURIComponent(record.id), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'X-Updated-At': String(record.createdAt || Date.now())
        },
        body: JSON.stringify(record)
      });
    } catch (_) {}
  }

  async function syncWithServer() {
    var lan = MapShared.LanSync;
    if (!lan) return false;
    await lan.init();
    if (!lan.isActive()) return false;

    var manifest = await lan.fetchJson('/api/stamps');
    if (!manifest || !Array.isArray(manifest.items)) return false;

    var remoteIds = new Set();
    var changed = false;
    for (var i = 0; i < manifest.items.length; i++) {
      var id = manifest.items[i] && manifest.items[i].key;
      if (!id) continue;
      remoteIds.add(id);
      if (!_customMap.has(id)) {
        var rec = await lan.fetchJson('/api/stamps/' + encodeURIComponent(id));
        if (rec && rec.dataUrl) {
          try {
            if (_db && _storageMode === 'indexeddb') await idbPut(_db, rec);
            await hydrateCustomRecord(rec);
            changed = true;
          } catch (_) {}
        }
      }
    }

    var localEntries = Array.from(_customMap.values());
    for (var j = 0; j < localEntries.length; j++) {
      var st = localEntries[j];
      if (!remoteIds.has(st.id)) {
        await pushCustomStampToServer({
          id: st.id,
          name: st.name,
          category: st.category,
          width: st.width,
          height: st.height,
          createdAt: st.createdAt,
          dataUrl: st.dataUrl
        });
      }
    }

    if (changed) {
      if (_storageMode !== 'indexeddb') saveFallbackToLocalStorage();
      notifyListeners();
    }
    return true;
  }

  async function importCustomRecords(records) {
    await init();
    if (!Array.isArray(records)) return 0;
    var count = 0;
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (!r || !r.id || !r.dataUrl || _customMap.has(r.id)) continue;
      try {
        if (_db && _storageMode === 'indexeddb') await idbPut(_db, r);
        await hydrateCustomRecord(r);
        await pushCustomStampToServer(r);
        count++;
      } catch (_) {}
    }
    if (count > 0) {
      if (_storageMode !== 'indexeddb') saveFallbackToLocalStorage();
      notifyListeners();
    }
    return count;
  }

  /**
   * Registers one or multiple user PNG/image files into IndexedDB under a category
   */
  async function registerFiles(fileList, category) {
    await init();
    var validCat = STAMP_CATEGORIES.some(function (c) { return c.id === category; })
      ? category
      : 'prop';
    var files = Array.from(fileList || []).filter(function (f) {
      return f && (f.type.indexOf('image/') === 0 || /\.(png|webp|svg|gif|jpg|jpeg)$/i.test(f.name));
    });

    var added = [];
    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      var dataUrl = await readFileAsDataURL(file);
      var img = await loadImageFromDataUrl(dataUrl);
      var cleanName = file.name.replace(/\.[^.]+$/, '');
      var record = {
        id: 'custom-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
        name: cleanName,
        category: validCat,
        width: img.naturalWidth || 64,
        height: img.naturalHeight || 64,
        createdAt: Date.now() + i,
        dataUrl: dataUrl
      };

      if (_db && _storageMode === 'indexeddb') {
        await idbPut(_db, record);
      }
      var hydrated = await hydrateCustomRecord(record);
      await pushCustomStampToServer(record);
      if (_storageMode !== 'indexeddb') {
        saveFallbackToLocalStorage();
      }
      added.push(hydrated);
    }

    if (added.length > 0) {
      notifyListeners();
    }
    return added;
  }

  async function deleteCustomStamp(id) {
    await init();
    if (!_customMap.has(id)) return false;
    _customMap.delete(id);
    if (_db && _storageMode === 'indexeddb') {
      await idbDelete(_db, id);
    } else {
      saveFallbackToLocalStorage();
    }
    var lan = MapShared.LanSync;
    if (lan && lan.isActive()) {
      try {
        await global.fetch(lan.getApiBase() + '/api/stamps/' + encodeURIComponent(id), { method: 'DELETE' });
      } catch (_) {}
    }
    notifyListeners();
    return true;
  }

  function getCategories() {
    return STAMP_CATEGORIES.slice();
  }

  function getStampById(id) {
    hydrateBuiltins();
    if (!id) return null;
    if (typeof id === 'string' && id.indexOf('group:') === 0) {
      var grp = _groupMap.get(id.slice(6));
      return grp && grp.variants.length > 0 ? grp.variants[0] : null;
    }
    return _customMap.get(id) || _packMap.get(id) || _builtinMap.get(id) || null;
  }

  function getGroupById(groupId) {
    hydrateBuiltins();
    if (!groupId) return null;
    var clean = groupId.indexOf('group:') === 0 ? groupId.slice(6) : groupId;
    return _groupMap.get(clean) || null;
  }

  function getGroupVariants(groupId) {
    var grp = getGroupById(groupId);
    return grp ? grp.variants.slice() : [];
  }

  /**
   * Resolves either a concrete stamp ID or a variant group ID ('group:aoa-mnt-lrg')
   * into a concrete stamp entry, cycling randomly without immediate repeats for groups.
   */
  function resolveStamp(idOrGroupId) {
    hydrateBuiltins();
    if (!idOrGroupId) return null;
    if (typeof idOrGroupId === 'string' && idOrGroupId.indexOf('group:') === 0) {
      var gKey = idOrGroupId.slice(6);
      var grp = _groupMap.get(gKey);
      if (!grp || grp.variants.length === 0) return null;
      var len = grp.variants.length;
      if (len === 1) return grp.variants[0];
      var lastIdx = _lastPickedByGroup.has(gKey) ? _lastPickedByGroup.get(gKey) : -1;
      var idx = Math.floor(Math.random() * len);
      if (idx === lastIdx) {
        idx = (idx + 1 + Math.floor(Math.random() * (len - 1))) % len;
      }
      _lastPickedByGroup.set(gKey, idx);
      return grp.variants[idx];
    }
    return getStampById(idOrGroupId);
  }

  function getAllStamps(filter) {
    hydrateBuiltins();
    filter = filter || {};
    var list = [];
    _customMap.forEach(function (s) { list.push(s); });
    _packMap.forEach(function (s) { list.push(s); });
    _builtinMap.forEach(function (s) { list.push(s); });

    if (filter.category && filter.category !== 'all') {
      list = list.filter(function (s) { return s.category === filter.category; });
    }
    if (filter.pack && filter.pack !== 'all') {
      list = list.filter(function (s) { return s.pack === filter.pack; });
    }
    if (filter.onlyCustom) {
      list = list.filter(function (s) { return s.isCustom; });
    }
    return list;
  }

  /**
   * Returns palette cards either grouped by variant sets ('grouped') or flat ('all').
   */
  function getPaletteItems(filter) {
    hydrateBuiltins();
    filter = filter || {};
    var viewMode = filter.viewMode || 'grouped';
    if (viewMode === 'all') {
      return getAllStamps(filter);
    }

    var list = [];
    _customMap.forEach(function (s) { list.push(s); });

    var seenGroups = new Set();
    _packMap.forEach(function (s) {
      if (s.groupId) {
        if (!seenGroups.has(s.groupId)) {
          seenGroups.add(s.groupId);
          var grp = _groupMap.get(s.groupId);
          if (grp) {
            list.push({
              id: grp.id,
              groupId: grp.groupId,
              name: grp.name,
              category: grp.category,
              pack: grp.pack,
              builderHint: grp.builderHint,
              upright: grp.upright,
              width: grp.width,
              height: grp.height,
              isGroup: true,
              isPack: true,
              isCustom: false,
              variantCount: grp.variants.length,
              thumbUrl: grp.thumbUrl
            });
          }
        }
      } else {
        list.push(s);
      }
    });

    _builtinMap.forEach(function (s) { list.push(s); });

    if (filter.category && filter.category !== 'all') {
      list = list.filter(function (s) { return s.category === filter.category; });
    }
    if (filter.pack && filter.pack !== 'all') {
      list = list.filter(function (s) { return s.pack === filter.pack; });
    }
    return list;
  }

  function getStorageStatus() {
    hydrateBuiltins();
    return {
      mode: _storageMode,
      packCount: _packMap.size,
      groupCount: _groupMap.size,
      builtinCount: _builtinMap.size,
      customCount: _customMap.size
    };
  }

  function onChange(callback) {
    if (typeof callback === 'function') {
      _changeListeners.push(callback);
    }
    return function unsubscribe() {
      var idx = _changeListeners.indexOf(callback);
      if (idx >= 0) _changeListeners.splice(idx, 1);
    };
  }

  /* --------------------------------------------------------------------------
   * 5. Stamp Scatter Jitter Calculation & Direct Canvas Rendering
   *    Implements Scale Jitter, Rotation Jitter, Keep Height, Shadow & Ink Mode
   * -------------------------------------------------------------------------- */
  function computeScatterTransform(stamp, baseSize, scatterOpts, rngFn) {
    scatterOpts = scatterOpts || {};
    var rand = typeof rngFn === 'function' ? rngFn : Math.random;
    var scaleJitter = Math.max(0, Math.min(0.85, scatterOpts.scaleJitter || 0));
    var rotationJitter = Math.max(0, Math.min(1.0, scatterOpts.rotationJitter || 0));
    var keepHeight = scatterOpts.keepHeight !== undefined ? !!scatterOpts.keepHeight : true;
    var baseRotation = scatterOpts.rotation || 0;

    var scaleFactor = 1.0 + (rand() * 2 - 1) * scaleJitter;
    var targetW = Math.max(6, (baseSize || 48) * scaleFactor);

    var aspect = (stamp && stamp.width > 0) ? (stamp.height / stamp.width) : 1.0;
    var targetH;
    if (keepHeight) {
      // Preserves exact original height-to-width ratio
      targetH = targetW * aspect;
    } else {
      // Independent subtle vertical variation when Keep Height is turned off
      var yVar = 1.0 + (rand() * 2 - 1) * Math.max(0.18, scaleJitter * 0.75);
      targetH = targetW * aspect * yVar;
    }

    // Upright stamps (e.g., mountains/banners) limit tilt slightly unless user cranks jitter high
    var maxAngle = (stamp && stamp.upright && rotationJitter < 0.5)
      ? Math.PI * 0.22 * (rotationJitter / 0.5)
      : Math.PI * rotationJitter;
    var angle = baseRotation + (rand() * 2 - 1) * maxAngle;

    return {
      width: targetW,
      height: targetH,
      rotation: angle,
      scaleFactor: scaleFactor,
      keepHeight: keepHeight
    };
  }

  /**
   * Draws a stamp centered at (x, y) on ctx
   * options: { width, height, size, keepHeight, rotation, opacity, styleMode: 'color'|'ink', shadow: { dx, dy, blur, color } }
   */
  function drawStamp(ctx, stampOrId, x, y, options) {
    var stamp = typeof stampOrId === 'string' ? getStampById(stampOrId) : stampOrId;
    if (!stamp || !ctx) return false;

    options = options || {};
    var ink = options.styleMode === 'ink';
    var keepHeight = options.keepHeight !== undefined ? !!options.keepHeight : true;
    var aspect = stamp.width > 0 ? stamp.height / stamp.width : 1;

    var drawW = options.width || options.size || stamp.width || 48;
    var drawH = options.height || (keepHeight ? drawW * aspect : drawW);
    var rot = options.rotation || 0;
    var opacity = options.opacity !== undefined ? options.opacity : 1;

    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    if (opacity < 1) ctx.globalAlpha *= opacity;

    if (options.shadow && options.shadow.enabled) {
      ctx.shadowOffsetX = options.shadow.dx || 4;
      ctx.shadowOffsetY = options.shadow.dy || 5;
      ctx.shadowBlur = options.shadow.blur !== undefined ? options.shadow.blur : 4;
      ctx.shadowColor = options.shadow.color || (ink ? 'rgba(0,0,0,0.35)' : 'rgba(6, 10, 18, 0.52)');
    }

    if ((stamp.isCustom || stamp.isPack) && stamp.img) {
      if (stamp.img.complete && stamp.img.naturalWidth > 0) {
        if (ink && !stamp.inkCanvas) {
          stamp.inkCanvas = buildInkVersionCanvas(stamp.img);
        }
        var source = ink && stamp.inkCanvas ? stamp.inkCanvas : stamp.img;
        ctx.drawImage(source, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
      }
    } else if (typeof stamp.draw === 'function') {
      var sx = drawW / stamp.width;
      var sy = drawH / stamp.height;
      ctx.scale(sx, sy);
      stamp.draw(ctx, stamp.width, stamp.height, ink);
    }

    ctx.restore();
    return true;
  }

  /* --------------------------------------------------------------------------
   * 6. Reusable Drag-and-Drop Helper for Builder Toolboxes
   * -------------------------------------------------------------------------- */
  function bindDropzone(dropzoneEl, fileInputEl, getCategoryFn, onRegisteredFn) {
    if (!dropzoneEl) return;

    dropzoneEl.addEventListener('click', function () {
      if (fileInputEl) fileInputEl.click();
    });

    ['dragenter', 'dragover'].forEach(function (evtName) {
      dropzoneEl.addEventListener(evtName, function (e) {
        e.preventDefault();
        e.stopPropagation();
        dropzoneEl.classList.add('is-dragover');
      });
    });

    ['dragleave', 'drop'].forEach(function (evtName) {
      dropzoneEl.addEventListener(evtName, function (e) {
        e.preventDefault();
        e.stopPropagation();
        dropzoneEl.classList.remove('is-dragover');
      });
    });

    dropzoneEl.addEventListener('drop', async function (e) {
      var files = e.dataTransfer && e.dataTransfer.files;
      if (files && files.length > 0) {
        var cat = typeof getCategoryFn === 'function' ? getCategoryFn() : 'prop';
        var added = await registerFiles(files, cat);
        if (typeof onRegisteredFn === 'function') onRegisteredFn(added);
      }
    });

    if (fileInputEl) {
      fileInputEl.addEventListener('change', async function () {
        if (fileInputEl.files && fileInputEl.files.length > 0) {
          var cat = typeof getCategoryFn === 'function' ? getCategoryFn() : 'prop';
          var added = await registerFiles(fileInputEl.files, cat);
          fileInputEl.value = '';
          if (typeof onRegisteredFn === 'function') onRegisteredFn(added);
        }
      });
    }
  }

  /* --------------------------------------------------------------------------
   * Export to window.MapShared.StampDB
   * -------------------------------------------------------------------------- */
  MapShared.StampDB = {
    CATEGORIES: STAMP_CATEGORIES,
    init: init,
    getCategories: getCategories,
    getAllStamps: getAllStamps,
    getPaletteItems: getPaletteItems,
    getStampById: getStampById,
    getGroupById: getGroupById,
    getGroupVariants: getGroupVariants,
    resolveStamp: resolveStamp,
    getStorageStatus: getStorageStatus,
    registerFiles: registerFiles,
    importCustomRecords: importCustomRecords,
    syncWithServer: syncWithServer,
    deleteCustomStamp: deleteCustomStamp,
    onChange: onChange,
    computeScatterTransform: computeScatterTransform,
    drawStamp: drawStamp,
    bindDropzone: bindDropzone
  };
})(window);
