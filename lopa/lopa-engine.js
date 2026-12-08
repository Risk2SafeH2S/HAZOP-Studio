/*
 * Risk2Safe LOPA / SIL Determination — calculation engine
 * --------------------------------------------------------
 * Pure functions with no DOM access, so they can be unit tested in Node
 * (tests/lopa-engine.test.js) and used by lopa/index.html in the browser.
 *
 * Method (CCPS LOPA, IEC 61511-1 / -3):
 *   1. Adjusted IEF        = IEF x product(enabling conditions)
 *   2. UCF                 = Adjusted IEF x product(conditional modifiers)
 *   3. Combined IPL PFD    = product(PFD of credited IPLs)
 *   4. MEF (before SIF)    = UCF x Combined IPL PFD   (assessed SIF never credited)
 *   5. Required RRF        = MEF / TEF
 *   6. Target SIF PFDavg   = 1 / Required RRF            (low demand)
 *   7. Predicted final MEF = MEF x SIF PFDavg; check <= TEF
 *
 * All library values are generic starting points only. The study team must
 * confirm every value against the client-approved methodology before use.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LopaEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ── Severity scale: mirrors HAZOP Studio (SNAMES / SDESC) so imported
        severities keep their meaning. ── */
  var SEVERITY = {
    1: { name: 'Notable', desc: 'Slight injuries, short-term effects, near miss' },
    2: { name: 'Minor', desc: 'Minor injuries, reversible effects, first aid' },
    3: { name: 'Serious', desc: 'Serious injuries, RIDDOR reportable, LTI' },
    4: { name: 'Major', desc: 'Single fatality or permanent total disability' },
    5: { name: 'Catastrophic', desc: 'Multiple fatalities (2-10), major asset damage' },
    6: { name: 'Disastrous', desc: 'Multiple fatalities (>10), catastrophic damage' }
  };

  var CCPS_IE = 'CCPS (2015) Guidelines for Initiating Events and Independent Protection Layers in LOPA';

  /* ── Generic initiating events (CCPS 2015, Chapter 4 Data Tables).
        Values transcribed from the project copy of the guideline. ── */
  var IE_LIBRARY = [
    { id: 'bpcs', name: 'BPCS control loop failure', freq: 0.1, unit: '/yr', ref: CCPS_IE + ', Data Table 4.1', bpcs: true },
    { id: 'scai_spurious', name: 'Spurious operation of SCAI', freq: null, unit: '/yr', ref: CCPS_IE + ', Data Table 4.2 (derive from design; typically 1 to 0.1/yr)' },
    { id: 'he_weekly', name: 'Human error, routine task performed >= once per week', freq: 1, unit: '/yr', ref: CCPS_IE + ', Data Table 4.3' },
    { id: 'he_monthly', name: 'Human error, task performed between once per month and once per week', freq: 0.1, unit: '/yr', ref: CCPS_IE + ', Data Table 4.4' },
    { id: 'he_nonroutine', name: 'Human error, non-routine task performed < once per month', freq: 0.01, unit: '/yr', ref: CCPS_IE + ', Data Table 4.5' },
    { id: 'regulator', name: 'Pressure regulator failure', freq: 0.1, unit: '/yr', ref: CCPS_IE + ', Data Table 4.6' },
    { id: 'rotating', name: 'Pump, compressor, fan or blower failure', freq: 0.1, unit: '/yr', ref: CCPS_IE + ', Data Table 4.9' },
    { id: 'power_local', name: 'Localized loss of power', freq: 0.1, unit: '/yr', ref: CCPS_IE + ', Data Table 4.10' },
    { id: 'check_single', name: 'Single check valve failure', freq: 0.1, unit: '/yr', ref: CCPS_IE + ', Data Table 4.11' },
    { id: 'check_double', name: 'Failure of double check valves in series', freq: 0.01, unit: '/yr', ref: CCPS_IE + ', Data Table 4.12' },
    { id: 'seal_leak', name: 'Pump seal leak', freq: 1, unit: '/yr', ref: CCPS_IE + ', Data Table 4.13' },
    { id: 'seal_fail', name: 'Complete primary pump seal failure', freq: 0.1, unit: '/yr', ref: CCPS_IE + ', Data Table 4.14' },
    { id: 'hose_leak', name: 'Hose leak', freq: 0.1, unit: '/yr', ref: CCPS_IE + ', Data Table 4.15' },
    { id: 'hose_rupture', name: 'Hose rupture', freq: 0.01, unit: '/yr', ref: CCPS_IE + ', Data Table 4.15' },
    { id: 'psv_premature', name: 'Premature opening of spring-loaded relief valve', freq: 0.01, unit: '/yr', ref: CCPS_IE + ', Data Table 4.16' },
    { id: 'atm_tank_cat', name: 'Atmospheric tank catastrophic failure', freq: 1e-5, unit: '/yr', ref: CCPS_IE + ', Data Table 4.17' },
    { id: 'atm_tank_leak', name: 'Atmospheric tank continuous 10 mm leak', freq: 1e-4, unit: '/yr', ref: CCPS_IE + ', Data Table 4.18' },
    { id: 'pv_cat', name: 'Pressure vessel catastrophic failure', freq: 1e-5, unit: '/yr', ref: CCPS_IE + ', Data Table 4.19' },
    { id: 'pipe_breach_small', name: 'Aboveground piping full breach, <= 150 mm (per metre)', freq: 1e-6, unit: '/m.yr', ref: CCPS_IE + ', Data Table 4.20' },
    { id: 'pipe_breach_large', name: 'Aboveground piping full breach, > 150 mm (per metre)', freq: 1e-7, unit: '/m.yr', ref: CCPS_IE + ', Data Table 4.21' },
    { id: 'pipe_leak_small', name: 'Aboveground piping leak, <= 150 mm (per metre)', freq: 1e-5, unit: '/m.yr', ref: CCPS_IE + ', Data Table 4.22' },
    { id: 'pipe_leak_large', name: 'Aboveground piping leak, > 150 mm (per metre)', freq: 1e-6, unit: '/m.yr', ref: CCPS_IE + ', Data Table 4.23' },
    { id: 'custom', name: 'Other / site-specific (enter value and source)', freq: null, unit: '/yr', ref: '' }
  ];

  /* ── Generic IPL types (CCPS 2015, Chapter 5 Data Tables). ── */
  var IPL_LIBRARY = [
    { id: 'bpcs', name: 'BPCS control loop (independent of IE)', pfd: 0.1, ref: CCPS_IE + ', Data Table 5.12 (safety control loop)', bpcs: true },
    { id: 'interlock', name: 'Safety interlock (non-SIS)', pfd: 0.1, ref: CCPS_IE + ', Data Table 5.13', bpcs: true },
    { id: 'alarm_op', name: 'Alarm + operator response (abnormal condition)', pfd: 0.1, ref: CCPS_IE + ', Data Table 5.46', alarm: true },
    { id: 'alarm_op_24h', name: 'Operator response, multiple indicators, > 24 h available', pfd: 0.01, ref: CCPS_IE + ', Data Table 5.47', alarm: true },
    { id: 'sif_sil1', name: 'Existing SIF, SIL 1 (other than SIF under assessment)', pfd: 0.1, ref: CCPS_IE + ', Data Table 5.14', sif: true },
    { id: 'sif_sil2', name: 'Existing SIF, SIL 2 (other than SIF under assessment)', pfd: 0.01, ref: CCPS_IE + ', Data Table 5.14', sif: true },
    { id: 'sif_sil3', name: 'Existing SIF, SIL 3 (other than SIF under assessment)', pfd: 0.001, ref: CCPS_IE + ', Data Table 5.14', sif: true },
    { id: 'psv', name: 'Spring-operated pressure relief valve', pfd: 0.01, ref: CCPS_IE + ', Data Table 5.15 (0.1 if block valve without management system)', relief: true },
    { id: 'pilot_psv', name: 'Pilot-operated pressure relief valve', pfd: 0.01, ref: CCPS_IE + ', Data Table 5.17', relief: true },
    { id: 'rupture_disk', name: 'Rupture disk', pfd: 0.01, ref: CCPS_IE + ', Data Table 5.21', relief: true },
    { id: 'pvrv', name: 'Conservation vacuum / pressure relief vent', pfd: 0.01, ref: CCPS_IE + ', Data Table 5.23', relief: true },
    { id: 'vacuum_breaker', name: 'Vacuum breaker', pfd: 0.01, ref: CCPS_IE + ', Data Table 5.24', relief: true },
    { id: 'overflow', name: 'Overflow line with no impediment to flow', pfd: 0.001, ref: CCPS_IE + ', Data Table 5.5' },
    { id: 'dike', name: 'Dike, berm or bund', pfd: 0.01, ref: CCPS_IE + ', Data Table 5.8' },
    { id: 'mech_stop', name: 'Permanent mechanical stop limiting travel', pfd: 0.01, ref: CCPS_IE + ', Data Table 5.10' },
    { id: 'fire_insulation', name: 'Fire-resistant insulation / cladding on vessel', pfd: 0.01, ref: CCPS_IE + ', Data Table 5.11' },
    { id: 'excess_flow', name: 'Excess flow valve', pfd: 0.1, ref: CCPS_IE + ', Data Table 5.29' },
    { id: 'rfo', name: 'Restrictive flow orifice', pfd: 0.01, ref: CCPS_IE + ', Data Table 5.30' },
    { id: 'check_valve', name: 'Check valve', pfd: 0.1, ref: CCPS_IE + ', Data Table 5.32' },
    { id: 'regulator', name: 'Pressure reducing regulator', pfd: 0.1, ref: CCPS_IE + ', Data Table 5.33' },
    { id: 'mech_esd', name: 'Mechanically activated ESD / isolation device', pfd: 0.1, ref: CCPS_IE + ', Data Table 5.40' },
    { id: 'overspeed', name: 'Mechanical overspeed trip on turbine', pfd: null, ref: CCPS_IE + ', Data Table 5.41 (confirm value)' },
    { id: 'fg', name: 'Fire & gas detection / mitigation (scenario-specific)', pfd: null, ref: 'Requires scenario-specific coverage and effectiveness study' },
    { id: 'ppe', name: 'Personal protective equipment', pfd: 0.1, ref: CCPS_IE + ', Data Table 5.49 (rarely credited)' },
    { id: 'other', name: 'Other / not classified', pfd: null, ref: '' }
  ];

  var IPL_STATUSES = ['Not assessed', 'Accepted', 'Provisional', 'Rejected'];

  /* ── Small helpers ── */
  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = typeof v === 'number' ? v : parseFloat(String(v).replace(/\s/g, '').replace(/[x×]10\^?/i, 'e'));
    return isFinite(n) ? n : null;
  }
  /* Strip binary floating-point noise (e.g. 0.01 / 1e-5 = 999.9999999999999)
     so SIL band boundaries are applied to the intended decimal value. */
  function clean(x) { return x == null || !isFinite(x) ? x : +x.toPrecision(12); }
  function product(list) {
    var p = 1;
    for (var i = 0; i < list.length; i++) p *= list[i];
    return clean(p);
  }
  function fmtSci(v, digits) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    if (v === 0) return '0';
    var d = digits == null ? 2 : digits;
    var a = Math.abs(v);
    if (a >= 0.01 && a < 10000) return String(+v.toPrecision(d + 1));
    return v.toExponential(d).replace('e+', 'E+').replace('e-', 'E-');
  }
  function fmtRRF(v) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    if (v < 10) return String(+v.toPrecision(3));
    return String(Math.ceil(v * 10) / 10); /* never round required risk reduction down */
  }

  /* ── SIL band from required RRF (low demand, IEC 61511-1 Table 4 bands
        and the study decision rules). ── */
  function silBand(rrf) {
    if (rrf === null || rrf === undefined || !isFinite(rrf)) return { code: 'NA', label: 'Not calculated', sil: null };
    if (rrf <= 1) return { code: 'NONE', label: 'No additional risk reduction required', sil: 0 };
    if (rrf <= 10) return { code: 'LIF', label: 'RRF ≤ 10: evaluate additional protection / low-integrity function (ANSI/ISA-84.91.03)', sil: 0 };
    if (rrf <= 100) return { code: 'SIL1', label: 'SIL 1', sil: 1 };
    if (rrf <= 1000) return { code: 'SIL2', label: 'SIL 2', sil: 2 };
    if (rrf <= 10000) return { code: 'SIL3', label: 'SIL 3 — challenge design, frequencies, IPL credits and inherently safer options', sil: 3 };
    return { code: 'ESC', label: 'RRF > 10,000: escalate for specialist assessment, alternative protection or redesign', sil: 4 };
  }

  function newStudy() {
    return {
      app: 'Risk2Safe-LOPA',
      version: 1,
      source: null,
      basis: {
        approved: false,
        approvedBy: '',
        approvalRef: '',
        methodology: 'CCPS LOPA (single-scenario), low-demand SIF targets per IEC 61511',
        riskEndpoint: 'Safety: harm to people (consequence severity per HAZOP risk matrix)',
        tef: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null },
        tefSource: '',
        creditProvisional: false,
        lopaSeverityThreshold: 3,
        notes: ''
      },
      scenarios: [],
      sifs: [],
      actions: [],
      assumptions: [],
      queries: []
    };
  }

  /* ── Flatten a HAZOP Studio project into cause–consequence pairs.
        Accepts the .hazop.json export or the browser save object. ── */
  function textOf(x) { return typeof x === 'string' ? x : (x && x.text) || ''; }

  function flattenHazop(data) {
    if (!data || !Array.isArray(data.deviations)) throw new Error('Not a HAZOP Studio project: no deviations found.');
    var nodes = Array.isArray(data.nodes) ? data.nodes : [];
    var nodeIdx = {};
    nodes.forEach(function (n, i) { nodeIdx[n.id] = { node: n, i: i + 1 }; });
    var devCount = {};
    var out = [];
    data.deviations.forEach(function (dev) {
      var ni = nodeIdx[dev.nodeId] || { node: { id: dev.nodeId, name: '(unassigned node)' }, i: 0 };
      devCount[dev.nodeId] = (devCount[dev.nodeId] || 0) + 1;
      var di = devCount[dev.nodeId];
      var causes = Array.isArray(dev.causes) ? dev.causes : [];
      causes.forEach(function (c, ci) {
        var cons = Array.isArray(c.consequences) && c.consequences.length ? c.consequences : [{ id: 'nocon', text: '' }];
        cons.forEach(function (cn, qi) {
          var ir = c.initialRisk || {};
          var rr = c.residualRisk || {};
          var sgs = (Array.isArray(cn.safeguards) ? cn.safeguards : cn.safeguard ? [cn.safeguard] : []).map(textOf).filter(Boolean);
          var mit = (cn.mitigationBarriers || []).map(textOf).filter(Boolean);
          var recs = [].concat(c.recommendations || [], cn.recommendations || []).map(textOf).filter(Boolean);
          out.push({
            key: [dev.id, c.id, cn.id].join('|'),
            hazopRef: 'N' + ni.i + '-D' + di + '-C' + (ci + 1) + '-Q' + (qi + 1),
            nodeId: ni.node.id,
            nodeName: ni.node.name || '',
            nodeIntent: ni.node.designIntent || '',
            pid: ni.node.pid || ni.node.drawing || ni.node.drawings || '',
            fluid: ni.node.fluid || '',
            deviation: dev.deviation || ((dev.guideWord || '') + ' ' + (dev.parameter || '')).trim(),
            guideWord: dev.guideWord || '',
            parameter: dev.parameter || '',
            cause: c.text || '',
            consequence: cn.text || '',
            severity: ir.s ? +ir.s : null,
            likelihood: ir.l || '',
            initialCat: ir.cat || null,
            residualCat: rr.cat || null,
            safeguards: sgs,
            mitigation: mit,
            recommendations: recs
          });
        });
      });
    });
    return out;
  }

  var SIF_WORDS = /\b(SIS|SIF|ESD|PSD|trip|interlock|shut ?down|SIL|high-high|low-low|HH|LL)\b/i;

  function autoScreen(raw) {
    var reasons = [];
    var sev = raw.severity;
    if (sev >= 4) reasons.push('Severity ' + sev + ' (' + SEVERITY[sev].name + '): potential fatality');
    else if (sev === 3) reasons.push('Severity 3 (Serious): serious injury / LTI');
    if (raw.initialCat && raw.initialCat <= 2) reasons.push('HAZOP initial risk CAT ' + raw.initialCat);
    var allText = raw.safeguards.concat(raw.recommendations).join(' ; ');
    if (SIF_WORDS.test(allText)) reasons.push('Safeguards / recommendations rely on instrumented protection');
    if (/(rupture|loss of containment|release|leak|fire|explos|overpress|overfill|toxic|H2S|runaway)/i.test(raw.consequence)) reasons.push('Consequence involves LOC / fire / explosion / overpressure / toxic release');
    var suggest = (sev != null && sev >= 3) || (raw.initialCat && raw.initialCat <= 2) || SIF_WORDS.test(allText);
    if (sev == null) reasons.push('No severity recorded in HAZOP: team to assign');
    return { suggest: !!suggest || sev == null, reasons: reasons };
  }

  function guessIplType(text) {
    var t = (text || '').toLowerCase();
    if (/\b(psv|prv|relief valve|safety valve)\b/.test(t)) return 'psv';
    if (/rupture dis[ck]|bursting dis[ck]/.test(t)) return 'rupture_disk';
    if (/\b(pvrv|breather|vacuum relief)\b/.test(t)) return 'pvrv';
    if (/\b(sis|sif|esd|psd)\b|trip|interlock|shut ?down/.test(t)) return 'sif_sil1';
    if (/alarm/.test(t)) return 'alarm_op';
    if (/check valve|non[- ]return|nrv/.test(t)) return 'check_valve';
    if (/bund|dike|dyke|berm/.test(t)) return 'dike';
    if (/(control loop|controller|\b[a-z]{1,2}ic[- ]?\d)/.test(t)) return 'bpcs';
    if (/regulator/.test(t)) return 'regulator';
    if (/orifice/.test(t)) return 'rfo';
    if (/fire|gas detect|f&g/.test(t)) return 'fg';
    return 'other';
  }

  function iplType(id) {
    for (var i = 0; i < IPL_LIBRARY.length; i++) if (IPL_LIBRARY[i].id === id) return IPL_LIBRARY[i];
    return IPL_LIBRARY[IPL_LIBRARY.length - 1];
  }
  function ieType(id) {
    for (var i = 0; i < IE_LIBRARY.length; i++) if (IE_LIBRARY[i].id === id) return IE_LIBRARY[i];
    return null;
  }

  var _seq = 0;
  function uid(prefix) { _seq += 1; return (prefix || 'x') + Date.now().toString(36) + _seq.toString(36) + Math.random().toString(36).slice(2, 6); }

  function newIplFromSafeguard(text) {
    var t = guessIplType(text);
    var lib = iplType(t);
    return {
      id: uid('ipl'), text: text, type: t, pfd: lib.pfd, pfdRef: lib.ref,
      independent: false, specific: false, effective: false, auditable: false,
      status: 'Not assessed', justification: '', fromHazop: true
    };
  }

  function newScenarioFromRaw(raw, seq) {
    return Object.assign({}, raw, {
      id: 'S-' + String(seq).padStart(3, '0'),
      sevOverride: null,
      sevJustification: '',
      screen: { decision: '', justification: '' },
      ie: { type: '', desc: raw.cause, freq: null, freqUnitMultiplier: 1, source: '', quality: '' },
      ecs: [],
      cms: [],
      ipls: raw.safeguards.map(newIplFromSafeguard),
      sifId: '',
      decision: '',
      notes: '',
      hazopChanged: false,
      orphaned: false
    });
  }

  /* ── Merge a fresh HAZOP import into an existing study. LOPA inputs are
        kept; HAZOP text is refreshed; changes are flagged for review. ── */
  function mergeScenarios(existing, raws) {
    var byKey = {};
    existing.forEach(function (s) { byKey[s.key] = s; });
    var maxSeq = existing.reduce(function (m, s) {
      var n = parseInt(String(s.id).replace(/\D/g, ''), 10);
      return isFinite(n) && n > m ? n : m;
    }, 0);
    var stats = { added: 0, updated: 0, changed: 0, orphaned: 0, unchanged: 0 };
    var seen = {};
    var result = [];
    raws.forEach(function (raw) {
      seen[raw.key] = true;
      var old = byKey[raw.key];
      if (!old) {
        maxSeq += 1;
        result.push(newScenarioFromRaw(raw, maxSeq));
        stats.added += 1;
        return;
      }
      var material = old.severity !== raw.severity || old.cause !== raw.cause || old.consequence !== raw.consequence ||
        JSON.stringify(old.safeguards) !== JSON.stringify(raw.safeguards);
      var merged = Object.assign({}, old, raw, {
        id: old.id, sevOverride: old.sevOverride, sevJustification: old.sevJustification, screen: old.screen, ie: old.ie,
        ecs: old.ecs, cms: old.cms, ipls: old.ipls, sifId: old.sifId, decision: old.decision, notes: old.notes,
        hazopChanged: old.hazopChanged || material, orphaned: false
      });
      /* add IPL candidates for safeguards newly added in HAZOP */
      var known = {};
      merged.ipls.forEach(function (p) { known[p.text] = true; });
      raw.safeguards.forEach(function (sg) { if (!known[sg]) merged.ipls = merged.ipls.concat([newIplFromSafeguard(sg)]); });
      if (material) stats.changed += 1; else stats.unchanged += 1;
      stats.updated += 1;
      result.push(merged);
    });
    existing.forEach(function (s) {
      if (!seen[s.key]) {
        result.push(Object.assign({}, s, { orphaned: true }));
        stats.orphaned += 1;
      }
    });
    return { scenarios: result, stats: stats };
  }

  function effSeverity(sc) { return sc.sevOverride != null && sc.sevOverride !== '' ? +sc.sevOverride : sc.severity; }

  function isCredited(ipl, basis) {
    return ipl.status === 'Accepted' || (basis && basis.creditProvisional && ipl.status === 'Provisional');
  }

  /* ── Single-scenario LOPA calculation ── */
  function calcScenario(sc, basis) {
    var r = { ok: false, missing: [], warnings: [] };
    var sev = effSeverity(sc);
    r.severity = sev;
    r.tef = sev != null && basis && basis.tef ? num(basis.tef[sev]) : null;
    var ief = num(sc.ie && sc.ie.freq);
    var mult = num(sc.ie && sc.ie.freqUnitMultiplier);
    if (ief != null && mult != null && mult > 0) ief = clean(ief * mult);
    r.ief = ief;

    var ecVals = (sc.ecs || []).map(function (e) { return num(e.p); });
    var cmVals = (sc.cms || []).map(function (e) { return num(e.p); });
    if (ecVals.some(function (v) { return v == null || v <= 0 || v > 1; })) r.missing.push('Enabling condition probability must be > 0 and ≤ 1');
    if (cmVals.some(function (v) { return v == null || v <= 0 || v > 1; })) r.missing.push('Conditional modifier probability must be > 0 and ≤ 1');
    r.ecProduct = product(ecVals.filter(function (v) { return v != null; }));
    r.cmProduct = product(cmVals.filter(function (v) { return v != null; }));

    var credited = (sc.ipls || []).filter(function (p) { return isCredited(p, basis); });
    var pfds = credited.map(function (p) { return num(p.pfd); });
    if (pfds.some(function (v) { return v == null || v <= 0 || v >= 1; })) r.missing.push('Every credited IPL needs a PFD between 0 and 1');
    r.creditedCount = credited.length;
    r.iplProduct = product(pfds.filter(function (v) { return v != null; }));

    var conservative = (sc.ipls || []).filter(function (p) { return p.status === 'Accepted'; }).map(function (p) { return num(p.pfd); }).filter(function (v) { return v != null && v > 0 && v < 1; });
    r.iplProductAcceptedOnly = product(conservative);

    if (sev == null) r.missing.push('Consequence severity not set');
    if (r.tef == null) r.missing.push('Tolerable event frequency (TEF) for severity ' + (sev == null ? '?' : sev) + ' not set in Study Basis');
    if (ief == null || ief <= 0) r.missing.push('Initiating event frequency not set');

    if (ief != null) {
      r.adjIef = clean(ief * r.ecProduct);
      r.ucf = clean(r.adjIef * r.cmProduct);
      r.mef = clean(r.ucf * r.iplProduct);
      r.mefAcceptedOnly = clean(r.ucf * r.iplProductAcceptedOnly);
    }
    if (r.mef != null && r.tef != null && r.tef > 0) {
      r.rrf = clean(r.mef / r.tef);
      r.rrfAcceptedOnly = clean(r.mefAcceptedOnly / r.tef);
      r.band = silBand(r.rrf);
      r.bandAcceptedOnly = silBand(r.rrfAcceptedOnly);
      r.targetPfd = r.rrf > 1 ? clean(1 / r.rrf) : null;
      r.ok = r.missing.length === 0;
    } else {
      r.band = silBand(null);
    }

    /* Methodology checks (warnings, not blockers) */
    var ieLib = ieType(sc.ie && sc.ie.type);
    var bpcsCredits = credited.filter(function (p) { return iplType(p.type).bpcs; });
    if (ieLib && ieLib.bpcs && bpcsCredits.length) r.warnings.push('Initiating event is a BPCS loop failure and a BPCS function is credited as an IPL: confirm it is fully independent of the failed loop (sensor, controller, final element, I/O) per IEC 61511-1 limits on BPCS credit.');
    if (bpcsCredits.length > 1) r.warnings.push('More than one BPCS-based IPL credited: CCPS limits credit for BPCS layers unless independence is demonstrated.');
    var alarm = credited.filter(function (p) { return iplType(p.type).alarm; });
    if (alarm.length && bpcsCredits.length) r.warnings.push('Alarm + operator response and a BPCS function are both credited: confirm they do not share sensor, I/O or logic.');
    if (alarm.length > 1) r.warnings.push('More than one operator-response IPL credited for the same scenario: usually not independent (same operator, same time window).');
    credited.forEach(function (p) {
      if (p.status === 'Accepted' && !(p.independent && p.specific && p.effective && p.auditable)) r.warnings.push('IPL "' + (p.text || iplType(p.type).name) + '" is Accepted but not all qualification criteria (independent, specific, effective, auditable) are ticked.');
    });
    var sif = sc.sifId;
    credited.forEach(function (p) { if (p.linkedSifId && sif && p.linkedSifId === sif) r.warnings.push('An IPL refers to the SIF under assessment: the assessed SIF must not be credited in its own determination.'); });
    if (r.cmProduct < 1 && (sc.cms || []).length > 2) r.warnings.push('Several conditional modifiers applied: check for double counting (occupancy, ignition, exposure) and that the TEF endpoint matches.');
    if (r.rrf != null && r.rrf > 1000) r.warnings.push('Required RRF > 1,000: challenge IEF, IPL credits, dependencies and inherently safer alternatives before accepting SIL 3 or higher.');
    if ((sc.ipls || []).some(function (p) { return p.status === 'Provisional'; })) r.warnings.push(basis && basis.creditProvisional ? 'Provisional IPLs are credited (basis setting). Result changes if they are rejected — see sensitivity.' : 'Provisional IPLs are not credited (basis setting).');
    return r;
  }

  /* ── SIF requirement across all scenarios it protects ── */
  function calcSif(sif, scenarios, basis) {
    var linked = scenarios.filter(function (s) { return s.sifId === sif.id && !s.orphaned && s.screen && s.screen.decision !== 'Exclude'; });
    var per = linked.map(function (s) { return { sc: s, r: calcScenario(s, basis) }; });
    var maxRrf = null;
    per.forEach(function (x) { if (x.r.rrf != null && (maxRrf == null || x.r.rrf > maxRrf)) maxRrf = x.r.rrf; });
    /* Aggregate scenarios sharing the same severity (same TEF endpoint): sum MEF */
    var bySev = {};
    per.forEach(function (x) {
      if (x.r.mef == null || x.r.tef == null) return;
      var k = x.r.severity;
      bySev[k] = bySev[k] || { mef: 0, tef: x.r.tef, n: 0 };
      bySev[k].mef = clean(bySev[k].mef + x.r.mef);
      bySev[k].n += 1;
    });
    var aggRrf = null, aggNote = '';
    Object.keys(bySev).forEach(function (k) {
      var g = bySev[k];
      var v = clean(g.mef / g.tef);
      if (g.n > 1 && (aggRrf == null || v > aggRrf)) { aggRrf = v; aggNote = g.n + ' scenarios at severity ' + k + ' (summed MEF)'; }
    });
    var governing = maxRrf;
    var basisNote = 'Highest single-scenario RRF';
    if (aggRrf != null && (governing == null || aggRrf > governing)) { governing = aggRrf; basisNote = 'Cumulative: ' + aggNote; }
    var band = silBand(governing);
    var targetPfd = governing != null && governing > 1 ? clean(1 / governing) : null;
    var designPfd = num(sif.designPfd);
    var usePfd = designPfd != null ? designPfd : targetPfd;
    var finals = per.map(function (x) {
      var fm = x.r.mef != null && usePfd != null ? clean(x.r.mef * usePfd) : x.r.mef;
      return { id: x.sc.id, finalMef: fm, tef: x.r.tef, meets: fm != null && x.r.tef != null ? fm <= x.r.tef * (1 + 1e-9) : null };
    });
    var minSil = num(sif.minSil);
    var reqSil = band.sil;
    if (minSil != null && (reqSil == null || minSil > reqSil)) reqSil = minSil;
    var designMeets = designPfd != null && targetPfd != null ? designPfd <= targetPfd * (1 + 1e-9) : null;
    return {
      linked: per, maxRrf: maxRrf, aggRrf: aggRrf, governingRrf: governing, basisNote: basisNote,
      band: band, requiredSil: reqSil, targetPfd: targetPfd, designPfd: designPfd, designMeets: designMeets, finals: finals,
      allMeet: finals.length > 0 && finals.every(function (f) { return f.meets === true; })
    };
  }

  /* ── Dashboard roll-up ── */
  function summarize(study) {
    var sc = study.scenarios.filter(function (s) { return !s.orphaned; });
    var res = sc.map(function (s) { return { s: s, r: calcScenario(s, study.basis) }; });
    var included = res.filter(function (x) { return x.s.screen.decision === 'Include'; });
    var counts = { NONE: 0, LIF: 0, SIL1: 0, SIL2: 0, SIL3: 0, ESC: 0, NA: 0 };
    included.forEach(function (x) { counts[x.r.band.code] = (counts[x.r.band.code] || 0) + 1; });
    var ipls = [];
    sc.forEach(function (s) { (s.ipls || []).forEach(function (p) { ipls.push(p); }); });
    var sifRes = study.sifs.map(function (f) { return { f: f, r: calcSif(f, study.scenarios, study.basis) }; });
    var silCount = { 1: 0, 2: 0, 3: 0, lif: 0, esc: 0 };
    sifRes.forEach(function (x) {
      var c = x.r.band.code;
      if (c === 'SIL1') silCount[1]++; else if (c === 'SIL2') silCount[2]++; else if (c === 'SIL3') silCount[3]++; else if (c === 'LIF') silCount.lif++; else if (c === 'ESC') silCount.esc++;
    });
    return {
      total: sc.length,
      orphaned: study.scenarios.length - sc.length,
      included: included.length,
      excluded: sc.filter(function (s) { return s.screen.decision === 'Exclude'; }).length,
      unscreened: sc.filter(function (s) { return !s.screen.decision; }).length,
      calculated: included.filter(function (x) { return x.r.ok; }).length,
      incomplete: included.filter(function (x) { return !x.r.ok; }).length,
      needSif: included.filter(function (x) { return x.r.rrf != null && x.r.rrf > 10 && !x.s.sifId; }).length,
      changed: sc.filter(function (s) { return s.hazopChanged; }).length,
      bands: counts,
      ipl: {
        total: ipls.length,
        accepted: ipls.filter(function (p) { return p.status === 'Accepted'; }).length,
        provisional: ipls.filter(function (p) { return p.status === 'Provisional'; }).length,
        rejected: ipls.filter(function (p) { return p.status === 'Rejected'; }).length,
        notAssessed: ipls.filter(function (p) { return p.status === 'Not assessed'; }).length
      },
      sifs: {
        total: study.sifs.length,
        existing: study.sifs.filter(function (f) { return f.status === 'Existing'; }).length,
        modified: study.sifs.filter(function (f) { return f.status === 'Modified'; }).length,
        newly: study.sifs.filter(function (f) { return f.status === 'New'; }).length,
        sil: silCount
      },
      actions: {
        total: study.actions.length,
        open: study.actions.filter(function (a) { return a.status !== 'Closed'; }).length,
        critical: study.actions.filter(function (a) { return a.priority === 'Critical' && a.status !== 'Closed'; }).length
      },
      basisApproved: !!(study.basis && study.basis.approved)
    };
  }

  return {
    SEVERITY: SEVERITY, IE_LIBRARY: IE_LIBRARY, IPL_LIBRARY: IPL_LIBRARY, IPL_STATUSES: IPL_STATUSES,
    num: num, fmtSci: fmtSci, fmtRRF: fmtRRF, silBand: silBand, newStudy: newStudy,
    flattenHazop: flattenHazop, autoScreen: autoScreen, guessIplType: guessIplType, iplType: iplType, ieType: ieType,
    newScenarioFromRaw: newScenarioFromRaw, newIplFromSafeguard: newIplFromSafeguard, mergeScenarios: mergeScenarios,
    effSeverity: effSeverity, isCredited: isCredited, calcScenario: calcScenario, calcSif: calcSif, summarize: summarize, uid: uid
  };
});
