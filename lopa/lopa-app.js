/* Risk2Safe LOPA / SIL Determination — browser UI
 * Data flow: HAZOP Studio (same site, localStorage 'hazop_study_data' or a
 * .hazop.json file) -> screening -> LOPA worksheets -> SIF register -> Excel.
 */
(function () {
  'use strict';
  var E = window.LopaEngine;
  var STORE = 'lopa_study_data';
  var UI_STORE = 'lopa_ui';
  var HAZOP_STORE = 'hazop_study_data';

  var study = load() || E.newStudy();
  var ui = Object.assign({ view: 'dashboard', sel: null, filterNode: '', filterScreen: '', regTab: 'ipl', listFilter: 'Include' }, loadUi());

  function load() { try { var s = localStorage.getItem(STORE); return s ? normalizeStudy(JSON.parse(s)) : null; } catch (e) { return null; } }
  function loadUi() { try { return JSON.parse(localStorage.getItem(UI_STORE) || '{}'); } catch (e) { return {}; } }
  function normalizeStudy(d) {
    var base = E.newStudy();
    var s = Object.assign(base, d);
    s.basis = Object.assign(E.newStudy().basis, d.basis || {});
    s.basis.tef = Object.assign({ 1: null, 2: null, 3: null, 4: null, 5: null, 6: null }, (d.basis || {}).tef || {});
    ['scenarios', 'sifs', 'actions', 'assumptions', 'queries'].forEach(function (k) { if (!Array.isArray(s[k])) s[k] = []; });
    return s;
  }
  var saveWarned = false;
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(study)); saveWarned = false; }
    catch (e) { if (!saveWarned) { saveWarned = true; alert('Browser storage is full: changes are not being saved. Use "Save .lopa.json" now.'); } }
    try { localStorage.setItem(UI_STORE, JSON.stringify(ui)); } catch (e) { /* ignore */ }
  }

  /* ── helpers ── */
  function h(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function chip(band) { return '<span class="chip c-' + band.code + '">' + h(band.code === 'SIL1' || band.code === 'SIL2' || band.code === 'SIL3' ? band.code.replace('SIL', 'SIL ') : band.code === 'NONE' ? 'No SIF' : band.code === 'LIF' ? 'RRF ≤10' : band.code === 'ESC' ? 'Escalate' : '—') + '</span>'; }
  function sevLabel(s) { return s ? s + ' · ' + E.SEVERITY[s].name : '—'; }
  function getPath(path) { return path.split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, study); }
  function setPath(path, val) {
    var ks = path.split('.'); var o = study;
    for (var i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null) o[ks[i]] = {}; o = o[ks[i]]; }
    o[ks[ks.length - 1]] = val;
  }
  function inp(path, opts) {
    opts = opts || {};
    var v = getPath(path);
    var t = opts.type || 'text';
    var k = ' data-bind="' + h(path) + '" data-t="' + t + '"';
    if (t === 'check') return '<input type="checkbox"' + k + (v ? ' checked' : '') + (opts.title ? ' title="' + h(opts.title) + '"' : '') + '>';
    if (t === 'area') return '<textarea' + k + ' rows="' + (opts.rows || 2) + '" placeholder="' + h(opts.ph || '') + '">' + h(v) + '</textarea>';
    if (t === 'select') return '<select' + k + '>' + opts.options.map(function (o) { var val = Array.isArray(o) ? o[0] : o, lab = Array.isArray(o) ? o[1] : o; return '<option value="' + h(val) + '"' + (String(v == null ? '' : v) === String(val) ? ' selected' : '') + '>' + h(lab) + '</option>'; }).join('') + '</select>';
    return '<input type="text"' + k + ' value="' + h(v == null ? '' : v) + '" placeholder="' + h(opts.ph || '') + '"' + (opts.w ? ' style="width:' + opts.w + '"' : '') + '>';
  }
  function scIndex(id) { for (var i = 0; i < study.scenarios.length; i++) if (study.scenarios[i].id === id) return i; return -1; }
  function sifIndex(id) { for (var i = 0; i < study.sifs.length; i++) if (study.sifs[i].id === id) return i; return -1; }
  function nextId(list, prefix) {
    var m = list.reduce(function (a, x) { var n = parseInt(String(x.id).replace(/\D/g, ''), 10); return isFinite(n) && n > a ? n : a; }, 0);
    return prefix + String(m + 1).padStart(3, '0');
  }
  function download(name, blob) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
  function safeName(s) { return String(s || 'LOPA').replace(/[^A-Za-z0-9_.-]+/g, '_'); }

  /* ── HAZOP import ── */
  function importHazop(data, origin, fileName) {
    var raws = E.flattenHazop(data);
    var res = E.mergeScenarios(study.scenarios, raws);
    study.scenarios = res.scenarios;
    var st = data.study || {};
    study.source = {
      projectName: st.projectName || '', company: st.company || '', facility: st.facility || '', unit: st.unit || '',
      docRef: st.docRef || '', revision: st.revision || '', pidRevision: st.pidRevision || '',
      origin: origin, fileName: fileName || '', importedAt: new Date().toISOString(), rows: raws.length
    };
    save();
    render();
    alert('HAZOP import complete.\n\nRows in HAZOP: ' + raws.length + '\nNew scenarios: ' + res.stats.added + '\nUpdated: ' + res.stats.updated + ' (' + res.stats.changed + ' changed in HAZOP — flagged for review)\nNo longer in HAZOP: ' + res.stats.orphaned);
  }
  function syncFromHazopStudio() {
    var raw = localStorage.getItem(HAZOP_STORE);
    if (!raw) { alert('No HAZOP Studio study found in this browser.\n\nOpen HAZOP Studio on this same site, load your study, then come back — or use "Import .hazop.json".'); return; }
    try { importHazop(JSON.parse(raw), 'HAZOP Studio (this browser)'); } catch (e) { alert('Could not read HAZOP Studio data: ' + e.message); }
  }
  function readJsonFile(input, cb) {
    var f = input.files && input.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () { try { cb(JSON.parse(rd.result), f.name); } catch (e) { alert('Could not read file: ' + e.message); } };
    rd.readAsText(f);
    input.value = '';
  }

  /* ── Views ── */
  var VIEWS = [
    ['dashboard', 'Dashboard'], ['screening', 'Import & Screening'], ['basis', 'Study Basis'],
    ['worksheet', 'LOPA Worksheet'], ['sif', 'SIF Register'], ['registers', 'Registers'], ['report', 'Export']
  ];

  function render() {
    var active = document.activeElement;
    var focusKey = active && active.getAttribute ? active.getAttribute('data-bind') : null;
    var scrollers = {};
    document.querySelectorAll('[data-scroll]').forEach(function (el) { scrollers[el.getAttribute('data-scroll')] = el.scrollTop; });

    var src = study.source;
    var html = '<div class="topbar"><div style="display:flex;align-items:center;gap:12px;min-width:0">' +
      '<span class="logo">Risk2Safe <span>LOPA / SIL</span></span>' +
      '<span class="sub">' + (src ? h(src.projectName || 'HAZOP study') + ' · ' + h(src.docRef || '') + ' Rev ' + h(src.revision || '-') : 'No HAZOP imported') + '</span></div>' +
      '<div class="btns" style="display:flex;gap:8px;flex-shrink:0">' +
      '<a class="btn" href="../" title="Back to HAZOP Studio">← HAZOP Studio</a>' +
      '<button class="btn" data-act="sync">⟳ Sync from HAZOP Studio</button>' +
      '<button class="btn" data-act="saveJson">💾 Save</button>' +
      '<button class="btn" data-act="openJson">📂 Open</button>' +
      '<button class="btn btn-primary" data-act="excel">⬇ Excel</button>' +
      '<button class="btn btn-danger" data-act="reset">↺ Reset</button></div></div>';
    html += '<div class="nav">' + VIEWS.map(function (v) { return '<button class="nav-btn' + (ui.view === v[0] ? ' active' : '') + '" data-act="view" data-v="' + v[0] + '">' + v[1] + '</button>'; }).join('') + '</div>';
    if (!study.basis.approved) html += '<div class="banner warn">PRELIMINARY — the study basis (TEF, methodology, IEF and IPL values) has not been confirmed as client-approved. Results are for workshop discussion only and are not SIL verification.</div>';
    var body = { dashboard: viewDashboard, screening: viewScreening, basis: viewBasis, worksheet: viewWorksheet, sif: viewSif, registers: viewRegisters, report: viewReport }[ui.view] || viewDashboard;
    html += body();
    document.getElementById('app').innerHTML = html;

    Object.keys(scrollers).forEach(function (k) { var el = document.querySelector('[data-scroll="' + k + '"]'); if (el) el.scrollTop = scrollers[k]; });
    if (focusKey) { var el = document.querySelector('[data-bind="' + focusKey.replace(/"/g, '\\"') + '"]'); if (el) el.focus(); }
  }

  function viewDashboard() {
    var s = E.summarize(study);
    function stat(v, l, color) { return '<div class="stat"><div class="v"' + (color ? ' style="color:' + color + '"' : '') + '>' + v + '</div><div class="l">' + l + '</div></div>'; }
    var out = '<div class="main" data-scroll="main">';
    if (!study.scenarios.length) {
      out += '<div class="card"><h3>Start here</h3><p style="line-height:1.7">This module takes the cause–consequence pairs recorded in <b>HAZOP Studio</b> and carries them through LOPA and SIL determination.<br>' +
        '1. Open your study in HAZOP Studio on this site, then press <b>⟳ Sync from HAZOP Studio</b> (or import a <span class="mono">.hazop.json</span> saved from HAZOP Studio).<br>' +
        '2. Confirm the <b>Study Basis</b>: tolerable event frequencies per severity from the client risk matrix.<br>' +
        '3. Screen scenarios, then complete each <b>LOPA Worksheet</b>: initiating event, enabling conditions, conditional modifiers and IPL qualification.<br>' +
        '4. Assign scenarios to SIFs in the <b>SIF Register</b> and export the registers to Excel.</p>' +
        '<div class="row" style="margin-top:12px"><div style="flex:0"><button class="btn btn-primary" data-act="sync">⟳ Sync from HAZOP Studio</button></div><div style="flex:0"><button class="btn" data-act="importHazop">Import .hazop.json</button></div></div></div>';
      return out + '</div>';
    }
    out += '<div class="card"><h3>Scenarios</h3><div class="grid">' +
      stat(s.total, 'HAZOP cause–consequence pairs') + stat(s.included, 'Selected for LOPA', 'var(--accent2)') + stat(s.excluded, 'Excluded (justified)') +
      stat(s.unscreened, 'Not yet screened', s.unscreened ? 'var(--orange)' : '') + stat(s.calculated, 'LOPA complete', 'var(--green)') + stat(s.incomplete, 'LOPA incomplete', s.incomplete ? 'var(--orange)' : '') +
      stat(s.needSif, 'RRF > 10 with no SIF assigned', s.needSif ? 'var(--red)' : '') + stat(s.changed, 'Changed in HAZOP since import', s.changed ? 'var(--orange)' : '') + (s.orphaned ? stat(s.orphaned, 'No longer in HAZOP', 'var(--red)') : '') +
      '</div></div>';
    out += '<div class="card"><h3>Required risk reduction (selected scenarios)</h3><div class="grid">' +
      ['NONE', 'LIF', 'SIL1', 'SIL2', 'SIL3', 'ESC', 'NA'].map(function (c) { return '<div class="stat"><div class="v">' + (s.bands[c] || 0) + '</div><div class="l">' + chip({ code: c }) + '</div></div>'; }).join('') + '</div></div>';
    out += '<div class="card"><h3>SIFs, IPLs and actions</h3><div class="grid">' +
      stat(s.sifs.total, 'SIFs (' + s.sifs.newly + ' new · ' + s.sifs.modified + ' modified · ' + s.sifs.existing + ' existing)') +
      stat(s.sifs.sil[1], 'SIL 1 SIFs') + stat(s.sifs.sil[2], 'SIL 2 SIFs') + stat(s.sifs.sil[3], 'SIL 3 SIFs', s.sifs.sil[3] ? 'var(--red)' : '') +
      stat(s.sifs.sil.lif, 'Low-integrity functions') + stat(s.sifs.sil.esc, 'Escalated (RRF > 10,000)', s.sifs.sil.esc ? 'var(--red)' : '') +
      stat(s.ipl.accepted + ' / ' + s.ipl.total, 'IPLs accepted') + stat(s.ipl.provisional, 'IPLs provisional') + stat(s.ipl.rejected, 'IPLs rejected') + stat(s.ipl.notAssessed, 'Safeguards not assessed') +
      stat(s.actions.open, 'Open actions') + stat(s.actions.critical, 'Critical open actions', s.actions.critical ? 'var(--red)' : '') +
      '</div></div>';
    if (study.sifs.length) {
      out += '<div class="card"><h3>SIF summary</h3><table><tr><th>SIF</th><th>Description</th><th>Status</th><th>Scenarios</th><th>Governing RRF</th><th>Target PFDavg</th><th>Required SIL</th></tr>' +
        study.sifs.map(function (f) { var r = E.calcSif(f, study.scenarios, study.basis); return '<tr><td class="mono">' + h(f.id) + '</td><td>' + h(f.name) + '</td><td>' + h(f.status) + '</td><td>' + r.linked.map(function (x) { return x.sc.id; }).join(', ') + '</td><td class="mono">' + E.fmtRRF(r.governingRrf) + '</td><td class="mono">' + E.fmtSci(r.targetPfd) + '</td><td>' + chip(r.band) + '</td></tr>'; }).join('') + '</table></div>';
    }
    return out + '</div>';
  }

  function viewScreening() {
    var nodes = [];
    study.scenarios.forEach(function (s) { if (nodes.indexOf(s.nodeName) < 0) nodes.push(s.nodeName); });
    var rows = study.scenarios.filter(function (s) {
      if (ui.filterNode && s.nodeName !== ui.filterNode) return false;
      if (ui.filterScreen === 'unscreened' && s.screen.decision) return false;
      if (ui.filterScreen && ui.filterScreen !== 'unscreened' && s.screen.decision !== ui.filterScreen) return false;
      return true;
    });
    var src = study.source;
    var out = '<div class="main" data-scroll="main"><div class="card"><h3>HAZOP source</h3>' +
      (src ? '<div class="trace"><b>Study:</b> ' + h(src.projectName) + ' · ' + h(src.company) + ' · <b>Doc:</b> ' + h(src.docRef) + ' Rev ' + h(src.revision) + ' · <b>P&amp;ID rev:</b> ' + h(src.pidRevision || '—') +
        '<br><b>Imported from:</b> ' + h(src.origin) + (src.fileName ? ' (' + h(src.fileName) + ')' : '') + ' on ' + h(new Date(src.importedAt).toLocaleString()) + ' · ' + src.rows + ' rows</div>' : '<p class="muted">Nothing imported yet.</p>') +
      '<div class="row" style="margin-top:10px"><div style="flex:0"><button class="btn btn-primary" data-act="sync">⟳ Sync from HAZOP Studio</button></div><div style="flex:0"><button class="btn" data-act="importHazop">Import .hazop.json</button></div>' +
      '<div style="flex:0"><button class="btn" data-act="applySuggest" title="Sets a decision only for scenarios that have none yet">Apply screening suggestions to unscreened rows</button></div></div>' +
      '<p class="hint">Re-syncing keeps every LOPA input. Rows whose cause, consequence, severity or safeguards changed in HAZOP are flagged ⚑ for review; rows deleted in HAZOP are kept and marked “not in HAZOP”.</p></div>';
    out += '<div class="card"><h3>Screening register</h3><div class="row" style="margin-bottom:10px"><div style="max-width:320px"><label>Node</label><select data-ui="filterNode"><option value="">All nodes</option>' +
      nodes.map(function (n) { return '<option' + (ui.filterNode === n ? ' selected' : '') + '>' + h(n) + '</option>'; }).join('') + '</select></div>' +
      '<div style="max-width:200px"><label>Decision</label><select data-ui="filterScreen">' + [['', 'All'], ['unscreened', 'Not screened'], ['Include', 'Include'], ['Exclude', 'Exclude']].map(function (o) { return '<option value="' + o[0] + '"' + (ui.filterScreen === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
      '<div class="muted small" style="flex:2">' + rows.length + ' of ' + study.scenarios.length + ' shown. Do not exclude a scenario only because its HAZOP residual risk is acceptable when that ranking relies on an existing or proposed SIF.</div></div>';
    out += '<div style="overflow:auto"><table><tr><th>Scenario</th><th>HAZOP ref</th><th>Node / deviation</th><th>Cause</th><th>Consequence</th><th>Sev</th><th>CAT</th><th>HAZOP safeguards</th><th>Suggestion</th><th style="width:110px">LOPA required</th><th style="width:220px">Justification</th></tr>';
    rows.forEach(function (s) {
      var i = scIndex(s.id);
      var a = E.autoScreen(s);
      out += '<tr><td class="mono">' + h(s.id) + (s.hazopChanged ? ' <span class="flag" title="Changed in HAZOP since last review">⚑</span>' : '') + (s.orphaned ? '<br><span class="chip c-ESC">not in HAZOP</span>' : '') + '</td>' +
        '<td class="mono small">' + h(s.hazopRef) + '</td><td class="small"><b>' + h(s.nodeName) + '</b><br>' + h(s.deviation) + '</td><td>' + h(s.cause) + '</td><td>' + h(s.consequence) + '</td>' +
        '<td>' + h(E.effSeverity(s) || '—') + '</td><td>' + h(s.initialCat || '—') + '</td><td class="small">' + s.safeguards.map(h).join('<br>') + '</td>' +
        '<td class="small">' + (a.suggest ? '<b style="color:var(--accent2)">Include</b>' : '<span class="muted">Exclude?</span>') + '<br><span class="muted">' + a.reasons.map(h).join('; ') + '</span></td>' +
        '<td>' + inp('scenarios.' + i + '.screen.decision', { type: 'select', options: [['', '—'], 'Include', 'Exclude'] }) + '</td>' +
        '<td>' + inp('scenarios.' + i + '.screen.justification', { type: 'area', rows: 2, ph: 'Inclusion / exclusion basis' }) + '</td></tr>';
    });
    return out + '</table></div></div></div>';
  }

  function viewBasis() {
    var b = study.basis;
    var out = '<div class="main" data-scroll="main"><div class="card"><h3>Study basis — confirm before final SIL determination</h3>' +
      '<div class="row"><div style="flex:0;min-width:auto"><label>Basis approved</label>' + inp('basis.approved', { type: 'check' }) + '</div>' +
      '<div><label>Approved by</label>' + inp('basis.approvedBy') + '</div><div><label>Approval reference / date</label>' + inp('basis.approvalRef') + '</div></div>' +
      '<div class="row" style="margin-top:10px"><div><label>Methodology</label>' + inp('basis.methodology') + '</div><div><label>Risk endpoint (must match the TEF definition)</label>' + inp('basis.riskEndpoint') + '</div></div>' +
      '<h4>Tolerable event frequency per consequence severity (events / year)</h4>' +
      '<p class="hint" style="margin-bottom:8px">Enter the client-approved target mitigated event frequency for each severity. No default is assumed: a scenario whose severity has no TEF is not calculated. Severity scale is the HAZOP Studio matrix.</p>' +
      '<table style="max-width:820px"><tr><th>Severity</th><th>Description</th><th style="width:170px">TEF (/yr)</th></tr>' +
      [1, 2, 3, 4, 5, 6].map(function (k) { return '<tr><td><b>' + k + ' · ' + E.SEVERITY[k].name + '</b></td><td class="small">' + h(E.SEVERITY[k].desc) + '</td><td>' + inp('basis.tef.' + k, { type: 'num', ph: 'e.g. 1e-5' }) + '</td></tr>'; }).join('') + '</table>' +
      '<div class="row" style="margin-top:10px"><div><label>TEF source (document, revision, table)</label>' + inp('basis.tefSource', { ph: 'e.g. Company risk matrix RMS-001 Rev 3, Fig 7' }) + '</div></div>' +
      '<h4>Credit rules</h4><div class="row"><div style="flex:0;min-width:auto">' + inp('basis.creditProvisional', { type: 'check' }) + '</div><div style="flex:6">Credit <b>Provisional</b> IPLs in the calculation (default off: only <b>Accepted</b> IPLs are credited). The worksheet always shows the accepted-only result for sensitivity.</div></div>' +
      '<div class="row" style="margin-top:10px"><div><label>Notes: IEF data hierarchy, human error criteria, demand mode, minimum SIL rules, uncertainty</label>' + inp('basis.notes', { type: 'area', rows: 4 }) + '</div></div></div>';
    out += '<div class="card"><h3>Reference libraries (generic, confirm before use)</h3><p class="hint" style="margin-bottom:8px">Values transcribed from CCPS (2015) <i>Guidelines for Initiating Events and Independent Protection Layers in LOPA</i>. Each value applies only when that Data Table’s special considerations are met. Site-specific or approved company data take precedence.</p>' +
      '<div style="display:flex;gap:14px;flex-wrap:wrap"><div style="flex:1;min-width:380px"><h4>Initiating events</h4><table><tr><th>Event</th><th>IEF</th><th>Source</th></tr>' +
      E.IE_LIBRARY.filter(function (x) { return x.id !== 'custom'; }).map(function (x) { return '<tr><td>' + h(x.name) + '</td><td class="mono">' + (x.freq == null ? 'design' : E.fmtSci(x.freq) + ' ' + h(x.unit)) + '</td><td class="small muted">' + h(x.ref.replace(/^CCPS.*LOPA, /, 'CCPS 2015, ')) + '</td></tr>'; }).join('') + '</table></div>' +
      '<div style="flex:1;min-width:380px"><h4>Independent protection layers</h4><table><tr><th>IPL</th><th>PFD</th><th>Source</th></tr>' +
      E.IPL_LIBRARY.filter(function (x) { return x.id !== 'other'; }).map(function (x) { return '<tr><td>' + h(x.name) + '</td><td class="mono">' + (x.pfd == null ? 'case-specific' : E.fmtSci(x.pfd)) + '</td><td class="small muted">' + h(x.ref.replace(/^CCPS.*LOPA, /, 'CCPS 2015, ')) + '</td></tr>'; }).join('') + '</table></div></div></div>';
    return out + '</div>';
  }

  function scenarioList() {
    var list = study.scenarios.filter(function (s) {
      if (ui.listFilter === 'Include') return s.screen.decision === 'Include';
      if (ui.listFilter === 'unscreened') return !s.screen.decision;
      return true;
    });
    var out = '<div class="side" data-scroll="side"><div style="padding:10px 12px;border-bottom:1px solid var(--border)"><select data-ui="listFilter">' +
      [['Include', 'Selected for LOPA'], ['unscreened', 'Not screened'], ['all', 'All scenarios']].map(function (o) { return '<option value="' + o[0] + '"' + (ui.listFilter === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>';
    if (!list.length) out += '<div class="muted" style="padding:14px">No scenarios here. Screen scenarios as “Include” in Import &amp; Screening.</div>';
    list.forEach(function (s) {
      var r = E.calcScenario(s, study.basis);
      out += '<div class="scen-item' + (ui.sel === s.id ? ' active' : '') + '" data-act="selScen" data-id="' + h(s.id) + '"><div style="display:flex;justify-content:space-between;gap:6px"><span class="mono"><b>' + h(s.id) + '</b> ' + (s.hazopChanged ? '<span class="flag">⚑</span>' : '') + '</span>' + chip(r.band) + '</div>' +
        '<div class="small muted">' + h(s.hazopRef) + ' · ' + h(s.deviation) + ' · Sev ' + h(E.effSeverity(s) || '?') + (s.sifId ? ' · ' + h(s.sifId) : '') + '</div><div class="small">' + h((s.cause || '').slice(0, 90)) + '</div></div>';
    });
    return out + '</div>';
  }

  function viewWorksheet() {
    if (!ui.sel || scIndex(ui.sel) < 0) {
      var first = study.scenarios.find(function (s) { return s.screen.decision === 'Include'; });
      ui.sel = first ? first.id : null;
    }
    var out = '<div class="split">' + scenarioList() + '<div class="pane" data-scroll="pane">';
    if (!ui.sel) return out + '<div class="card muted">Select a scenario.</div></div></div>';
    var i = scIndex(ui.sel), s = study.scenarios[i], P = 'scenarios.' + i, r = E.calcScenario(s, study.basis);

    out += '<div class="card"><h3>' + h(s.id) + ' — traceability</h3>' + (s.hazopChanged ? '<div class="banner warn" style="margin:-4px 0 10px;border-radius:5px">⚑ This row changed in HAZOP since it was last reviewed. <button class="btn btn-sm" data-act="ackChange" data-i="' + i + '">Mark reviewed</button></div>' : '') +
      (s.orphaned ? '<div class="banner warn" style="margin:-4px 0 10px;border-radius:5px">This cause–consequence pair no longer exists in the HAZOP. Confirm whether the scenario should be closed.</div>' : '') +
      '<div class="trace"><b>HAZOP ref:</b> <span class="mono">' + h(s.hazopRef) + '</span> · <b>Node:</b> ' + h(s.nodeName) + (s.pid ? ' · <b>P&amp;ID:</b> ' + h(s.pid) : '') + ' · <b>Deviation:</b> ' + h(s.deviation) +
      '<br><b>Cause (initiating event):</b> ' + h(s.cause) + '<br><b>Consequence:</b> ' + h(s.consequence) +
      '<br><b>HAZOP risk:</b> Severity ' + h(s.severity || '?') + ' · Likelihood ' + h(s.likelihood || '?') + ' · CAT ' + h(s.initialCat || '?') +
      (s.recommendations.length ? '<br><b>HAZOP recommendations:</b> ' + s.recommendations.map(function (x) { return '<span class="pill">' + h(x) + '</span>'; }).join('') : '') + '</div></div>';

    out += '<div class="card"><h3>1 · Consequence severity and TEF</h3><div class="row"><div><label>HAZOP severity</label><div style="padding:6px 0">' + sevLabel(s.severity) + '</div></div>' +
      '<div><label>LOPA severity override</label>' + inp(P + '.sevOverride', { type: 'select', options: [['', '— use HAZOP —']].concat([1, 2, 3, 4, 5, 6].map(function (k) { return [k, sevLabel(k)]; })) }) + '</div>' +
      '<div style="flex:2"><label>Override justification</label>' + inp(P + '.sevJustification') + '</div>' +
      '<div><label>TEF (/yr) from basis</label><div class="mono" style="padding:6px 0">' + E.fmtSci(r.tef) + '</div></div></div></div>';

    var ieOpts = [['', '— select —']].concat(E.IE_LIBRARY.map(function (x) { return [x.id, x.name + (x.freq != null ? ' (' + E.fmtSci(x.freq) + ' ' + x.unit + ')' : '')]; }));
    var ieLib = E.ieType(s.ie.type);
    out += '<div class="card"><h3>2 · Initiating event</h3><div class="row"><div style="flex:2"><label>Initiating event type</label>' + inp(P + '.ie.type', { type: 'select', options: ieOpts }) + '</div>' +
      '<div><label>IEF (' + h(ieLib ? ieLib.unit : '/yr') + ')</label>' + inp(P + '.ie.freq', { type: 'num' }) + '</div>' +
      (ieLib && ieLib.unit === '/m.yr' ? '<div><label>Pipe length (m)</label>' + inp(P + '.ie.freqUnitMultiplier', { type: 'num' }) + '</div>' : '') +
      '<div><label>Data quality</label>' + inp(P + '.ie.quality', { type: 'select', options: ['', 'Site-specific history', 'Approved company database', 'Industry database', 'Published LOPA guidance', 'Engineering assumption'] }) + '</div></div>' +
      '<div class="row" style="margin-top:8px"><div style="flex:2"><label>Failure mechanism / description</label>' + inp(P + '.ie.desc') + '</div><div style="flex:2"><label>Source / justification</label>' + inp(P + '.ie.source') + '</div></div></div>';

    function factorTable(key, title, hint, presets) {
      var list = s[key] || [];
      var t = '<h4>' + title + '</h4><p class="hint" style="margin-bottom:6px">' + hint + '</p><table><tr><th>Factor</th><th style="width:110px">Probability</th><th>Technical basis</th><th>Reference</th><th style="width:60px"></th></tr>';
      list.forEach(function (f, j) {
        var q = P + '.' + key + '.' + j;
        t += '<tr><td>' + inp(q + '.name') + '</td><td>' + inp(q + '.p', { type: 'num' }) + '</td><td>' + inp(q + '.basis') + '</td><td>' + inp(q + '.ref') + '</td><td><button class="btn btn-sm btn-danger" data-act="delRow" data-path="' + P + '.' + key + '" data-j="' + j + '">✕</button></td></tr>';
      });
      t += '</table><div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap"><button class="btn btn-sm" data-act="addFactor" data-key="' + key + '" data-i="' + i + '">+ Add</button>' +
        presets.map(function (p) { return '<button class="btn btn-sm" data-act="addFactor" data-key="' + key + '" data-i="' + i + '" data-name="' + h(p) + '">+ ' + h(p) + '</button>'; }).join('') + '</div>';
      return t;
    }
    out += '<div class="card"><h3>3 · Enabling conditions and conditional modifiers</h3>' +
      factorTable('ecs', 'Enabling conditions', 'Apply only when the IEF does not already include the condition (e.g. operating-time fraction, campaign / batch exposure).', ['Fraction of time in hazardous operating mode']) +
      factorTable('cms', 'Conditional modifiers', 'Apply only when the TEF endpoint is harm (not loss of containment). Do not double count occupancy, ignition and exposure.', ['Probability of ignition', 'Probability of personnel presence', 'Probability of fatal injury']) + '</div>';

    var typeOpts = E.IPL_LIBRARY.map(function (x) { return [x.id, x.name]; });
    out += '<div class="card"><h3>4 · Safeguards and IPL qualification</h3><p class="hint" style="margin-bottom:8px">Every HAZOP safeguard is listed as a candidate. A safeguard is credited only when its status is Accepted (or Provisional, if the basis allows). Never credit the SIF under assessment, and do not credit procedures, training, PPE or emergency response without evidence.</p>' +
      '<div style="overflow:auto"><table><tr><th>Safeguard</th><th style="width:200px">IPL type</th><th style="width:80px">PFD</th><th title="Independent of the IE and other IPLs">Indep.</th><th title="Specific to this scenario">Spec.</th><th title="Effective: capacity and response time adequate">Effect.</th><th title="Auditable / testable">Audit.</th><th style="width:120px">Status</th><th>Justification</th><th>Reference</th><th></th></tr>';
    s.ipls.forEach(function (p, j) {
      var q = P + '.ipls.' + j;
      out += '<tr><td>' + inp(q + '.text') + (p.fromHazop ? '<div class="hint">from HAZOP</div>' : '') + '</td><td>' + inp(q + '.type', { type: 'select', options: typeOpts }) + '</td><td>' + inp(q + '.pfd', { type: 'num' }) + '</td>' +
        '<td style="text-align:center">' + inp(q + '.independent', { type: 'check' }) + '</td><td style="text-align:center">' + inp(q + '.specific', { type: 'check' }) + '</td><td style="text-align:center">' + inp(q + '.effective', { type: 'check' }) + '</td><td style="text-align:center">' + inp(q + '.auditable', { type: 'check' }) + '</td>' +
        '<td>' + inp(q + '.status', { type: 'select', options: E.IPL_STATUSES }) + '</td><td>' + inp(q + '.justification', { type: 'area', rows: 1 }) + '</td><td>' + inp(q + '.pfdRef', { type: 'area', rows: 1 }) + '</td>' +
        '<td><button class="btn btn-sm btn-danger" data-act="delRow" data-path="' + P + '.ipls" data-j="' + j + '">✕</button></td></tr>';
    });
    out += '</table></div><div style="margin-top:6px"><button class="btn btn-sm" data-act="addIpl" data-i="' + i + '">+ Add protection layer</button></div></div>';

    function row(n, lab, formula, val) { return '<tr><td>' + n + '</td><td>' + lab + '<div class="hint">' + formula + '</div></td><td class="val">' + val + '</td></tr>'; }
    out += '<div class="card"><h3>5 · LOPA calculation</h3><table class="calc" style="max-width:760px">' +
      row(1, 'Initiating event frequency', h(s.ie.desc || ''), E.fmtSci(r.ief) + ' /yr') +
      row(2, 'Adjusted IEF', 'IEF × Π enabling conditions (' + E.fmtSci(r.ecProduct) + ')', E.fmtSci(r.adjIef) + ' /yr') +
      row(3, 'Unmitigated consequence frequency (UCF)', 'Adjusted IEF × Π conditional modifiers (' + E.fmtSci(r.cmProduct) + ')', E.fmtSci(r.ucf) + ' /yr') +
      row(4, 'Combined IPL PFD', r.creditedCount + ' IPL(s) credited', E.fmtSci(r.iplProduct)) +
      row(5, 'MEF before assessed SIF', 'UCF × combined IPL PFD', E.fmtSci(r.mef) + ' /yr') +
      row(6, 'Tolerable event frequency', 'Severity ' + h(r.severity || '?'), E.fmtSci(r.tef) + ' /yr') +
      row(7, '<b>Required RRF</b>', 'MEF ÷ TEF (not rounded down)', '<b>' + E.fmtRRF(r.rrf) + '</b>') +
      row(8, '<b>Maximum SIF PFDavg</b>', '1 ÷ RRF (low demand)', '<b>' + E.fmtSci(r.targetPfd) + '</b>') +
      row(9, '<b>Result</b>', h(r.band.label), chip(r.band)) +
      '</table>';
    if (r.rrfAcceptedOnly != null && Math.abs(r.rrfAcceptedOnly - r.rrf) > 1e-12) out += '<p class="small" style="margin-top:8px"><b>Sensitivity:</b> with Accepted IPLs only, RRF = ' + E.fmtRRF(r.rrfAcceptedOnly) + ' → ' + chip(r.bandAcceptedOnly) + '</p>';
    if (r.missing.length) out += '<ul class="miss-list">' + r.missing.map(function (m) { return '<li>' + h(m) + '</li>'; }).join('') + '</ul>';
    if (r.warnings.length) out += '<ul class="warn-list">' + r.warnings.map(function (m) { return '<li>' + h(m) + '</li>'; }).join('') + '</ul>';
    out += '</div>';

    var sifOpts = [['', '— none —']].concat(study.sifs.map(function (f) { return [f.id, f.id + ' · ' + (f.name || '')]; }));
    var sifTxt = '';
    if (s.sifId && sifIndex(s.sifId) >= 0) {
      var sr = E.calcSif(study.sifs[sifIndex(s.sifId)], study.scenarios, study.basis);
      var fin = sr.finals.find(function (x) { return x.id === s.id; });
      sifTxt = '<p class="small" style="margin-top:8px">SIF ' + h(s.sifId) + ' governing RRF ' + E.fmtRRF(sr.governingRrf) + ' (' + h(sr.basisNote) + ') → ' + chip(sr.band) +
        (fin ? ' · Predicted final MEF for this scenario ' + E.fmtSci(fin.finalMef) + ' /yr ' + (fin.meets ? '<b style="color:var(--green)">≤ TEF</b>' : '<b style="color:var(--red)">exceeds TEF</b>') : '') + '</p>';
    }
    out += '<div class="card"><h3>6 · SIF, recommendations and team decision</h3><div class="row"><div><label>SIF providing the required risk reduction</label>' + inp(P + '.sifId', { type: 'select', options: sifOpts }) + '</div>' +
      '<div style="flex:0"><button class="btn" data-act="newSif" data-i="' + i + '">+ New SIF from this scenario</button></div><div style="flex:0"><button class="btn" data-act="newAction" data-i="' + i + '">+ Action</button></div></div>' + sifTxt +
      '<div class="row" style="margin-top:10px"><div><label>Study team decision (record only what the team agreed)</label>' + inp(P + '.decision', { type: 'area', rows: 2 }) + '</div><div><label>Assumptions / limitations</label>' + inp(P + '.notes', { type: 'area', rows: 2 }) + '</div></div></div>';
    return out + '</div></div>';
  }

  function viewSif() {
    var out = '<div class="main" data-scroll="main"><div class="card"><h3>Safety Instrumented Function register</h3><p class="hint" style="margin-bottom:8px">SIL is assigned to the complete function. Where a SIF protects several scenarios with the same severity, their MEFs are summed against the TEF and the higher of the cumulative and single-scenario RRF governs. Setpoints, architecture, response time and proof-test interval stay preliminary until SRS and SIL verification.</p>' +
      '<button class="btn btn-primary" data-act="addSif">+ Add SIF</button></div>';
    study.sifs.forEach(function (f, i) {
      var r = E.calcSif(f, study.scenarios, study.basis), P = 'sifs.' + i;
      out += '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><h3 style="margin:0">' + h(f.id) + ' ' + chip(r.band) + '</h3><button class="btn btn-sm btn-danger" data-act="delSif" data-i="' + i + '">Delete SIF</button></div>' +
        '<div class="row"><div style="flex:2"><label>Function description / tag</label>' + inp(P + '.name') + '</div><div><label>Status</label>' + inp(P + '.status', { type: 'select', options: ['New', 'Existing', 'Modified', 'Low-integrity function', 'Further assessment'] }) + '</div><div><label>Protected equipment</label>' + inp(P + '.equipment') + '</div><div><label>Demand mode</label>' + inp(P + '.demandMode', { type: 'select', options: ['Low demand', 'High demand', 'Continuous'] }) + '</div></div>' +
        '<div class="row" style="margin-top:8px"><div style="flex:2"><label>Hazardous event</label>' + inp(P + '.hazard') + '</div><div><label>Sensor(s)</label>' + inp(P + '.sensor') + '</div><div><label>Trip condition / setpoint (prelim.)</label>' + inp(P + '.trip') + '</div></div>' +
        '<div class="row" style="margin-top:8px"><div><label>Logic solver action</label>' + inp(P + '.logic') + '</div><div><label>Final element(s)</label>' + inp(P + '.finalElement') + '</div><div><label>Safe state</label>' + inp(P + '.safeState') + '</div></div>' +
        '<div class="row" style="margin-top:8px"><div><label>Process safety time</label>' + inp(P + '.pst') + '</div><div><label>Max response time</label>' + inp(P + '.responseTime') + '</div><div><label>Proof test (prelim.)</label>' + inp(P + '.proofTest') + '</div><div><label>Bypass / reset</label>' + inp(P + '.bypass') + '</div></div>' +
        '<div class="row" style="margin-top:8px"><div><label>Minimum SIL (client rule)</label>' + inp(P + '.minSil', { type: 'select', options: [['', '—'], ['1', 'SIL 1'], ['2', 'SIL 2'], ['3', 'SIL 3']] }) + '</div><div><label>Design PFDavg (from verification, optional)</label>' + inp(P + '.designPfd', { type: 'num' }) + '</div><div style="flex:2"><label>Dependencies / interfaces / remarks</label>' + inp(P + '.remarks') + '</div></div>' +
        '<h4>Determination</h4><table style="max-width:900px"><tr><th>Scenario</th><th>HAZOP ref</th><th>Sev</th><th>MEF before SIF</th><th>TEF</th><th>RRF</th><th>Final MEF</th><th>Meets TEF</th></tr>' +
        r.linked.map(function (x) { var fin = r.finals.find(function (z) { return z.id === x.sc.id; }); return '<tr><td class="mono"><a href="#" data-act="gotoScen" data-id="' + h(x.sc.id) + '">' + h(x.sc.id) + '</a></td><td class="mono small">' + h(x.sc.hazopRef) + '</td><td>' + h(x.r.severity || '?') + '</td><td class="mono">' + E.fmtSci(x.r.mef) + '</td><td class="mono">' + E.fmtSci(x.r.tef) + '</td><td class="mono">' + E.fmtRRF(x.r.rrf) + '</td><td class="mono">' + E.fmtSci(fin && fin.finalMef) + '</td><td>' + (fin && fin.meets === true ? '✔' : fin && fin.meets === false ? '<b style="color:var(--red)">✘</b>' : '—') + '</td></tr>'; }).join('') +
        (r.linked.length ? '' : '<tr><td colspan="8" class="muted">No scenarios assigned. Assign this SIF from a LOPA worksheet.</td></tr>') + '</table>' +
        '<p style="margin-top:8px"><b>Governing RRF:</b> <span class="mono">' + E.fmtRRF(r.governingRrf) + '</span> (' + h(r.basisNote) + ') · <b>Target PFDavg:</b> <span class="mono">' + E.fmtSci(r.targetPfd) + '</span> · <b>Required SIL:</b> ' + chip(r.band) +
        (r.requiredSil != null && r.band.sil != null && r.requiredSil > r.band.sil ? ' · raised to SIL ' + r.requiredSil + ' by minimum SIL rule' : '') +
        (r.designPfd != null ? ' · <b>Design PFDavg</b> ' + E.fmtSci(r.designPfd) + (r.designMeets ? ' <b style="color:var(--green)">meets target</b>' : ' <b style="color:var(--red)">does not meet target</b>') : '') + '</p></div>';
    });
    return out + '</div>';
  }

  function viewRegisters() {
    var out = '<div class="main" data-scroll="main"><div class="tabs-inline">' + [['ipl', 'IPL register'], ['actions', 'Action register'], ['assumptions', 'Assumptions'], ['queries', 'Technical queries']].map(function (t) { return '<button class="btn' + (ui.regTab === t[0] ? ' btn-primary' : '') + '" data-act="regTab" data-v="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>';
    if (ui.regTab === 'ipl') {
      out += '<div class="card"><h3>IPL register</h3><p class="hint" style="margin-bottom:8px">Read-only roll-up of the safeguard assessments in each LOPA worksheet.</p><div style="overflow:auto"><table><tr><th>Scenario</th><th>Safeguard</th><th>IPL type</th><th>Independence</th><th>Specific</th><th>Effectiveness</th><th>Auditability</th><th>PFD</th><th>Status</th><th>Justification</th><th>Reference</th></tr>';
      study.scenarios.forEach(function (s) {
        if (s.screen.decision !== 'Include') return;
        s.ipls.forEach(function (p) { out += '<tr><td class="mono"><a href="#" data-act="gotoScen" data-id="' + h(s.id) + '">' + h(s.id) + '</a></td><td>' + h(p.text) + '</td><td>' + h(E.iplType(p.type).name) + '</td><td>' + (p.independent ? 'Yes' : 'No') + '</td><td>' + (p.specific ? 'Yes' : 'No') + '</td><td>' + (p.effective ? 'Yes' : 'No') + '</td><td>' + (p.auditable ? 'Yes' : 'No') + '</td><td class="mono">' + E.fmtSci(E.num(p.pfd)) + '</td><td>' + h(p.status) + '</td><td class="small">' + h(p.justification) + '</td><td class="small">' + h(p.pfdRef) + '</td></tr>'; });
      });
      return out + '</table></div></div></div>';
    }
    if (ui.regTab === 'actions') {
      out += '<div class="card"><h3>Recommendations and action register</h3><button class="btn btn-primary" data-act="newAction" style="margin-bottom:8px">+ Add action</button><div style="overflow:auto"><table><tr><th>ID</th><th>Scenario</th><th>SIF</th><th>Finding</th><th>Recommendation</th><th>Technical basis</th><th>Priority</th><th>Discipline</th><th>Target date</th><th>Closure evidence</th><th>Status</th><th></th></tr>';
      study.actions.forEach(function (a, i) {
        var P = 'actions.' + i;
        out += '<tr><td class="mono">' + h(a.id) + '</td><td style="width:80px">' + inp(P + '.scenarioId') + '</td><td style="width:80px">' + inp(P + '.sifId') + '</td><td>' + inp(P + '.finding', { type: 'area', rows: 2 }) + '</td><td>' + inp(P + '.recommendation', { type: 'area', rows: 2 }) + '</td><td>' + inp(P + '.basis', { type: 'area', rows: 2 }) + '</td>' +
          '<td style="width:100px">' + inp(P + '.priority', { type: 'select', options: ['Critical', 'High', 'Medium', 'Low'] }) + '</td><td style="width:110px">' + inp(P + '.discipline') + '</td><td style="width:110px">' + inp(P + '.targetDate') + '</td><td>' + inp(P + '.evidence', { type: 'area', rows: 2 }) + '</td>' +
          '<td style="width:110px">' + inp(P + '.status', { type: 'select', options: ['Open', 'In progress', 'Closed'] }) + '</td><td><button class="btn btn-sm btn-danger" data-act="delRow" data-path="actions" data-j="' + i + '">✕</button></td></tr>';
      });
      return out + '</table></div></div></div>';
    }
    var key = ui.regTab === 'queries' ? 'queries' : 'assumptions';
    out += '<div class="card"><h3>' + (key === 'queries' ? 'Technical queries' : 'Assumptions register') + '</h3><button class="btn btn-primary" data-act="addReg" data-key="' + key + '" style="margin-bottom:8px">+ Add</button><table><tr><th>ID</th><th>' + (key === 'queries' ? 'Query' : 'Assumption') + '</th><th>Scenarios affected</th><th>' + (key === 'queries' ? 'Addressed to' : 'Impact if wrong') + '</th><th>' + (key === 'queries' ? 'Response' : 'Reference') + '</th><th>Status</th><th></th></tr>';
    study[key].forEach(function (a, i) {
      var P = key + '.' + i;
      out += '<tr><td class="mono">' + h(a.id) + '</td><td>' + inp(P + '.text', { type: 'area', rows: 2 }) + '</td><td style="width:140px">' + inp(P + '.scenarios') + '</td><td>' + inp(P + '.impact', { type: 'area', rows: 2 }) + '</td><td>' + inp(P + '.ref', { type: 'area', rows: 2 }) + '</td><td style="width:110px">' + inp(P + '.status', { type: 'select', options: ['Open', 'Confirmed', 'Closed'] }) + '</td><td><button class="btn btn-sm btn-danger" data-act="delRow" data-path="' + key + '" data-j="' + i + '">✕</button></td></tr>';
    });
    return out + '</table></div></div>';
  }

  function viewReport() {
    return '<div class="main"><div class="card"><h3>Export and save</h3><p style="line-height:1.7">' +
      '<b>Excel workbook</b> — cover &amp; basis, dashboard, screening register, LOPA worksheets, IPL register, SIF register, action register, assumptions and technical queries.<br>' +
      '<b>.lopa.json</b> — the full LOPA study, including the HAZOP rows it was built from. Open it again here, or share it with the team.</p>' +
      '<div class="row" style="margin-top:12px"><div style="flex:0"><button class="btn btn-primary" data-act="excel">⬇ Export Excel</button></div><div style="flex:0"><button class="btn" data-act="saveJson">💾 Save .lopa.json</button></div><div style="flex:0"><button class="btn" data-act="openJson">📂 Open .lopa.json</button></div><div style="flex:0"><button class="btn" data-act="print">🖨 Print current view</button></div></div>' +
      '<p class="hint" style="margin-top:12px">All outputs are preliminary until reviewed and approved by competent multidisciplinary personnel. This tool performs SIL determination only; it does not verify achieved SIL (IEC 61511-1 / ISA-TR84.00.02).</p></div></div>';
  }

  /* ── Excel export ── */
  function exportExcel() {
    if (typeof XLSX === 'undefined') { alert('Excel library failed to load.'); return; }
    var wb = XLSX.utils.book_new();
    function add(name, rows, widths) {
      var ws = XLSX.utils.aoa_to_sheet(rows);
      if (widths) ws['!cols'] = widths.map(function (w) { return { wch: w }; });
      XLSX.utils.book_append_sheet(wb, ws, name);
    }
    var b = study.basis, src = study.source || {};
    var sum = E.summarize(study);
    add('Cover & Basis', [
      ['LOPA AND SIL DETERMINATION STUDY — PRELIMINARY'], [],
      ['HAZOP study', src.projectName || ''], ['Company', src.company || ''], ['HAZOP document', (src.docRef || '') + ' Rev ' + (src.revision || '')], ['P&ID revision', src.pidRevision || ''],
      ['HAZOP imported', src.importedAt || ''], ['Export date', new Date().toISOString()], [],
      ['Basis approved', b.approved ? 'YES' : 'NO — PRELIMINARY'], ['Approved by', b.approvedBy], ['Approval reference', b.approvalRef],
      ['Methodology', b.methodology], ['Risk endpoint', b.riskEndpoint], ['TEF source', b.tefSource], ['Provisional IPLs credited', b.creditProvisional ? 'Yes' : 'No'], ['Basis notes', b.notes], [],
      ['Severity', 'Name', 'Description', 'TEF (/yr)']
    ].concat([1, 2, 3, 4, 5, 6].map(function (k) { return [k, E.SEVERITY[k].name, E.SEVERITY[k].desc, E.num(b.tef[k])]; })).concat([[],
      ['SIL determination only. Achieved SIL must be confirmed by SIL verification (IEC 61511-1, ISA-TR84.00.02). All results are preliminary until reviewed and approved.']]), [28, 22, 60, 14]);
    add('Dashboard', [
      ['Metric', 'Value'], ['Scenarios (HAZOP pairs)', sum.total], ['Selected for LOPA', sum.included], ['Excluded', sum.excluded], ['Not screened', sum.unscreened],
      ['LOPA complete', sum.calculated], ['LOPA incomplete', sum.incomplete], ['RRF > 10 with no SIF', sum.needSif], ['Changed in HAZOP since import', sum.changed], ['No longer in HAZOP', sum.orphaned],
      ['Scenarios: no additional RRF', sum.bands.NONE], ['Scenarios: RRF 1–10', sum.bands.LIF], ['Scenarios: SIL 1', sum.bands.SIL1], ['Scenarios: SIL 2', sum.bands.SIL2], ['Scenarios: SIL 3', sum.bands.SIL3], ['Scenarios: escalate', sum.bands.ESC], ['Scenarios: not calculated', sum.bands.NA],
      ['SIFs total', sum.sifs.total], ['SIFs new / modified / existing', sum.sifs.newly + ' / ' + sum.sifs.modified + ' / ' + sum.sifs.existing], ['SIL 1 / 2 / 3 SIFs', sum.sifs.sil[1] + ' / ' + sum.sifs.sil[2] + ' / ' + sum.sifs.sil[3]],
      ['Low-integrity functions', sum.sifs.sil.lif], ['Escalated SIFs', sum.sifs.sil.esc], ['IPLs accepted / provisional / rejected / not assessed', sum.ipl.accepted + ' / ' + sum.ipl.provisional + ' / ' + sum.ipl.rejected + ' / ' + sum.ipl.notAssessed],
      ['Open actions (critical)', sum.actions.open + ' (' + sum.actions.critical + ')']
    ], [50, 20]);
    add('Screening Register', [['Scenario ID', 'HAZOP Reference', 'Node', 'Deviation', 'Cause', 'Consequence', 'Severity', 'HAZOP CAT', 'Safeguards', 'LOPA Required', 'Justification', 'Auto-screen reasons', 'Changed in HAZOP', 'In HAZOP']].concat(
      study.scenarios.map(function (s) { return [s.id, s.hazopRef, s.nodeName, s.deviation, s.cause, s.consequence, E.effSeverity(s), s.initialCat, s.safeguards.join('\n'), s.screen.decision || 'Not screened', s.screen.justification, E.autoScreen(s).reasons.join('; '), s.hazopChanged ? 'Yes' : '', s.orphaned ? 'No' : 'Yes']; })), [10, 14, 26, 18, 40, 40, 8, 8, 40, 12, 40, 40, 10, 8]);
    var ws = [['Scenario ID', 'HAZOP Ref', 'Node', 'P&ID', 'Deviation', 'Initiating event (cause)', 'Consequence', 'Severity', 'Severity override justification', 'TEF (/yr)', 'IE type', 'IEF (/yr)', 'IEF source', 'IEF data quality',
      'Enabling conditions', 'Π EC', 'Adjusted IEF', 'Conditional modifiers', 'Π CM', 'UCF (/yr)', 'Credited IPLs (PFD)', 'Combined IPL PFD', 'MEF before SIF (/yr)', 'Required RRF', 'Max SIF PFDavg', 'Result', 'RRF accepted-IPLs only', 'SIF', 'Predicted final MEF', 'Meets TEF', 'Calculation issues', 'Methodology warnings', 'Team decision', 'Assumptions / limitations']];
    study.scenarios.filter(function (s) { return s.screen.decision === 'Include'; }).forEach(function (s) {
      var r = E.calcScenario(s, study.basis), ie = E.ieType(s.ie.type), fin = null;
      if (s.sifId && sifIndex(s.sifId) >= 0) { var sr = E.calcSif(study.sifs[sifIndex(s.sifId)], study.scenarios, study.basis); fin = sr.finals.find(function (x) { return x.id === s.id; }); }
      ws.push([s.id, s.hazopRef, s.nodeName, s.pid, s.deviation, s.cause, s.consequence, r.severity, s.sevJustification, r.tef, ie ? ie.name : '', r.ief, s.ie.source, s.ie.quality,
        s.ecs.map(function (f) { return f.name + ' = ' + f.p + (f.basis ? ' (' + f.basis + ')' : ''); }).join('\n'), r.ecProduct, r.adjIef,
        s.cms.map(function (f) { return f.name + ' = ' + f.p + (f.basis ? ' (' + f.basis + ')' : ''); }).join('\n'), r.cmProduct, r.ucf,
        s.ipls.filter(function (p) { return E.isCredited(p, study.basis); }).map(function (p) { return p.text + ' [' + p.status + '] = ' + p.pfd; }).join('\n'), r.iplProduct, r.mef,
        r.rrf, r.targetPfd, r.band.label, r.rrfAcceptedOnly, s.sifId, fin ? fin.finalMef : null, fin ? (fin.meets ? 'Yes' : 'No') : '', r.missing.join('\n'), r.warnings.join('\n'), s.decision, s.notes]);
    });
    add('LOPA Worksheets', ws, [10, 13, 24, 12, 16, 36, 36, 8, 24, 10, 26, 10, 30, 16, 30, 8, 10, 30, 8, 10, 36, 10, 12, 10, 12, 30, 12, 10, 12, 8, 36, 50, 36, 36]);
    var ipl = [['Scenario ID', 'Safeguard', 'IPL Type', 'Independence', 'Specific', 'Effectiveness', 'Auditability', 'PFD', 'Accepted/Rejected', 'Credited in calc', 'Justification', 'Reference']];
    study.scenarios.forEach(function (s) { if (s.screen.decision !== 'Include') return; s.ipls.forEach(function (p) { ipl.push([s.id, p.text, E.iplType(p.type).name, p.independent ? 'Yes' : 'No', p.specific ? 'Yes' : 'No', p.effective ? 'Yes' : 'No', p.auditable ? 'Yes' : 'No', E.num(p.pfd), p.status, E.isCredited(p, study.basis) ? 'Yes' : 'No', p.justification, p.pfdRef]); }); });
    add('IPL Register', ipl, [10, 40, 34, 10, 9, 11, 10, 8, 14, 10, 40, 50]);
    var sif = [['SIF ID', 'Description', 'Status', 'Equipment', 'HAZOP Reference', 'LOPA Reference', 'Hazard', 'Sensor', 'Trip Condition', 'Logic Solver', 'Final Element', 'Safe State', 'Governing RRF', 'RRF basis', 'Target PFDavg', 'Required SIL', 'Minimum SIL rule', 'Design PFDavg', 'Demand mode', 'Process safety time', 'Response Time', 'Proof test', 'Bypass / reset', 'Remarks']];
    study.sifs.forEach(function (f) {
      var r = E.calcSif(f, study.scenarios, study.basis);
      sif.push([f.id, f.name, f.status, f.equipment, r.linked.map(function (x) { return x.sc.hazopRef; }).join(', '), r.linked.map(function (x) { return x.sc.id; }).join(', '), f.hazard, f.sensor, f.trip, f.logic, f.finalElement, f.safeState,
        r.governingRrf, r.basisNote, r.targetPfd, r.band.label, f.minSil ? 'SIL ' + f.minSil : '', E.num(f.designPfd), f.demandMode, f.pst, f.responseTime, f.proofTest, f.bypass, f.remarks]);
    });
    add('SIF Register', sif, [10, 30, 12, 18, 24, 16, 30, 20, 20, 20, 20, 16, 12, 26, 12, 20, 10, 10, 12, 12, 12, 14, 14, 30]);
    add('Action Register', [['Action ID', 'Scenario ID', 'SIF ID', 'Finding', 'Recommendation', 'Technical Basis', 'Priority', 'Responsible Discipline', 'Target Date', 'Closure Evidence', 'Status']].concat(
      study.actions.map(function (a) { return [a.id, a.scenarioId, a.sifId, a.finding, a.recommendation, a.basis, a.priority, a.discipline, a.targetDate, a.evidence, a.status]; })), [10, 10, 10, 40, 40, 36, 10, 16, 12, 30, 10]);
    add('Assumptions', [['ID', 'Assumption', 'Scenarios', 'Impact if wrong', 'Reference', 'Status']].concat(study.assumptions.map(function (a) { return [a.id, a.text, a.scenarios, a.impact, a.ref, a.status]; })), [8, 60, 16, 40, 30, 10]);
    add('Technical Queries', [['ID', 'Query', 'Scenarios', 'Addressed to', 'Response', 'Status']].concat(study.queries.map(function (a) { return [a.id, a.text, a.scenarios, a.impact, a.ref, a.status]; })), [8, 60, 16, 30, 40, 10]);
    var out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    download(safeName((src.docRef || src.projectName || 'LOPA') + '_LOPA_SIL_Prelim') + '.xlsx', new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  }

  /* ── Events ── */
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'fileHazop') { readJsonFile(t, function (d, n) { try { importHazop(d, 'File', n); } catch (err) { alert(err.message); } }); return; }
    if (t.id === 'fileLopa') {
      readJsonFile(t, function (d) {
        if (d.app !== 'Risk2Safe-LOPA') { alert('Expected a .lopa.json saved from this module. To bring in HAZOP data, use "Import .hazop.json".'); return; }
        study = normalizeStudy(d); ui.sel = null; save(); render();
      });
      return;
    }
    if (t.hasAttribute('data-ui')) { ui[t.getAttribute('data-ui')] = t.value; save(); render(); return; }
    var path = t.getAttribute('data-bind');
    if (!path) return;
    var type = t.getAttribute('data-t');
    var v;
    if (type === 'check') v = t.checked;
    else if (type === 'num') { v = E.num(t.value); if (t.value.trim() !== '' && v == null) { alert('"' + t.value + '" is not a number. Use e.g. 0.1, 1e-5 or 1E-5.'); render(); return; } }
    else v = t.value;
    setPath(path, v);
    /* side effects */
    var m = path.match(/^scenarios\.(\d+)\.ie\.type$/);
    if (m) {
      var lib = E.ieType(v), sc = study.scenarios[+m[1]];
      if (lib) { sc.ie.freq = lib.freq; sc.ie.source = lib.ref; if (lib.unit !== '/m.yr') sc.ie.freqUnitMultiplier = 1; if (!sc.ie.quality && lib.ref) sc.ie.quality = 'Published LOPA guidance'; }
    }
    m = path.match(/^scenarios\.(\d+)\.ipls\.(\d+)\.type$/);
    if (m) { var p = study.scenarios[+m[1]].ipls[+m[2]], L = E.iplType(v); p.pfd = L.pfd; p.pfdRef = L.ref; }
    m = path.match(/^scenarios\.(\d+)\.sevOverride$/);
    if (m && v === '') setPath(path, null);
    save();
    render();
  });

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-act]');
    if (!t) return;
    var act = t.getAttribute('data-act');
    var i = t.hasAttribute('data-i') ? +t.getAttribute('data-i') : null;
    switch (act) {
      case 'view': ui.view = t.getAttribute('data-v'); break;
      case 'regTab': ui.regTab = t.getAttribute('data-v'); break;
      case 'sync': syncFromHazopStudio(); return;
      case 'importHazop': document.getElementById('fileHazop').click(); return;
      case 'openJson': document.getElementById('fileLopa').click(); return;
      case 'saveJson': {
        var src = study.source || {};
        download(safeName((src.docRef || src.projectName || 'LOPA_study') + '_Rev' + (src.revision || '0')) + '.lopa.json', new Blob([JSON.stringify(study, null, 2)], { type: 'application/json' }));
        return;
      }
      case 'excel': exportExcel(); return;
      case 'print': window.print(); return;
      case 'reset':
        if (!confirm('Clear the LOPA study from this browser? Save a .lopa.json first if you need it. HAZOP Studio data is not affected.')) return;
        study = E.newStudy(); ui.sel = null; break;
      case 'applySuggest': {
        var n = 0;
        study.scenarios.forEach(function (s) {
          if (s.screen.decision || s.orphaned) return;
          var a = E.autoScreen(s);
          s.screen.decision = a.suggest ? 'Include' : 'Exclude';
          s.screen.justification = (a.suggest ? 'Auto-suggested: ' + a.reasons.join('; ') : 'Auto-suggested exclusion: severity ≤ 2, no instrumented safeguard, HAZOP CAT ≥ 3') + ' — team to confirm';
          n++;
        });
        alert(n + ' scenario(s) screened. Review each suggestion with the team.');
        break;
      }
      case 'selScen': ui.sel = t.getAttribute('data-id'); break;
      case 'gotoScen': e.preventDefault(); ui.sel = t.getAttribute('data-id'); ui.view = 'worksheet'; ui.listFilter = 'all'; break;
      case 'ackChange': study.scenarios[i].hazopChanged = false; break;
      case 'addFactor': {
        var key = t.getAttribute('data-key');
        study.scenarios[i][key].push({ name: t.getAttribute('data-name') || '', p: null, basis: '', ref: '' });
        break;
      }
      case 'addIpl': study.scenarios[i].ipls.push({ id: E.uid('ipl'), text: '', type: 'other', pfd: null, pfdRef: '', independent: false, specific: false, effective: false, auditable: false, status: 'Not assessed', justification: '', fromHazop: false }); break;
      case 'delRow': {
        if (!confirm('Delete this row?')) return;
        var arr = getPath(t.getAttribute('data-path'));
        arr.splice(+t.getAttribute('data-j'), 1);
        break;
      }
      case 'addSif': study.sifs.push(newSif()); break;
      case 'newSif': {
        var s = study.scenarios[i], f = newSif();
        f.hazard = s.consequence; f.equipment = s.nodeName;
        study.sifs.push(f); s.sifId = f.id; break;
      }
      case 'delSif': {
        var id = study.sifs[i].id;
        if (!confirm('Delete ' + id + '? Scenarios assigned to it will be unassigned.')) return;
        study.sifs.splice(i, 1);
        study.scenarios.forEach(function (x) { if (x.sifId === id) x.sifId = ''; });
        break;
      }
      case 'newAction': {
        var sc = i != null ? study.scenarios[i] : null;
        study.actions.push({ id: nextId(study.actions, 'A-'), scenarioId: sc ? sc.id : '', sifId: sc ? sc.sifId : '', finding: '', recommendation: '', basis: '', priority: 'Medium', discipline: '', targetDate: '', evidence: '', status: 'Open' });
        if (sc) { ui.view = 'registers'; ui.regTab = 'actions'; }
        break;
      }
      case 'addReg': {
        var k = t.getAttribute('data-key');
        study[k].push({ id: nextId(study[k], k === 'queries' ? 'TQ-' : 'AS-'), text: '', scenarios: '', impact: '', ref: '', status: 'Open' });
        break;
      }
      default: return;
    }
    save();
    render();
  });

  function newSif() {
    return { id: nextId(study.sifs, 'SIF-'), name: '', status: 'New', equipment: '', hazard: '', sensor: '', trip: '', logic: '', finalElement: '', safeState: '', demandMode: 'Low demand', pst: '', responseTime: '', proofTest: '', bypass: '', minSil: '', designPfd: null, remarks: '' };
  }

  /* Pick up HAZOP Studio changes made in another tab */
  window.addEventListener('storage', function (e) {
    if (e.key === HAZOP_STORE && study.source && /HAZOP Studio/.test(study.source.origin || '')) {
      var bar = document.getElementById('hazopChanged');
      if (!bar) { bar = document.createElement('div'); bar.id = 'hazopChanged'; bar.className = 'banner warn'; bar.innerHTML = 'HAZOP Studio data changed in another tab. <button class="btn btn-sm" data-act="sync">⟳ Sync now</button>'; document.body.insertBefore(bar, document.body.firstChild); }
    }
  });

  render();
})();
