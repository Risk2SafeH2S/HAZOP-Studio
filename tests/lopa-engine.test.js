// Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('../lopa/lopa-engine.js');

const hazop = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sample.hazop.json'), 'utf8'));
const close = (a, b, msg) => assert.ok(Math.abs(a - b) <= Math.abs(b) * 1e-9, `${msg}: ${a} != ${b}`);

function basis() {
  const b = E.newStudy().basis;
  b.tef = { 1: 1e-2, 2: 1e-3, 3: 1e-4, 4: 1e-5, 5: 1e-6, 6: 1e-7 };
  return b;
}

test('flattens HAZOP Studio project into cause-consequence scenarios', () => {
  const raws = E.flattenHazop(hazop);
  assert.strictEqual(raws.length, 3);
  assert.strictEqual(raws[0].key, 'd1|c1|q1');
  assert.strictEqual(raws[0].hazopRef, 'N1-D1-C1-Q1');
  assert.strictEqual(raws[2].hazopRef, 'N1-D2-C1-Q1');
  assert.strictEqual(raws[2].deviation, 'LESS LEVEL');
  assert.deepStrictEqual(raws[0].safeguards, ['PSV-100 set at design pressure', 'PAH-102 high pressure alarm']);
  assert.deepStrictEqual(raws[2].safeguards, ['LAL-105 low level alarm']);
  assert.strictEqual(raws[0].severity, 4);
});

test('rejects files that are not HAZOP Studio projects', () => {
  assert.throws(() => E.flattenHazop({ foo: 1 }), /Not a HAZOP Studio project/);
});

test('screening suggests LOPA for fatal / CAT 1-2 scenarios, not for minor ones', () => {
  const raws = E.flattenHazop(hazop);
  assert.strictEqual(E.autoScreen(raws[0]).suggest, true);
  assert.strictEqual(E.autoScreen(raws[2]).suggest, false);
});

test('safeguards become IPL candidates that are NOT credited until assessed', () => {
  const sc = E.newScenarioFromRaw(E.flattenHazop(hazop)[0], 1);
  assert.strictEqual(sc.id, 'S-001');
  assert.strictEqual(sc.ipls[0].type, 'psv');
  assert.strictEqual(sc.ipls[1].type, 'alarm_op');
  assert.ok(sc.ipls.every(p => p.status === 'Not assessed'));
  sc.ie = { type: 'bpcs', freq: 0.1, freqUnitMultiplier: 1 };
  const r = E.calcScenario(sc, basis());
  assert.strictEqual(r.creditedCount, 0);
  close(r.mef, 0.1, 'MEF with no credited IPL');
  close(r.rrf, 1e4, 'RRF');
  assert.strictEqual(r.band.code, 'SIL3');
});

test('LOPA steps 1-6 calculated exactly; provisional IPL credit follows basis setting', () => {
  const sc = E.newScenarioFromRaw(E.flattenHazop(hazop)[0], 1);
  sc.ie = { type: 'bpcs', freq: 0.1, freqUnitMultiplier: 1 };
  sc.ecs = [{ name: 'Operating time', p: 0.5 }];
  sc.cms = [{ name: 'Probability of ignition', p: 0.3 }];
  sc.ipls[0].status = 'Accepted';
  Object.assign(sc.ipls[0], { independent: true, specific: true, effective: true, auditable: true });
  sc.ipls[1].status = 'Provisional';
  const b = basis();
  let r = E.calcScenario(sc, b);
  close(r.adjIef, 0.05, 'adjusted IEF');
  close(r.ucf, 0.015, 'UCF');
  close(r.iplProduct, 0.01, 'combined PFD');
  close(r.mef, 1.5e-4, 'MEF');
  close(r.rrf, 15, 'RRF');
  close(r.targetPfd, 1 / 15, 'target PFD');
  assert.strictEqual(r.band.code, 'SIL1');
  assert.ok(r.ok);
  b.creditProvisional = true;
  r = E.calcScenario(sc, b);
  close(r.rrf, 1.5, 'RRF with provisional credit');
  assert.strictEqual(r.band.code, 'LIF');
  close(r.rrfAcceptedOnly, 15, 'sensitivity: accepted only');
});

test('missing TEF or IEF blocks the result instead of guessing', () => {
  const sc = E.newScenarioFromRaw(E.flattenHazop(hazop)[0], 1);
  const r = E.calcScenario(sc, E.newStudy().basis);
  assert.strictEqual(r.ok, false);
  assert.ok(r.missing.some(m => /TEF/.test(m)));
  assert.ok(r.missing.some(m => /Initiating event frequency/.test(m)));
  assert.strictEqual(r.band.code, 'NA');
});

test('rejects invalid modifier probabilities', () => {
  const sc = E.newScenarioFromRaw(E.flattenHazop(hazop)[0], 1);
  sc.ie = { type: 'custom', freq: 0.1 };
  sc.cms = [{ name: 'bad', p: 1.5 }];
  const r = E.calcScenario(sc, basis());
  assert.strictEqual(r.ok, false);
});

test('SIL band boundaries follow the study decision rules', () => {
  assert.strictEqual(E.silBand(1).code, 'NONE');
  assert.strictEqual(E.silBand(10).code, 'LIF');
  assert.strictEqual(E.silBand(10.0001).code, 'SIL1');
  assert.strictEqual(E.silBand(100).code, 'SIL1');
  assert.strictEqual(E.silBand(1000).code, 'SIL2');
  assert.strictEqual(E.silBand(10000).code, 'SIL3');
  assert.strictEqual(E.silBand(10001).code, 'ESC');
});

test('BPCS initiating event with BPCS IPL credit raises an independence warning', () => {
  const sc = E.newScenarioFromRaw(E.flattenHazop(hazop)[0], 1);
  sc.ie = { type: 'bpcs', freq: 0.1 };
  sc.ipls.push({ id: 'x', text: 'PIC-101 high pressure override', type: 'bpcs', pfd: 0.1, status: 'Accepted' });
  const r = E.calcScenario(sc, basis());
  assert.ok(r.warnings.some(w => /BPCS loop failure/.test(w)));
});

test('SIF aggregates scenarios with the same consequence endpoint', () => {
  const raws = E.flattenHazop(hazop);
  const s1 = E.newScenarioFromRaw(raws[0], 1);
  const s2 = E.newScenarioFromRaw(raws[1], 2);
  [s1, s2].forEach(s => { s.screen.decision = 'Include'; s.sifId = 'SIF-001'; });
  s1.ie = { type: 'bpcs', freq: 0.1 };
  s1.cms = [{ name: 'presence', p: 0.5 }];
  s1.ipls[0].status = 'Accepted';
  s2.ie = { type: 'he_nonroutine', freq: 0.01 };
  const sif = { id: 'SIF-001', name: 'PZAHH-103' };
  const r = E.calcSif(sif, [s1, s2], basis());
  // s1: 0.1*0.5*0.01 = 5e-4 -> RRF 50 ; s2: 0.01 -> RRF 1000 ; sum = 0.0105/1e-5 = 1050
  close(r.maxRrf, 1000, 'max single RRF');
  close(r.aggRrf, 1050, 'aggregated RRF');
  close(r.governingRrf, 1050, 'governing RRF');
  assert.strictEqual(r.band.code, 'SIL3');
  close(r.targetPfd, 1 / 1050, 'target PFD');
  assert.ok(r.allMeet, 'with target PFD every scenario meets TEF');
  sif.designPfd = 0.002; // weaker than needed
  const r2 = E.calcSif(sif, [s1, s2], basis());
  assert.strictEqual(r2.designMeets, false);
  assert.strictEqual(r2.allMeet, false);
});

test('re-import keeps LOPA inputs, flags HAZOP changes and orphans removed rows', () => {
  const raws = E.flattenHazop(hazop);
  const first = E.mergeScenarios([], raws);
  assert.strictEqual(first.stats.added, 3);
  const study = first.scenarios;
  study[0].ie = { type: 'bpcs', freq: 0.1 };
  study[0].ipls[0].status = 'Accepted';
  const h2 = JSON.parse(JSON.stringify(hazop));
  h2.deviations[0].causes[0].initialRisk.s = 5;                      // severity change
  h2.deviations[0].causes[0].consequences[0].safeguards.push({ id: 'sg3', text: 'ESD-1 shutdown on PAHH' });
  h2.deviations.pop();                                               // remove LESS LEVEL
  const second = E.mergeScenarios(study, E.flattenHazop(h2));
  const s = second.scenarios.find(x => x.key === 'd1|c1|q1');
  assert.strictEqual(s.id, 'S-001');
  assert.strictEqual(s.ie.freq, 0.1);
  assert.strictEqual(s.ipls[0].status, 'Accepted');
  assert.strictEqual(s.severity, 5);
  assert.strictEqual(s.hazopChanged, true);
  assert.strictEqual(s.ipls.length, 3);
  assert.strictEqual(second.stats.orphaned, 1);
  assert.ok(second.scenarios.find(x => x.key === 'd2|c3|q3').orphaned);
});

test('dashboard summary counts', () => {
  const st = E.newStudy();
  st.basis = basis();
  st.scenarios = E.mergeScenarios([], E.flattenHazop(hazop)).scenarios;
  st.scenarios[0].screen.decision = 'Include';
  st.scenarios[0].ie = { type: 'bpcs', freq: 0.1 };
  st.scenarios[2].screen.decision = 'Exclude';
  const s = E.summarize(st);
  assert.strictEqual(s.total, 3);
  assert.strictEqual(s.included, 1);
  assert.strictEqual(s.excluded, 1);
  assert.strictEqual(s.unscreened, 1);
  assert.strictEqual(s.bands.SIL3, 1);
  assert.strictEqual(s.needSif, 1);
});

test('floating-point noise does not push a result across a SIL boundary', () => {
  const sc = E.newScenarioFromRaw(E.flattenHazop(hazop)[1], 1);
  sc.ie = { type: 'he_nonroutine', freq: 0.01 };
  const r = E.calcScenario(sc, basis());
  assert.strictEqual(r.rrf, 1000);            // 0.01 / 1e-5 is 999.9999999999999 in raw floats
  assert.strictEqual(r.band.code, 'SIL2');
  const sc2 = E.newScenarioFromRaw(E.flattenHazop(hazop)[0], 2);
  sc2.sevOverride = 3;                         // TEF 1e-4
  sc2.ie = { type: 'custom', freq: 0.3 };
  sc2.ipls = [{ type: 'other', pfd: 0.1, status: 'Accepted' }, { type: 'other', pfd: 0.1, status: 'Accepted' }];
  sc2.cms = [{ name: 'presence', p: 0.1 }];   // 0.3 * 0.1 * 0.01 / 1e-4 = 3; raw floats give 3.0000000000000004
  const r2 = E.calcScenario(sc2, basis());
  assert.strictEqual(r2.rrf, 3);
  sc2.ie.freq = 1; sc2.cms = [];               // 1 * 0.01 / 1e-4 = 100 -> SIL 1, not SIL 2
  const r3 = E.calcScenario(sc2, basis());
  assert.strictEqual(r3.rrf, 100);
  assert.strictEqual(r3.band.code, 'SIL1');
});
