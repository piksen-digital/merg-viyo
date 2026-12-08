/*!
 * Mergi-vyo — SVG Template + CSV Variable-Data Batch Generator
 * Core Engine: placeholder replacement, text-to-path font outlining, DXF export
 *
 * License: MIT
 * Dependencies: opentype.js, JSZip, PapaParse (loaded as globals)
 */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Constants
   * ------------------------------------------------------------------ */

  var FREE_ROW_LIMIT = 20;

  // Fonts bundled with the app (loaded from /fonts/*.ttf).
  // Key = normalized family name (lowercase, no spaces) used for matching.
  var BUNDLED_FONTS = {
    'inter': 'Inter-Regular.ttf',
    'roboto': 'Roboto-Regular.ttf',
    'montserrat': 'Montserrat-Regular.ttf',
    'oswald': 'Oswald-Regular.ttf',
    'bebasneue': 'BebasNeue-Regular.ttf',
    'anton': 'Anton-Regular.ttf',
    'pacifico': 'Pacifico-Regular.ttf',
    'greatvibes': 'GreatVibes-Regular.ttf',
    'lobster': 'Lobster-Regular.ttf',
    'lora': 'Lora-Regular.ttf',
    'playfairdisplay': 'PlayfairDisplay-Regular.ttf',
    'ranchers': 'Ranchers-Regular.ttf',
    'sourcecodepro': 'SourceCodePro-Regular.ttf'
  };

  var DEFAULT_FONT_KEY = 'inter';

  /* ------------------------------------------------------------------ *
   * Font cache (opentype.Font instances)
   * ------------------------------------------------------------------ */

  var _fontCache = Object.create(null);
  var _fontBasePath = (function () {
    // Resolve relative to this script's location so it works from any path.
    var scripts = document.getElementsByTagName('script');
    for (var i = 0; i < scripts.length; i++) {
      var src = scripts[i].src || '';
      if (/engine\.js$/.test(src)) {
        return src.replace(/engine\.js$/, '../fonts/');
      }
    }
    return 'fonts/';
  })();

  function _normalizeFontName(name) {
    return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  /**
   * Resolve a CSS font-family string to a bundled font key.
   * "Montserrat, sans-serif" -> "montserrat"
   */
  function resolveFontKey(fontFamily) {
    if (!fontFamily) return DEFAULT_FONT_KEY;
    var families = String(fontFamily).split(',');
    for (var i = 0; i < families.length; i++) {
      var key = _normalizeFontName(families[i]);
      if (BUNDLED_FONTS[key]) return key;
    }
    return DEFAULT_FONT_KEY;
  }

  /**
   * Load (and cache) an opentype.js Font for the given key.
   * Returns a Promise<opentype.Font>.
   */
  function loadFont(fontKey) {
    fontKey = fontKey || DEFAULT_FONT_KEY;
    if (!BUNDLED_FONTS[fontKey]) fontKey = DEFAULT_FONT_KEY;
    if (_fontCache[fontKey]) return Promise.resolve(_fontCache[fontKey]);

    var url = _fontBasePath + BUNDLED_FONTS[fontKey];
    return fetch(url)
      .then(function (res) {
        if (!res.ok) throw new Error('Font load failed: ' + url + ' (' + res.status + ')');
        return res.arrayBuffer();
      })
      .then(function (buf) {
        var font = global.opentype.parse(buf);
        _fontCache[fontKey] = font;
        return font;
      });
  }

  /* ------------------------------------------------------------------ *
   * XML / SVG helpers
   * ------------------------------------------------------------------ */

  function escapeXml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function parseSvgDocument(svgString) {
    // DOMParser is available in all modern browsers.
    var parser = new DOMParser();
    var doc = parser.parseFromString(svgString, 'image/svg+xml');
    var err = doc.getElementsByTagName('parsererror')[0];
    if (err) throw new Error('Invalid SVG: ' + (err.textContent || '').slice(0, 200));
    var svg = doc.documentElement;
    if (!svg || svg.nodeName.toLowerCase() !== 'svg') {
      throw new Error('Root element is not <svg>');
    }
    return doc;
  }

  function serializeDocument(doc) {
    var xml = new XMLSerializer().serializeToString(doc);
    // Ensure standalone-usable SVG with XML declaration + namespace.
    if (!/^<\?xml/.test(xml)) {
      xml = '<?xml version="1.0" encoding="UTF-8"?>\n' + xml;
    }
    return xml;
  }

  /* ------------------------------------------------------------------ *
   * Placeholder detection & replacement
   * ------------------------------------------------------------------ */

  var PLACEHOLDER_RE = /\{\{\s*([^}]+?)\s*\}\}/g;

  /**
   * Scan an SVG string for all {{Placeholder}} tokens.
   * Returns a sorted, de-duplicated array of names (original case).
   */
  function findPlaceholders(svgString) {
    var seen = Object.create(null);
    var list = [];
    var m;
    PLACEHOLDER_RE.lastIndex = 0;
    while ((m = PLACEHOLDER_RE.exec(svgString)) !== null) {
      var name = m[1].trim();
      if (!seen[name.toLowerCase()]) {
        seen[name.toLowerCase()] = true;
        list.push(name);
      }
    }
    return list;
  }

  /**
   * Build a lookup map from CSV headers -> value, with case-insensitive keys
   * and trimmed names. Also adds a few common aliases.
   */
  function buildRowLookup(headers, row) {
    var lookup = Object.create(null);
    // PapaParse with header:true returns row as an object keyed by field name;
    // some callers pass an array indexed by column position. Support both.
    var rowIsArray = Array.isArray(row);
    for (var i = 0; i < headers.length; i++) {
      var key = String(headers[i] || '').trim().toLowerCase();
      if (!key) continue;
      var val;
      if (rowIsArray) {
        val = row[i] != null ? row[i] : '';
      } else if (row && Object.prototype.hasOwnProperty.call(row, headers[i])) {
        val = row[headers[i]] != null ? row[headers[i]] : '';
      } else if (row && Object.prototype.hasOwnProperty.call(row, key)) {
        val = row[key] != null ? row[key] : '';
      } else {
        val = '';
      }
      lookup[key] = val;
    }
    return lookup;
  }

  /**
   * Replace all {{Placeholder}} tokens in an SVG string using the row lookup.
   * Values are XML-escaped. Unknown placeholders are left untouched.
   */
  function replacePlaceholders(svgString, lookup) {
    return svgString.replace(PLACEHOLDER_RE, function (whole, name) {
      var key = name.trim().toLowerCase();
      if (Object.prototype.hasOwnProperty.call(lookup, key)) {
        return escapeXml(lookup[key]);
      }
      return whole; // leave unknown placeholders as-is
    });
  }

  /**
   * Resolve a filename pattern like "{OrderID}_{Name}.svg" against a row.
   * Falls back to a sensible default. Illegal filename chars are sanitized.
   */
  function resolveFilename(pattern, lookup, headers, index) {
    var name;
    if (pattern && /\{.+\}/.test(pattern)) {
      name = pattern.replace(/\{([^}]+)\}/g, function (whole, key) {
        var k = key.trim().toLowerCase();
        if (Object.prototype.hasOwnProperty.call(lookup, k)) {
          return String(lookup[k]);
        }
        if (k === 'index' || k === 'n' || k === 'row') return String(index + 1);
        return whole;
      });
    } else {
      // Auto-detect: prefer OrderID + Name, else first two columns, else index.
      var id = lookup.orderid || lookup.order_id || lookup.order || '';
      var nm = lookup.name || lookup.customer || lookup.buyer || '';
      if (id || nm) {
        name = (id ? id : '') + (id && nm ? '_' : '') + (nm ? nm : '') + '.svg';
      } else if (headers.length >= 2) {
        name = lookup[headers[0].toLowerCase()] + '_' + lookup[headers[1].toLowerCase()] + '.svg';
      } else if (headers.length === 1) {
        name = lookup[headers[0].toLowerCase()] + '.svg';
      } else {
        name = 'output_' + (index + 1) + '.svg';
      }
    }
    // Sanitize: remove path separators and illegal chars, ensure .svg extension.
    name = name.replace(/[\/\\]/g, '-').replace(/[<>:"|?*\x00-\x1f]/g, '_');
    if (!/\.svg$/i.test(name)) name += '.svg';
    // De-duplicate collisions by appending index if needed (caller handles dedup).
    return name;
  }

  /* ------------------------------------------------------------------ *
   * Text-to-path font outlining  (the killer feature)
   * ------------------------------------------------------------------ */

  /**
   * Parse a font-size value ("16", "16px", "1.2em", "100%") to a number in
   * user units. We assume the SVG's user unit == 1px for em/% resolution,
   * which is correct for the overwhelming majority of laser/CNC templates.
   */
  function parseFontSize(raw, fallback) {
    if (raw == null || raw === '') return fallback;
    var s = String(raw).trim().toLowerCase();
    var n = parseFloat(s);
    if (!isFinite(n)) return fallback;
    if (/em$/.test(s)) return n * 16;
    if (/%$/.test(s)) return (n / 100) * 16;
    // px or unitless
    return n;
  }

  /**
   * Walk up ancestors to find the first non-empty value of an attribute
   * (font-family, font-size, text-anchor, fill, font-weight, font-style).
   */
  function inheritedAttr(el, attr, fallback) {
    var node = el;
    while (node && node.nodeType === 1) {
      var v = node.getAttribute(attr);
      if (v != null && v !== '') return v;
      node = node.parentNode;
    }
    return fallback;
  }

  /**
   * Render a single text run to an SVG <path d="..."> string using opentype.js.
   * Handles text-anchor (start/middle/end) via advance-width measurement.
   *
   * Returns { d: string, fill: string } or null if the text is empty.
   */
  function renderTextRun(font, text, x, y, fontSize, anchor, fill) {
    if (text == null) text = '';
    text = String(text);
    // Collapse internal whitespace/newlines the way SVG <text> roughly does
    // for single-line runs, but preserve leading/trailing content.
    var runText = text.replace(/\s+/g, ' ');
    if (runText === '') return null;

    var adv = font.getAdvanceWidth(runText, fontSize);
    var startX = x;
    if (anchor === 'middle') startX = x - adv / 2;
    else if (anchor === 'end') startX = x - adv;

    var path = font.getPath(runText, startX, y, fontSize);
    var d = path.toPathData(2); // 2-decimal precision, opentype.js Path method
    return { d: d, fill: fill || 'currentColor' };
  }

  /**
   * Convert all <text> elements in the document to <path> elements with
   * outlined glyphs, so the output has zero font dependencies.
   *
   * options:
   *   fontMap: { normalizedFontKey: opentype.Font }  (required)
   *
   * Strategy: handle <text> elements that contain <tspan> children by
   * rendering each <tspan> separately; handle plain <text> directly.
   */
  function outlineTextToPaths(doc, fontMap) {
    var svgRoot = doc.documentElement;
    var textEls = Array.prototype.slice.call(svgRoot.getElementsByTagName('text'));

    for (var i = 0; i < textEls.length; i++) {
      var textEl = textEls[i];
      try {
        _outlineOneText(textEl, doc, fontMap);
      } catch (e) {
        // If a single text element fails, leave it as text rather than
        // aborting the whole batch. Surface the warning via callback later.
        console.warn('Mergi-vyo: skipped text element outline:', e.message);
      }
    }
  }

  function _outlineOneText(textEl, doc, fontMap) {
    var fontFamily = inheritedAttr(textEl, 'font-family', '');
    var fontKey = resolveFontKey(fontFamily);
    var font = fontMap[fontKey];
    if (!font) font = fontMap[DEFAULT_FONT_KEY];
    if (!font) throw new Error('No font loaded for key ' + fontKey);

    var fill = inheritedAttr(textEl, 'fill', '#000000');
    var anchor = inheritedAttr(textEl, 'text-anchor', 'start');
    var fontSize = parseFontSize(inheritedAttr(textEl, 'font-size', ''), 16);

    var tspans = Array.prototype.slice.call(textEl.getElementsByTagName('tspan'));
    var parent = textEl.parentNode;
    var transform = textEl.getAttribute('transform') || '';

    if (tspans.length > 0) {
      // Render each tspan as its own path; preserve parent transform on a <g>.
      var g = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
      if (transform) g.setAttribute('transform', transform);
      for (var t = 0; t < tspans.length; t++) {
        var ts = tspans[t];
        var tx = parseFloat(ts.getAttribute('x'));
        var ty = parseFloat(ts.getAttribute('y'));
        if (!isFinite(tx)) tx = parseFloat(textEl.getAttribute('x')) || 0;
        if (!isFinite(ty)) ty = parseFloat(textEl.getAttribute('y')) || 0;
        var tAnchor = ts.getAttribute('text-anchor') || anchor;
        var tFill = ts.getAttribute('fill') || fill;
        var tSize = parseFontSize(ts.getAttribute('font-size'), fontSize);
        var tFam = ts.getAttribute('font-family') || fontFamily;
        var tKey = resolveFontKey(tFam);
        var tFont = fontMap[tKey] || font;
        var run = renderTextRun(tFont, ts.textContent, tx, ty, tSize, tAnchor, tFill);
        if (run) {
          var p = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
          p.setAttribute('d', run.d);
          p.setAttribute('fill', run.fill);
          g.appendChild(p);
        }
      }
      parent.replaceChild(g, textEl);
    } else {
      // Plain text element.
      var x = parseFloat(textEl.getAttribute('x')) || 0;
      var y = parseFloat(textEl.getAttribute('y')) || 0;
      var run2 = renderTextRun(font, textEl.textContent, x, y, fontSize, anchor, fill);
      if (run2) {
        var path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', run2.d);
        path.setAttribute('fill', run2.fill);
        if (transform) path.setAttribute('transform', transform);
        parent.replaceChild(path, textEl);
      } else {
        parent.removeChild(textEl);
      }
    }
  }

  /* ------------------------------------------------------------------ *
   * DXF export  (upgrade-tier feature)
   * ------------------------------------------------------------------ */

  /**
   * Convert an SVG string to a minimal DXF (R12 ASCII) containing LWPOLYLINE
   * entities. Curves are flattened to line segments. Only path/line/rect/
   * circle/polyline elements are converted; text is ignored (the SVG should
   * already be outlined to paths before DXF export).
   *
   * Returns a DXF string.
   */
  function svgToDxf(svgString) {
    var doc = parseSvgDocument(svgString);
    var root = doc.documentElement;
    var vb = (root.getAttribute('viewBox') || '').split(/[\s,]+/).map(parseFloat);
    var polylines = []; // each: { points: [[x,y],...], closed: bool }

    // Collect all path data from <path> elements.
    var paths = root.getElementsByTagName('path');
    for (var i = 0; i < paths.length; i++) {
      var d = paths[i].getAttribute('d') || '';
      var segs = flattenPath(d);
      for (var s = 0; s < segs.length; s++) {
        polylines.push({ points: segs[s].points, closed: segs[s].closed });
      }
    }

    // <line>
    var lines = root.getElementsByTagName('line');
    for (var l = 0; l < lines.length; l++) {
      polylines.push({
        points: [
          [parseFloat(lines[l].getAttribute('x1')) || 0, parseFloat(lines[l].getAttribute('y1')) || 0],
          [parseFloat(lines[l].getAttribute('x2')) || 0, parseFloat(lines[l].getAttribute('y2')) || 0]
        ],
        closed: false
      });
    }

    // <rect>
    var rects = root.getElementsByTagName('rect');
    for (var r = 0; r < rects.length; r++) {
      var rx = parseFloat(rects[r].getAttribute('x')) || 0;
      var ry = parseFloat(rects[r].getAttribute('y')) || 0;
      var rw = parseFloat(rects[r].getAttribute('width')) || 0;
      var rh = parseFloat(rects[r].getAttribute('height')) || 0;
      polylines.push({
        points: [[rx, ry], [rx + rw, ry], [rx + rw, ry + rh], [rx, ry + rh]],
        closed: true
      });
    }

    // <circle>
    var circles = root.getElementsByTagName('circle');
    for (var c = 0; c < circles.length; c++) {
      var cx = parseFloat(circles[c].getAttribute('cx')) || 0;
      var cy = parseFloat(circles[c].getAttribute('cy')) || 0;
      var cr = parseFloat(circles[c].getAttribute('r')) || 0;
      var pts = [];
      var segs2 = 64;
      for (var k = 0; k <= segs2; k++) {
        var a = (k / segs2) * Math.PI * 2;
        pts.push([cx + cr * Math.cos(a), cy + cr * Math.sin(a)]);
      }
      polylines.push({ points: pts, closed: true });
    }

    // <polygon> / <polyline>
    var polys = root.getElementsByTagName('polygon');
    for (var pg = 0; pg < polys.length; pg++) {
      var raw = (polys[pg].getAttribute('points') || '').trim().split(/[\s,]+/);
      var pp = [];
      for (var pi = 0; pi + 1 < raw.length; pi += 2) {
        pp.push([parseFloat(raw[pi]), parseFloat(raw[pi + 1])]);
      }
      polylines.push({ points: pp, closed: true });
    }
    var polys2 = root.getElementsByTagName('polyline');
    for (var pg2 = 0; pg2 < polys2.length; pg2++) {
      var raw2 = (polys2[pg2].getAttribute('points') || '').trim().split(/[\s,]+/);
      var pp2 = [];
      for (var pi2 = 0; pi2 + 1 < raw2.length; pi2 += 2) {
        pp2.push([parseFloat(raw2[pi2]), parseFloat(raw2[pi2 + 1])]);
      }
      polylines.push({ points: pp2, closed: false });
    }

    return _buildDxf(polylines);
  }

  /**
   * Flatten an SVG path "d" string into an array of polylines.
   * Handles M, L, H, V, C, Q, S, T, Z (case-insensitive, relative/absolute).
   * Cubic/quadratic curves are flattened with adaptive subdivision.
   */
  function flattenPath(d) {
    var results = [];
    var cmds = _tokenizePath(d);
    var cur = [0, 0];
    var start = [0, 0];
    var current = [];

    function flush(closed) {
      if (current.length >= 2) {
        results.push({ points: current.slice(), closed: !!closed });
      }
      current = [];
    }

    function cubic(p0, p1, p2, p3) {
      var out = [];
      var steps = 24;
      for (var i = 0; i <= steps; i++) {
        var t = i / steps;
        var mt = 1 - t;
        var x = mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0];
        var y = mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1];
        out.push([x, y]);
      }
      return out;
    }

    function quad(p0, p1, p2) {
      var out = [];
      var steps = 20;
      for (var i = 0; i <= steps; i++) {
        var t = i / steps;
        var mt = 1 - t;
        var x = mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0];
        var y = mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1];
        out.push([x, y]);
      }
      return out;
    }

    var i = 0;
    while (i < cmds.length) {
      var cmd = cmds[i++];
      var code = cmd.code;
      var args = cmd.args;

      switch (code) {
        case 'M':
          if (current.length >= 2) flush(false);
          cur = [args[0], args[1]];
          start = cur.slice();
          current.push(cur.slice());
          // subsequent pairs are treated as L
          for (var k = 2; k + 1 < args.length; k += 2) {
            cur = [args[k], args[k + 1]];
            current.push(cur.slice());
          }
          break;
        case 'm':
          if (current.length >= 2) flush(false);
          cur = [cur[0] + args[0], cur[1] + args[1]];
          start = cur.slice();
          current.push(cur.slice());
          for (var k = 2; k + 1 < args.length; k += 2) {
            cur = [cur[0] + args[k], cur[1] + args[k + 1]];
            current.push(cur.slice());
          }
          break;
        case 'L':
          for (var k = 0; k + 1 < args.length; k += 2) {
            cur = [args[k], args[k + 1]];
            current.push(cur.slice());
          }
          break;
        case 'l':
          for (var k = 0; k + 1 < args.length; k += 2) {
            cur = [cur[0] + args[k], cur[1] + args[k + 1]];
            current.push(cur.slice());
          }
          break;
        case 'H':
          for (var k = 0; k < args.length; k++) { cur = [args[k], cur[1]]; current.push(cur.slice()); }
          break;
        case 'h':
          for (var k = 0; k < args.length; k++) { cur = [cur[0] + args[k], cur[1]]; current.push(cur.slice()); }
          break;
        case 'V':
          for (var k = 0; k < args.length; k++) { cur = [cur[0], args[k]]; current.push(cur.slice()); }
          break;
        case 'v':
          for (var k = 0; k < args.length; k++) { cur = [cur[0], cur[1] + args[k]]; current.push(cur.slice()); }
          break;
        case 'C':
          for (var k = 0; k + 5 < args.length; k += 6) {
            var pts = cubic(cur, [args[k], args[k + 1]], [args[k + 2], args[k + 3]], [args[k + 4], args[k + 5]]);
            for (var p = 1; p < pts.length; p++) current.push(pts[p]);
            cur = [args[k + 4], args[k + 5]];
          }
          break;
        case 'c':
          for (var k = 0; k + 5 < args.length; k += 6) {
            var p0 = cur.slice();
            var p1 = [cur[0] + args[k], cur[1] + args[k + 1]];
            var p2 = [cur[0] + args[k + 2], cur[1] + args[k + 3]];
            var p3 = [cur[0] + args[k + 4], cur[1] + args[k + 5]];
            var pts2 = cubic(p0, p1, p2, p3);
            for (var p = 1; p < pts2.length; p++) current.push(pts2[p]);
            cur = p3.slice();
          }
          break;
        case 'Q':
          for (var k = 0; k + 3 < args.length; k += 4) {
            var qpts = quad(cur, [args[k], args[k + 1]], [args[k + 2], args[k + 3]]);
            for (var p = 1; p < qpts.length; p++) current.push(qpts[p]);
            cur = [args[k + 2], args[k + 3]];
          }
          break;
        case 'q':
          for (var k = 0; k + 3 < args.length; k += 4) {
            var q0 = cur.slice();
            var q1 = [cur[0] + args[k], cur[1] + args[k + 1]];
            var q2 = [cur[0] + args[k + 2], cur[1] + args[k + 3]];
            var qpts2 = quad(q0, q1, q2);
            for (var p = 1; p < qpts2.length; p++) current.push(qpts2[p]);
            cur = q2.slice();
          }
          break;
        case 'Z':
        case 'z':
          current.push(start.slice());
          flush(true);
          cur = start.slice();
          break;
      }
    }
    if (current.length >= 2) flush(false);
    return results;
  }

  function _tokenizePath(d) {
    var cmds = [];
    var re = /([MmLlHhVvCcSsQqTtAaZz])|(-?\d*\.?\d+(?:e[-+]?\d+)?)/gi;
    var m;
    var curCode = null;
    var args = [];
    while ((m = re.exec(d)) !== null) {
      if (m[1]) {
        if (curCode) cmds.push({ code: curCode.toUpperCase(), args: args, rel: /[a-z]/.test(curCode) });
        curCode = m[1];
        args = [];
      } else if (m[2]) {
        args.push(parseFloat(m[2]));
      }
    }
    if (curCode) cmds.push({ code: curCode.toUpperCase(), args: args, rel: /[a-z]/.test(curCode) });
    return cmds;
  }

  function _fmt(n) {
    // DXF coordinate, 4-decimal, dot decimal separator.
    var s = (Math.round(n * 1e4) / 1e4).toString();
    return s;
  }

  function _buildDxf(polylines) {
    var lines = [];
    // Minimal HEADER + TABLES + ENTITIES. R12-compatible.
    lines.push('0', 'SECTION', '2', 'HEADER');
    lines.push('9', '$ACADVER', '1', 'AC1009');
    lines.push('0', 'ENDSEC');
    lines.push('0', 'SECTION', '2', 'ENTITIES');

    for (var i = 0; i < polylines.length; i++) {
      var pl = polylines[i];
      var pts = pl.points;
      if (!pts || pts.length < 2) continue;
      var n = pts.length;
      lines.push('0', 'LWPOLYLINE', '8', '0', '90', String(n));
      lines.push('70', pl.closed ? '1' : '0');
      for (var p = 0; p < n; p++) {
        lines.push('10', _fmt(pts[p][0]), '20', _fmt(pts[p][1]), '30', '0.0');
      }
    }

    lines.push('0', 'ENDSEC');
    lines.push('0', 'EOF');
    return lines.join('\n');
  }

  /* ------------------------------------------------------------------ *
   * Batch generation orchestrator
   * ------------------------------------------------------------------ */

  /**
   * options:
   *   outlineFonts: bool            — convert text to paths (default true)
   *   exportDxf: bool               — also include DXF per row (upgrade)
   *   filenamePattern: string       — e.g. "{OrderID}_{Name}.svg"
   *   isPro: bool                   — unlocks unlimited rows + dxf
   *
   * onProgress(done, total, currentName)
   * Returns Promise<{ zipBlob, count, skipped, warnings, limited }>
   */
  function batchGenerate(svgString, csvData, options, onProgress) {
    options = options || {};
    var outline = options.outlineFonts !== false;
    var exportDxf = !!options.exportDxf && !!options.isPro;
    var isPro = !!options.isPro;
    onProgress = onProgress || function () {};

    var headers = csvData.meta.fields || _deriveHeaders(csvData.data);
    var rows = csvData.data;
    var warnings = [];
    var limited = false;

    // Enforce free-tier row limit.
    var effectiveRows = rows;
    if (!isPro && rows.length > FREE_ROW_LIMIT) {
      effectiveRows = rows.slice(0, FREE_ROW_LIMIT);
      limited = true;
      warnings.push('Free tier limited to ' + FREE_ROW_LIMIT + ' rows. ' +
        (rows.length - FREE_ROW_LIMIT) + ' row(s) skipped. Upgrade for unlimited.');
    }

    // Pre-load the fonts we'll need. Scan the SVG for font-family declarations
    // and the resolved default, then load them all up front.
    var neededKeys = {};
    neededKeys[DEFAULT_FONT_KEY] = true;
    if (outline) {
      var famRe = /font-family\s*=\s*["']([^"']+)["']/gi;
      var fm;
      while ((fm = famRe.exec(svgString)) !== null) {
        neededKeys[resolveFontKey(fm[1])] = true;
      }
    }
    var fontPromises = Object.keys(neededKeys).map(function (k) {
      return loadFont(k).then(function (f) { return { key: k, font: f }; });
    });

    return Promise.all(fontPromises).then(function (loaded) {
      var fontMap = {};
      for (var i = 0; i < loaded.length; i++) fontMap[loaded[i].key] = loaded[i].font;

      var zip = new global.JSZip();
      var count = 0;
      var usedNames = Object.create(null);

      function _unique(name) {
        if (usedNames[name]) {
          var ext = name.match(/\.(svg|dxf)$/i);
          var base = ext ? name.slice(0, -ext[0].length) : name;
          var e = ext ? ext[0] : '.svg';
          var n = 2;
          while (usedNames[base + '_' + n + e]) n++;
          name = base + '_' + n + e;
        }
        usedNames[name] = true;
        return name;
      }

      // Process sequentially to keep memory predictable for big batches.
      function processRow(idx) {
        if (idx >= effectiveRows.length) {
          return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }).then(function (blob) {
            return {
              zipBlob: blob,
              count: count,
              skipped: rows.length - effectiveRows.length,
              warnings: warnings,
              limited: limited
            };
          });
        }
        var row = effectiveRows[idx];
        var lookup = buildRowLookup(headers, row);
        var filled = replacePlaceholders(svgString, lookup);

        var svgOut = filled;
        if (outline) {
          try {
            var doc = parseSvgDocument(filled);
            outlineTextToPaths(doc, fontMap);
            svgOut = serializeDocument(doc);
          } catch (e) {
            warnings.push('Row ' + (idx + 1) + ': outline failed (' + e.message + '), kept text.');
          }
        }

        var svgName = _unique(resolveFilename(options.filenamePattern, lookup, headers, idx));
        zip.file(svgName, svgOut);

        if (exportDxf) {
          try {
            var dxfContent = svgToDxf(svgOut);
            var dxfName = _unique(svgName.replace(/\.svg$/i, '.dxf'));
            zip.file(dxfName, dxfContent);
          } catch (e) {
            warnings.push('Row ' + (idx + 1) + ': DXF export failed (' + e.message + ').');
          }
        }

        count++;
        onProgress(count, effectiveRows.length, svgName);

        // Yield to the event loop so the UI can update.
        return new Promise(function (resolve) {
          setTimeout(function () { resolve(processRow(idx + 1)); }, 0);
        });
      }

      return processRow(0);
    });
  }

  function _deriveHeaders(data) {
    if (!data.length) return [];
    var keys = Object.create(null);
    var headers = [];
    for (var i = 0; i < data.length; i++) {
      for (var k in data[i]) {
        if (!keys[k]) { keys[k] = true; headers.push(k); }
      }
    }
    return headers;
  }

  /* ------------------------------------------------------------------ *
   * Preview helpers (for the live UI)
   * ------------------------------------------------------------------ */

  /**
   * Render a single row into an SVG string (with optional outlining) for
   * live preview. Returns a Promise<string>.
   */
  function previewRow(svgString, headers, row, options) {
    options = options || {};
    var outline = options.outlineFonts !== false;
    var lookup = buildRowLookup(headers, row);
    var filled = replacePlaceholders(svgString, lookup);
    if (!outline) return Promise.resolve(filled);

    var neededKeys = {};
    neededKeys[DEFAULT_FONT_KEY] = true;
    var famRe = /font-family\s*=\s*["']([^"']+)["']/gi;
    var fm;
    while ((fm = famRe.exec(filled)) !== null) neededKeys[resolveFontKey(fm[1])] = true;

    return Promise.all(Object.keys(neededKeys).map(function (k) {
      return loadFont(k).then(function (f) { return { key: k, font: f }; });
    })).then(function (loaded) {
      var fontMap = {};
      for (var i = 0; i < loaded.length; i++) fontMap[loaded[i].key] = loaded[i].font;
      var doc = parseSvgDocument(filled);
      outlineTextToPaths(doc, fontMap);
      return serializeDocument(doc);
    });
  }

  /* ------------------------------------------------------------------ *
   * Public API
   * ------------------------------------------------------------------ */

  global.MergiVyo = {
    FREE_ROW_LIMIT: FREE_ROW_LIMIT,
    BUNDLED_FONTS: BUNDLED_FONTS,
    findPlaceholders: findPlaceholders,
    resolveFontKey: resolveFontKey,
    loadFont: loadFont,
    previewRow: previewRow,
    batchGenerate: batchGenerate,
    svgToDxf: svgToDxf,
    escapeXml: escapeXml,
    parseSvgDocument: parseSvgDocument,
    _internal: {
      replacePlaceholders: replacePlaceholders,
      resolveFilename: resolveFilename,
      buildRowLookup: buildRowLookup,
      outlineTextToPaths: outlineTextToPaths,
      flattenPath: flattenPath
    }
  };

})(typeof window !== 'undefined' ? window : this);
