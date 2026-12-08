const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const ROOT = '/home/z/my-project/mergi-vyo';
const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'file://'+ROOT+'/', pretendToBeVisual:true, runScripts:'outside-only' });
const { window } = dom;
window.fetch = function(url){ return new Promise(function(res,rej){ let p=url.startsWith('fonts/')?path.join(ROOT,url):path.join(ROOT,url); fs.promises.readFile(p).then(function(b){ res({ok:true,status:200,arrayBuffer:function(){return Promise.resolve(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));}}); }).catch(rej); }); };
['opentype.min.js','jszip.min.js','papaparse.min.js'].forEach(function(v){ window.eval(fs.readFileSync(path.join(ROOT,'vendor',v),'utf8')); });
window.eval(fs.readFileSync(path.join(ROOT,'js/engine.js'),'utf8'));
const M = window.MergiVyo;
const NodeJSZip = require('jszip');
const _cap = new WeakMap(); const _of = window.JSZip.prototype.file;
window.JSZip.prototype.file = function(n,d,o){ if(!_cap.has(this))_cap.set(this,Object.create(null)); _cap.get(this)[n]={data:d}; return _of.call(this,n,d,o); };
window.JSZip.prototype.generateAsync = function(){ const m=_cap.get(this)||{}; const z=new NodeJSZip(); Object.keys(m).forEach(function(n){ z.file(n,m[n].data); }); return z.generateAsync({type:'uint8array',compression:'STORE'}).then(function(u){ return {size:u.length,arrayBuffer:function(){return Promise.resolve(u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength));}}; }); };

(async function(){
  const svg = fs.readFileSync(path.join(ROOT,'samples/name-tag-template.svg'),'utf8');
  const csv = window.Papa.parse(fs.readFileSync(path.join(ROOT,'samples/etsy-orders-sample.csv'),'utf8'),{header:true,skipEmptyLines:true});
  const r = await M.batchGenerate(svg, csv, { outlineFonts:true, isPro:true, filenamePattern:'{OrderID}_{Name}.svg' });
  const ab = await r.zipBlob.arrayBuffer();
  const zip = await NodeJSZip.loadAsync(ab);
  // Save first SVG (outlined) and a DXF for inspection
  const firstName = Object.keys(zip.files).sort()[0];
  const firstSvg = await zip.files[firstName].async('string');
  fs.writeFileSync(path.join(ROOT,'samples/example-output-outlined.svg'), firstSvg);
  console.log('Saved example-output-outlined.svg (' + firstSvg.length + ' bytes)');
  // Also generate a DXF from it
  const dxf = M.svgToDxf(firstSvg);
  fs.writeFileSync(path.join(ROOT,'samples/example-output.dxf'), dxf);
  console.log('Saved example-output.dxf (' + dxf.length + ' bytes)');
  // Print a snippet of the outlined SVG
  console.log('\n--- outlined SVG snippet (first 600 chars) ---');
  console.log(firstSvg.slice(0, 600));
  console.log('\n--- has <text>?:', /<text[\s>]/i.test(firstSvg));
  console.log('--- <path> count:', (firstSvg.match(/<path/g)||[]).length);
  process.exit(0);
})().catch(function(e){ console.error(e.stack); process.exit(1); });
