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
Environment variables: `ADMIN_USER`, `ADMIN_PASSWORD` (10+ chars), `SECRET_KEY`, optional `SEED_DEMO=1` (demo data, off by default), `ALLOW_SIGNUP=1` (public sign-up, off by default),
`VITE_MAPTILER_KEY` (map tiles; no key is stored in the code).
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

## AI key (Gemini or Claude)
Set ONE of these as an **environment variable on the server (Render > Environment)**. Never put a key in the code, GitHub or a chat.
* `GEMINI_API_KEY` (default model `gemini-2.5-flash`, auto-replaced when Google reports it as not found; change with `EDI_LLM_MODEL`) or `ANTHROPIC_API_KEY`
* Optional: `EDI_LLM_PROVIDER=gemini|anthropic` if both are set.
Without a key the AI stays rule-based. With a key: questions about your records get a cited answer, other questions get a labelled general answer. Only village records (no usernames) are sent to the provider.

## v6: India Solar Energy Map + AI model fix
* **Energy Analysis > India Energy Map** is rebuilt Google-Maps style (`frontend/src/solar/`):
  * **5 solar map types** (chips on top): Solar radiation (GHI), Direct sunlight (DNI), Solar power potential (kWh/kWp/year), Sunshine hours, Temperature. Smooth colour surface over India + value pills on ~75 places, legend, colour-strength slider, ranking (highest / lowest).
  * **5 map styles** (bottom-left): Map, Satellite, Terrain, Light, Dark.
  * **Search** (top-left): instant built-in places and your village records, plus online search of any town / village in India (OpenStreetMap Nominatim). **Click anywhere in India** or press the ◎ button for a solar estimate at that point.
  * **One language**: all base maps are label-free. English mode uses CARTO's English labels; Hindi mode draws our own Hindi labels (states, neighbouring countries, seas, cities). No more Urdu / Chinese / Arabic names mixed in. Switch in Settings > General > Language.
  * Village circles (EDI and the 5 dimensions) still show for records that have latitude / longitude; the solar maps work even with zero village records.
  * **Data honesty:** the solar numbers are *indicative* long-term averages for ~75 places (about +-10-15%), interpolated in between (`atlas.js`). Screening only: confirm any site with Global Solar Atlas / MNRE-NIWE data and a ground measurement. Edit the table in `frontend/src/solar/atlas.js` to improve it.
  * Test the maths: `node frontend/src/solar/atlas.test.mjs`
* **AI "gemini returned 404" fixed:** if the configured Gemini model name is retired or unknown, the server now asks Google which model this key can use, retries, and remembers the one that works. You can also just delete `EDI_LLM_MODEL` on Render. Test: `python -m pytest backend/tests/test_v6_llm_model.py`
