/* ============================================================================
 * MapBuilder Suite — High-Res PNG & WorldStudio (.wsmap.json) Bridge (wsmap-bridge.js)
 * Global Namespace: window.MapShared.WsMapBridge (+ Viewport & Toast utilities)
 * Offline file:// safe (Blob download & FileReader import, zero server required)
 * ============================================================================ */
(function (global) {
  'use strict';

  var MapShared = (global.MapShared = global.MapShared || {});

  var WSMAP_FORMAT = 'wsmap-v1';
  var WS_BUNDLE_FORMAT = 'WorldStudioMapBundle';
  var WS_BUNDLE_VERSION = 1;
  var WS_TARGET_URL_KEY = 'mb_worldstudio_url_v1';

  var DEFAULT_TRAVEL_MODES = [
    { id: 'walk', name: '도보', kmPerDay: 30 },
    { id: 'horse', name: '기마', kmPerDay: 65 },
    { id: 'ship', name: '범선', kmPerDay: 180 }
  ];

  /* --------------------------------------------------------------------------
   * 1. Helpers: Filename Sanitizer, Coordinate Normalization & Blob Download
   * -------------------------------------------------------------------------- */
  function sanitizeFilename(name, fallback) {
    var base = String(name || fallback || 'untitled-map').trim();
    base = base.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_');
    return base || fallback || 'untitled-map';
  }

  function roundCoord(n) {
    var v = Number(n);
    if (!isFinite(v)) return 0;
    var clamped = v < 0 ? 0 : v > 1 ? 1 : v;
    return Math.round(clamped * 10000) / 10000;
  }

  function toNormalizedPair(pt, canvasWidth, canvasHeight) {
    var x = Array.isArray(pt) ? pt[0] : pt.x;
    var y = Array.isArray(pt) ? pt[1] : pt.y;
    if (canvasWidth > 1 && canvasHeight > 1 && (x > 1.0001 || y > 1.0001)) {
      x = x / canvasWidth;
      y = y / canvasHeight;
    }
    return [roundCoord(x), roundCoord(y)];
  }

  function triggerBlobDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1500);
  }

  function canvasToBlobAsync(canvas, mimeType) {
    var mime = mimeType || 'image/png';
    return new Promise(function (resolve, reject) {
      if (canvas.toBlob) {
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob);
          else reject(new Error('캔버스 이미지 변환에 실패했습니다.'));
        }, mime);
      } else {
        try {
          var dataUrl = canvas.toDataURL(mime);
          var parts = dataUrl.split(',');
          var byteString = atob(parts[1]);
          var ab = new ArrayBuffer(byteString.length);
          var ia = new Uint8Array(ab);
          for (var i = 0; i < byteString.length; i++) {
            ia[i] = byteString.charCodeAt(i);
          }
          resolve(new Blob([ab], { type: mime }));
        } catch (err) {
          reject(err);
        }
      }
    });
  }

  /* --------------------------------------------------------------------------
   * 2. Offscreen High-Resolution Composite Renderer
   * -------------------------------------------------------------------------- */
  /**
   * Renders a clean composite canvas from:
   * - a single HTMLCanvasElement
   * - an array of HTMLCanvasElement or { canvas, visible, opacity }
   * - or a custom renderFn(ctx, exportWidth, exportHeight)
   */
  function renderCompositeCanvas(source, options) {
    options = options || {};
    var scaleMultiplier = Math.max(0.25, Math.min(4, Number(options.exportScale) || 1));
    var baseWidth = Number(options.width) || 0;
    var baseHeight = Number(options.height) || 0;

    if ((!baseWidth || !baseHeight) && source) {
      if (source instanceof HTMLCanvasElement) {
        baseWidth = source.width;
        baseHeight = source.height;
      } else if (Array.isArray(source) && source.length > 0) {
        var firstCanvas = source[0] instanceof HTMLCanvasElement ? source[0] : source[0].canvas;
        if (firstCanvas) {
          baseWidth = firstCanvas.width;
          baseHeight = firstCanvas.height;
        }
      }
    }

    baseWidth = baseWidth || 1600;
    baseHeight = baseHeight || 1200;

    var outWidth = Math.round(baseWidth * scaleMultiplier);
    var outHeight = Math.round(baseHeight * scaleMultiplier);

    var outCanvas = document.createElement('canvas');
    outCanvas.width = outWidth;
    outCanvas.height = outHeight;
    var ctx = outCanvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (options.backgroundColor) {
      ctx.fillStyle = options.backgroundColor;
      ctx.fillRect(0, 0, outWidth, outHeight);
    }

    if (typeof source === 'function') {
      ctx.save();
      source(ctx, outWidth, outHeight, scaleMultiplier);
      ctx.restore();
    } else if (source instanceof HTMLCanvasElement) {
      ctx.drawImage(source, 0, 0, outWidth, outHeight);
    } else if (Array.isArray(source)) {
      source.forEach(function (item) {
        if (!item) return;
        var layerCanvas = item instanceof HTMLCanvasElement ? item : item.canvas;
        var visible = item instanceof HTMLCanvasElement ? true : item.visible !== false;
        var opacity = item instanceof HTMLCanvasElement ? 1 : (item.opacity !== undefined ? item.opacity : 1);
        if (!visible || !layerCanvas || opacity <= 0) return;
        ctx.save();
        ctx.globalAlpha = opacity;
        ctx.drawImage(layerCanvas, 0, 0, outWidth, outHeight);
        ctx.restore();
      });
    }

    return outCanvas;
  }

  /**
   * Exports and downloads a standalone high-resolution PNG file
   */
  async function exportHighResPNG(source, options) {
    options = options || {};
    var composite = renderCompositeCanvas(source, options);
    var blob = await canvasToBlobAsync(composite, 'image/png');
    var filename = sanitizeFilename(options.title, 'map_export') + '.png';
    if (options.download !== false) {
      triggerBlobDownload(blob, filename);
    }
    return {
      canvas: composite,
      blob: blob,
      filename: filename,
      width: composite.width,
      height: composite.height
    };
  }

  /* --------------------------------------------------------------------------
   * 3. WorldStudio (.wsmap.json) Package Builder, Validator & Exporter
   * -------------------------------------------------------------------------- */
  function normalizePins(pins, canvasWidth, canvasHeight) {
    if (!Array.isArray(pins)) return [];
    return pins.map(function (pin, idx) {
      var pair = toNormalizedPair({ x: pin.x, y: pin.y }, canvasWidth, canvasHeight);
      return {
        name: String(pin.name || ('거점 ' + (idx + 1))),
        x: pair[0],
        y: pair[1],
        pinType: String(pin.pinType || 'landmark'),
        tag: String(pin.tag || '일반')
      };
    });
  }

  function normalizePolygons(polygons, canvasWidth, canvasHeight) {
    if (!Array.isArray(polygons)) return [];
    return polygons
      .filter(function (poly) { return poly && Array.isArray(poly.points) && poly.points.length >= 3; })
      .map(function (poly, idx) {
        return {
          name: String(poly.name || ('영역 ' + (idx + 1))),
          layer: String(poly.layer || 'climate'),
          points: poly.points.map(function (pt) {
            return toNormalizedPair(pt, canvasWidth, canvasHeight);
          })
        };
      });
  }

  /**
   * Builds a WorldStudio-compliant wsmap-v1 JSON object
   */
  function buildWsMapPackage(config) {
    config = config || {};
    var builderType = config.builderType === 'town' ? 'town' : 'terrain';
    var title = String(config.title || (builderType === 'terrain' ? '신규 대륙 지도' : '신규 마을 지도')).trim();

    var scaleObj = config.scale || {};
    var defaultW = builderType === 'terrain' ? 20000 : 0.5;
    var defaultH = builderType === 'terrain' ? 15000 : 0.4;
    var scale = {
      width: Number(scaleObj.width) > 0 ? Number(scaleObj.width) : defaultW,
      height: Number(scaleObj.height) > 0 ? Number(scaleObj.height) : defaultH,
      unit: scaleObj.unit === 'm' ? 'm' : 'km'
    };

    var imageDataUrl = config.imageDataUrl;
    var cw = Number(config.canvasWidth) || 0;
    var ch = Number(config.canvasHeight) || 0;

    if (!imageDataUrl && config.source) {
      var composite = renderCompositeCanvas(config.source, {
        width: cw || undefined,
        height: ch || undefined,
        exportScale: config.exportScale || 1,
        backgroundColor: config.backgroundColor
      });
      cw = cw || composite.width;
      ch = ch || composite.height;
      imageDataUrl = composite.toDataURL('image/png');
    }

    var pkg = {
      format: WSMAP_FORMAT,
      builderType: builderType,
      title: title,
      scale: scale,
      imageDataUrl: imageDataUrl || '',
      presetPins: normalizePins(config.presetPins, cw, ch),
      presetPolygons: normalizePolygons(config.presetPolygons, cw, ch)
    };

    // Optional pure terrain field payload for Terrain -> Town sub-region high-res cropping
    if (config.terrainField && typeof config.terrainField === 'object') {
      pkg.terrainField = config.terrainField;
    }

    return pkg;
  }

  /* --------------------------------------------------------------------------
   * 3b. Pure Terrain Field Codec & Sub-Region Cropper (Terrain -> Town Bridge)
   *     Allows TownBuilder to load a clean slice of TerrainBuilder's coastline,
   *     elevation, biomes, and rivers without blurry macro labels or icons.
   * -------------------------------------------------------------------------- */
  function uint8ToBase64(u8) {
    var CHUNK = 0x8000;
    var parts = [];
    for (var i = 0; i < u8.length; i += CHUNK) {
      parts.push(String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK)));
    }
    return btoa(parts.join(''));
  }

  function base64ToUint8(b64) {
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  function encodeTerrainField(params) {
    var gw = params.gridWidth;
    var gh = params.gridHeight;
    var elev = params.elevGrid;     // Float32Array [0..1]
    var biome = params.biomeIdGrid; // Uint8Array
    var seaLevel = params.seaLevel !== undefined ? params.seaLevel : 0.40;

    // Downsample by 2x if grid is large (e.g. 800x600 -> 400x300) to keep .wsmap.json nimble
    var step = gw >= 700 ? 2 : 1;
    var sw = Math.floor(gw / step);
    var sh = Math.floor(gh / step);

    var u16 = new Uint16Array(sw * sh);
    var b8 = new Uint8Array(sw * sh);

    for (var y = 0; y < sh; y++) {
      var sy = y * step;
      for (var x = 0; x < sw; x++) {
        var sx = x * step;
        var srcIdx = sy * gw + sx;
        var dstIdx = y * sw + x;
        var ev = elev[srcIdx];
        ev = ev < 0 ? 0 : ev > 1 ? 1 : ev;
        u16[dstIdx] = Math.round(ev * 65535);
        b8[dstIdx] = biome ? biome[srcIdx] : 1;
      }
    }

    var u16Bytes = new Uint8Array(u16.buffer);
    return {
      version: 1,
      gridWidth: sw,
      gridHeight: sh,
      seaLevel: seaLevel,
      elevB64: uint8ToBase64(u16Bytes),
      biomeB64: uint8ToBase64(b8),
      rivers: Array.isArray(params.rivers) ? params.rivers : [],
      cleanPreviewDataUrl: params.cleanPreviewDataUrl || ''
    };
  }

  function decodeTerrainField(field) {
    if (!field || !field.elevB64 || !field.gridWidth || !field.gridHeight) return null;
    var sw = field.gridWidth;
    var sh = field.gridHeight;
    var rawBytes = base64ToUint8(field.elevB64);
    var u16 = new Uint16Array(rawBytes.buffer, rawBytes.byteOffset, sw * sh);
    var elev = new Float32Array(sw * sh);
    for (var i = 0; i < u16.length; i++) {
      elev[i] = u16[i] / 65535;
    }
    var biome = field.biomeB64 ? base64ToUint8(field.biomeB64) : new Uint8Array(sw * sh);
    return {
      gridWidth: sw,
      gridHeight: sh,
      seaLevel: field.seaLevel !== undefined ? field.seaLevel : 0.40,
      elevGrid: elev,
      biomeIdGrid: biome,
      rivers: Array.isArray(field.rivers) ? field.rivers : [],
      cleanPreviewDataUrl: field.cleanPreviewDataUrl || ''
    };
  }

  function computeAspectGridDimensions(aspectRatio, baseArea) {
    var area = Number(baseArea) || 480000; // 800 * 600 default grid area
    var aspect = Math.max(0.22, Math.min(4.6, Number(aspectRatio) || (4 / 3)));
    var gw = Math.max(200, Math.min(1800, Math.round(Math.sqrt(area * aspect) / 4) * 4));
    var gh = Math.max(200, Math.min(1800, Math.round(Math.sqrt(area / aspect) / 4) * 4));
    return { gw: gw, gh: gh };
  }

  /**
   * Crops a normalized sub-rectangle { x, y, w, h } in [0..1] from decoded terrainField
   * and bilinearly resamples it to an aspect-matched grid (preserving total area ~ targetWidth*targetHeight)
   * so wide/tall sub-regions keep their exact shape in TownBuilder without stretching.
   */
  function cropTerrainSubRegion(decodedField, parentScale, cropRect, targetWidth, targetHeight) {
    var rx = Math.max(0, Math.min(0.98, Number(cropRect.x) || 0));
    var ry = Math.max(0, Math.min(0.98, Number(cropRect.y) || 0));
    var rw = Math.max(0.01, Math.min(1 - rx, Number(cropRect.w) || 0.1));
    var rh = Math.max(0.01, Math.min(1 - ry, Number(cropRect.h) || 0.1));

    var sw = decodedField.gridWidth;
    var sh = decodedField.gridHeight;
    var baseW = Number(targetWidth) || 800;
    var baseH = Number(targetHeight) || 600;
    var srcAspect = (sw > 0 && sh > 0) ? (sw / sh) : (4 / 3);
    if (parentScale && Number(parentScale.width) > 0 && Number(parentScale.height) > 0) {
      srcAspect = Number(parentScale.width) / Number(parentScale.height);
    }

    if (!cropRect.lockTargetGrid && (rw < 0.999 || rh < 0.999)) {
      var dims = computeAspectGridDimensions((rw / rh) * srcAspect, baseW * baseH);
      targetWidth = dims.gw;
      targetHeight = dims.gh;
    } else {
      targetWidth = baseW;
      targetHeight = baseH;
    }

    var outElev = new Float32Array(targetWidth * targetHeight);
    var outBiome = new Uint8Array(targetWidth * targetHeight);

    var srcElev = decodedField.elevGrid;
    var srcBiome = decodedField.biomeIdGrid;

    for (var ty = 0; ty < targetHeight; ty++) {
      var v = ry + (ty / Math.max(1, targetHeight - 1)) * rh;
      var fy = v * (sh - 1);
      var y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy)));
      var y1 = Math.min(sh - 1, y0 + 1);
      var wy = fy - y0;

      for (var tx = 0; tx < targetWidth; tx++) {
        var u = rx + (tx / Math.max(1, targetWidth - 1)) * rw;
        var fx = u * (sw - 1);
        var x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx)));
        var x1 = Math.min(sw - 1, x0 + 1);
        var wx = fx - x0;

        var e00 = srcElev[y0 * sw + x0];
        var e10 = srcElev[y0 * sw + x1];
        var e01 = srcElev[y1 * sw + x0];
        var e11 = srcElev[y1 * sw + x1];
        var eTop = e00 + (e10 - e00) * wx;
        var eBot = e01 + (e11 - e01) * wx;

        var dstIdx = ty * targetWidth + tx;
        outElev[dstIdx] = eTop + (eBot - eTop) * wy;

        var nearX = wx < 0.5 ? x0 : x1;
        var nearY = wy < 0.5 ? y0 : y1;
        outBiome[dstIdx] = srcBiome[nearY * sw + nearX];
      }
    }

    // Remap rivers intersecting or near the crop box into local [0..1] town coordinates
    var localRivers = [];
    (decodedField.rivers || []).forEach(function (rv) {
      if (!rv || !Array.isArray(rv.points) || rv.points.length < 2) return;
      var mapped = rv.points.map(function (pt) {
        var px = Array.isArray(pt) ? pt[0] : pt.nx;
        var py = Array.isArray(pt) ? pt[1] : pt.ny;
        return [(px - rx) / rw, (py - ry) / rh];
      });
      var anyNear = mapped.some(function (p) {
        return p[0] >= -0.15 && p[0] <= 1.15 && p[1] >= -0.15 && p[1] <= 1.15;
      });
      if (anyNear) {
        localRivers.push({
          widthScale: (rv.widthRatio || 0.004) / rw,
          tapered: rv.tapered !== false,
          points: mapped
        });
      }
    });

    // Compute real physical scale of the cropped town area
    var pWidth = (parentScale && Number(parentScale.width)) || 20000;
    var pHeight = (parentScale && Number(parentScale.height)) || 15000;
    var pUnit = (parentScale && parentScale.unit) || 'km';
    var subW = pWidth * rw;
    var subH = pHeight * rh;
    var outUnit = pUnit;

    if (pUnit === 'km' && subW < 1.5) {
      subW = Math.round(subW * 1000);
      subH = Math.round(subH * 1000);
      outUnit = 'm';
    } else {
      subW = Math.round(subW * 100) / 100;
      subH = Math.round(subH * 100) / 100;
    }

    return {
      width: targetWidth,
      height: targetHeight,
      seaLevel: decodedField.seaLevel,
      elevGrid: outElev,
      biomeIdGrid: outBiome,
      rivers: localRivers,
      scale: { width: subW, height: subH, unit: outUnit }
    };
  }

  /**
   * Validates either a WorldStudioMapBundle (v1) OR legacy wsmap-v1 package object
   */
  function validateWsMapPackage(pkg) {
    var errors = [];
    if (!pkg || typeof pkg !== 'object') {
      return { valid: false, errors: ['유효한 JSON 객체가 아닙니다.'] };
    }

    if (pkg.format === WS_BUNDLE_FORMAT) {
      if (!pkg.maps || typeof pkg.maps !== 'object') {
        errors.push('maps 객체(Record<mapId, MapObject>)가 누락되었습니다.');
      } else {
        var rKey = pkg.rootMapId || 'root';
        if (!pkg.maps[rKey]) {
          errors.push('maps["' + rKey + '"] 최상위 루트 지도가 없습니다.');
        }
      }
      if (!Array.isArray(pkg.pins)) {
        errors.push('pins 배열이 누락되었습니다.');
      }
      if (!Array.isArray(pkg.zones)) {
        errors.push('zones 배열이 누락되었습니다.');
      }
      if (!pkg.assets || typeof pkg.assets !== 'object') {
        errors.push('assets 이미지 맵이 누락되었습니다.');
      }
      return { valid: errors.length === 0, errors: errors };
    }

    if (pkg.format !== WSMAP_FORMAT) {
      errors.push('지원되지 않는 format 입니다: ' + pkg.format);
    }
    if (pkg.builderType !== 'terrain' && pkg.builderType !== 'town') {
      errors.push('builderType은 "terrain" 또는 "town"이어야 합니다.');
    }
    if (!pkg.scale || !(Number(pkg.scale.width) > 0) || !(Number(pkg.scale.height) > 0)) {
      errors.push('scale.width 및 scale.height는 0보다 큰 숫자여야 합니다.');
    }
    if (typeof pkg.imageDataUrl !== 'string' || pkg.imageDataUrl.indexOf('data:image/') !== 0) {
      errors.push('imageDataUrl이 유효한 Base64 이미지 Data URL이 아닙니다.');
    }
    if (!Array.isArray(pkg.presetPins)) {
      errors.push('presetPins 배열이 누락되었습니다.');
    }
    if (!Array.isArray(pkg.presetPolygons)) {
      errors.push('presetPolygons 배열이 누락되었습니다.');
    }
    return {
      valid: errors.length === 0,
      errors: errors
    };
  }

  /**
   * Converts a single-map config into a WorldStudioMapBundle v1 JSON and downloads it
   */
  function exportWsMapJson(config) {
    config = config || {};
    var bundle = buildSingleConfigWorldStudioBundle(config);
    var check = validateWsMapPackage(bundle);
    if (!check.valid) {
      throw new Error('WorldStudioMapBundle 검증 실패: ' + check.errors.join(', '));
    }

    var jsonText = JSON.stringify(bundle, null, 2);
    var blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    var rootObj = bundle.maps[bundle.rootMapId || 'root'] || {};
    var filename = sanitizeFilename(rootObj.name || config.title, 'worldstudio_map') + '.wsmap.json';

    if (config.download !== false) {
      triggerBlobDownload(blob, filename);
    }

    return {
      pkg: bundle,
      bundle: bundle,
      jsonText: jsonText,
      filename: filename,
      byteSize: blob.size
    };
  }

  /**
   * Parses and hydrates a .wsmap.json File or JSON string (supports BOTH WorldStudioMapBundle & wsmap-v1)
   */
  function readTextFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(reader.error || new Error('.wsmap.json 파일 읽기 실패')); };
      reader.readAsText(file, 'utf-8');
    });
  }

  function decodeImage(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('패키지 내장 PNG 디코딩 실패')); };
      img.src = dataUrl;
    });
  }

  function convertBundleToCompatPkg(bundle, targetMapId) {
    var rId = targetMapId || bundle.rootMapId || 'root';
    var mapObj = (bundle.maps && bundle.maps[rId]) || {};
    var imgUrl = (bundle.assets && bundle.assets[mapObj.imageId]) || '';
    var mbSrc = (bundle.mapBuilderSource && bundle.mapBuilderSource.maps && bundle.mapBuilderSource.maps[rId]) || bundle.mapBuilderSource || {};

    var mapPins = (bundle.pins || [])
      .filter(function (p) { return p.mapId === rId; })
      .map(function (p) {
        return {
          id: p.id,
          portalId: p.portalId || (p.type === 'portal' && p.targetMapId ? String(p.targetMapId).replace(/^town_portal_/, '') : undefined),
          targetMapId: p.targetMapId || null,
          name: p.name || '거점',
          x: roundCoord(p.x),
          y: roundCoord(p.y),
          pinType: p.type === 'portal' ? 'portal' : 'landmark',
          tag: Array.isArray(p.tags) && p.tags.length > 0 ? p.tags.join(', ') : '일반',
          tags: Array.isArray(p.tags) ? p.tags : [],
          climate: p.climate || '',
          linkedCharacterIds: Array.isArray(p.linkedCharacterIds) ? p.linkedCharacterIds : [],
          linkedEventIds: Array.isArray(p.linkedEventIds) ? p.linkedEventIds : [],
          linkedPinIds: Array.isArray(p.linkedPinIds) ? p.linkedPinIds : [],
          body: p.body || '',
          cropRect: p.cropRect || null,
          createdAt: p.createdAt || undefined
        };
      });

    var mapZones = (bundle.zones || []).filter(function (z) { return z.mapId === rId; });
    var polygons = [];
    var routes = [];
    var tectonicGuides = [];

    mapZones.forEach(function (z) {
      var ptsArr = Array.isArray(z.points) ? z.points.map(function (pt) {
        return Array.isArray(pt) ? [roundCoord(pt[0]), roundCoord(pt[1])] : [roundCoord(pt.x), roundCoord(pt.y)];
      }) : [];
      if (z.layer === 'tectonic') {
        tectonicGuides.push({
          id: z.id,
          name: z.name,
          type: (z.color && z.color.toLowerCase() === '#56b6c2') ? 'divergent' : 'convergent',
          color: z.color || '#e06c75',
          points: ptsArr
        });
      } else if (z.layer === 'route' || z.shapeType === 'polyline') {
        routes.push({
          id: z.id,
          name: z.name || '이동 루트',
          style: z.routeStyle || 'road',
          color: z.color || '#6fa3eb',
          widthPx: z.widthPx || 3.0,
          description: z.description || '',
          points: ptsArr
        });
      } else {
        polygons.push({
          id: z.id,
          name: z.name || '영역',
          layer: z.layer === 'territory' || z.layer === 'faction' ? 'territory' : 'climate',
          color: z.color || (z.layer === 'territory' ? '#d4a853' : '#56b6c2'),
          opacity: z.opacity !== undefined ? z.opacity : 0.25,
          description: z.description || '',
          points: ptsArr
        });
      }
    });

    return {
      format: WS_BUNDLE_FORMAT,
      isBundle: true,
      bundle: bundle,
      builderType: mbSrc.builderType || (mapObj.unit === 'm' ? 'town' : 'terrain'),
      title: mapObj.name || '불러온 지도',
      scale: {
        width: Number(mapObj.widthKm) || 20000,
        height: Number(mapObj.heightKm) || 15000,
        unit: mapObj.unit === 'm' ? 'm' : 'km'
      },
      imageDataUrl: imgUrl,
      presetPins: mapPins,
      presetPolygons: polygons,
      routes: routes,
      tectonicGuides: tectonicGuides,
      terrainField: mbSrc.terrainField || null
    };
  }

  async function importWsMapData(fileOrJsonString) {
    var rawText = typeof fileOrJsonString === 'string'
      ? fileOrJsonString
      : await readTextFile(fileOrJsonString);
    var parsed = JSON.parse(rawText);
    var validation = validateWsMapPackage(parsed);
    if (!validation.valid) {
      throw new Error(validation.errors.join(' / '));
    }

    var compatPkg = parsed.format === WS_BUNDLE_FORMAT
      ? convertBundleToCompatPkg(parsed)
      : parsed;

    var img = compatPkg.imageDataUrl ? await decodeImage(compatPkg.imageDataUrl) : null;
    return {
      pkg: compatPkg,
      bundle: parsed.format === WS_BUNDLE_FORMAT ? parsed : null,
      isBundle: parsed.format === WS_BUNDLE_FORMAT,
      image: img,
      naturalWidth: img ? (img.naturalWidth || img.width) : 1600,
      naturalHeight: img ? (img.naturalHeight || img.height) : 1200
    };
  }

  function promptImportWsMap(onLoaded, onError) {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.wsmap.json,application/json';
    input.style.display = 'none';
    document.body.appendChild(input);

    input.addEventListener('change', async function () {
      var file = input.files && input.files[0];
      document.body.removeChild(input);
      if (!file) return;
      try {
        var result = await importWsMapData(file);
        if (typeof onLoaded === 'function') onLoaded(result, file);
      } catch (err) {
        if (typeof onError === 'function') onError(err);
        else console.error(err);
      }
    });

    input.click();
  }

  /* --------------------------------------------------------------------------
   * 4. Shared Cartographic Scale Bar & Pan/Zoom Viewport Controller
   *    Supports PC Mouse/Wheel/Space-Pan + iPad Two-Finger Touch Pan/Pinch
   * -------------------------------------------------------------------------- */
  function computeScaleBar(mapRealWidth, unit, canvasPixelWidth, zoom, targetPx) {
    var desiredPx = targetPx || 110;
    var pxPerRealUnit = (canvasPixelWidth * zoom) / Math.max(1e-6, mapRealWidth);
    var rawUnits = desiredPx / Math.max(1e-9, pxPerRealUnit);

    var exp = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, rawUnits))));
    var steps = [1, 2, 5, 10];
    var niceUnits = exp;
    for (var i = 0; i < steps.length; i++) {
      if (steps[i] * exp >= rawUnits * 0.7) {
        niceUnits = steps[i] * exp;
        break;
      }
    }

    var barPx = Math.max(36, Math.round(niceUnits * pxPerRealUnit));
    var displayVal = niceUnits;
    var displayUnit = unit || 'km';

    if (displayUnit === 'km' && niceUnits < 1) {
      displayVal = Math.round(niceUnits * 1000);
      displayUnit = 'm';
    } else if (niceUnits >= 1000) {
      displayVal = niceUnits.toLocaleString('ko-KR');
    } else {
      displayVal = Number(niceUnits.toFixed(2)).toString();
    }

    return {
      widthPx: barPx,
      value: niceUnits,
      label: displayVal + ' ' + displayUnit
    };
  }

  /* --------------------------------------------------------------------------
   * 4b. Apple Pencil / Touch Palm-Rejection Preferences (MapShared.InputPrefs)
   *     When Pencil Mode is ON: Apple Pencil ('pen') & Mouse draw normally,
   *     while 1-finger Touch ('touch') pans the canvas (zero palm/finger marks!).
   * -------------------------------------------------------------------------- */
  var InputPrefs = (function () {
    var PREF_KEY = 'MapBuilder_PencilOnlyMode_v1';
    var _saved = null;
    try { _saved = global.localStorage.getItem(PREF_KEY); } catch (_) {}
    var _pencilOnly = _saved === '1';
    var _userExplicitlyToggled = (_saved === '0' || _saved === '1');
    var _listeners = [];

    function notify() {
      _listeners.forEach(function (fn) {
        try { fn(_pencilOnly); } catch (_) {}
      });
    }

    function setPencilOnly(val, fromAutoDetect) {
      var next = !!val;
      if (!fromAutoDetect) {
        _userExplicitlyToggled = true;
        try { global.localStorage.setItem(PREF_KEY, next ? '1' : '0'); } catch (_) {}
      }
      if (_pencilOnly !== next) {
        _pencilOnly = next;
        notify();
      }
    }

    function notifyPenDetected() {
      if (!_pencilOnly && !_userExplicitlyToggled) {
        setPencilOnly(true, true);
        try { global.localStorage.setItem(PREF_KEY, '1'); } catch (_) {}
        showToast('애플펜슬 감지됨 — [펜슬 전용 모드]가 켜졌습니다 (손가락 1개 = 화면 이동)', 'info', 2600);
      }
    }

    function bindToggleButton(btnEl) {
      if (!btnEl) return;
      function syncBtn() {
        btnEl.classList.toggle('active', _pencilOnly);
        btnEl.textContent = _pencilOnly ? '펜슬 전용 ON' : '펜슬 전용';
      }
      syncBtn();
      btnEl.addEventListener('click', function () {
        setPencilOnly(!_pencilOnly, false);
        showToast(_pencilOnly
          ? '펜슬 전용 ON: 펜슬로 그리고 손가락 1개로 화면을 이동합니다.'
          : '펜슬 전용 OFF: 손가락 터치로도 직접 그릴 수 있습니다.', 'info', 2200);
      });
      _listeners.push(syncBtn);
    }

    return {
      isPencilOnly: function () { return _pencilOnly; },
      setPencilOnly: setPencilOnly,
      notifyPenDetected: notifyPenDetected,
      bindToggleButton: bindToggleButton,
      onChange: function (fn) { if (typeof fn === 'function') _listeners.push(fn); }
    };
  })();

  function createViewportController(viewportEl, stageEl, options) {
    options = options || {};
    var state = {
      zoom: options.initialZoom || 0.75,
      minZoom: options.minZoom || 0.18,
      maxZoom: options.maxZoom || 5.0,
      panX: 0,
      panY: 0,
      canvasWidth: options.canvasWidth || 1200,
      canvasHeight: options.canvasHeight || 900,
      spacePressed: false,
      isPanning: false
    };

    var activePointers = new Map();
    var lastPanClient = { x: 0, y: 0 };
    var lastPinchDist = 0;
    var lastPinchCenter = null;

    function applyTransform() {
      if (stageEl) {
        stageEl.style.transform =
          'translate(' + state.panX.toFixed(2) + 'px, ' + state.panY.toFixed(2) + 'px) scale(' + state.zoom.toFixed(4) + ')';
      }
      if (typeof options.onTransform === 'function') {
        options.onTransform(state);
      }
    }

    function fitToViewport(padding) {
      var pad = padding !== undefined ? padding : 44;
      var rect = viewportEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      var zx = (rect.width - pad * 2) / state.canvasWidth;
      var zy = (rect.height - pad * 2) / state.canvasHeight;
      state.zoom = Math.max(state.minZoom, Math.min(state.maxZoom, Math.min(zx, zy)));
      state.panX = (rect.width - state.canvasWidth * state.zoom) * 0.5;
      state.panY = (rect.height - state.canvasHeight * state.zoom) * 0.5;
      applyTransform();
    }

    function zoomAtClientPoint(clientX, clientY, newZoom) {
      var rect = viewportEl.getBoundingClientRect();
      var vx = clientX - rect.left;
      var vy = clientY - rect.top;
      var clamped = Math.max(state.minZoom, Math.min(state.maxZoom, newZoom));
      var worldX = (vx - state.panX) / state.zoom;
      var worldY = (vy - state.panY) / state.zoom;
      state.zoom = clamped;
      state.panX = vx - worldX * state.zoom;
      state.panY = vy - worldY * state.zoom;
      applyTransform();
    }

    function clientToWorld(clientX, clientY) {
      var rect = viewportEl.getBoundingClientRect();
      var vx = clientX - rect.left;
      var vy = clientY - rect.top;
      var wx = (vx - state.panX) / state.zoom;
      var wy = (vy - state.panY) / state.zoom;
      return {
        x: wx,
        y: wy,
        nx: wx / state.canvasWidth,
        ny: wy / state.canvasHeight,
        inside: wx >= 0 && wy >= 0 && wx <= state.canvasWidth && wy <= state.canvasHeight
      };
    }

    // Wheel Zoom
    viewportEl.addEventListener('wheel', function (e) {
      e.preventDefault();
      var factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomAtClientPoint(e.clientX, e.clientY, state.zoom * factor);
    }, { passive: false });

    // Spacebar Pan Support
    global.addEventListener('keydown', function (e) {
      if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement && document.activeElement.tagName)) {
        state.spacePressed = true;
        viewportEl.classList.add('is-panning');
      }
    });
    global.addEventListener('keyup', function (e) {
      if (e.code === 'Space') {
        state.spacePressed = false;
        if (!state.isPanning) viewportEl.classList.remove('is-panning');
      }
    });

    // Suppress browser context menu on right-click pan inside viewport
    viewportEl.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });

    // Pointer Events for Pan & Two-Finger Touch Pinch-Zoom + Apple Pencil Palm Rejection
    viewportEl.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'pen') {
        InputPrefs.notifyPenDetected();
      }
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pointerType: e.pointerType });

      if (activePointers.size === 2) {
        var pts = Array.from(activePointers.values());
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        lastPinchCenter = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
        state.isPanning = true;
        viewportEl.classList.add('is-panning');
        return;
      }

      // Inkarnate-style Pan: Middle-click (1), Right-click (2), Spacebar+drag, OR 1-finger touch when Pencil Mode is ON!
      var touchFingerPan = (e.pointerType === 'touch' && InputPrefs.isPencilOnly());
      var rightClickPan = e.button === 2 && !(typeof options.onRightClick === 'function' && options.onRightClick(clientToWorld(e.clientX, e.clientY), e));
      var shouldPan = e.button === 1 || rightClickPan || state.spacePressed || touchFingerPan ||
        (typeof options.shouldPan === 'function' && options.shouldPan(e));

      if (shouldPan) {
        state.isPanning = true;
        lastPanClient = { x: e.clientX, y: e.clientY };
        viewportEl.classList.add('is-panning');
        try { viewportEl.setPointerCapture(e.pointerId); } catch (_) {}
        return;
      }

      if (typeof options.onPointerDown === 'function') {
        options.onPointerDown(clientToWorld(e.clientX, e.clientY), e);
      }
    });

    viewportEl.addEventListener('pointermove', function (e) {
      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pointerType: e.pointerType });
      }

      if (activePointers.size === 2) {
        var pts = Array.from(activePointers.values());
        var dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        var center = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
        if (lastPinchCenter) {
          state.panX += center.x - lastPinchCenter.x;
          state.panY += center.y - lastPinchCenter.y;
        }
        if (lastPinchDist > 8 && dist > 8) {
          zoomAtClientPoint(center.x, center.y, state.zoom * (dist / lastPinchDist));
        } else {
          applyTransform();
        }
        lastPinchDist = dist;
        lastPinchCenter = center;
        return;
      }

      if (state.isPanning && activePointers.size === 1) {
        state.panX += e.clientX - lastPanClient.x;
        state.panY += e.clientY - lastPanClient.y;
        lastPanClient = { x: e.clientX, y: e.clientY };
        applyTransform();
        return;
      }

      if (typeof options.onPointerMove === 'function') {
        options.onPointerMove(clientToWorld(e.clientX, e.clientY), e);
      }
    });

    function handlePointerEnd(e) {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) {
        lastPinchDist = 0;
        lastPinchCenter = null;
      }
      if (state.isPanning && activePointers.size === 0) {
        state.isPanning = false;
        if (!state.spacePressed) viewportEl.classList.remove('is-panning');
        return;
      }
      if (typeof options.onPointerUp === 'function') {
        options.onPointerUp(clientToWorld(e.clientX, e.clientY), e);
      }
    }

    viewportEl.addEventListener('pointerup', handlePointerEnd);
    viewportEl.addEventListener('pointercancel', handlePointerEnd);

    return {
      state: state,
      fitToViewport: fitToViewport,
      zoomAtClientPoint: zoomAtClientPoint,
      setZoom: function (z) {
        var rect = viewportEl.getBoundingClientRect();
        zoomAtClientPoint(rect.left + rect.width * 0.5, rect.top + rect.height * 0.5, z);
      },
      setCanvasSize: function (w, h) {
        state.canvasWidth = w;
        state.canvasHeight = h;
        applyTransform();
      },
      clientToWorld: clientToWorld,
      applyTransform: applyTransform
    };
  }

  /* --------------------------------------------------------------------------
   * 5. Shared Non-Blocking Studio Toast Helper
   * -------------------------------------------------------------------------- */
  var _toastContainer = null;
  function showToast(message, type, durationMs) {
    if (!_toastContainer) {
      _toastContainer = document.querySelector('.mb-toast-container');
      if (!_toastContainer) {
        _toastContainer = document.createElement('div');
        _toastContainer.className = 'mb-toast-container';
        document.body.appendChild(_toastContainer);
      }
    }
    var toast = document.createElement('div');
    toast.className = 'mb-toast ' + (type || 'info');
    toast.textContent = message;
    _toastContainer.appendChild(toast);

    setTimeout(function () {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.22s ease';
      setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 240);
    }, durationMs || 2800);
  }

  /* --------------------------------------------------------------------------
   * 6. Lossless TypedArray Codec + Wi-Fi LAN Sync + IndexedDB AutoSave
   *    - Same Wi-Fi (MapBuilder.exe / server.js): real-time 2-way PC <-> iPad sync!
   *    - Outside / Offline / GitHub Pages / file://: 100% local IndexedDB + .mbpack/.wsmap!
   * -------------------------------------------------------------------------- */
  function bytesToBase64(u8) {
    var CHUNK = 0x8000;
    var parts = [];
    for (var i = 0; i < u8.length; i += CHUNK) {
      parts.push(String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK)));
    }
    return global.btoa(parts.join(''));
  }

  function base64ToBytes(b64) {
    var bin = global.atob(b64);
    var len = bin.length;
    var u8 = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
      u8[i] = bin.charCodeAt(i);
    }
    return u8;
  }

  function encodeRecordWithTypedArrays(val) {
    if (val === null || val === undefined) return val;
    if (val instanceof Float32Array) {
      return { __mbTA: 'f32', b64: bytesToBase64(new Uint8Array(val.buffer, val.byteOffset, val.byteLength)) };
    }
    if (val instanceof Uint8Array) {
      return { __mbTA: 'u8', b64: bytesToBase64(val) };
    }
    if (val instanceof Int16Array) {
      return { __mbTA: 'i16', b64: bytesToBase64(new Uint8Array(val.buffer, val.byteOffset, val.byteLength)) };
    }
    if (Array.isArray(val)) {
      return val.map(encodeRecordWithTypedArrays);
    }
    if (typeof val === 'object') {
      var out = {};
      Object.keys(val).forEach(function (k) {
        out[k] = encodeRecordWithTypedArrays(val[k]);
      });
      return out;
    }
    return val;
  }

  function decodeRecordWithTypedArrays(val) {
    if (val === null || val === undefined) return val;
    if (typeof val === 'object' && !Array.isArray(val) && val.__mbTA && typeof val.b64 === 'string') {
      var u8 = base64ToBytes(val.b64);
      if (val.__mbTA === 'f32') {
        var alignedF = u8.slice().buffer;
        return new Float32Array(alignedF);
      }
      if (val.__mbTA === 'i16') {
        var alignedI = u8.slice().buffer;
        return new Int16Array(alignedI);
      }
      return u8;
    }
    if (Array.isArray(val)) {
      return val.map(decodeRecordWithTypedArrays);
    }
    if (typeof val === 'object') {
      var out = {};
      Object.keys(val).forEach(function (k) {
        out[k] = decodeRecordWithTypedArrays(val[k]);
      });
      return out;
    }
    return val;
  }

  var LanSync = (function () {
    var _initPromise = null;
    var _active = false;
    var _serverInfo = { port: 0, lanUrls: [] };
    var _statusListeners = [];

    function getApiBase() {
      if (!global.location || global.location.protocol === 'file:') return '';
      return global.location.origin;
    }

    function notifyStatus() {
      var snap = getStatus();
      _statusListeners.forEach(function (fn) {
        try { fn(snap); } catch (_) {}
      });
    }

    function init() {
      if (_initPromise) return _initPromise;
      var base = getApiBase();
      if (!base || typeof global.fetch !== 'function') {
        _active = false;
        _initPromise = Promise.resolve(getStatus());
        return _initPromise;
      }

      _initPromise = new Promise(function (resolve) {
        var done = false;
        var timer = setTimeout(function () {
          if (!done) {
            done = true;
            _active = false;
            notifyStatus();
            resolve(getStatus());
          }
        }, 700);

        global.fetch(base + '/api/ping', { cache: 'no-store' })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (info) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            if (info && info.ok) {
              _active = true;
              _serverInfo = {
                port: info.port || 8787,
                lanUrls: Array.isArray(info.lanUrls) ? info.lanUrls : []
              };
            } else {
              _active = false;
            }
            notifyStatus();
            resolve(getStatus());
          })
          .catch(function () {
            if (done) return;
            done = true;
            clearTimeout(timer);
            _active = false;
            notifyStatus();
            resolve(getStatus());
          });
      });
      return _initPromise;
    }

    function getStatus() {
      return {
        active: _active,
        port: _serverInfo.port,
        lanUrls: _serverInfo.lanUrls.slice(),
        origin: getApiBase()
      };
    }

    async function fetchJson(path, opts) {
      await init();
      if (!_active) return null;
      try {
        var res = await global.fetch(getApiBase() + path, Object.assign({ cache: 'no-store' }, opts || {}));
        if (!res.ok) return null;
        return await res.json();
      } catch (_) {
        return null;
      }
    }

    async function pushExportedWsMap(filename, jsonText) {
      await init();
      if (!_active) return false;
      try {
        var res = await global.fetch(getApiBase() + '/api/export-wsmap', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'X-Filename': encodeURIComponent(filename)
          },
          body: jsonText
        });
        return !!(res && res.ok);
      } catch (_) {
        return false;
      }
    }

    var _infoModal = null;
    async function openInfoModal(onManualSyncDone) {
      var st = await init();
      if (!_infoModal) {
        _infoModal = document.createElement('div');
        _infoModal.className = 'mb-modal-backdrop';
        document.body.appendChild(_infoModal);
      }
      var lanUrlText = (st.lanUrls && st.lanUrls.length > 0)
        ? st.lanUrls.join('  /  ')
        : (st.origin || '로컬 오프라인 모드');

      _infoModal.innerHTML =
        '<div class="mb-modal" style="max-width:510px;">' +
          '<div class="mb-modal-header">' +
            '<h3 class="mb-modal-title">아이패드 · PC 동기화 및 단독 앱 안내</h3>' +
            '<button type="button" class="mb-icon-btn" id="lanModalCloseBtn">✕</button>' +
          '</div>' +
          '<div class="mb-modal-body" style="gap:12px; font-size:12.5px; line-height:1.6;">' +
            '<div class="mb-section" style="padding:12px; gap:6px;">' +
              '<div style="display:flex; justify-content:space-between; align-items:center;">' +
                '<strong style="color:' + (st.active ? '#6ee7b7' : '#fcd34d') + ';">' +
                  (st.active ? '● 같은 Wi-Fi 실시간 자동 동기화 연결됨' : '○ 단독 오프라인 모드 (기기 내부 저장소)') +
                '</strong>' +
                (st.active ? '<button type="button" class="mb-btn sm emerald" id="lanModalSyncNowBtn">지금 동기화 확인</button>' : '') +
              '</div>' +
              '<div class="mb-section-subtitle">' +
                (st.active
                  ? '아이패드 Safari에서 아래 주소로 접속하면 PC와 모든 대륙·하부 타운·커스텀 스탬프가 실시간 자동 동기화됩니다.'
                  : '집에서 PC와 자동 동기화하려면 PC 폴더의 <b>MapBuilder.exe</b>(또는 <code>node server.js</code>)를 실행하세요.') +
              '</div>' +
              (st.active
                ? '<div style="background:#090d14; border:1px solid var(--ik-border); padding:8px 10px; border-radius:6px; font-family:var(--font-mono); color:var(--ik-gold); user-select:text;">' + lanUrlText + '</div>'
                : '') +
            '</div>' +
            '<div class="mb-section" style="padding:12px; gap:6px;">' +
              '<strong style="color:#93c5fd;">외부에서 아이패드 단독 작업 시 (파일 이동)</strong>' +
              '<div class="mb-section-subtitle">' +
                '1) GitHub Pages 주소를 아이패드 Safari에서 열고 <b>[공유 → 홈 화면에 추가]</b>하면 인터넷 없이도 앱처럼 단독 작동합니다.<br/>' +
                '2) 외부에서 그린 뒤 상단의 <b>[백업 내보내기 (.mbpack)]</b> 또는 <b>[WorldStudio 연동 (.wsmap)]</b>으로 파일을 저장해 PC에서 <b>[백업 가져오기]</b>를 누르면 모든 레이어·하부 맵이 그대로 합쳐집니다.' +
              '</div>' +
            '</div>' +
            '<div class="mb-section" style="padding:12px; gap:6px;">' +
              '<strong style="color:#f5b942;">친구에게 앱 형태로 배포하기</strong>' +
              '<div class="mb-section-subtitle">' +
                '• <b>PC 친구</b>: <code>userdata</code> 폴더만 빼고 전체 폴더를 압축(.zip)해 주면, 친구가 압축 풀고 <b>MapBuilder.exe</b>만 더블클릭해 설치 없이 자기 기기 전용 앱으로 바로 실행합니다.<br/>' +
                '• <b>아이패드 친구</b>: GitHub Pages 링크에서 <b>[홈 화면에 추가]</b> 한 번만 누르면 친구 아이패드 내부 저장소에서만 도는 독립 앱으로 설치됩니다.' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="mb-modal-footer">' +
            '<button type="button" class="mb-btn primary" id="lanModalOkBtn">확인</button>' +
          '</div>' +
        '</div>';

      _infoModal.classList.add('open');
      var closeFn = function () { _infoModal.classList.remove('open'); };
      document.getElementById('lanModalCloseBtn').onclick = closeFn;
      document.getElementById('lanModalOkBtn').onclick = closeFn;
      var syncBtn = document.getElementById('lanModalSyncNowBtn');
      if (syncBtn) {
        syncBtn.onclick = async function () {
          syncBtn.disabled = true;
          syncBtn.textContent = '동기화 중...';
          await AutoSave.syncWithServer();
          if (MapShared.StampDB && MapShared.StampDB.syncWithServer) {
            await MapShared.StampDB.syncWithServer();
          }
          syncBtn.disabled = false;
          syncBtn.textContent = '동기화 완료!';
          showToast('PC 서버와 최신 지도 데이터를 동기화했습니다!', 'success');
          if (typeof onManualSyncDone === 'function') onManualSyncDone();
        };
      }
    }

    return {
      init: init,
      isActive: function () { return _active; },
      getStatus: getStatus,
      getApiBase: getApiBase,
      fetchJson: fetchJson,
      pushExportedWsMap: pushExportedWsMap,
      openInfoModal: openInfoModal,
      onStatusChange: function (fn) { if (typeof fn === 'function') _statusListeners.push(fn); }
    };
  })();

  var AutoSave = (function () {
    var DB_NAME = 'MapBuilderAutoSaveDB';
    var DB_VER = 1;
    var STORE = 'autosaves';
    var _dbPromise = null;
    var _initialSyncPromise = null;

    function getDB() {
      if (_dbPromise) return _dbPromise;
      _dbPromise = new Promise(function (resolve, reject) {
        if (!global.indexedDB) {
          reject(new Error('IndexedDB unavailable'));
          return;
        }
        var req;
        try {
          req = global.indexedDB.open(DB_NAME, DB_VER);
        } catch (e) {
          reject(e);
          return;
        }
        req.onupgradeneeded = function (ev) {
          var db = ev.target.result;
          if (!db.objectStoreNames.contains(STORE)) {
            db.createObjectStore(STORE, { keyPath: 'key' });
          }
        };
        req.onsuccess = function (ev) { resolve(ev.target.result); };
        req.onerror = function () { reject(req.error || new Error('AutoSave DB open failed')); };
      });
      return _dbPromise;
    }

    async function idbPutRaw(record) {
      var db = await getDB();
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readwrite');
        var store = tx.objectStore(STORE);
        var req = store.put(record);
        req.onsuccess = function () { resolve(record.updatedAt); };
        req.onerror = function () { reject(req.error); };
      });
    }

    async function idbGetRaw(key) {
      var db = await getDB();
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readonly');
        var store = tx.objectStore(STORE);
        var req = store.get(key);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error); };
      });
    }

    async function idbGetAllRaw() {
      var db = await getDB();
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readonly');
        var store = tx.objectStore(STORE);
        var req = store.getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
      });
    }

    async function idbDeleteRaw(key) {
      var db = await getDB();
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readwrite');
        var store = tx.objectStore(STORE);
        var req = store.delete(key);
        req.onsuccess = function () { resolve(true); };
        req.onerror = function () { reject(req.error); };
      });
    }

    async function pushKeyToServer(key, updatedAt, data) {
      await LanSync.init();
      if (!LanSync.isActive()) return false;
      try {
        var payload = JSON.stringify({
          key: key,
          updatedAt: updatedAt,
          data: encodeRecordWithTypedArrays(data)
        });
        var res = await global.fetch(LanSync.getApiBase() + '/api/autosave/' + encodeURIComponent(key), {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'X-Updated-At': String(updatedAt)
          },
          body: payload
        });
        return !!(res && res.ok);
      } catch (_) {
        return false;
      }
    }

    async function pullKeyFromServer(key) {
      var remote = await LanSync.fetchJson('/api/autosave/' + encodeURIComponent(key));
      if (!remote || !remote.data) return null;
      var decoded = {
        key: key,
        updatedAt: remote.updatedAt || Date.now(),
        data: decodeRecordWithTypedArrays(remote.data)
      };
      try { await idbPutRaw(decoded); } catch (_) {}
      return decoded;
    }

    /**
     * Bidirectional timestamp sync between local IndexedDB and PC Wi-Fi server.
     */
    async function syncWithServer() {
      await LanSync.init();
      if (!LanSync.isActive()) return { synced: false };

      var manifest = await LanSync.fetchJson('/api/autosave');
      if (!manifest || !Array.isArray(manifest.items)) return { synced: false };

      var localRecords = [];
      try { localRecords = await idbGetAllRaw(); } catch (_) {}

      var localMap = new Map();
      localRecords.forEach(function (r) { if (r && r.key) localMap.set(r.key, r); });

      var remoteMap = new Map();
      manifest.items.forEach(function (it) { if (it && it.key) remoteMap.set(it.key, it.updatedAt || 0); });

      // 1. Pull newer or missing keys from server
      var remoteEntries = Array.from(remoteMap.entries());
      for (var i = 0; i < remoteEntries.length; i++) {
        var rKey = remoteEntries[i][0];
        var rTs = remoteEntries[i][1];
        var loc = localMap.get(rKey);
        if (!loc || (rTs > (loc.updatedAt || 0) + 50)) {
          await pullKeyFromServer(rKey);
        }
      }

      // 2. Push newer local keys that aren't on server yet (migrates existing PC maps automatically!)
      for (var j = 0; j < localRecords.length; j++) {
        var lr = localRecords[j];
        if (!lr || !lr.key) continue;
        var sTs = remoteMap.has(lr.key) ? remoteMap.get(lr.key) : -1;
        if ((lr.updatedAt || 0) > sTs + 50) {
          await pushKeyToServer(lr.key, lr.updatedAt || Date.now(), lr.data);
        }
      }

      return { synced: true };
    }

    function ensureInitialSync() {
      if (!_initialSyncPromise) {
        _initialSyncPromise = syncWithServer().catch(function () { return { synced: false }; });
      }
      return _initialSyncPromise;
    }

    async function save(key, data, explicitUpdatedAt) {
      var ts = explicitUpdatedAt || Date.now();
      var record = { key: key, updatedAt: ts, data: data };
      try {
        await idbPutRaw(record);
      } catch (_) {}
      // Mirror to Wi-Fi LAN Server asynchronously (awaited so navigation saves cleanly!)
      await pushKeyToServer(key, ts, data);
      return ts;
    }

    async function load(key) {
      await ensureInitialSync();
      var localRec = null;
      try { localRec = await idbGetRaw(key); } catch (_) {}

      if (LanSync.isActive()) {
        // Quick check against server manifest in case the other device (iPad/PC) just saved!
        var manifest = await LanSync.fetchJson('/api/autosave');
        if (manifest && Array.isArray(manifest.items)) {
          var item = manifest.items.find(function (x) { return x.key === key; });
          if (item && (!localRec || item.updatedAt > (localRec.updatedAt || 0) + 50)) {
            var pulled = await pullKeyFromServer(key);
            if (pulled) return pulled;
          }
        }
      }
      return localRec;
    }

    async function clear(key) {
      try { await idbDeleteRaw(key); } catch (_) {}
      await LanSync.init();
      if (LanSync.isActive()) {
        try {
          await global.fetch(LanSync.getApiBase() + '/api/autosave/' + encodeURIComponent(key), { method: 'DELETE' });
        } catch (_) {}
      }
      return true;
    }

    return {
      save: save,
      load: load,
      clear: clear,
      getAllRaw: idbGetAllRaw,
      syncWithServer: syncWithServer
    };
  })();

  /* --------------------------------------------------------------------------
   * 7. Multi-Map Folder Hierarchy & Project Registry (MapShared.ProjectRegistry)
   *    Manages Main Continent Maps (folders) & their Child Sub-Maps (Portal Towns)
   * -------------------------------------------------------------------------- */
  var ProjectRegistry = (function () {
    var REG_KEY = '__mapbuilder_registry_v1__';

    function createThumbnailDataUrl(sourceCanvas, thumbW, thumbH) {
      if (!sourceCanvas) return '';
      var tw = thumbW || 320;
      var th = thumbH || 240;
      var c = document.createElement('canvas');
      c.width = tw;
      c.height = th;
      var ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(sourceCanvas, 0, 0, tw, th);
      return c.toDataURL('image/jpeg', 0.80);
    }

    function renderElevMinimapDataUrl(elevGrid, seaLevel, gw, gh) {
      if (!elevGrid || !gw || !gh) return '';
      var tw = 240, th = 180;
      var c = document.createElement('canvas');
      c.width = tw; c.height = th;
      var ctx = c.getContext('2d');
      var img = ctx.createImageData(tw, th);
      var sea = seaLevel !== undefined ? seaLevel : 0.40;
      for (var y = 0; y < th; y++) {
        var sy = Math.floor((y / th) * gh);
        for (var x = 0; x < tw; x++) {
          var sx = Math.floor((x / tw) * gw);
          var e = elevGrid[sy * gw + sx];
          var p = (y * tw + x) * 4;
          if (e < sea) {
            img.data[p] = 52; img.data[p + 1] = 84; img.data[p + 2] = 100; img.data[p + 3] = 255;
          } else {
            var rel = (e - sea) / Math.max(0.05, 1 - sea);
            img.data[p] = Math.min(240, 128 + rel * 100);
            img.data[p + 1] = Math.min(240, 146 + rel * 65);
            img.data[p + 2] = Math.min(240, 84 + rel * 85);
            img.data[p + 3] = 255;
          }
        }
      }
      ctx.putImageData(img, 0, 0);
      return c.toDataURL('image/jpeg', 0.78);
    }

    async function readRawList() {
      try {
        var rec = await AutoSave.load(REG_KEY);
        if (rec && rec.data && Array.isArray(rec.data.maps)) {
          return rec.data.maps;
        }
      } catch (_) {}
      return [];
    }

    async function writeRawList(maps) {
      await AutoSave.save(REG_KEY, { maps: maps });
      return maps;
    }

    /**
     * Loads registry and auto-discovers any legacy 'terrain_builder_v1' / 'town_builder_v1'
     * or portal pins so existing maps appear automatically in the folder view.
     */
    async function getAllMaps() {
      var list = await readRawList();
      var byId = new Map();
      list.forEach(function (m) { byId.set(m.id, m); });
      var mutated = false;

      // Auto-migrate legacy single-slot Continent ('terrain_builder_v1') if present
      var legacyTerrain = await AutoSave.load('terrain_builder_v1');
      if (legacyTerrain && legacyTerrain.data && legacyTerrain.data.elevGrid) {
        var td = legacyTerrain.data;
        if (!byId.has('terrain_builder_v1')) {
          var tEntry = {
            id: 'terrain_builder_v1',
            storageKey: 'terrain_builder_v1',
            type: 'terrain',
            parentId: null,
            portalId: null,
            initMode: 'ocean',
            title: td.title || '신규 대륙 지도',
            scale: td.scale || { width: 20000, height: 15000, unit: 'km' },
            thumbDataUrl: td.thumbDataUrl || renderElevMinimapDataUrl(td.elevGrid, td.seaLevel, 800, 600),
            createdAt: legacyTerrain.updatedAt || Date.now(),
            updatedAt: legacyTerrain.updatedAt || Date.now()
          };
          list.push(tEntry);
          byId.set(tEntry.id, tEntry);
          mutated = true;
        }

        // Also ensure any portal pins inside legacyTerrain are registered as child sub-maps
        var pins = Array.isArray(td.presetPins) ? td.presetPins : [];
        for (var i = 0; i < pins.length; i++) {
          var pin = pins[i];
          if (pin.pinType === 'portal' && pin.portalId) {
            var subId = 'town_portal_' + pin.portalId;
            if (!byId.has(subId)) {
              var subSaved = await AutoSave.load(subId);
              var sd = subSaved && subSaved.data;
              var sEntry = {
                id: subId,
                storageKey: subId,
                type: 'town',
                parentId: 'terrain_builder_v1',
                portalId: pin.portalId,
                initMode: pin.initMode || 'flat',
                title: (sd && sd.title) || pin.name || '포털 마을',
                scale: (sd && sd.scale) || pin.subScale || { width: 500, height: 375, unit: 'm' },
                coords: { x: pin.x, y: pin.y },
                thumbDataUrl: (sd && sd.thumbDataUrl) || (sd && sd.elevGrid ? renderElevMinimapDataUrl(sd.elevGrid, sd.seaLevel, 800, 600) : ''),
                createdAt: (subSaved && subSaved.updatedAt) || Date.now(),
                updatedAt: (subSaved && subSaved.updatedAt) || Date.now()
              };
              list.push(sEntry);
              byId.set(sEntry.id, sEntry);
              mutated = true;
            }
          }
        }
      }

      // Auto-migrate legacy standalone Town ('town_builder_v1') if it has objects
      var legacyTown = await AutoSave.load('town_builder_v1');
      if (legacyTown && legacyTown.data && !byId.has('town_builder_v1')) {
        var twd = legacyTown.data;
        if ((Array.isArray(twd.objects) && twd.objects.length > 0) || (twd.title && twd.title !== '신규 개척 마을')) {
          var twEntry = {
            id: 'town_builder_v1',
            storageKey: 'town_builder_v1',
            type: 'town',
            parentId: null,
            portalId: null,
            initMode: 'flat',
            title: twd.title || '신규 개척 마을',
            scale: twd.scale || { width: 500, height: 375, unit: 'm' },
            thumbDataUrl: twd.thumbDataUrl || renderElevMinimapDataUrl(twd.elevGrid, twd.seaLevel, 800, 600),
            createdAt: legacyTown.updatedAt || Date.now(),
            updatedAt: legacyTown.updatedAt || Date.now()
          };
          list.push(twEntry);
          byId.set(twEntry.id, twEntry);
          mutated = true;
        }
      }

      if (mutated) {
        await writeRawList(list);
      }
      return list;
    }

    async function upsertMap(meta) {
      if (!meta || !meta.id) return null;
      var list = await readRawList();
      var idx = list.findIndex(function (m) { return m.id === meta.id; });
      var now = Date.now();

      if (idx >= 0) {
        var prev = list[idx];
        list[idx] = Object.assign({}, prev, meta, {
          parentId: meta.parentId !== undefined ? meta.parentId : prev.parentId,
          portalId: meta.portalId !== undefined ? meta.portalId : prev.portalId,
          thumbDataUrl: meta.thumbDataUrl || prev.thumbDataUrl || '',
          updatedAt: meta.updatedAt || now
        });
      } else {
        list.push({
          id: meta.id,
          storageKey: meta.storageKey || meta.id,
          type: meta.type === 'town' ? 'town' : 'terrain',
          parentId: meta.parentId || null,
          portalId: meta.portalId || null,
          initMode: meta.initMode || (meta.type === 'town' ? 'flat' : 'ocean'),
          title: meta.title || (meta.type === 'town' ? '신규 타운 지도' : '신규 대륙 지도'),
          scale: meta.scale || (meta.type === 'town' ? { width: 500, height: 375, unit: 'm' } : { width: 20000, height: 15000, unit: 'km' }),
          coords: meta.coords || null,
          thumbDataUrl: meta.thumbDataUrl || '',
          createdAt: meta.createdAt || now,
          updatedAt: meta.updatedAt || now
        });
      }

      await writeRawList(list);
      return list;
    }

    async function syncContinentPortals(continentId, presetPins) {
      if (!continentId || !Array.isArray(presetPins)) return;
      var list = await readRawList();
      var changed = false;

      presetPins.forEach(function (pin) {
        if (pin.pinType !== 'portal' || !pin.portalId) return;
        var subId = 'town_portal_' + pin.portalId;
        var idx = list.findIndex(function (m) { return m.id === subId; });
        if (idx >= 0) {
          list[idx].parentId = continentId;
          list[idx].coords = { x: pin.x, y: pin.y };
          if (!list[idx].title && pin.name) list[idx].title = pin.name;
          changed = true;
        } else {
          list.push({
            id: subId,
            storageKey: subId,
            type: 'town',
            parentId: continentId,
            portalId: pin.portalId,
            initMode: pin.initMode || 'flat',
            title: pin.name || '하부 포털 마을',
            scale: pin.subScale || { width: 500, height: 375, unit: 'm' },
            coords: { x: pin.x, y: pin.y },
            thumbDataUrl: '',
            createdAt: Date.now(),
            updatedAt: Date.now()
          });
          changed = true;
        }
      });

      if (changed) await writeRawList(list);
    }

    async function renameMap(id, newTitle) {
      var clean = String(newTitle || '').trim();
      if (!clean) return;
      var list = await readRawList();
      var target = list.find(function (m) { return m.id === id; });
      if (!target) return;
      target.title = clean;
      target.updatedAt = Date.now();
      await writeRawList(list);

      // Sync saved project title
      var saved = await AutoSave.load(target.storageKey || target.id);
      if (saved && saved.data) {
        saved.data.title = clean;
        await AutoSave.save(target.storageKey || target.id, saved.data);
      }

      // If this is a portal sub-map, also sync pin name on parent continent!
      if (target.parentId && target.portalId) {
        var parentRec = await AutoSave.load(target.parentId);
        if (parentRec && parentRec.data && Array.isArray(parentRec.data.presetPins)) {
          parentRec.data.presetPins.forEach(function (p) {
            if (p.portalId === target.portalId) p.name = clean;
          });
          await AutoSave.save(target.parentId, parentRec.data);
        }
      }
    }

    async function moveTownToParent(townId, newParentId) {
      var list = await readRawList();
      var target = list.find(function (m) { return m.id === townId && m.type === 'town'; });
      if (!target) return;
      target.parentId = newParentId || null;
      target.updatedAt = Date.now();
      await writeRawList(list);
    }

    async function deleteMap(id) {
      var list = await readRawList();
      var target = list.find(function (m) { return m.id === id; });
      if (!target) return;

      // Remove children if deleting a Main Continent Folder
      var toDelete = list.filter(function (m) { return m.id === id || m.parentId === id; });
      for (var i = 0; i < toDelete.length; i++) {
        await AutoSave.clear(toDelete[i].storageKey || toDelete[i].id);
        if (toDelete[i].portalId) {
          await AutoSave.clear('portal_init_' + toDelete[i].portalId);
        }
      }

      // If deleting a portal sub-map, remove its pin from parent continent
      if (target.type === 'town' && target.parentId && target.portalId) {
        var pRec = await AutoSave.load(target.parentId);
        if (pRec && pRec.data && Array.isArray(pRec.data.presetPins)) {
          pRec.data.presetPins = pRec.data.presetPins.filter(function (p) { return p.portalId !== target.portalId; });
          await AutoSave.save(target.parentId, pRec.data);
        }
      }

      var remaining = list.filter(function (m) { return m.id !== id && m.parentId !== id; });
      await writeRawList(remaining);
    }

    return {
      createThumbnailDataUrl: createThumbnailDataUrl,
      getAllMaps: getAllMaps,
      upsertMap: upsertMap,
      syncContinentPortals: syncContinentPortals,
      renameMap: renameMap,
      moveTownToParent: moveTownToParent,
      deleteMap: deleteMap
    };
  })();

  /* --------------------------------------------------------------------------
   * 8. Custom Studio Color Picker (Photoshop / Clip Studio Style)
   *    - ① 2D SV Square + ② Ring Cursor
   *    - ③ Vertical Hue Rainbow Bar + Ring Indicator
   *    - ④ 새 색 (New) / ⑤ 현재 색 (Current) Split Swatch
   *    - ⑥ R, G, B & #Hex Inputs + ⑦ Eyedropper (Native + Canvas Pixel Picker)
   *    - 확인 / 취소 Buttons
   *    - ⑧ 최근 색상 (Max 5 Swatches — saved ONLY when 확인 is clicked!) + ⑨ Revert
   * -------------------------------------------------------------------------- */
  var ColorPicker = (function () {
    var RECENT_STORAGE_KEY = 'mb_recent_colors_v1';
    var MAX_RECENTS = 5;
    var popoverEl = null;
    var svCanvas = null, svCtx = null, svCursor = null;
    var hueBar = null, hueCursor = null;
    var swatchNew = null, swatchCur = null;
    var inputR = null, inputG = null, inputB = null, inputHex = null;
    var recentRow = null;
    var btnEyedropper = null;

    var activeInputEl = null;
    var activeCallback = null;
    var originalHex = '#fef3c7';
    var curH = 50, curS = 0.78, curV = 0.92; // H: 0..360, S: 0..1, V: 0..1
    var isPickingCanvasPixel = false;

    function loadRecentColors() {
      try {
        var raw = localStorage.getItem(RECENT_STORAGE_KEY);
        if (raw) {
          var arr = JSON.parse(raw);
          if (Array.isArray(arr)) {
            return arr.filter(function (c) { return /^#[0-9a-fA-F]{6}$/.test(c); }).slice(0, MAX_RECENTS);
          }
        }
      } catch (_) {}
      return ['#eada34', '#fef3c7', '#f59e0b', '#38bdf8', '#10b981'];
    }

    function saveRecentColorOnConfirm(hex) {
      var norm = normalizeHex(hex);
      var list = loadRecentColors().filter(function (c) { return c.toLowerCase() !== norm.toLowerCase(); });
      list.unshift(norm);
      if (list.length > MAX_RECENTS) list = list.slice(0, MAX_RECENTS);
      try {
        localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(list));
      } catch (_) {}
      return list;
    }

    function normalizeHex(str) {
      var s = String(str || '').trim().replace(/^#/, '');
      if (s.length === 3) {
        s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
      }
      if (!/^[0-9a-fA-F]{6}$/.test(s)) return '#fef3c7';
      return '#' + s.toLowerCase();
    }

    function hexToRgb(hex) {
      var h = normalizeHex(hex).slice(1);
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16)
      };
    }

    function rgbToHex(r, g, b) {
      var cr = Math.max(0, Math.min(255, Math.round(Number(r) || 0)));
      var cg = Math.max(0, Math.min(255, Math.round(Number(g) || 0)));
      var cb = Math.max(0, Math.min(255, Math.round(Number(b) || 0)));
      return '#' + [cr, cg, cb].map(function (v) { return v.toString(16).padStart(2, '0'); }).join('');
    }

    function rgbToHsv(r, g, b) {
      r /= 255; g /= 255; b /= 255;
      var max = Math.max(r, g, b), min = Math.min(r, g, b);
      var d = max - min;
      var h = 0;
      var s = max === 0 ? 0 : d / max;
      var v = max;
      if (max !== min) {
        switch (max) {
          case r: h = (g - b) / d + (g < b ? 6 : 0); break;
          case g: h = (b - r) / d + 2; break;
          case b: h = (r - g) / d + 4; break;
        }
        h /= 6;
      }
      return { h: h * 360, s: s, v: v };
    }

    function hsvToRgb(h, s, v) {
      h = ((Number(h) || 0) % 360 + 360) % 360;
      s = Math.max(0, Math.min(1, Number(s) || 0));
      v = Math.max(0, Math.min(1, Number(v) || 0));
      var c = v * s;
      var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
      var m = v - c;
      var r1 = 0, g1 = 0, b1 = 0;
      if (h < 60) { r1 = c; g1 = x; b1 = 0; }
      else if (h < 120) { r1 = x; g1 = c; b1 = 0; }
      else if (h < 180) { r1 = 0; g1 = c; b1 = x; }
      else if (h < 240) { r1 = 0; g1 = x; b1 = c; }
      else if (h < 300) { r1 = x; g1 = 0; b1 = c; }
      else { r1 = c; g1 = 0; b1 = x; }
      return {
        r: Math.round((r1 + m) * 255),
        g: Math.round((g1 + m) * 255),
        b: Math.round((b1 + m) * 255)
      };
    }

    function renderSvSquare() {
      if (!svCtx || !svCanvas) return;
      var w = svCanvas.width, h = svCanvas.height;
      var pure = hsvToRgb(curH, 1, 1);
      svCtx.clearRect(0, 0, w, h);

      var gradH = svCtx.createLinearGradient(0, 0, w, 0);
      gradH.addColorStop(0, '#ffffff');
      gradH.addColorStop(1, 'rgb(' + pure.r + ',' + pure.g + ',' + pure.b + ')');
      svCtx.fillStyle = gradH;
      svCtx.fillRect(0, 0, w, h);

      var gradV = svCtx.createLinearGradient(0, 0, 0, h);
      gradV.addColorStop(0, 'rgba(0,0,0,0)');
      gradV.addColorStop(1, '#000000');
      svCtx.fillStyle = gradV;
      svCtx.fillRect(0, 0, w, h);
    }

    function syncUI(skipHexInput, skipRgbInputs) {
      if (!popoverEl) return;
      renderSvSquare();

      var rgb = hsvToRgb(curH, curS, curV);
      var hex = rgbToHex(rgb.r, rgb.g, rgb.b);
      var pureRgb = hsvToRgb(curH, 1, 1);

      // Update SV cursor position
      svCursor.style.left = (curS * 100).toFixed(1) + '%';
      svCursor.style.top = ((1 - curV) * 100).toFixed(1) + '%';
      svCursor.style.backgroundColor = hex;

      // Update Hue cursor position (Top = 360° Red/Magenta -> Bottom = 0° Red, matching reference screenshot ③)
      var hueRatio = 1 - (curH / 360);
      hueCursor.style.top = (Math.max(0, Math.min(1, hueRatio)) * 100).toFixed(1) + '%';
      hueCursor.style.backgroundColor = rgbToHex(pureRgb.r, pureRgb.g, pureRgb.b);

      // Update New Color Swatch (④)
      swatchNew.style.backgroundColor = hex;

      if (!skipRgbInputs) {
        inputR.value = rgb.r;
        inputG.value = rgb.g;
        inputB.value = rgb.b;
      }
      if (!skipHexInput) {
        inputHex.value = hex.slice(1);
      }

      // Live preview on target input
      applyHexToTarget(hex, false);
    }

    function applyHexToTarget(hex, fireChange) {
      if (activeInputEl) {
        activeInputEl.value = hex;
        var swBtn = activeInputEl._mbSwatchTrigger;
        if (swBtn) {
          var box = swBtn.querySelector('.mb-cp-trigger-color');
          var lbl = swBtn.querySelector('.mb-cp-trigger-hex');
          if (box) box.style.backgroundColor = hex;
          if (lbl) lbl.textContent = hex.toUpperCase();
        }
        activeInputEl.dispatchEvent(new Event('input', { bubbles: true }));
        if (fireChange) {
          activeInputEl.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
      if (typeof activeCallback === 'function') {
        activeCallback(hex, !!fireChange);
      }
    }

    function renderRecentSwatches() {
      if (!recentRow) return;
      recentRow.innerHTML = '';
      var recents = loadRecentColors();
      for (var i = 0; i < MAX_RECENTS; i++) {
        var c = recents[i];
        var btn = document.createElement('button');
        btn.type = 'button';
        if (c) {
          btn.className = 'mb-cp-recent-swatch';
          btn.style.backgroundColor = c;
          btn.title = '최근 색상 ' + c.toUpperCase();
          (function (colHex) {
            btn.addEventListener('click', function () {
              setFromHex(colHex);
            });
          })(c);
        } else {
          btn.className = 'mb-cp-recent-swatch empty';
          btn.disabled = true;
        }
        recentRow.appendChild(btn);
      }
    }

    function setFromHex(hex) {
      var norm = normalizeHex(hex);
      var rgb = hexToRgb(norm);
      var hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
      curH = hsv.h;
      curS = hsv.s;
      curV = hsv.v;
      syncUI(false, false);
    }

    function ensureDom() {
      if (popoverEl) return;
      popoverEl = document.createElement('div');
      popoverEl.className = 'mb-cp-popover';
      popoverEl.style.display = 'none';
      popoverEl.innerHTML =
        '<div class="mb-cp-top">' +
          '<div class="mb-cp-sv-wrap" id="mbCpSvWrap">' +
            '<canvas id="mbCpSvCanvas" width="176" height="176"></canvas>' +
            '<div class="mb-cp-sv-cursor" id="mbCpSvCursor"></div>' +
          '</div>' +
          '<div class="mb-cp-hue-wrap" id="mbCpHueWrap">' +
            '<div class="mb-cp-hue-cursor" id="mbCpHueCursor"></div>' +
          '</div>' +
          '<div class="mb-cp-mid-col">' +
            '<div class="mb-cp-compare-row">' +
              '<div class="mb-cp-compare-pill">' +
                '<div class="mb-cp-swatch-new" id="mbCpSwatchNew" title="새 색"></div>' +
                '<div class="mb-cp-swatch-cur" id="mbCpSwatchCur" title="클릭하여 현재 색으로 되돌리기"></div>' +
              '</div>' +
              '<div class="mb-cp-compare-labels">' +
                '<span>새 색</span>' +
                '<span>현재 색</span>' +
              '</div>' +
            '</div>' +
            '<div class="mb-cp-inputs-box">' +
              '<div class="mb-cp-channel-row"><label>R</label><input id="mbCpInR" type="number" min="0" max="255" /></div>' +
              '<div class="mb-cp-channel-row"><label>G</label><input id="mbCpInG" type="number" min="0" max="255" /></div>' +
              '<div class="mb-cp-channel-row"><label>B</label><input id="mbCpInB" type="number" min="0" max="255" /></div>' +
              '<div class="mb-cp-hex-row">' +
                '<label>#</label>' +
                '<input id="mbCpInHex" type="text" maxlength="6" spellcheck="false" />' +
                '<button type="button" class="mb-cp-icon-btn" id="mbCpBtnEye" title="스포이드 (지도 캔버스에서 색상 추출)">' +
                  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/></svg>' +
                '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="mb-cp-actions-col">' +
            '<button type="button" class="mb-cp-act-btn confirm" id="mbCpBtnConfirm">확인</button>' +
            '<button type="button" class="mb-cp-act-btn cancel" id="mbCpBtnCancel">취소</button>' +
          '</div>' +
        '</div>' +
        '<div class="mb-cp-divider"></div>' +
        '<div class="mb-cp-bottom">' +
          '<div class="mb-cp-recent-wrap">' +
            '<span class="mb-cp-recent-title">최근 색상 <small>(확인 시 저장 · 최대 5개)</small></span>' +
            '<div class="mb-cp-recent-row" id="mbCpRecentRow"></div>' +
          '</div>' +
          '<button type="button" class="mb-cp-icon-btn revert" id="mbCpBtnRevert" title="현재 색으로 초기화">' +
            '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>' +
          '</button>' +
        '</div>';

      document.body.appendChild(popoverEl);

      svCanvas = document.getElementById('mbCpSvCanvas');
      svCtx = svCanvas.getContext('2d');
      svCursor = document.getElementById('mbCpSvCursor');
      hueBar = document.getElementById('mbCpHueWrap');
      hueCursor = document.getElementById('mbCpHueCursor');
      swatchNew = document.getElementById('mbCpSwatchNew');
      swatchCur = document.getElementById('mbCpSwatchCur');
      inputR = document.getElementById('mbCpInR');
      inputG = document.getElementById('mbCpInG');
      inputB = document.getElementById('mbCpInB');
      inputHex = document.getElementById('mbCpInHex');
      recentRow = document.getElementById('mbCpRecentRow');
      btnEyedropper = document.getElementById('mbCpBtnEye');

      // SV Square Dragging
      var svWrap = document.getElementById('mbCpSvWrap');
      var draggingSv = false;
      function updateSvFromEvent(e) {
        var r = svWrap.getBoundingClientRect();
        curS = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
        curV = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
        syncUI(false, false);
      }
      svWrap.addEventListener('pointerdown', function (e) {
        draggingSv = true;
        svWrap.setPointerCapture(e.pointerId);
        updateSvFromEvent(e);
      });
      svWrap.addEventListener('pointermove', function (e) {
        if (draggingSv) updateSvFromEvent(e);
      });
      svWrap.addEventListener('pointerup', function () { draggingSv = false; });

      // Hue Bar Dragging (Top = 360°, Bottom = 0°)
      var draggingHue = false;
      function updateHueFromEvent(e) {
        var r = hueBar.getBoundingClientRect();
        var ratio = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
        curH = (1 - ratio) * 360;
        syncUI(false, false);
      }
      hueBar.addEventListener('pointerdown', function (e) {
        draggingHue = true;
        hueBar.setPointerCapture(e.pointerId);
        updateHueFromEvent(e);
      });
      hueBar.addEventListener('pointermove', function (e) {
        if (draggingHue) updateHueFromEvent(e);
      });
      hueBar.addEventListener('pointerup', function () { draggingHue = false; });

      // R, G, B inputs
      function onRgbInput() {
        var r = Math.max(0, Math.min(255, parseInt(inputR.value, 10) || 0));
        var g = Math.max(0, Math.min(255, parseInt(inputG.value, 10) || 0));
        var b = Math.max(0, Math.min(255, parseInt(inputB.value, 10) || 0));
        var hsv = rgbToHsv(r, g, b);
        curH = hsv.h; curS = hsv.s; curV = hsv.v;
        syncUI(false, true);
      }
      inputR.addEventListener('input', onRgbInput);
      inputG.addEventListener('input', onRgbInput);
      inputB.addEventListener('input', onRgbInput);

      // Hex input
      inputHex.addEventListener('input', function () {
        var clean = inputHex.value.trim().replace(/^#/, '');
        if (/^[0-9a-fA-F]{6}$/.test(clean)) {
          var rgb = hexToRgb('#' + clean);
          var hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
          curH = hsv.h; curS = hsv.s; curV = hsv.v;
          syncUI(true, false);
        }
      });

      // Click Current Color (⑤) or Revert Button (⑨) -> Restore originalHex
      swatchCur.addEventListener('click', function () { setFromHex(originalHex); });
      document.getElementById('mbCpBtnRevert').addEventListener('click', function () { setFromHex(originalHex); });

      // Eyedropper (⑦)
      btnEyedropper.addEventListener('click', async function () {
        if (window.EyeDropper) {
          try {
            var dropper = new window.EyeDropper();
            var res = await dropper.open();
            if (res && res.sRGBHex) setFromHex(res.sRGBHex);
            return;
          } catch (_) {}
        }
        // Fallback: pick directly from #mainCanvas
        var mc = document.getElementById('mainCanvas');
        if (!mc) return;
        isPickingCanvasPixel = true;
        btnEyedropper.classList.add('active');
        showToast('스포이드 활성화: 지도 캔버스 위에서 추출할 색상을 클릭하세요.', 'info', 2200);
        var oncePick = function (ev) {
          mc.removeEventListener('pointerdown', oncePick, true);
          isPickingCanvasPixel = false;
          btnEyedropper.classList.remove('active');
          ev.stopPropagation();
          ev.preventDefault();
          var rect = mc.getBoundingClientRect();
          var px = Math.max(0, Math.min(mc.width - 1, Math.floor(((ev.clientX - rect.left) / Math.max(1, rect.width)) * mc.width)));
          var py = Math.max(0, Math.min(mc.height - 1, Math.floor(((ev.clientY - rect.top) / Math.max(1, rect.height)) * mc.height)));
          try {
            var p = mc.getContext('2d').getImageData(px, py, 1, 1).data;
            setFromHex(rgbToHex(p[0], p[1], p[2]));
          } catch (_) {}
        };
        mc.addEventListener('pointerdown', oncePick, true);
      });

      // Confirm (확인) -> Commit color & save to 5 Recent Colors!
      document.getElementById('mbCpBtnConfirm').addEventListener('click', function () {
        var rgb = hsvToRgb(curH, curS, curV);
        var finalHex = rgbToHex(rgb.r, rgb.g, rgb.b);
        saveRecentColorOnConfirm(finalHex);
        applyHexToTarget(finalHex, true);
        close();
      });

      // Cancel (취소) -> Revert to originalHex without saving to Recent Colors
      document.getElementById('mbCpBtnCancel').addEventListener('click', function () {
        applyHexToTarget(originalHex, true);
        close();
      });

      // Outside click to cancel/close
      document.addEventListener('pointerdown', function (e) {
        if (!popoverEl || popoverEl.style.display === 'none' || isPickingCanvasPixel) return;
        if (popoverEl.contains(e.target)) return;
        if (activeInputEl && (e.target === activeInputEl || (activeInputEl._mbSwatchTrigger && activeInputEl._mbSwatchTrigger.contains(e.target)))) return;
        // Clicking outside cancels back to originalHex (since user didn't click 확인)
        applyHexToTarget(originalHex, true);
        close();
      });
    }

    function openForInput(inputEl, anchorEl) {
      ensureDom();
      activeInputEl = inputEl;
      activeCallback = null;
      originalHex = normalizeHex(inputEl.value || '#fef3c7');
      swatchCur.style.backgroundColor = originalHex;
      renderRecentSwatches();
      setFromHex(originalHex);

      popoverEl.style.display = 'block';
      var refEl = anchorEl || inputEl;
      var rect = refEl.getBoundingClientRect();
      var pw = popoverEl.offsetWidth || 430;
      var ph = popoverEl.offsetHeight || 265;

      var left = rect.right + 12;
      var top = rect.top - 16;
      if (left + pw > window.innerWidth - 12) {
        left = Math.max(12, rect.left - pw - 12);
      }
      if (left < 12) left = 12;
      if (top + ph > window.innerHeight - 12) {
        top = Math.max(12, window.innerHeight - ph - 12);
      }
      if (top < 12) top = 12;

      popoverEl.style.left = Math.round(left) + 'px';
      popoverEl.style.top = Math.round(top) + 'px';
    }

    function close() {
      if (popoverEl) popoverEl.style.display = 'none';
      activeInputEl = null;
      activeCallback = null;
    }

    function initCustomColorPickers(root) {
      ensureDom();
      var scope = root || document;
      var inputs = scope.querySelectorAll('input[type="color"]');
      inputs.forEach(function (inp) {
        if (inp._mbColorBound) return;
        inp._mbColorBound = true;
        inp.addEventListener('click', function (e) {
          e.preventDefault();
          openForInput(inp, inp);
        });
      });
    }

    return {
      openForInput: openForInput,
      close: close,
      initCustomColorPickers: initCustomColorPickers,
      loadRecentColors: loadRecentColors
    };
  })();

  /* --------------------------------------------------------------------------
   * 9. WorldStudioMapBundle (v1) Tree Builder, Offscreen PNG Synthesizer,
   *    Full-Tree Importer & Real-Time Browser Bridge (postMessage + BroadcastChannel)
   * -------------------------------------------------------------------------- */
  function toWsPointObj(pt, cw, ch) {
    var pair = toNormalizedPair(pt, cw, ch);
    return { x: pair[0], y: pair[1] };
  }

  function normalizeTagsArray(tagsArr, singleTag, fallback) {
    if (Array.isArray(tagsArr) && tagsArr.length > 0) {
      return tagsArr.map(function (t) { return String(t).trim(); }).filter(Boolean);
    }
    if (singleTag && String(singleTag).trim()) {
      return String(singleTag).split(',').map(function (t) { return t.trim(); }).filter(Boolean);
    }
    return fallback ? [fallback] : [];
  }

  function makeStableSlug(str, idx) {
    var clean = String(str || '').trim().replace(/[^a-zA-Z0-9가-힣_-]+/g, '_').slice(0, 20);
    return (clean ? clean + '_' : '') + idx;
  }

  function buildWsMapEntry(params) {
    var cw = Number(params.canvasWidth) || 1600;
    var ch = Number(params.canvasHeight) || 1200;
    var unit = (params.scale && params.scale.unit === 'm') ? 'm' : 'km';
    var rawW = (params.scale && Number(params.scale.width) > 0)
      ? Number(params.scale.width)
      : (unit === 'm' ? 500 : 20000);
    var rawH = (params.scale && Number(params.scale.height) > 0)
      ? Number(params.scale.height)
      : (rawW * (ch / cw));

    // Keep physical widthKm : heightKm strictly proportional to image aspect ratio for accurate ruler measurement
    var aspectH = rawW * (ch / Math.max(1, cw));
    if (Math.abs(rawH - aspectH) / Math.max(1e-6, aspectH) > 0.025) {
      rawH = unit === 'm' ? Math.max(1, Math.round(aspectH * 10) / 10) : Math.max(0.01, Math.round(aspectH * 100) / 100);
    }

    var maxDim = Math.max(cw, ch, 1);
    var baseGrid = unit === 'm' ? 16 : 20;
    var gCols = Math.max(4, Math.round(baseGrid * (cw / maxDim)));
    var gRows = Math.max(4, Math.round(baseGrid * (ch / maxDim)));

    return {
      id: params.id,
      parentMapId: params.parentMapId || null,
      parentPinId: params.parentPinId || null,
      name: String(params.name || (params.id === 'root' ? '세계 지도' : '하부 타운 지도')).trim(),
      imageId: params.imageId,
      widthKm: rawW,
      heightKm: rawH,
      unit: unit,
      gridVisible: false,
      gridCols: gCols,
      gridRows: gRows,
      activeLayers: {
        tectonic: true,
        climate: true,
        territory: true,
        route: true
      },
      travelModes: DEFAULT_TRAVEL_MODES.map(function (m) { return Object.assign({}, m); })
    };
  }

  function appendZonesForMap(zonesOut, mapId, data, cw, ch) {
    if (!data) return;
    var routeStyleLabels = {
      road: '주요 교역로',
      trail: '오솔길 · 탐험로',
      sea: '해상 항로',
      border: '세력 국경선'
    };

    // 1. Tectonic boundaries / fault lines -> layer: "tectonic"
    (data.tectonicGuides || []).forEach(function (tg, idx) {
      if (!tg || !Array.isArray(tg.points) || tg.points.length < 2) return;
      var isDiv = tg.type === 'divergent';
      zonesOut.push({
        id: tg.id || ('zon_' + mapId + '_tec_' + (idx + 1)),
        mapId: mapId,
        layer: 'tectonic',
        shapeType: 'polyline',
        points: tg.points.map(function (pt) { return toWsPointObj(pt, cw, ch); }),
        name: tg.name || (isDiv ? ('발산 단층/열곡 #' + (idx + 1)) : ('수렴 조산대 #' + (idx + 1))),
        color: tg.color || (isDiv ? '#56b6c2' : '#e06c75'),
        opacity: tg.opacity !== undefined ? tg.opacity : 0.75,
        description: tg.description || (isDiv ? '발산형 판 경계' : '수렴형 판 경계')
      });
    });

    // 2. Climate & Territory polygons -> layer: "climate" | "territory"
    (data.presetPolygons || []).forEach(function (poly, idx) {
      if (!poly || !Array.isArray(poly.points) || poly.points.length < 3) return;
      var layerKey = (poly.layer === 'territory' || poly.layer === 'faction') ? 'territory' : 'climate';
      zonesOut.push({
        id: poly.id || ('zon_' + mapId + '_' + layerKey.slice(0, 3) + '_' + (idx + 1)),
        mapId: mapId,
        layer: layerKey,
        shapeType: 'polygon',
        points: poly.points.map(function (pt) { return toWsPointObj(pt, cw, ch); }),
        name: poly.name || (layerKey === 'territory' ? ('세력권/영지 #' + (idx + 1)) : ('기후대 #' + (idx + 1))),
        color: poly.color || (layerKey === 'territory' ? '#d4a853' : '#56b6c2'),
        opacity: poly.opacity !== undefined ? poly.opacity : 0.25,
        description: poly.description || ''
      });
    });

    // 3. Travel routes & sea lanes -> layer: "route"
    (data.routes || []).forEach(function (rt, idx) {
      if (!rt || !Array.isArray(rt.points) || rt.points.length < 2) return;
      var sLabel = routeStyleLabels[rt.style] || '이동 루트';
      zonesOut.push({
        id: rt.id || ('zon_' + mapId + '_rou_' + (idx + 1)),
        mapId: mapId,
        layer: 'route',
        shapeType: 'polyline',
        points: rt.points.map(function (pt) { return toWsPointObj(pt, cw, ch); }),
        name: rt.name || (sLabel + ' #' + (idx + 1)),
        color: rt.color || '#6fa3eb',
        opacity: rt.opacity !== undefined ? rt.opacity : 0.85,
        description: rt.description || sLabel
      });
    });
  }

  /**
   * Synthesizes a clean PNG dataUrl + pixel dimensions from a saved IndexedDB record
   * when the map is not currently open in an active editor tab.
   */
  function synthesizePngFromSavedRecord(recData, initData, fallbackType) {
    if (recData && recData.wsCleanPngDataUrl && recData.wsCleanPngDataUrl.indexOf('data:image/') === 0) {
      return {
        dataUrl: recData.wsCleanPngDataUrl,
        width: Number(recData.canvasWidth) || (Number(recData.gridWidth) ? Number(recData.gridWidth) * 2 : 1600),
        height: Number(recData.canvasHeight) || (Number(recData.gridHeight) ? Number(recData.gridHeight) * 2 : 1200)
      };
    }

    // Render directly from saved raster grids if available
    if (recData && recData.elevGrid && recData.elevGrid.length > 0) {
      var gw = Number(recData.gridWidth) || 800;
      var gh = Number(recData.gridHeight) || 600;
      if (gw * gh !== recData.elevGrid.length) {
        gw = 800; gh = 600;
      }
      var sea = recData.seaLevel !== undefined ? recData.seaLevel : 0.40;
      var c = document.createElement('canvas');
      c.width = gw; c.height = gh;
      var ctx = c.getContext('2d');
      var imgData = ctx.createImageData(gw, gh);
      var px = imgData.data;
      var len = Math.min(gw * gh, recData.elevGrid.length);

      for (var i = 0; i < len; i++) {
        var p4 = i * 4;
        var e = recData.elevGrid[i];
        if (e < sea) {
          px[p4] = recData.waterR ? recData.waterR[i] : 58;
          px[p4 + 1] = recData.waterG ? recData.waterG[i] : 92;
          px[p4 + 2] = recData.waterB ? recData.waterB[i] : 108;
        } else {
          px[p4] = recData.landR ? recData.landR[i] : 128;
          px[p4 + 1] = recData.landG ? recData.landG[i] : 148;
          px[p4 + 2] = recData.landB ? recData.landB[i] : 84;
        }
        px[p4 + 3] = 255;
      }
      ctx.putImageData(imgData, 0, 0);

      var outC = document.createElement('canvas');
      outC.width = gw * 2;
      outC.height = gh * 2;
      var outCtx = outC.getContext('2d');
      outCtx.imageSmoothingEnabled = true;
      outCtx.imageSmoothingQuality = 'high';
      outCtx.drawImage(c, 0, 0, outC.width, outC.height);
      return { dataUrl: outC.toDataURL('image/png'), width: outC.width, height: outC.height };
    }

    // Render from portal_init_ cropped terrain if user hasn't opened TownBuilder for this portal yet
    if (initData && initData.initMode === 'terrain' && initData.cropped && initData.cropped.elevGrid) {
      var cr = initData.cropped;
      var cgw = Number(cr.width) || 800;
      var cgh = Number(cr.height) || 600;
      var cSea = cr.seaLevel !== undefined ? cr.seaLevel : 0.40;
      var cc = document.createElement('canvas');
      cc.width = cgw; cc.height = cgh;
      var cctx = cc.getContext('2d');
      var cid = cctx.createImageData(cgw, cgh);
      for (var k = 0; k < cgw * cgh; k++) {
        var o = k * 4;
        var ce = cr.elevGrid[k];
        if (ce < cSea) {
          cid.data[o] = 62; cid.data[o + 1] = 102; cid.data[o + 2] = 116; cid.data[o + 3] = 255;
        } else {
          var rel = Math.min(1, Math.max(0, (ce - cSea) / (1 - cSea)));
          cid.data[o] = Math.round(126 + rel * 52);
          cid.data[o + 1] = Math.round(148 + rel * 36);
          cid.data[o + 2] = Math.round(82 + rel * 40);
          cid.data[o + 3] = 255;
        }
      }
      cctx.putImageData(cid, 0, 0);
      return { dataUrl: cc.toDataURL('image/png'), width: cgw * 2, height: cgh * 2 };
    }

    // Fallback flat plain / empty ocean matching aspect ratio
    var sc = (recData && recData.scale) || (initData && initData.scale) || (fallbackType === 'town' ? { width: 500, height: 375, unit: 'm' } : { width: 20000, height: 15000, unit: 'km' });
    var dims = computeAspectGridDimensions((Number(sc.width) || 4) / (Number(sc.height) || 3), 480000);
    var fc = document.createElement('canvas');
    fc.width = dims.gw; fc.height = dims.gh;
    var fctx = fc.getContext('2d');
    fctx.fillStyle = fallbackType === 'town' ? '#7f9452' : '#385663';
    fctx.fillRect(0, 0, fc.width, fc.height);
    return { dataUrl: fc.toDataURL('image/png'), width: dims.gw * 2, height: dims.gh * 2 };
  }

  function buildSingleConfigWorldStudioBundle(config) {
    var builderType = config.builderType === 'town' ? 'town' : 'terrain';
    var cw = Number(config.canvasWidth) || 1600;
    var ch = Number(config.canvasHeight) || 1200;
    var imgUrl = config.imageDataUrl || '';

    if (!imgUrl && config.source) {
      var comp = renderCompositeCanvas(config.source, {
        width: cw,
        height: ch,
        exportScale: config.exportScale || 1.25,
        backgroundColor: config.backgroundColor
      });
      imgUrl = comp.toDataURL('image/png');
    }

    var nowIso = new Date().toISOString();
    var maps = {};
    var pins = [];
    var zones = [];
    var assets = { img_root: imgUrl };

    maps.root = buildWsMapEntry({
      id: 'root',
      parentMapId: null,
      parentPinId: null,
      name: config.title || (builderType === 'town' ? '신규 타운 지도' : '세계 지도'),
      imageId: 'img_root',
      scale: config.scale,
      canvasWidth: cw,
      canvasHeight: ch
    });

    (config.presetPins || []).forEach(function (p, idx) {
      var pair = toNormalizedPair({ x: p.x, y: p.y }, cw, ch);
      var isPortal = (p.pinType === 'portal' || p.type === 'portal') && !!(p.targetMapId || p.portalId);
      var targetId = isPortal ? (p.targetMapId || ('town_portal_' + p.portalId)) : null;
      var pinId = p.id || (p.portalId ? ('pin_' + p.portalId) : ('pin_lm_' + makeStableSlug(p.name, idx + 1)));
      pins.push({
        id: pinId,
        mapId: 'root',
        type: isPortal ? 'portal' : 'landmark',
        targetMapId: targetId && maps[targetId] ? targetId : null,
        x: pair[0],
        y: pair[1],
        name: String(p.name || ('거점 ' + (idx + 1))),
        climate: p.climate || '',
        tags: normalizeTagsArray(p.tags, p.tag, isPortal ? '마을' : '거점'),
        linkedCharacterIds: Array.isArray(p.linkedCharacterIds) ? p.linkedCharacterIds : [],
        linkedEventIds: Array.isArray(p.linkedEventIds) ? p.linkedEventIds : [],
        linkedPinIds: Array.isArray(p.linkedPinIds) ? p.linkedPinIds : [],
        body: p.body || '',
        portalId: p.portalId || null,
        cropRect: p.cropRect || null,
        createdAt: p.createdAt || nowIso
      });
    });

    appendZonesForMap(zones, 'root', {
      tectonicGuides: config.tectonicGuides,
      presetPolygons: config.presetPolygons,
      routes: config.routes
    }, cw, ch);

    var bundle = {
      format: WS_BUNDLE_FORMAT,
      version: WS_BUNDLE_VERSION,
      exportedAt: nowIso,
      rootMapId: 'root',
      maps: maps,
      pins: pins,
      zones: zones,
      assets: assets
    };

    if (config.terrainField) {
      bundle.mapBuilderSource = {
        builderType: builderType,
        terrainField: config.terrainField
      };
    }
    return bundle;
  }

  /**
   * Builds a complete hierarchical WorldStudioMapBundle (root continent + all child portal towns)
   * combining live editor state (if any) with IndexedDB AutoSave & ProjectRegistry records.
   */
  async function buildWorldStudioBundle(options) {
    options = options || {};
    var live = options.liveMapOverride || null;
    var rootStorageKey = options.rootStorageKey || (live && live.storageKey) || 'terrain_builder_v1';
    var forceSingle = !!options.forceSingleMap;

    var allRegistry = await ProjectRegistry.getAllMaps();
    var selfEntry = allRegistry.find(function (m) { return m.id === rootStorageKey; });

    // If called from a child Town Map and not forcing single-map export, automatically promote to its Parent Continent!
    if (!forceSingle && live && live.parentId) {
      rootStorageKey = live.parentId;
      selfEntry = allRegistry.find(function (m) { return m.id === rootStorageKey; });
    } else if (!forceSingle && selfEntry && selfEntry.parentId) {
      rootStorageKey = selfEntry.parentId;
      selfEntry = allRegistry.find(function (m) { return m.id === rootStorageKey; });
    }

    var rootRec = (live && live.storageKey === rootStorageKey)
      ? { data: live }
      : await AutoSave.load(rootStorageKey);
    var rootData = (rootRec && rootRec.data) || {};
    var rootType = (live && live.storageKey === rootStorageKey && live.type)
      || (selfEntry && selfEntry.type)
      || (rootData.scale && rootData.scale.unit === 'm' ? 'town' : 'terrain');

    var rootPng = (live && live.storageKey === rootStorageKey && live.cleanPngDataUrl)
      ? { dataUrl: live.cleanPngDataUrl, width: live.canvasWidth || 1600, height: live.canvasHeight || 1200 }
      : synthesizePngFromSavedRecord(rootData, null, rootType);

    var nowIso = new Date().toISOString();
    var maps = {};
    var pins = [];
    var zones = [];
    var assets = {};
    var mbMapsMeta = {};

    maps.root = buildWsMapEntry({
      id: 'root',
      parentMapId: null,
      parentPinId: null,
      name: rootData.title || (selfEntry && selfEntry.title) || '세계 지도',
      imageId: 'img_root',
      scale: rootData.scale || (selfEntry && selfEntry.scale),
      canvasWidth: rootPng.width,
      canvasHeight: rootPng.height
    });
    assets.img_root = rootPng.dataUrl;

    if (rootData.terrainField) {
      mbMapsMeta.root = { builderType: rootType, terrainField: rootData.terrainField };
    } else {
      mbMapsMeta.root = { builderType: rootType };
    }

    // Add 4-layer zones for root map
    appendZonesForMap(zones, 'root', rootData, rootPng.width, rootPng.height);

    if (forceSingle) {
      // Single-map export: export root pins as landmarks (no child maps attached)
      (rootData.presetPins || []).forEach(function (p, idx) {
        var pair = toNormalizedPair({ x: p.x, y: p.y }, rootPng.width, rootPng.height);
        pins.push({
          id: p.id || ('pin_lm_' + makeStableSlug(p.name, idx + 1)),
          mapId: 'root',
          type: 'landmark',
          targetMapId: null,
          x: pair[0],
          y: pair[1],
          name: String(p.name || ('거점 ' + (idx + 1))),
          climate: p.climate || '',
          tags: normalizeTagsArray(p.tags, p.tag, '시설'),
          linkedCharacterIds: Array.isArray(p.linkedCharacterIds) ? p.linkedCharacterIds : [],
          linkedEventIds: Array.isArray(p.linkedEventIds) ? p.linkedEventIds : [],
          linkedPinIds: Array.isArray(p.linkedPinIds) ? p.linkedPinIds : [],
          body: p.body || '',
          createdAt: p.createdAt || nowIso
        });
      });
    } else {
      var handledChildKeys = new Set();

      // Helper to attach a child town map & its own pins/zones
      async function attachChildTownMap(wsChildMapId, parentPinId, childStorageKey, portalId, fallbackTitle, fallbackScale) {
        handledChildKeys.add(childStorageKey);
        var childData = null;
        var childPng = null;

        if (live && live.storageKey === childStorageKey) {
          childData = live;
          childPng = live.cleanPngDataUrl
            ? { dataUrl: live.cleanPngDataUrl, width: live.canvasWidth || 1600, height: live.canvasHeight || 1200 }
            : synthesizePngFromSavedRecord(live, null, 'town');
        } else {
          var cRec = await AutoSave.load(childStorageKey);
          childData = (cRec && cRec.data) || null;
          var initRec = portalId ? await AutoSave.load('portal_init_' + portalId) : null;
          var initData = (initRec && initRec.data) || null;
          childPng = synthesizePngFromSavedRecord(childData, initData, 'town');
          if (!childData && initData) {
            childData = {
              title: initData.title || fallbackTitle,
              scale: initData.scale || fallbackScale,
              presetPins: [],
              presetPolygons: []
            };
          }
        }

        var regChild = allRegistry.find(function (m) { return m.id === childStorageKey; });
        var cTitle = (childData && childData.title) || (regChild && regChild.title) || fallbackTitle || '하부 타운';
        var cScale = (childData && childData.scale) || (regChild && regChild.scale) || fallbackScale || { width: 500, height: 375, unit: 'm' };
        var imgId = 'img_' + wsChildMapId;

        maps[wsChildMapId] = buildWsMapEntry({
          id: wsChildMapId,
          parentMapId: 'root',
          parentPinId: parentPinId,
          name: cTitle,
          imageId: imgId,
          scale: cScale,
          canvasWidth: childPng.width,
          canvasHeight: childPng.height
        });
        assets[imgId] = childPng.dataUrl;
        mbMapsMeta[wsChildMapId] = { builderType: 'town' };

        // Child Town Pins (landmark facilities inside town)
        if (childData && Array.isArray(childData.presetPins)) {
          childData.presetPins.forEach(function (cp, cIdx) {
            var cPair = toNormalizedPair({ x: cp.x, y: cp.y }, childPng.width, childPng.height);
            var hasSubTarget = (cp.pinType === 'portal' || cp.type === 'portal') && cp.targetMapId && maps[cp.targetMapId];
            pins.push({
              id: cp.id || ('pin_' + wsChildMapId + '_' + (cIdx + 1)),
              mapId: wsChildMapId,
              type: hasSubTarget ? 'portal' : 'landmark',
              targetMapId: hasSubTarget ? cp.targetMapId : null,
              x: cPair[0],
              y: cPair[1],
              name: String(cp.name || ('시설 ' + (cIdx + 1))),
              climate: cp.climate || '',
              tags: normalizeTagsArray(cp.tags, cp.tag, '시설'),
              linkedCharacterIds: Array.isArray(cp.linkedCharacterIds) ? cp.linkedCharacterIds : [],
              linkedEventIds: Array.isArray(cp.linkedEventIds) ? cp.linkedEventIds : [],
              linkedPinIds: Array.isArray(cp.linkedPinIds) ? cp.linkedPinIds : [],
              body: cp.body || '',
              createdAt: cp.createdAt || nowIso
            });
          });
        }

        appendZonesForMap(zones, wsChildMapId, childData, childPng.width, childPng.height);
        return cTitle;
      }

      var rootPins = Array.isArray(rootData.presetPins) ? rootData.presetPins : [];
      for (var pIdx = 0; pIdx < rootPins.length; pIdx++) {
        var rp = rootPins[pIdx];
        var rPair = toNormalizedPair({ x: rp.x, y: rp.y }, rootPng.width, rootPng.height);
        var isPortalPin = (rp.pinType === 'portal' || rp.type === 'portal');

        if (isPortalPin) {
          var ptlId = rp.portalId || ('portal_' + (pIdx + 1));
          var childStorageKey = 'town_portal_' + ptlId;
          var wsChildId = rp.targetMapId || childStorageKey;
          var portalPinId = rp.id || ('pin_' + ptlId);

          var resolvedTownTitle = await attachChildTownMap(
            wsChildId,
            portalPinId,
            childStorageKey,
            ptlId,
            rp.name,
            rp.subScale
          );

          pins.push({
            id: portalPinId,
            mapId: 'root',
            type: 'portal',
            targetMapId: wsChildId,
            x: rPair[0],
            y: rPair[1],
            name: String(rp.name || resolvedTownTitle || '하부 거점'),
            climate: rp.climate || '',
            tags: normalizeTagsArray(rp.tags, rp.tag, '마을'),
            linkedCharacterIds: Array.isArray(rp.linkedCharacterIds) ? rp.linkedCharacterIds : [],
            linkedEventIds: Array.isArray(rp.linkedEventIds) ? rp.linkedEventIds : [],
            linkedPinIds: Array.isArray(rp.linkedPinIds) ? rp.linkedPinIds : [],
            body: rp.body || '',
            portalId: ptlId,
            cropRect: rp.cropRect || null,
            createdAt: rp.createdAt || nowIso
          });
        } else {
          pins.push({
            id: rp.id || ('pin_lm_' + makeStableSlug(rp.name, pIdx + 1)),
            mapId: 'root',
            type: 'landmark',
            targetMapId: null,
            x: rPair[0],
            y: rPair[1],
            name: String(rp.name || ('거점 ' + (pIdx + 1))),
            climate: rp.climate || '',
            tags: normalizeTagsArray(rp.tags, rp.tag, '거점'),
            linkedCharacterIds: Array.isArray(rp.linkedCharacterIds) ? rp.linkedCharacterIds : [],
            linkedEventIds: Array.isArray(rp.linkedEventIds) ? rp.linkedEventIds : [],
            linkedPinIds: Array.isArray(rp.linkedPinIds) ? rp.linkedPinIds : [],
            body: rp.body || '',
            createdAt: rp.createdAt || nowIso
          });
        }
      }

      // Also attach any folder-grouped child towns in ProjectRegistry that didn't have a pin yet
      var extraChildren = allRegistry.filter(function (m) {
        return m.type === 'town' && m.parentId === rootStorageKey && !handledChildKeys.has(m.id);
      });
      for (var eIdx = 0; eIdx < extraChildren.length; eIdx++) {
        var extra = extraChildren[eIdx];
        var exPinId = 'pin_folder_' + extra.id;
        var exWsId = extra.id;
        await attachChildTownMap(exWsId, exPinId, extra.id, extra.portalId || null, extra.title, extra.scale);
        pins.push({
          id: exPinId,
          mapId: 'root',
          type: 'portal',
          targetMapId: exWsId,
          x: roundCoord(0.45 + (eIdx % 5) * 0.04),
          y: roundCoord(0.50 + Math.floor(eIdx / 5) * 0.05),
          name: extra.title || '하부 타운',
          climate: '',
          tags: ['마을'],
          linkedCharacterIds: [],
          linkedEventIds: [],
          linkedPinIds: [],
          body: '',
          portalId: extra.portalId || extra.id,
          cropRect: null,
          createdAt: nowIso
        });
      }
    }

    return {
      format: WS_BUNDLE_FORMAT,
      version: WS_BUNDLE_VERSION,
      exportedAt: nowIso,
      rootMapId: 'root',
      maps: maps,
      pins: pins,
      zones: zones,
      assets: assets,
      mapBuilderSource: {
        maps: mbMapsMeta
      }
    };
  }

  function downloadWorldStudioBundle(bundle, fallbackName) {
    var check = validateWsMapPackage(bundle);
    if (!check.valid) {
      throw new Error('WorldStudioMapBundle 검증 실패: ' + check.errors.join(', '));
    }
    var jsonText = JSON.stringify(bundle, null, 2);
    var blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    var rObj = bundle.maps[bundle.rootMapId || 'root'] || {};
    var filename = sanitizeFilename(rObj.name || fallbackName, 'worldstudio_bundle') + '.wsmap.json';
    triggerBlobDownload(blob, filename);
    // Also mirror directly into PC userdata/exports/ when connected via Wi-Fi LAN!
    LanSync.pushExportedWsMap(filename, jsonText);
    return { filename: filename, byteSize: blob.size };
  }

  /**
   * Real-Time Browser Bridge to WorldStudio (file:// safe via window.opener / window.open + postMessage,
   * plus BroadcastChannel("worldstudio_map_bridge") when on same origin)
   */
  var _pendingBridgeBundle = null;
  var _bridgeRetryTimers = [];
  var _onBridgeAckCallback = null;

  function clearBridgeRetries() {
    while (_bridgeRetryTimers.length > 0) {
      clearTimeout(_bridgeRetryTimers.pop());
    }
  }

  global.addEventListener('message', function (ev) {
    var msg = ev && ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'WORLDSTUDIO_READY' && _pendingBridgeBundle && ev.source) {
      try {
        ev.source.postMessage({ type: 'WORLDSTUDIO_IMPORT_MAP_BUNDLE', payload: _pendingBridgeBundle }, '*');
      } catch (_) {}
    } else if (msg.type === 'WORLDSTUDIO_IMPORT_ACK') {
      clearBridgeRetries();
      _pendingBridgeBundle = null;
      if (typeof _onBridgeAckCallback === 'function') {
        _onBridgeAckCallback(msg);
      }
      showToast('✅ 월드스튜디오에서 지도 번들을 실시간 수신·반영했습니다!', 'success', 3200);
    }
  });

  function getSavedWorldStudioUrl() {
    try {
      return localStorage.getItem(WS_TARGET_URL_KEY) || '../WorldStudio/index.html';
    } catch (_) {
      return '../WorldStudio/index.html';
    }
  }

  function setSavedWorldStudioUrl(url) {
    try {
      if (url && String(url).trim()) {
        localStorage.setItem(WS_TARGET_URL_KEY, String(url).trim());
      }
    } catch (_) {}
  }

  function sendBundleToWorldStudio(bundle, targetUrl, onAck) {
    clearBridgeRetries();
    _pendingBridgeBundle = bundle;
    _onBridgeAckCallback = onAck || null;
    var messageObj = {
      type: 'WORLDSTUDIO_IMPORT_MAP_BUNDLE',
      payload: bundle
    };
    var sentViaOpener = false;

    // 1. BroadcastChannel (works automatically when served over localhost / HTTP)
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        var bc = new BroadcastChannel('worldstudio_map_bridge');
        bc.postMessage(messageObj);
        setTimeout(function () { try { bc.close(); } catch (_) {} }, 1500);
      }
    } catch (_) {}

    // 2. If embedded inside WorldStudio in-app drawer (Android APK / iPad PWA / PC), post directly to parent!
    if (global.parent && global.parent !== global) {
      try {
        global.parent.postMessage(messageObj, '*');
        return { openedWindow: false, sentViaOpener: true };
      } catch (_) {}
    }

    // 2b. If WorldStudio opened MapBuilder as popup, send directly back to window.opener!
    if (global.opener && !global.opener.closed) {
      try {
        global.opener.postMessage(messageObj, '*');
        sentViaOpener = true;
      } catch (_) {}
    }

    // 3. Open or reuse named WorldStudioWindow (works 100% offline on file://!)
    var wsUrl = String(targetUrl || getSavedWorldStudioUrl()).trim();
    if (wsUrl) {
      setSavedWorldStudioUrl(wsUrl);
      var targetWin = null;
      try {
        targetWin = global.open(wsUrl, 'WorldStudioWindow');
      } catch (_) {}

      if (targetWin) {
        var postOnce = function () {
          if (!_pendingBridgeBundle || targetWin.closed) return;
          try {
            targetWin.postMessage(messageObj, '*');
          } catch (_) {}
        };
        postOnce();
        [300, 900, 1800, 3200].forEach(function (delay) {
          _bridgeRetryTimers.push(setTimeout(postOnce, delay));
        });
        return { openedWindow: true, sentViaOpener: sentViaOpener };
      }
    }

    return { openedWindow: false, sentViaOpener: sentViaOpener };
  }

  /**
   * Imports a full WorldStudioMapBundle (.wsmap.json) into MapBuilder's Folder Hub (AutoSave + ProjectRegistry),
   * preserving root continent + all child portal town maps + WorldStudio pin/zone links!
   */
  async function importBundleIntoLibrary(bundle) {
    var rootId = bundle.rootMapId || 'root';
    var rootCompat = convertBundleToCompatPkg(bundle, rootId);
    var newRootStorageId = (rootCompat.builderType === 'town' ? 'town_' : 'terrain_') + Date.now();

    var rootThumb = '';
    if (rootCompat.imageDataUrl) {
      try {
        var rImg = await decodeImage(rootCompat.imageDataUrl);
        var tc = document.createElement('canvas');
        tc.width = 320; tc.height = 240;
        tc.getContext('2d').drawImage(rImg, 0, 0, 320, 240);
        rootThumb = tc.toDataURL('image/jpeg', 0.82);
      } catch (_) {}
    }

    if (rootCompat.builderType === 'terrain') {
      var elev = new Float32Array(800 * 600);
      var biome = new Uint8Array(800 * 600);
      var sea = 0.40;
      var rivers = [];

      if (rootCompat.terrainField) {
        var dec = decodeTerrainField(rootCompat.terrainField);
        var full = cropTerrainSubRegion(dec, rootCompat.scale, { x: 0, y: 0, w: 1, h: 1, lockTargetGrid: true }, 800, 600);
        sea = full.seaLevel;
        elev = full.elevGrid;
        biome = full.biomeIdGrid;
        rivers = (dec.rivers || []).map(function (rv, idx) {
          return {
            id: 'rv-' + idx,
            widthPx: (rv.widthRatio || 0.005) * 1600,
            tapered: rv.tapered !== false,
            points: rv.points.map(function (p) { return { x: p[0] * 1600, y: p[1] * 1200 }; }),
            branches: []
          };
        });
      } else {
        elev.fill(0.18);
      }

      // Import child portal maps linked under root
      var childKeys = Object.keys(bundle.maps || {}).filter(function (k) {
        return k !== rootId && bundle.maps[k] && bundle.maps[k].parentMapId === rootId;
      });

      for (var ci = 0; ci < childKeys.length; ci++) {
        var cKey = childKeys[ci];
        var childCompat = convertBundleToCompatPkg(bundle, cKey);
        var matchingPin = rootCompat.presetPins.find(function (p) { return p.targetMapId === cKey; });
        var ptlId = (matchingPin && matchingPin.portalId) || cKey.replace(/^town_portal_/, '');
        if (matchingPin) {
          matchingPin.portalId = ptlId;
          matchingPin.targetMapId = 'town_portal_' + ptlId;
        }
        var childStorageId = 'town_portal_' + ptlId;
        var cThumb = '';
        var cDims = computeAspectGridDimensions((childCompat.scale.width || 500) / (childCompat.scale.height || 375), 480000);

        if (childCompat.imageDataUrl) {
          try {
            var cImg = await decodeImage(childCompat.imageDataUrl);
            var ctc = document.createElement('canvas');
            ctc.width = 320; ctc.height = 240;
            ctc.getContext('2d').drawImage(cImg, 0, 0, 320, 240);
            cThumb = ctc.toDataURL('image/jpeg', 0.82);
          } catch (_) {}
        }

        var cElev = new Float32Array(cDims.gw * cDims.gh);
        cElev.fill(0.45);
        await AutoSave.save(childStorageId, {
          portalId: ptlId,
          parentId: newRootStorageId,
          title: childCompat.title,
          scale: childCompat.scale,
          gridWidth: cDims.gw,
          gridHeight: cDims.gh,
          wsCleanPngDataUrl: childCompat.imageDataUrl || '',
          thumbDataUrl: cThumb,
          seaLevel: 0.40,
          elevGrid: cElev,
          presetPins: childCompat.presetPins,
          presetPolygons: childCompat.presetPolygons
        });
        await ProjectRegistry.upsertMap({
          id: childStorageId,
          storageKey: childStorageId,
          type: 'town',
          parentId: newRootStorageId,
          portalId: ptlId,
          title: childCompat.title,
          scale: childCompat.scale,
          thumbDataUrl: cThumb
        });
      }

      await AutoSave.save(newRootStorageId, {
        title: rootCompat.title,
        scale: rootCompat.scale,
        wsCleanPngDataUrl: rootCompat.imageDataUrl || '',
        thumbDataUrl: rootThumb,
        seaLevel: sea,
        elevGrid: elev,
        biomeIdGrid: biome,
        rivers: rivers,
        routes: (rootCompat.routes || []).map(function (rt) {
          return {
            id: rt.id,
            name: rt.name,
            style: rt.style || 'road',
            widthPx: rt.widthPx || 3.0,
            color: rt.color || '#6fa3eb',
            points: rt.points.map(function (p) { return { x: p[0] * 1600, y: p[1] * 1200 }; })
          };
        }),
        tectonicGuides: (rootCompat.tectonicGuides || []).map(function (tg) {
          return {
            id: tg.id,
            name: tg.name,
            type: tg.type || 'convergent',
            color: tg.color,
            points: tg.points.map(function (p) { return { x: p[0] * 1600, y: p[1] * 1200 }; })
          };
        }),
        presetPins: rootCompat.presetPins,
        presetPolygons: rootCompat.presetPolygons
      });

      await ProjectRegistry.upsertMap({
        id: newRootStorageId,
        storageKey: newRootStorageId,
        type: 'terrain',
        parentId: null,
        title: rootCompat.title,
        scale: rootCompat.scale,
        thumbDataUrl: rootThumb
      });
      return { rootId: newRootStorageId, title: rootCompat.title, childCount: childKeys.length };
    }

    // Standalone town bundle
    var tDims = computeAspectGridDimensions((rootCompat.scale.width || 500) / (rootCompat.scale.height || 375), 480000);
    var tElev = new Float32Array(tDims.gw * tDims.gh);
    tElev.fill(0.45);
    await AutoSave.save(newRootStorageId, {
      title: rootCompat.title,
      scale: rootCompat.scale,
      gridWidth: tDims.gw,
      gridHeight: tDims.gh,
      wsCleanPngDataUrl: rootCompat.imageDataUrl || '',
      thumbDataUrl: rootThumb,
      seaLevel: 0.40,
      elevGrid: tElev,
      presetPins: rootCompat.presetPins,
      presetPolygons: rootCompat.presetPolygons
    });
    await ProjectRegistry.upsertMap({
      id: newRootStorageId,
      storageKey: newRootStorageId,
      type: 'town',
      parentId: null,
      title: rootCompat.title,
      scale: rootCompat.scale,
      thumbDataUrl: rootThumb
    });
    return { rootId: newRootStorageId, title: rootCompat.title, childCount: 0 };
  }

  /**
   * Shared WorldStudio Sync Modal (Works in Hub index.html, TerrainBuilder & TownBuilder!)
   */
  var _wsSyncModalEl = null;
  async function openWorldStudioSyncModal(options) {
    options = options || {};
    if (!_wsSyncModalEl) {
      _wsSyncModalEl = document.createElement('div');
      _wsSyncModalEl.className = 'mb-modal-backdrop';
      _wsSyncModalEl.innerHTML =
        '<div class="mb-modal" style="max-width:520px;">' +
          '<div class="mb-modal-header">' +
            '<h3 class="mb-modal-title">🔗 WorldStudio 통합 번들 연동 (WorldStudioMapBundle v1)</h3>' +
            '<button type="button" class="mb-icon-btn" id="wsSyncBtnClose">✕</button>' +
          '</div>' +
          '<div class="mb-modal-body" style="gap:12px;">' +
            '<div id="wsSyncScopeRow" style="display:none;" class="mb-field">' +
              '<span class="mb-label" style="color:var(--ik-gold); font-weight:700;">내보내기 범위 선택</span>' +
              '<div class="ik-seg-group">' +
                '<button type="button" class="ik-seg-btn active" id="wsScopeFullTree">🌍 상위 대륙(root) + 전체 하부 타운 트리</button>' +
                '<button type="button" class="ik-seg-btn" id="wsScopeSingleMap">🏘️ 현재 타운 단독</button>' +
              '</div>' +
            '</div>' +
            '<div id="wsSyncSummaryBox" class="mb-section" style="padding:12px; gap:7px; font-size:12px; line-height:1.55;"></div>' +
            '<div class="mb-section" style="padding:12px; gap:8px;">' +
              '<div style="font-weight:700; font-size:12.5px; color:#93c5fd;">방법 1 · 표준 .wsmap.json 번들 파일 저장 (PC · 아이패드 · 안드로이드 100% 호환)</div>' +
              '<div class="mb-section-subtitle">월드스튜디오의 <b>[⚙️ 지도·스케일]</b> 또는 <b>[🗄️ 데이터·내보내기]</b>에서 선택하면 이미지(IndexedDB)·하부 포털 트리·핀·4대 레이어가 한 번에 스마트 병합됩니다.</div>' +
              '<button type="button" class="mb-btn primary block" id="wsSyncBtnDownload">📦 WorldStudio 통합 번들 (.wsmap.json) 다운로드</button>' +
            '</div>' +
            '<div class="mb-section" style="padding:12px; gap:8px;">' +
              '<div style="font-weight:700; font-size:12.5px; color:#6ee7b7;">방법 2 · 원클릭 브라우저 실시간 전송 (postMessage 브릿지)</div>' +
              '<div class="mb-section-subtitle">로컬 <code>file://</code> 환경에서도 월드스튜디오 창을 열거나 연결하여 파일 선택 없이 즉시 전송합니다.</div>' +
              '<div style="display:flex; gap:6px; align-items:center;">' +
                '<input type="text" class="mb-input" id="wsSyncTargetUrlInput" placeholder="../WorldStudio/index.html" style="flex:1; font-family:var(--font-mono); font-size:11.5px;" />' +
                '<button type="button" class="mb-btn emerald" id="wsSyncBtnLiveSend">🚀 실시간 전송 ➔</button>' +
              '</div>' +
              '<div id="wsSyncAckStatus" style="font-size:11px; color:var(--ik-text-muted);"></div>' +
            '</div>' +
          '</div>' +
        '</div>';
      document.body.appendChild(_wsSyncModalEl);
      document.getElementById('wsSyncBtnClose').addEventListener('click', function () {
        _wsSyncModalEl.classList.remove('open');
      });
    }

    var scopeRow = document.getElementById('wsSyncScopeRow');
    var btnFullTree = document.getElementById('wsScopeFullTree');
    var btnSingleMap = document.getElementById('wsScopeSingleMap');
    var summaryBox = document.getElementById('wsSyncSummaryBox');
    var urlInput = document.getElementById('wsSyncTargetUrlInput');
    var ackStatus = document.getElementById('wsSyncAckStatus');

    urlInput.value = getSavedWorldStudioUrl();
    ackStatus.textContent = (global.parent && global.parent !== global) || (global.opener && !global.opener.closed)
      ? '🟢 월드스튜디오 앱 창 연결 감지됨 — 클릭 즉시 현재 열린 세계관에 반영됩니다.'
      : '💡 월드스튜디오 HTML 경로(상대경로 또는 파일 URL)를 지정하면 새 창/열린 창으로 즉시 전송합니다.';

    var hasParentTree = !!(options.liveMapOverride && options.liveMapOverride.parentId);
    var useSingleMode = false;
    scopeRow.style.display = hasParentTree ? 'flex' : 'none';

    var currentBundle = null;

    async function rebuildPreview() {
      summaryBox.innerHTML = '<span style="color:var(--ik-gold);">⏳ WorldStudio 번들 패키징 및 고해상도 이미지 준비 중...</span>';
      currentBundle = await buildWorldStudioBundle({
        rootStorageKey: options.rootStorageKey,
        liveMapOverride: options.liveMapOverride,
        forceSingleMap: useSingleMode
      });

      var mapIds = Object.keys(currentBundle.maps);
      var rootMap = currentBundle.maps.root;
      var childMaps = mapIds.filter(function (k) { return k !== 'root'; }).map(function (k) { return currentBundle.maps[k]; });
      var portalPinCnt = currentBundle.pins.filter(function (p) { return p.type === 'portal'; }).length;
      var lmPinCnt = currentBundle.pins.filter(function (p) { return p.type === 'landmark'; }).length;

      var cntTec = currentBundle.zones.filter(function (z) { return z.layer === 'tectonic'; }).length;
      var cntCli = currentBundle.zones.filter(function (z) { return z.layer === 'climate'; }).length;
      var cntTer = currentBundle.zones.filter(function (z) { return z.layer === 'territory'; }).length;
      var cntRou = currentBundle.zones.filter(function (z) { return z.layer === 'route'; }).length;

      var childListHtml = childMaps.length > 0
        ? childMaps.map(function (cm) {
            return '<span class="mb-brand-badge emerald" style="margin-right:4px; margin-top:3px;">🏘️ ' + cm.name + ' (' + cm.widthKm + '×' + cm.heightKm + cm.unit + ')</span>';
          }).join('')
        : '<span style="color:var(--ik-text-muted);">연결된 하부 타운 없음</span>';

      summaryBox.innerHTML =
        '<div>🌍 <b>루트 지도 (<code>maps.root</code>)</b>: <span style="color:var(--ik-gold); font-weight:700;">' + rootMap.name + '</span> (' + rootMap.widthKm + ' × ' + rootMap.heightKm + ' ' + rootMap.unit + ')</div>' +
        '<div>🌀 <b>연결된 하부 포털 지도 (' + childMaps.length + '개)</b>:<div>' + childListHtml + '</div></div>' +
        '<div>📍 <b>핀 데이터 (<code>pins</code>)</b>: 포털 핀 <b>' + portalPinCnt + '</b>개 · 거점 핀 <b>' + lmPinCnt + '</b>개</div>' +
        '<div>📑 <b>4대 레이어 (<code>zones</code>)</b>: 판 경계 <b>' + cntTec + '</b> · 기후대 <b>' + cntCli + '</b> · 세력권 <b>' + cntTer + '</b> · 이동 루트 <b>' + cntRou + '</b></div>';
    }

    btnFullTree.onclick = function () {
      useSingleMode = false;
      btnFullTree.classList.add('active');
      btnSingleMap.classList.remove('active');
      rebuildPreview();
    };
    btnSingleMap.onclick = function () {
      useSingleMode = true;
      btnSingleMap.classList.add('active');
      btnFullTree.classList.remove('active');
      rebuildPreview();
    };

    document.getElementById('wsSyncBtnDownload').onclick = function () {
      if (!currentBundle) return;
      var res = downloadWorldStudioBundle(currentBundle);
      showToast('📦 [' + res.filename + '] WorldStudio 번들 저장 완료!', 'success');
    };

    document.getElementById('wsSyncBtnLiveSend').onclick = function () {
      if (!currentBundle) return;
      ackStatus.style.color = '#fcd34d';
      ackStatus.textContent = '📡 월드스튜디오 창으로 번들 데이터를 전송 중입니다...';
      sendBundleToWorldStudio(currentBundle, urlInput.value, function () {
        ackStatus.style.color = '#6ee7b7';
        ackStatus.textContent = '✅ 월드스튜디오 반영 완료! (스마트 병합 성공)';
      });
    };

    btnFullTree.classList.add('active');
    btnSingleMap.classList.remove('active');
    _wsSyncModalEl.classList.add('open');
    await rebuildPreview();
  }

  /* --------------------------------------------------------------------------
   * 11. Lossless Project Backup Pack (.mbpack.json) for Offline iPad <-> PC Transfer
   *     Preserves ALL editable layers, elevation fields, sub-towns & custom PNG stamps!
   * -------------------------------------------------------------------------- */
  var BackupPack = (function () {
    var FORMAT = 'MapBuilderBackupPack-v1';

    async function exportBackup(filterContinentId) {
      var allMaps = await ProjectRegistry.getAllMaps();
      var selectedMaps = allMaps;
      if (filterContinentId && filterContinentId !== 'ALL') {
        selectedMaps = allMaps.filter(function (m) {
          return m.id === filterContinentId || m.parentId === filterContinentId;
        });
      }

      var records = [];
      for (var i = 0; i < selectedMaps.length; i++) {
        var m = selectedMaps[i];
        var key = m.storageKey || m.id;
        var rec = await AutoSave.load(key);
        if (rec && rec.data) {
          records.push({
            key: key,
            updatedAt: rec.updatedAt || m.updatedAt || Date.now(),
            data: encodeRecordWithTypedArrays(rec.data)
          });
        }
        if (m.portalId) {
          var pInit = await AutoSave.load('portal_init_' + m.portalId);
          if (pInit && pInit.data) {
            records.push({
              key: 'portal_init_' + m.portalId,
              updatedAt: pInit.updatedAt || Date.now(),
              data: encodeRecordWithTypedArrays(pInit.data)
            });
          }
        }
      }

      var customStamps = [];
      if (MapShared.StampDB) {
        await MapShared.StampDB.init();
        MapShared.StampDB.getAllStamps({ onlyCustom: true }).forEach(function (st) {
          customStamps.push({
            id: st.id,
            name: st.name,
            category: st.category,
            width: st.width,
            height: st.height,
            createdAt: st.createdAt,
            dataUrl: st.dataUrl
          });
        });
      }

      var pack = {
        format: FORMAT,
        exportedAt: new Date().toISOString(),
        mapsMeta: selectedMaps,
        records: records,
        customStamps: customStamps
      };

      var baseTitle = selectedMaps.length === 1 ? selectedMaps[0].title : 'mapbuilder_backup';
      var filename = sanitizeFilename(baseTitle, 'mapbuilder_backup') + '.mbpack.json';
      var blob = new Blob([JSON.stringify(pack)], { type: 'application/json;charset=utf-8' });
      triggerBlobDownload(blob, filename);
      return { filename: filename, mapCount: selectedMaps.length, stampCount: customStamps.length };
    }

    async function importBackupObject(pack) {
      if (!pack || pack.format !== FORMAT || !Array.isArray(pack.mapsMeta)) {
        throw new Error('유효한 MapBuilder 백업 패키지(.mbpack.json) 파일이 아닙니다.');
      }

      var records = Array.isArray(pack.records) ? pack.records : [];
      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        if (!r || !r.key || !r.data) continue;
        var existing = await AutoSave.load(r.key);
        if (!existing || (r.updatedAt || 0) >= (existing.updatedAt || 0)) {
          await AutoSave.save(r.key, decodeRecordWithTypedArrays(r.data), r.updatedAt || Date.now());
        }
      }

      for (var j = 0; j < pack.mapsMeta.length; j++) {
        await ProjectRegistry.upsertMap(pack.mapsMeta[j]);
      }

      var importedStamps = 0;
      if (Array.isArray(pack.customStamps) && pack.customStamps.length > 0 && MapShared.StampDB && MapShared.StampDB.importCustomRecords) {
        importedStamps = await MapShared.StampDB.importCustomRecords(pack.customStamps);
      }

      return {
        mapCount: pack.mapsMeta.length,
        stampCount: importedStamps
      };
    }

    function promptImportBackup(onSuccess) {
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,.mbpack.json,application/json';
      input.style.display = 'none';
      document.body.appendChild(input);

      input.addEventListener('change', function () {
        var f = input.files && input.files[0];
        document.body.removeChild(input);
        if (!f) return;
        var reader = new FileReader();
        reader.onload = async function () {
          try {
            var parsed = JSON.parse(reader.result);
            // Also accept .wsmap.json gracefully if user picked a WorldStudio bundle!
            if (parsed && parsed.format === WS_BUNDLE_FORMAT) {
              var bRes = await importBundleIntoLibrary(parsed);
              if (typeof onSuccess === 'function') onSuccess({ mapCount: 1 + bRes.childCount, stampCount: 0 });
              return;
            }
            var res = await importBackupObject(parsed);
            if (typeof onSuccess === 'function') onSuccess(res);
          } catch (err) {
            showToast('백업 가져오기 오류: ' + (err.message || err), 'error', 3600);
          }
        };
        reader.readAsText(f, 'utf-8');
      });
      input.click();
    }

    return {
      FORMAT: FORMAT,
      exportBackup: exportBackup,
      importBackupObject: importBackupObject,
      promptImportBackup: promptImportBackup
    };
  })();

  // Register Offline-First Service Worker automatically when served over HTTP/HTTPS (GitHub Pages / LAN)
  if (global.navigator && 'serviceWorker' in global.navigator && global.location && (global.location.protocol === 'http:' || global.location.protocol === 'https:')) {
    global.addEventListener('load', function () {
      var swPath = (global.location.pathname.indexOf('/TerrainBuilder/') !== -1 || global.location.pathname.indexOf('/TownBuilder/') !== -1)
        ? '../sw.js'
        : './sw.js';
      global.navigator.serviceWorker.register(swPath).catch(function () {});
    });
  }

  /* --------------------------------------------------------------------------
   * Export to window.MapShared
   * -------------------------------------------------------------------------- */
  MapShared.WsMapBridge = {
    FORMAT: WSMAP_FORMAT,
    BUNDLE_FORMAT: WS_BUNDLE_FORMAT,
    sanitizeFilename: sanitizeFilename,
    renderCompositeCanvas: renderCompositeCanvas,
    exportHighResPNG: exportHighResPNG,
    buildWsMapPackage: buildWsMapPackage,
    validateWsMapPackage: validateWsMapPackage,
    exportWsMapJson: exportWsMapJson,
    importWsMapData: importWsMapData,
    promptImportWsMap: promptImportWsMap,
    encodeTerrainField: encodeTerrainField,
    decodeTerrainField: decodeTerrainField,
    cropTerrainSubRegion: cropTerrainSubRegion,
    computeAspectGridDimensions: computeAspectGridDimensions,
    buildWorldStudioBundle: buildWorldStudioBundle,
    downloadWorldStudioBundle: downloadWorldStudioBundle,
    sendBundleToWorldStudio: sendBundleToWorldStudio,
    importBundleIntoLibrary: importBundleIntoLibrary,
    openWorldStudioSyncModal: openWorldStudioSyncModal
  };

  MapShared.AutoSave = AutoSave;
  MapShared.LanSync = LanSync;
  MapShared.BackupPack = BackupPack;
  MapShared.InputPrefs = InputPrefs;
  MapShared.ProjectRegistry = ProjectRegistry;
  MapShared.computeScaleBar = computeScaleBar;
  MapShared.createViewportController = createViewportController;
  MapShared.showToast = showToast;
  MapShared.ColorPicker = ColorPicker;
  MapShared.initCustomColorPickers = ColorPicker.initCustomColorPickers;
})(window);
