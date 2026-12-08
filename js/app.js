/*!
 * Mergi-vyo — app controller
 * Wires uploads, live preview, batch generation, and download.
 * Depends on MergiVyo (engine.js), JSZip, PapaParse, opentype.js.
 */
(function () {
  'use strict';

  /* ---------- State ---------- */
  var state = {
    svgString: null,
    svgName: null,
    csvData: null,        // PapaParse result
    csvName: null,
    headers: [],
    rows: [],
    currentRow: 0,
    outline: true,
    exportDxf: false,
    isPro: false,         // demo upgrade toggle
    lastZipBlob: null,
    lastZipUrl: null
  };

  /* ---------- DOM refs ---------- */
  var $ = function (id) { return document.getElementById(id); };
  var els = {};
  function cacheEls() {
    ['svgDrop','svgInput','svgFilePill','svgFileName','svgFileMeta','svgClear',
     'csvDrop','csvInput','csvFilePill','csvFileName','csvFileMeta','csvClear',
     'loadSampleSvg','loadSampleCsv',
     'filenamePattern','toggleOutline','toggleDxf',
     'generateBtn','progressWrap','progressBar','progressLabel','progressCount',
     'resultBox','resultTitle','resultMeta','downloadBtn','warningsList',
     'upgradeBanner','upgradeBannerSub',
     'previewEmpty','previewContent','previewCanvas',
     'rowPrev','rowNext','rowInfo','outlineBadge','rowDataDump',
     'placeholderPanel','placeholderList','placeholderBadge',
     'csvColumnsPanel','csvColumnsList',
     'planBadge','upgradeNavBtn','mobileMenuBtn','mobileMenu','toastWrap'
    ].forEach(function (id) { els[id] = $(id); });
  }

  /* ---------- Toast ---------- */
  function toast(msg, type) {
    type = type || 'info';
    var t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    els.toastWrap.appendChild(t);
    setTimeout(function () {
      t.style.opacity = '0';
      t.style.transition = 'opacity .25s';
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 300);
    }, 3800);
  }

  /* ---------- File helpers ---------- */
  function humanSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function readTextFile(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(new Error('Could not read file')); };
      r.readAsText(file);
    });
  }

  /* ---------- Upload wiring ---------- */
  function wireDropzone(dropEl, inputEl, handler) {
    dropEl.addEventListener('click', function () { inputEl.click(); });
    dropEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputEl.click(); }
    });
    inputEl.addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) handler(e.target.files[0]);
      inputEl.value = ''; // allow re-selecting same file
    });
    ['dragenter','dragover'].forEach(function (ev) {
      dropEl.addEventListener(ev, function (e) {
        e.preventDefault(); e.stopPropagation();
        dropEl.classList.add('drag');
      });
    });
    ['dragleave','drop'].forEach(function (ev) {
      dropEl.addEventListener(ev, function (e) {
        e.preventDefault(); e.stopPropagation();
        dropEl.classList.remove('drag');
      });
    });
    dropEl.addEventListener('drop', function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handler(f);
    });
  }

  function handleSvgFile(file) {
    if (!/\.svg$/i.test(file.name) && file.type !== 'image/svg+xml') {
      toast('Please upload an .svg file', 'error'); return;
    }
    readTextFile(file).then(function (text) {
      try {
        // Validate by parsing.
        MergiVyo.parseSvgDocument(text);
        state.svgString = text;
        state.svgName = file.name;
        els.svgFileName.textContent = file.name;
        els.svgFileMeta.textContent = humanSize(file.size);
        els.svgFilePill.classList.remove('hidden');
        toast('Template loaded', 'success');
        onInputsChanged();
      } catch (e) {
        toast('Invalid SVG: ' + e.message, 'error');
      }
    }).catch(function () { toast('Could not read SVG file', 'error'); });
  }

  function handleCsvFile(file) {
    if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') {
      toast('Please upload a .csv file', 'error'); return;
    }
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: false,
      complete: function (results) {
        if (results.errors && results.errors.length) {
          var fatal = results.errors.find(function (e) { return e.type === 'Delimiter'; });
          if (fatal) { toast('CSV parse error: ' + fatal.message, 'error'); return; }
        }
        if (!results.data || !results.data.length) {
          toast('CSV appears to be empty', 'error'); return;
        }
        state.csvData = results;
        state.csvName = file.name;
        state.headers = results.meta.fields || [];
        state.rows = results.data;
        state.currentRow = 0;
        els.csvFileName.textContent = file.name;
        els.csvFileMeta.textContent = state.rows.length + ' rows · ' + humanSize(file.size);
        els.csvFilePill.classList.remove('hidden');
        toast('CSV loaded: ' + state.rows.length + ' rows', 'success');
        onInputsChanged();
      },
      error: function (err) { toast('CSV error: ' + err.message, 'error'); }
    });
  }

  /* ---------- Sample loaders ---------- */
  function loadSampleSvg() {
    fetch('samples/name-tag-template.svg')
      .then(function (r) { return r.text(); })
      .then(function (text) {
        state.svgString = text;
        state.svgName = 'name-tag-template.svg';
        els.svgFileName.textContent = state.svgName;
        els.svgFileMeta.textContent = humanSize(new Blob([text]).size);
        els.svgFilePill.classList.remove('hidden');
        toast('Sample template loaded', 'success');
        onInputsChanged();
      })
      .catch(function () { toast('Could not load sample template', 'error'); });
  }

  function loadSampleCsv() {
    fetch('samples/etsy-orders-sample.csv')
      .then(function (r) { return r.text(); })
      .then(function (text) {
        Papa.parse(text, {
          header: true,
          skipEmptyLines: true,
          complete: function (results) {
            state.csvData = results;
            state.csvName = 'etsy-orders-sample.csv';
            state.headers = results.meta.fields || [];
            state.rows = results.data;
            state.currentRow = 0;
            els.csvFileName.textContent = state.csvName;
            els.csvFileMeta.textContent = state.rows.length + ' rows · sample';
            els.csvFilePill.classList.remove('hidden');
            toast('Sample CSV loaded: ' + state.rows.length + ' rows', 'success');
            onInputsChanged();
          }
        });
      })
      .catch(function () { toast('Could not load sample CSV', 'error'); });
  }

  /* ---------- Clear buttons ---------- */
  function clearSvg() {
    state.svgString = null; state.svgName = null;
    els.svgFilePill.classList.add('hidden');
    onInputsChanged();
  }
  function clearCsv() {
    state.csvData = null; state.csvName = null;
    state.headers = []; state.rows = []; state.currentRow = 0;
    els.csvFilePill.classList.add('hidden');
    onInputsChanged();
  }

  /* ---------- Toggles ---------- */
  function wireToggle(el, key, locked) {
    function set(v) {
      if (locked && v && !state.isPro) {
        toast('DXF export is a Pro feature — upgrade to unlock', 'error');
        // flip back off
        el.classList.remove('on'); el.setAttribute('aria-checked', 'false');
        state[key] = false;
        return;
      }
      state[key] = v;
      if (v) { el.classList.add('on'); el.setAttribute('aria-checked', 'true'); }
      else { el.classList.remove('on'); el.setAttribute('aria-checked', 'false'); }
      if (key === 'outline') {
        els.outlineBadge.textContent = v ? 'outlined' : 'text kept';
        els.outlineBadge.style.color = v ? 'var(--accent)' : 'var(--text-3)';
        renderPreview();
      }
    }
    el.addEventListener('click', function () { set(!state[key]); });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); set(!state[key]); }
    });
  }

  /* ---------- State-driven UI updates ---------- */
  function onInputsChanged() {
    var ready = !!state.svgString && state.rows.length > 0;
    els.generateBtn.disabled = !ready;

    // Placeholder detection
    if (state.svgString) {
      var phs = MergiVyo.findPlaceholders(state.svgString);
      els.placeholderBadge.textContent = phs.length
        ? phs.length + ' placeholder' + (phs.length === 1 ? '' : 's') + ' found'
        : 'No placeholders found';
      els.placeholderBadge.style.color = phs.length ? 'var(--accent)' : 'var(--text-3)';
      els.placeholderPanel.style.display = phs.length ? 'block' : 'none';
      var html = '';
      phs.forEach(function (p) {
        var matched = state.headers.some(function (h) { return h.toLowerCase() === p.toLowerCase(); });
        html += '<span class="badge" style="' + (matched ? '' : 'color:var(--text-3);border-color:var(--border-2);background:var(--bg-3);') +
          '">{{' + escapeHtml(p) + '}}' + (matched ? ' ✓' : ' ✕') + '</span>';
      });
      els.placeholderList.innerHTML = html;
    } else {
      els.placeholderBadge.textContent = 'No template loaded';
      els.placeholderBadge.style.color = 'var(--text-3)';
      els.placeholderPanel.style.display = 'none';
    }

    // CSV columns
    if (state.headers.length) {
      els.csvColumnsPanel.style.display = 'block';
      els.csvColumnsList.innerHTML = state.headers.map(function (h) {
        return '<span class="badge" style="color:var(--text-2);border-color:var(--border-2);background:var(--bg-3);">' + escapeHtml(h) + '</span>';
      }).join('');
    } else {
      els.csvColumnsPanel.style.display = 'none';
    }

    // Preview
    if (ready) {
      els.previewEmpty.classList.add('hidden');
      els.previewContent.classList.remove('hidden');
      renderPreview();
    } else {
      els.previewEmpty.classList.remove('hidden');
      els.previewContent.classList.add('hidden');
    }
  }

  function renderPreview() {
    if (!state.svgString || !state.rows.length) return;
    var row = state.rows[state.currentRow] || {};
    els.rowInfo.textContent = (state.currentRow + 1) + ' / ' + state.rows.length;
    els.rowPrev.disabled = state.currentRow === 0;
    els.rowNext.disabled = state.currentRow >= state.rows.length - 1;

    // Data dump
    var dump = [];
    for (var k in row) {
      if (row[k]) dump.push(escapeHtml(k) + ': ' + escapeHtml(row[k]));
    }
    els.rowDataDump.innerHTML = dump.length ? dump.join(' &nbsp;·&nbsp; ') : '<span class="dim">empty row</span>';

    MergiVyo.previewRow(state.svgString, state.headers, row, { outlineFonts: state.outline })
      .then(function (svgOut) {
        els.previewCanvas.innerHTML = svgOut;
      })
      .catch(function (e) {
        els.previewCanvas.innerHTML = '<div class="dim" style="padding:40px;">Preview error: ' + escapeHtml(e.message) + '</div>';
      });
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c];
    });
  }

  /* ---------- Row navigation ---------- */
  function wireRowNav() {
    els.rowPrev.addEventListener('click', function () {
      if (state.currentRow > 0) { state.currentRow--; renderPreview(); }
    });
    els.rowNext.addEventListener('click', function () {
      if (state.currentRow < state.rows.length - 1) { state.currentRow++; renderPreview(); }
    });
    document.addEventListener('keydown', function (e) {
      if (!state.rows.length) return;
      if (document.activeElement && /input|textarea|select/i.test(document.activeElement.tagName)) return;
      if (e.key === 'ArrowLeft' && state.currentRow > 0) { state.currentRow--; renderPreview(); }
      if (e.key === 'ArrowRight' && state.currentRow < state.rows.length - 1) { state.currentRow++; renderPreview(); }
    });
  }

  /* ---------- Generate ---------- */
  function generate() {
    if (!state.svgString || !state.rows.length) return;
    els.generateBtn.disabled = true;
    els.generateBtn.querySelector('span').textContent = 'Generating…';
    els.progressWrap.classList.remove('hidden');
    els.resultBox.classList.remove('show');
    els.upgradeBanner.classList.add('hidden');
    els.progressBar.style.width = '0%';
    els.progressLabel.textContent = 'Loading fonts…';
    els.progressCount.textContent = '0 / ' + state.rows.length;

    var pattern = els.filenamePattern.value.trim();

    MergiVyo.batchGenerate(state.svgString, state.csvData, {
      outlineFonts: state.outline,
      exportDxf: state.exportDxf,
      filenamePattern: pattern,
      isPro: state.isPro
    }, function (done, total, name) {
      var pct = total ? Math.round((done / total) * 100) : 0;
      els.progressBar.style.width = pct + '%';
      els.progressLabel.textContent = name ? ('Rendering ' + name) : 'Processing…';
      els.progressCount.textContent = done + ' / ' + total;
    }).then(function (result) {
      state.lastZipBlob = result.zipBlob;
      if (state.lastZipUrl) URL.revokeObjectURL(state.lastZipUrl);
      state.lastZipUrl = URL.createObjectURL(result.zipBlob);

      els.progressBar.style.width = '100%';
      els.progressLabel.textContent = 'Done';
      els.progressCount.textContent = result.count + ' / ' + result.count;

      els.resultBox.classList.add('show');
      els.resultBox.classList.remove('success', 'limited');
      if (result.limited) els.resultBox.classList.add('limited');
      else els.resultBox.classList.add('success');

      var icon = result.limited
        ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" stroke-width="2"><path d="M12 9v4M12 17h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/></svg>'
        : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>';
      els.resultTitle.innerHTML = icon + ' ' + (result.limited ? 'Partial batch ready' : 'Batch ready');
      var metaParts = [result.count + ' file' + (result.count === 1 ? '' : 's') + ' in ZIP'];
      if (result.skipped) metaParts.push(result.skipped + ' row(s) skipped (free limit)');
      if (result.warnings.length) metaParts.push(result.warnings.length + ' warning(s)');
      els.resultMeta.textContent = metaParts.join(' · ');

      els.warningsList.innerHTML = result.warnings.length
        ? result.warnings.map(function (w) { return '<div>⚠ ' + escapeHtml(w) + '</div>'; }).join('')
        : '';

      if (result.limited) {
        els.upgradeBanner.classList.remove('hidden');
        els.upgradeBannerSub.textContent = result.skipped + ' row(s) skipped. Upgrade to Pro for unlimited rows, DXF export, and commercial batch runs.';
      }

      toast(result.limited ? 'Partial ZIP ready (free limit)' : 'ZIP ready: ' + result.count + ' files', 'success');
    }).catch(function (e) {
      els.progressLabel.textContent = 'Failed';
      toast('Generation failed: ' + e.message, 'error');
    }).then(function () {
      els.generateBtn.disabled = false;
      els.generateBtn.querySelector('span').textContent = 'Generate ZIP';
    });
  }

  function download() {
    if (!state.lastZipUrl) return;
    var a = document.createElement('a');
    a.href = state.lastZipUrl;
    var base = (state.csvName || 'mergi-vyo').replace(/\.csv$/i, '');
    a.download = base + '-mergi-vyo.zip';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  }

  /* ---------- Demo: simulate upgrade via URL flag ---------- */
  function applyUpgradeFlag() {
    var qs = new URLSearchParams(window.location.search);
    var u = qs.get('upgrade');
    if (u === 'pro' || u === 'lifetime') {
      state.isPro = true;
      els.planBadge.textContent = (u === 'lifetime' ? 'Lifetime' : 'Pro') + ' · unlimited';
      els.planBadge.style.color = 'var(--accent)';
      els.upgradeNavBtn.textContent = 'Manage';
      els.upgradeNavBtn.href = '#';
      toast('Demo: ' + (u === 'lifetime' ? 'Lifetime' : 'Pro') + ' plan active — DXF + unlimited rows unlocked', 'success');
    }
  }

  /* ---------- Mobile menu ---------- */
  function wireMobileMenu() {
    els.mobileMenuBtn.addEventListener('click', function () {
      els.mobileMenu.classList.toggle('open');
    });
    els.mobileMenu.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () { els.mobileMenu.classList.remove('open'); });
    });
  }

  /* ---------- Init ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    cacheEls();
    wireDropzone(els.svgDrop, els.svgInput, handleSvgFile);
    wireDropzone(els.csvDrop, els.csvInput, handleCsvFile);
    els.svgClear.addEventListener('click', clearSvg);
    els.csvClear.addEventListener('click', clearCsv);
    els.loadSampleSvg.addEventListener('click', loadSampleSvg);
    els.loadSampleCsv.addEventListener('click', loadSampleCsv);
    wireToggle(els.toggleOutline, 'outline', false);
    wireToggle(els.toggleDxf, 'exportDxf', true);
    els.generateBtn.addEventListener('click', generate);
    els.downloadBtn.addEventListener('click', download);
    wireRowNav();
    wireMobileMenu();
    applyUpgradeFlag();
    onInputsChanged();
  });
})();
