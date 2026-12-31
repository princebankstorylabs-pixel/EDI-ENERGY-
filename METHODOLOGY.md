# Methodology (EXPERIMENTAL – not validated)
Dimensions (0-100): A=access_pct, R=supply_hours/24*100, F=100-(cost_pct_income-2)/13*100 (clipped),
H=clean_cooking_pct, E=equity_pct. A missing value is NOT zero (see v4).
EDI = 0.20A + 0.25R + 0.20F + 0.25H + 0.10E
Priority = (100 - EDI) * log10(population + 10)
Confidence label: "high" only if verified + source + date and score >= 70; "medium" if score >= 40; else "low" (see v4 score).
Policy: AI answers only from database records; every answer shows source, date, confidence, limitations.
Estimates and assumptions are labelled. Demo data is never shown as verified.
Weights and the F/R mappings need expert review before real use.

## v2 additions
Map level: critical EDI < 50, moderate 50-70, strong > 70.
Investment score = ((100 - EDI) x (population / 1000) x expected_impact) / project_cost_lakh (only when cost is recorded).
Budget allocator: greedy - highest score per lakh first until the budget is used (a planning aid, not an optimiser).
AI brief: finds the weakest of the 5 dimensions and shows a what-if EDI if that dimension reached 80. Rule-based, not a forecast.

## Business module
Money is stored as integer paise. Double-entry ledger; every invoice, payment, return and voucher posts balanced entries.
Stock is valued FIFO. GST: same state = CGST+SGST, different state = IGST. Composition / Unregistered companies charge no GST on sales and
add purchase GST to cost. GST report is a summary for checking - file returns from the GST portal / with your CA.
AI assistant never posts by itself: it makes a draft that a person must Confirm.

## v4 additions (from the EDI blueprint)
* Missing-data handling: an indicator left blank is stored as NULL = "not available". Its dimension is skipped and the remaining weights are
  re-normalised; with fewer than 3 of 5 dimensions there is NO EDI (status "insufficient", level "unrated"). 3-4 dimensions = "partial" (estimate).
* Record status: insufficient | partial | unverified | verified.
* Confidence score 0-100 = verified 35 + real (non-demo, non-unknown) source 20 + freshness 25 (<=1y; 12 for <=2y; 4 older; 0 unknown date) + completeness 20 x (dimensions present / 5).
* Problem detection (alerts): thresholds access <70 (critical <50), supply <8h (critical <5), cost >10% (critical >15), clean cooking <30, equity <40;
  plus data-quality alerts (insufficient, partial, stale, no date, no source, unverified). Every alert shows severity, evidence, action, confidence.
* Recommendations: for each rated village, every dimension below 70 gets a what-if (dimension lifted to 80). Ranked by EDI gain x log10(population + 10).
  Cost is shown only if recorded. Not a forecast, not engineering advice.
* Score history: one snapshot per village per day when a record is added/edited, plus "Save score snapshots" (admin / data manager).
* Roles: admin, data_manager, analyst, researcher, viewer. The role is read from the database on every request.
* Reports: Excel (Villages, States, Districts, Alerts, Sources, Methodology) and browser print/PDF.
Still unvalidated: weights, the F and R mappings, alert thresholds, the confidence weights. They need expert review before any official use.
