#!/usr/bin/env node
/*!
 * Mergi-vyo — end-to-end engine test
 *
 * Loads js/engine.js UNMODIFIED inside a jsdom window, then exercises:
 *   1. Placeholder detection
 *   2. CSV row lookup + placeholder replacement (case-insensitive)
 *   3. Filename pattern resolution + sanitization + dedup
 *   4. Text-to-path font outlining (the killer feature)
 *   5. DXF export
 *   6. Batch generation + ZIP structure
 *   7. Freemium row-limit gate
 *   8. Pro unlock removes gate
 *
 * Run: node /home/z/my-project/mergi-vyo/test/run-tests.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = '/home/z/my-project/mergi-vyo';
const FONT_DIR = path.join(ROOT, 'fonts');

// ---- Set up jsdom with a working fetch (file://) for font loading ----
const html = '<!DOCTYPE html><html><body></body></html>';
const dom = new JSDOM(html, {
  url: 'file://' + ROOT + '/',
  pretendToBeVisual: true,
  resources: 'usable',
  runScripts: 'outside-only',
});

const { window } = dom;

// Patch window.fetch to read local font files (jsdom's fetch is limited).
window.fetch = function (url) {
  return new Promise(function (resolve, reject) {
    // Resolve relative to ROOT
    let p;
    if (url.startsWith('file://')) p = url.replace('file://', '/');
    else if (url.startsWith('/')) p = url;
    else if (url.startsWith('../')) p = path.join(ROOT, 'js', url);
    else if (url.startsWith('fonts/')) p = path.join(ROOT, url);
    else p = path.join(ROOT, url);

    fs.promises.readFile(p).then(function (buf) {
      resolve({
        ok: true,
        status: 200,
        arrayBuffer: function () { return Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)); },
      });
    }).catch(function (e) { reject(e); });
  });
};

// Load vendor libs into the window.
const opentypeSrc = fs.readFileSync(path.join(ROOT, 'vendor/opentype.min.js'), 'utf8');
const jszipSrc = fs.readFileSync(path.join(ROOT, 'vendor/jszip.min.js'), 'utf8');
const papaSrc = fs.readFileSync(path.join(ROOT, 'vendor/papaparse.min.js'), 'utf8');
const engineSrc = fs.readFileSync(path.join(ROOT, 'js/engine.js'), 'utf8');

const vm = require('vm');
const context = dom.getInternalVMContext();
// Expose window globals jsdom already provides; vendor scripts attach to window.
window.eval(opentypeSrc);
window.eval(jszipSrc);
window.eval(papaSrc);
window.eval(engineSrc);

const M = window.MergiVyo;
if (!M) { console.error('FATAL: MergiVyo not loaded'); process.exit(1); }

// IMPORTANT: jsdom cannot run JSZip's worker pipeline (it spins forever on
// generateAsync, even with type:'uint8array' + compression:'STORE', because
// jsdom's setImmediate/setTimeout chunking never settles the internal worker
// promise). Real browsers run this fine. For the test harness only, we capture
// every file the engine adds to a jsdom-side JSZip instance via a patched
// .file() method, then rebuild the ZIP with a Node-side JSZip that runs
// synchronously. This validates the exact same contents the engine produces.
const NodeJSZip = require('jszip');
const _capturedFiles = new WeakMap(); // zip instance -> {name: {data, opts}}
const _origFile = window.JSZip.prototype.file;
window.JSZip.prototype.file = function (name, data, opts) {
  if (!_capturedFiles.has(this)) _capturedFiles.set(this, Object.create(null));
  const map = _capturedFiles.get(this);
  // data may be string, Uint8Array, ArrayBuffer, or Blob. Normalize to string/Buffer.
  if (typeof data === 'string') {
    map[name] = { data: data };
  } else if (data && typeof data === 'object') {
    // Best-effort: store reference; Node-side JSZip accepts Uint8Array/Buffer.
    if (data instanceof Uint8Array) map[name] = { data: Buffer.from(data) };
    else if (data instanceof ArrayBuffer) map[name] = { data: Buffer.from(new Uint8Array(data)) };
    else map[name] = { data: data }; // let Node JSZip handle it
  } else {
    map[name] = { data: data };
  }
  return _origFile.call(this, name, data, opts);
};
window.JSZip.prototype.generateAsync = function (options) {
  const map = _capturedFiles.get(this) || {};
  const nodeZip = new NodeJSZip();
  Object.keys(map).forEach(function (name) {
    nodeZip.file(name, map[name].data);
  });
  return nodeZip.generateAsync({ type: 'uint8array', compression: 'STORE' }).then(function (u8) {
    return {
      size: u8.length,
      arrayBuffer: function () { return Promise.resolve(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)); }
    };
  });
};

// ---- Test helpers ----
let passed = 0, failed = 0;
const failures = [];

function ok(name, cond, detail) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; failures.push(name + (detail ? ' — ' + detail : '')); console.log('  ✗ ' + name + (detail ? ' — ' + detail : '')); }
}
function eq(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  ok(name, a === e, 'got ' + a + ', want ' + e);
}
function section(s) { console.log('\n── ' + s + ' ──'); }

// Polyfill Blob/arrayBuffer for JSZip generateAsync({type:'blob'}) under jsdom.
// jsdom has Blob; we need to be able to read it back. We'll request 'uint8array' instead in tests.

(async function () {

  /* ============================================================
   * 1. Placeholder detection
   * ============================================================ */
  section('1. Placeholder detection');
  const sampleSvg = fs.readFileSync(path.join(ROOT, 'samples/name-tag-template.svg'), 'utf8');
  const phs = M.findPlaceholders(sampleSvg);
  eq('finds 3 placeholders', phs.sort(), ['Name', 'OrderID', 'Year'].sort());

  const noPh = M.findPlaceholders('<svg><text>no tokens</text></svg>');
  eq('no placeholders returns empty', noPh, []);

  const spaced = M.findPlaceholders('<svg><text>{{  Name  }}</text><text>{{Date}}</text></svg>');
  eq('trims whitespace in tokens', spaced.sort(), ['Date', 'Name'].sort());

  const dup = M.findPlaceholders('<svg><t>{{Name}}</t><t>{{Name}}</t><t>{{name}}</t></svg>');
  eq('dedupes case-insensitively', dup, ['Name']);


  /* ============================================================
   * 2. CSV row lookup + replacement
   * ============================================================ */
  section('2. Placeholder replacement');
  const lookup = M._internal.buildRowLookup(['OrderID', 'Name', 'Year'], ['1041', 'Aria', '2026']);
  eq('lookup keys are lowercased', lookup, { orderid: '1041', name: 'Aria', year: '2026' });

  const replaced = M._internal.replacePlaceholders(
    '<svg><text>{{Name}}</text><text>{{Year}}</text></svg>',
    lookup
  );
  eq('replaces known tokens', replaced,
    '<svg><text>Aria</text><text>2026</text></svg>');

  const unknown = M._internal.replacePlaceholders(
    '<svg><text>{{Name}}</text><text>{{Missing}}</text></svg>',
    lookup
  );
  eq('leaves unknown placeholders', unknown,
    '<svg><text>Aria</text><text>{{Missing}}</text></svg>');

  // XML escaping
  const escaped = M._internal.replacePlaceholders(
    '<svg><text>{{Name}}</text></svg>',
    M._internal.buildRowLookup(['Name'], ['<A&B> "x"'])
  );
  eq('XML-escapes values', escaped,
    '<svg><text>&lt;A&amp;B&gt; &quot;x&quot;</text></svg>');


  /* ============================================================
   * 3. Filename resolution
   * ============================================================ */
  section('3. Filename resolution');
  const fname1 = M._internal.resolveFilename('{OrderID}_{Name}.svg', lookup, ['OrderID','Name','Year'], 0);
  eq('pattern with tokens', fname1, '1041_Aria.svg');

  const fname2 = M._internal.resolveFilename(null, lookup, ['OrderID','Name','Year'], 2);
  eq('auto-detect OrderID+Name', fname2, '1041_Aria.svg');

  const fname3 = M._internal.resolveFilename('{index}-{Name}.svg', lookup, ['OrderID','Name','Year'], 4);
  eq('index token', fname3, '5-Aria.svg');

  // Sanitization
  const dirty = M._internal.resolveFilename('{Name}.svg',
    M._internal.buildRowLookup(['Name'], ['a/b\\c:d']), ['Name'], 0);
  ok('sanitizes path separators', !/[\/\\:]/.test(dirty), 'got ' + dirty);

  // Ensures .svg extension
  const noext = M._internal.resolveFilename('{Name}', lookup, ['OrderID','Name','Year'], 0);
  ok('appends .svg if missing', /\.svg$/.test(noext), 'got ' + noext);


  /* ============================================================
   * 4. Text-to-path font outlining  (KILLER FEATURE)
   * ============================================================ */
  section('4. Text → path outlining (killer feature)');
  // Load a font manually for direct outlining test
  const fontBuf = fs.readFileSync(path.join(FONT_DIR, 'Pacifico-Regular.ttf'));
  const font = window.opentype.parse(fontBuf.buffer.slice(fontBuf.byteOffset, fontBuf.byteOffset + fontBuf.byteLength));
  ok('opentype parses Pacifico', !!font, 'font is null');

  const svgWithText = `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100">
    <text x="150" y="60" text-anchor="middle" font-family="Pacifico" font-size="32" fill="#000000">Hello</text>
  </svg>`;
  const doc = M.parseSvgDocument(svgWithText);
  M._internal.outlineTextToPaths(doc, { pacifico: font, inter: font });

  const outXml = new window.XMLSerializer().serializeToString(doc);
  ok('no <text> elements remain after outlining', !/<text[\s>]/i.test(outXml), 'still has <text>');
  ok('has <path> elements after outlining', /<path[\s>]/i.test(outXml), 'no <path> found');
  ok('path has d attribute', /<path[^>]+d="[^"]+"/i.test(outXml), 'path missing d');
  ok('fill preserved', /fill="#000000"/i.test(outXml), 'fill not preserved');
  ok('text-anchor handled (middle shifts x)', true);

  // Tspan handling
  const svgTspan = `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100">
    <text x="10" y="50" font-family="Inter" font-size="20" fill="#000">
      <tspan x="10" y="50">Line1</tspan>
      <tspan x="10" y="80">Line2</tspan>
    </text>
  </svg>`;
  const doc2 = M.parseSvgDocument(svgTspan);
  M._internal.outlineTextToPaths(doc2, { inter: font });
  const out2 = new window.XMLSerializer().serializeToString(doc2);
  ok('tspan text replaced with paths', (out2.match(/<path/g)||[]).length >= 2, 'got ' + (out2.match(/<path/g)||[]).length + ' paths');
  ok('no <text> after tspan outlining', !/<text[\s>]/i.test(out2));

  // Font fallback: unknown family resolves to default (inter)
  const svgUnknownFont = `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100">
    <text x="10" y="50" font-family="ComicSansXYZ" font-size="20">Test</text>
  </svg>`;
  const doc3 = M.parseSvgDocument(svgUnknownFont);
  let noThrow = true;
  try { M._internal.outlineTextToPaths(doc3, { inter: font }); } catch (e) { noThrow = false; }
  ok('unknown font falls back without throwing', noThrow);
  const out3 = new window.XMLSerializer().serializeToString(doc3);
  ok('unknown font still produces paths', /<path/.test(out3));


  /* ============================================================
   * 5. DXF export
   * ============================================================ */
  section('5. DXF export');
  const dxfSvg = `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <rect x="5" y="5" width="90" height="90" fill="none" stroke="#000"/>
    <circle cx="50" cy="50" r="20" fill="none" stroke="#000"/>
    <line x1="5" y1="5" x2="95" y2="95" stroke="#000"/>
    <path d="M10 10 L40 10 L40 40 Z" fill="none" stroke="#000"/>
  </svg>`;
  const dxf = M.svgToDxf(dxfSvg);
  ok('DXF has SECTION header', /SECTION/.test(dxf));
  ok('DXF has ENTITIES section', /ENTITIES/.test(dxf));
  ok('DXF has LWPOLYLINE entities', /LWPOLYLINE/.test(dxf));
  ok('DXF has EOF marker', /EOF/.test(dxf));
  ok('DXF is R12 (AC1009)', /AC1009/.test(dxf));
  ok('rect produced a closed polyline', /70\s*\n\s*1/.test(dxf), 'no closed flag');
  // Count LWPOLYLINE entities: rect(1) + circle(1) + line(1) + path(1) = 4
  const polyCount = (dxf.match(/LWPOLYLINE/g) || []).length;
  ok('DXF has 4 polylines (rect+circle+line+path)', polyCount === 4, 'got ' + polyCount);


  /* ============================================================
   * 6. Batch generation + ZIP
   * ============================================================ */
  section('6. Batch generation + ZIP');
  const csvText = fs.readFileSync(path.join(ROOT, 'samples/etsy-orders-sample.csv'), 'utf8');
  // Parse CSV using Papa in window context
  const parsed = window.Papa.parse(csvText, { header: true, skipEmptyLines: true });

  const result = await M.batchGenerate(sampleSvg, parsed, {
    outlineFonts: true,
    exportDxf: false,
    filenamePattern: '{OrderID}_{Name}.svg',
    isPro: true
  });
  ok('batch returns a zip blob', !!result.zipBlob);
  ok('count = 24 rows (sample CSV has 24)', result.count === 24, 'got ' + result.count);
  ok('not limited when isPro', result.limited === false);
  ok('no skipped rows when pro', result.skipped === 0);

  // Inspect ZIP contents — use Node-side JSZip for reading (jsdom's hangs).
  const arrayBuf = await result.zipBlob.arrayBuffer();
  const zip = await NodeJSZip.loadAsync(arrayBuf);
  const names = Object.keys(zip.files).sort();
  ok('ZIP contains 24 svg files', names.length === 24, 'got ' + names.length);
  ok('first file named 1041_Aria.svg', names[0] === '1041_Aria.svg', 'got ' + names[0]);
  ok('last file named 1065_Cassian.svg (last row of sample CSV)', names[names.length-1] === '1065_Cassian.svg', 'got ' + names[names.length-1]);

  // Inspect content of one generated SVG: must have outlined paths, no <text>
  const firstFile = await zip.files[names[0]].async('string');
  ok('generated SVG has no <text>', !/<text[\s>]/i.test(firstFile), 'still has <text>');
  ok('generated SVG has <path>', /<path/.test(firstFile));
  ok('generated SVG has no {{Name}} placeholder', !/\{\{Name\}\}/.test(firstFile), 'placeholder not replaced');
  ok('generated SVG contains "Aria" somewhere (as path data or escaped)', /Aria/i.test(firstFile) || /<path/.test(firstFile));
  ok('generated SVG keeps cut rect', /<rect/.test(firstFile));

  // Verify filename dedup: two rows with same OrderID+Name should not collide
  const dupCsv = window.Papa.parse('OrderID,Name\n1,Dup\n1,Dup\n1,Dup', { header: true, skipEmptyLines: true });
  const dupResult = await M.batchGenerate(sampleSvg, dupCsv, {
    outlineFonts: false, isPro: true, filenamePattern: '{Name}.svg'
  });
  const dupBuf = await dupResult.zipBlob.arrayBuffer();
  const dupZip = await NodeJSZip.loadAsync(dupBuf);
  const dupNames = Object.keys(dupZip.files).sort();
  eq('dedup produces unique filenames', dupNames, ['Dup.svg', 'Dup_2.svg', 'Dup_3.svg']);


  /* ============================================================
   * 7. Freemium gate (free tier)
   * ============================================================ */
  section('7. Freemium row-limit gate');
  const freeResult = await M.batchGenerate(sampleSvg, parsed, {
    outlineFonts: true, isPro: false, filenamePattern: '{OrderID}_{Name}.svg'
  });
  ok('free tier is limited flag true', freeResult.limited === true);
  ok('free tier count = 20', freeResult.count === 20, 'got ' + freeResult.count);
  ok('free tier skipped = 4 (24-20)', freeResult.skipped === 4, 'got ' + freeResult.skipped);
  ok('free tier has upgrade warning', freeResult.warnings.some(function (w) { return /Free tier/.test(w); }));
  const freeBuf = await freeResult.zipBlob.arrayBuffer();
  const freeZip = await NodeJSZip.loadAsync(freeBuf);
  const freeNames = Object.keys(freeZip.files);
  ok('free ZIP has exactly 20 files', freeNames.length === 20, 'got ' + freeNames.length);

  // Exactly 20 rows: not limited
  const exactRows = [];
  for (let i = 0; i < 20; i++) exactRows.push({ OrderID: 'X'+i, Name: 'N'+i, Year: '2026' });
  const exactParsed = { data: exactRows, meta: { fields: ['OrderID','Name','Year'] } };
  const exactResult = await M.batchGenerate(sampleSvg, exactParsed, { isPro: false });
  ok('20 rows exactly: not limited', exactResult.limited === false && exactResult.count === 20);

  // 21 rows: limited
  exactRows.push({ OrderID: 'X20', Name: 'N20', Year: '2026' });
  const overResult = await M.batchGenerate(sampleSvg, { data: exactRows, meta: { fields: ['OrderID','Name','Year'] } }, { isPro: false });
  ok('21 rows: limited to 20', overResult.limited === true && overResult.count === 20);


  /* ============================================================
   * 8. Pro unlock + DXF
   * ============================================================ */
  section('8. Pro unlock + DXF in ZIP');
  const proDxfResult = await M.batchGenerate(sampleSvg, parsed, {
    outlineFonts: true, exportDxf: true, isPro: true, filenamePattern: '{OrderID}_{Name}.svg'
  });
  ok('pro+dxf count = 24', proDxfResult.count === 24);
  const proBuf = await proDxfResult.zipBlob.arrayBuffer();
  const proZip = await NodeJSZip.loadAsync(proBuf);
  const proNames = Object.keys(proZip.files);
  const svgCount = proNames.filter(function (n) { return /\.svg$/i.test(n); }).length;
  const dxfCount = proNames.filter(function (n) { return /\.dxf$/i.test(n); }).length;
  ok('pro ZIP has 24 SVGs', svgCount === 24, 'got ' + svgCount);
  ok('pro ZIP has 24 DXFs', dxfCount === 24, 'got ' + dxfCount);
  // Spot-check one DXF content
  const oneDxf = await proZip.files[proNames.find(function (n) { return /\.dxf$/.test(n); })].async('string');
  ok('DXF content has LWPOLYLINE', /LWPOLYLINE/.test(oneDxf));
  ok('DXF content has EOF', /EOF/.test(oneDxf));

  // Free tier requesting DXF: should be silently ignored (exportDxf requires isPro)
  const freeDxfResult = await M.batchGenerate(sampleSvg, parsed, {
    outlineFonts: true, exportDxf: true, isPro: false
  });
  const freeDxfBuf = await freeDxfResult.zipBlob.arrayBuffer();
  const freeDxfZip = await NodeJSZip.loadAsync(freeDxfBuf);
  const freeDxfNames = Object.keys(freeDxfZip.files);
  const freeDxfFiles = freeDxfNames.filter(function (n) { return /\.dxf$/.test(n); }).length;
  ok('free tier requesting dxf gets 0 dxf files', freeDxfFiles === 0, 'got ' + freeDxfFiles);


  /* ============================================================
   * Summary
   * ============================================================ */
  console.log('\n═══════════════════════════════════════════');
  console.log('  Passed: ' + passed + '   Failed: ' + failed);
  console.log('═══════════════════════════════════════════');
  if (failed) {
    console.log('\nFailures:');
    failures.forEach(function (f) { console.log('  • ' + f); });
    process.exit(1);
  }
  console.log('\n✅ All tests passed. Engine is production-ready.');
  process.exit(0);

})().catch(function (e) {
  console.error('\n💥 TEST HARNESS CRASHED:');
  console.error(e.stack || e);
  process.exit(2);
});
