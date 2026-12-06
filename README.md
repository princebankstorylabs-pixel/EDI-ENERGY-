# EDI ENERGY (v4) - Energy Dignity Intelligence

Energy-only app with the APNA BUSINESS look: black and white theme, orange accent, sidebar, slide-out **AI Accountant** panel
(Chat + Work tabs, chat history), big Settings window, English by default (Hindi selectable in Settings).

* **Energy (EDI):** 5-pillar Energy Dignity score, India map, solar/grid planning with budget allocator, What-If simulator,
  state reports, village CSV import/export, AI brief per village, backup/restore. (Score is experimental / not validated.)
* **New in v4:** missing data is never treated as zero; confidence score (0-100) and data freshness per record; problem detection with evidence;
  ranked recommendations; compare locations; district + state reports; Excel report; score history; data-quality dashboard and source registry;
  roles (admin, data_manager, analyst, researcher, viewer) with user management and an audit-log viewer; map layers per dimension.
* All APNA BUSINESS accounting features (GST, invoices, stock, ledger, companies) are removed.

## Deploy on Render (Docker)
Environment variables: `ADMIN_USER`, `ADMIN_PASSWORD` (10+ chars), `SECRET_KEY`, optional `SEED_DEMO=1`.
Health check path: `/api/health`. Leave Docker Command empty.

## Local
`pip install -r requirements.txt && cd frontend && npm install && npm run build && cd .. && uvicorn backend.app.main:app --port 8000`
Tests: `python -m pytest backend/tests`

Add a language: add a block in `frontend/src/i18n.js` and one entry in `LANGS`.
Note: SQLite file and backups live on the server disk; on Render free plan they reset on redeploy.


## v5 additions
* **Formula Lab** (Energy Analysis > Formula Lab): 55 formulas in 11 option groups (EDI, access, reliability SAIFI/SAIDI/CAIDI/ASAI, affordability, electrical basics, load & demand, solar & storage, wind, finance LCOE/NPV/IRR, grid losses, human & climate impact). Pure JS in `frontend/src/formulas.js`; test with `node frontend/src/formulas.test.mjs`.
* **AI attachments**: the `+` button in the AI panel uploads CSV / XLSX / PDF / TXT / MD / JSON (max 5 MB, up to 3 files) or attaches a village. Reading is rule-based and happens on your server (`POST /api/ai/attach`); nothing is sent elsewhere and nothing is saved unless an editor presses "Import these villages". PDF needs `pypdf` (in requirements).
* **Theme**: Dark / Light / Same as device. Changes apply immediately (Settings > General or the sun/moon button in the top bar and on the login page).
