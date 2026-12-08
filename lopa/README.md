# Risk2Safe LOPA / SIL Determination

A companion module to HAZOP Studio. It takes the cause–consequence pairs recorded
in HAZOP Studio and carries them through Layer of Protection Analysis (LOPA) and
Safety Integrity Level (SIL) determination, keeping HAZOP → LOPA → SIF traceability.

Open it from the **🛡 LOPA / SIL ↗** tab in HAZOP Studio, or go to `lopa/` on the same site.

## How HAZOP data gets in

| Route | How |
|---|---|
| Live link (same site) | HAZOP Studio saves the open study in the browser. In LOPA / SIL press **⟳ Sync from HAZOP Studio**. |
| File | In HAZOP Studio press **💾 Save** to get a `.hazop.json`, then **Import .hazop.json** here. |

Each HAZOP cause × consequence becomes one scenario with a stable ID (`S-001`…) and a
HAZOP reference (`N1-D2-C1-Q1` = node 1, deviation 2, cause 1, consequence 1).
Re-syncing keeps every LOPA input, refreshes the HAZOP text, flags rows whose cause,
consequence, severity or safeguards changed (⚑), adds new safeguards as IPL candidates,
and keeps rows that were deleted from the HAZOP, marked "not in HAZOP".

## Workflow

1. **Import & Screening** – screening register with auto-suggestions (severity ≥ 3, HAZOP CAT 1–2,
   reliance on instrumented safeguards, LOC/fire/explosion consequences). The team confirms each decision.
2. **Study Basis** – tolerable event frequency (TEF) per severity from the client risk matrix, approval
   status, risk endpoint and credit rules. No TEF is assumed: a scenario without one is not calculated.
3. **LOPA Worksheet** – initiating event (library or site-specific), enabling conditions, conditional
   modifiers, IPL qualification (independent / specific / effective / auditable; Accepted, Provisional,
   Rejected) and the step-by-step calculation:
   adjusted IEF → UCF → combined IPL PFD → MEF → required RRF → maximum SIF PFDavg → SIL band.
4. **SIF Register** – assign scenarios to SIFs. Scenarios with the same severity are summed against the TEF;
   the higher of cumulative and single-scenario RRF governs. Minimum-SIL rules and a design PFDavg from
   later verification can be entered to check the predicted final MEF.
5. **Registers** – IPL register, action register, assumptions and technical queries.
6. **Export** – Excel workbook (cover & basis, dashboard, screening, LOPA worksheets, IPL, SIF, actions,
   assumptions, queries) and `.lopa.json` save files.

## Built-in checks

- The assessed SIF is never credited; safeguards are not credited until assessed.
- Warnings for BPCS initiating event + BPCS IPL, more than one BPCS or operator-response credit,
  accepted IPLs missing qualification criteria, stacked conditional modifiers, and RRF > 1,000.
- Sensitivity: the result with Accepted IPLs only is shown whenever Provisional IPLs are credited.
- Required RRF is never rounded down; binary floating-point noise is removed before banding.
- SIL bands (low demand): RRF ≤ 1 none; > 1–10 evaluate additional protection / LIF (ANSI/ISA-84.91.03);
  > 10–100 SIL 1; > 100–1,000 SIL 2; > 1,000–10,000 SIL 3; > 10,000 escalate.

## Reference data

Generic initiating event frequencies and IPL PFDs are transcribed from CCPS (2015),
*Guidelines for Initiating Events and Independent Protection Layers in Layer of Protection Analysis*,
Data Tables 4.1–4.23 and 5.1–5.49. Each value is valid only when that table's special considerations
are met; site-specific or client-approved values take precedence.

All results are preliminary until reviewed and approved by competent personnel. This module performs
SIL **determination** only. It does not verify achieved SIL (IEC 61511-1, ISA-TR84.00.02).

## Files

- `index.html` – page
- `lopa-app.js` – user interface
- `lopa-engine.js` – calculation engine (no DOM; unit tested)
- `xlsx.full.min.js` – SheetJS 0.18.5, the same build HAZOP Studio embeds, for Excel export

## Tests

```
node --test tests/*.test.js
```
