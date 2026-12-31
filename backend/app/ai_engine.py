import math
from collections import Counter

from .scoring import FIELDS, LABELS, SEV_ORDER, dims, edi, evaluate, problems, wavg

LIMITS = ("Rule-based answer from stored records only. EDI is experimental and unvalidated; "
          "no external facts or live data used.")

NAMES = LABELS
FIX = {  # weakest dimension -> typical intervention families (planning hints, not engineering advice)
    "A": "grid extension to unconnected hamlets, or a solar mini-grid where the grid is far",
    "R": "solar + battery microgrid, or feeder / transformer upgrade to cut outages",
    "F": "tariff subsidy or metering/billing fixes to bring cost below ~10% of income",
    "H": "clean cooking programme (LPG / induction) backed by reliable supply",
    "E": "targeted connections for excluded households and hamlets",
}


def _pack(text, scope):
    srcs = sorted({r.get("source") or "unknown" for r in scope}) or ["none"]
    dates = [r["data_date"] for r in scope if r.get("data_date")]
    evs = [evaluate(r) for r in scope]
    allv = bool(scope) and all(e["confidence"] == "high" for e in evs)
    avg = round(sum(e["confidence_score"] for e in evs) / len(evs)) if evs else None
    return {"answer": text, "type": "calculated from database",
            "source": srcs, "data_date": max(dates) if dates else "not recorded",
            "confidence": "high" if allv else "low (includes unverified/demo records)",
            "confidence_score": avg, "limitations": LIMITS}


def _lift(v, k):
    return {"A": {"access_pct": max(v.get("access_pct") or 0, 80)},
            "R": {"supply_hours": max(v.get("supply_hours") or 0, 19.2)},
            "F": {"cost_pct_income": min(v.get("cost_pct_income") or 0, 5.6)},
            "H": {"clean_cooking_pct": max(v.get("clean_cooking_pct") or 0, 80)},
            "E": {"equity_pct": max(v.get("equity_pct") or 0, 80)}}[k]


def _evidence(v, k):
    x = v.get(FIELDS[k])
    return {"A": f"{x:g}% of households connected", "R": f"{x:g} h/day supply", "F": f"{x:g}% of income on electricity",
            "H": f"{x:g}% clean cooking", "E": f"equity indicator {x:g}/100"}[k]


def recommendations(v):
    """Ranked recommendations for ONE record: weakest dimensions first, each with a what-if EDI (not a forecast)."""
    ev = evaluate(v)
    if ev["edi"] is None:
        return []
    out = []
    for k, x in ev["dims"].items():
        if x is None or x >= 70:
            continue
        after = edi({**v, **_lift(v, k)})
        gain = round(after - ev["edi"], 1)
        out.append({"village_id": v.get("id"), "village": v["name"], "state": v["state"], "district": v.get("district", ""),
                    "dimension": NAMES[k], "evidence": _evidence(v, k), "solution": FIX[k], "population": v.get("population") or 0,
                    "edi_now": ev["edi"], "edi_if_fixed": after, "edi_gain": gain, "level": ev["level"],
                    "cost_lakh": v.get("project_cost_lakh") or None,
                    "rank_score": round(gain * math.log10((v.get("population") or 0) + 10), 2),
                    "confidence": ev["confidence"], "confidence_score": ev["confidence_score"],
                    "next_step": "Verify with field / feeder-level data and a technical feasibility study before any investment.",
                    "label": "planning hint, what-if only (not a forecast, not engineering advice)"})
    return sorted(out, key=lambda r: -r["rank_score"])


def brief(v):
    """Bottleneck + suggested solution + what-if for ONE village record."""
    ev = evaluate(v)
    d = dims(v)
    if ev["edi"] is None:
        return _pack(f"{v['name']} ({v['state']}): not enough data to calculate an EDI (at least 3 of 5 dimensions are needed). "
                     f"Missing: {', '.join(ev['missing'])}. Collect these first; no score is shown instead of a guess.", [v])
    have = {k: x for k, x in d.items() if x is not None}
    weak = min(have, key=have.get)
    after = edi({**v, **_lift(v, weak)})
    txt = (f"{v['name']} ({v['state']}): EDI {ev['edi']}. Biggest bottleneck: {NAMES[weak]} ({have[weak]:.0f}/100). "
           f"Typical fix: {FIX[weak]}. If {NAMES[weak]} reached 80, EDI would be about {after} (what-if, not a forecast).")
    if ev["data_status"] == "partial":
        txt += f" NOTE: this EDI is ESTIMATED from incomplete data (missing: {', '.join(ev['missing'])})."
    if v.get("solar_kw") and v.get("project_cost_lakh"):
        txt += f" Recorded solar potential {v['solar_kw']:g} kW, estimated project cost Rs {v['project_cost_lakh']:g} lakh."
    return _pack(txt, [v])


def _compare(a, b):
    ea, eb = evaluate(a), evaluate(b)
    if ea["edi"] is None or eb["edi"] is None:
        return _pack(f"Cannot compare {a['name']} and {b['name']}: at least one has too little data to calculate an EDI.", [a, b])
    parts = [f"{a['name']} EDI {ea['edi']} vs {b['name']} EDI {eb['edi']}."]
    for k in FIELDS:
        x, y = ea["dims"][k], eb["dims"][k]
        if x is not None and y is not None and abs(x - y) >= 10:
            parts.append(f"{NAMES[k]}: {a['name'] if x > y else b['name']} is better by {abs(x - y):.0f} points.")
    return _pack(" ".join(parts), [a, b])


def answer(q, rows):
    ql = q.lower()
    hits = [r for r in rows if r["name"].lower() in ql]
    if len(hits) >= 2 and any(w in ql for w in ("compare", " vs ", "versus", "difference")):
        return _compare(hits[0], hits[1])
    if hits:   # a village name in the question -> village brief
        return brief(hits[0])
    energy = ("energy", "electric", "power", "solar", "edi", "village", "gaon", "priority", "state", "access", "reliab", "afford",
              "cooking", "grid", "worst", "top", "average", "score", "outage", "microgrid", "alert", "problem", "issue", "missing",
              "data", "confidence", "quality", "recommend", "compare", "district", "gap", "verified")
    if not any(w in ql for w in energy):
        return _pack("I answer energy questions only: village EDI scores, priorities, alerts, recommendations, data gaps, states, districts, "
                     "access, reliability, affordability, clean cooking, equity, solar and grid planning.", [])
    if not rows:
        return _pack("There are no village records yet. Add villages or import a CSV first.", [])
    data = [{**r, **evaluate(r)} for r in rows]
    hit = {r["state"] for r in data if r["state"].lower() in ql}
    scope = [r for r in data if r["state"] in hit] if hit else data
    hd = {r["district"] for r in scope if r.get("district") and r["district"].lower() in ql}
    if hd:
        scope = [r for r in scope if r.get("district") in hd]
    where = (" in " + ", ".join(sorted(hd or hit))) if (hd or hit) else ""

    if any(w in ql for w in ("missing", "data quality", "confidence", "verified", "gap")):
        miss = Counter(m for r in scope for m in r["missing"])
        unv = sum(1 for r in scope if r["confidence"] != "high")
        stale = sum(1 for r in scope if r["freshness"] in ("stale", "unknown"))
        worst = sorted(scope, key=lambda r: r["confidence_score"])[:3]
        txt = (f"{len(scope)} records{where}: {unv} are not high-confidence, {stale} have stale or unknown data dates. "
               f"Missing indicators: {', '.join(f'{k} ({n})' for k, n in miss.most_common()) or 'none'}. "
               f"Weakest data: {'; '.join(f'{r['name']} ({r['confidence_score']}/100)' for r in worst)}.")
        return _pack(txt, scope)
    if any(w in ql for w in ("alert", "problem", "issue")):
        al = [(p, r) for r in scope for p in problems(r) if p["kind"] == "energy"]
        al.sort(key=lambda x: (SEV_ORDER[x[0]["severity"]], -(x[1].get("population") or 0)))
        cnt = Counter(p["severity"] for p, _ in al)
        txt = (f"{len(al)} energy problems detected{where} (critical {cnt['critical']}, high {cnt['high']}, medium {cnt['medium']}). Top: " +
               "; ".join(f"{r['name']}: {p['title']} - {p['evidence']}" for p, r in al[:3])) if al else f"No energy problems detected{where} by the current rules."
        return _pack(txt, scope)
    if "recommend" in ql:
        recs = sorted((x for r in scope for x in recommendations(r)), key=lambda x: -x["rank_score"])[:3]
        txt = ("Top recommendations (planning hints, ranked by EDI gain x reach): " +
               "; ".join(f"{x['village']}: improve {x['dimension']} ({x['evidence']}) -> {x['solution']}; EDI {x['edi_now']} -> about {x['edi_if_fixed']}"
                         for x in recs)) if recs else f"No recommendations{where}: no rated record has a weak dimension."
        return _pack(txt, scope)
    if any(w in ql for w in ("priority", "worst", "critical", "top", "lowest")):
        rated = [r for r in scope if r["edi"] is not None]
        key = (lambda r: -(r["invest_score"] or 0)) if any(r["invest_score"] for r in rated) else (lambda r: -(r["priority"] or 0))
        top = sorted(rated, key=key)[:3]
        txt = ("Top priority (calculated): " + "; ".join(
            f"{r['name']} ({r['state']}) EDI {r['edi']}, score {r['invest_score'] if r['invest_score'] is not None else r['priority']}, "
            f"flags: {', '.join(r['flags']) or 'none'}" for r in top)) if top else f"No record{where} has enough data to be ranked."
    else:
        w = wavg(scope)
        txt = (f"{len(scope)} records{where}; population-weighted EDI = {w} (experimental, 0-100)." if w is not None
               else f"{len(scope)} records{where}, but none has enough data to calculate an EDI.")
    return _pack(txt, scope)


# ---------------------------------------------------------------------------------------------
# File attachments for the AI panel ("+" button). Rule-based: reads the file, summarises it, and
# (for village tables) previews EDI scores. Nothing is saved; nothing is sent to an external service.
# ---------------------------------------------------------------------------------------------
import csv
import io
import json
import re

MAX_BYTES = 5 * 1024 * 1024
MAX_ROWS = 20000
ALLOWED_EXT = {"csv", "tsv", "txt", "md", "json", "xlsx", "xlsm", "pdf"}
ALIASES = {"village": "name", "village_name": "name", "access": "access_pct", "supply": "supply_hours", "hours": "supply_hours",
           "cost": "cost_pct_income", "burden": "cost_pct_income", "clean_cooking": "clean_cooking_pct", "equity": "equity_pct"}
RANGE = {"access_pct": (0, 100), "supply_hours": (0, 24), "cost_pct_income": (0, 100), "clean_cooking_pct": (0, 100), "equity_pct": (0, 100)}
STOP = {"this", "that", "with", "from", "what", "which", "show", "tell", "about", "please", "file", "data", "give", "have", "does", "your", "them", "into"}
FILE_LIMITS = ("Uploaded file, rule-based reading only: values are NOT verified, NOT saved and NOT sent to any outside service. "
               "EDI is experimental and unvalidated.")


def _decode(data):
    for enc in ("utf-8-sig", "utf-16", "latin-1"):
        try:
            return data.decode(enc)
        except UnicodeError:
            continue
    return data.decode("utf-8", "replace")


def _norm(h):
    h = re.sub(r"[^a-z0-9]+", "_", str(h or "").strip().lower()).strip("_")
    return ALIASES.get(h, h)


def _num(x):
    if x is None or (isinstance(x, str) and not x.strip()):
        return None
    try:
        n = float(str(x).replace(",", "").strip())
        return n if math.isfinite(n) else None
    except ValueError:
        return None


def _read_table(ext, data):
    """-> list of rows (list of cells) or None if the file is not tabular."""
    if ext in ("csv", "tsv"):
        text = _decode(data)
        delim = "\t" if ext == "tsv" else ","
        if ext == "csv":
            try:
                delim = csv.Sniffer().sniff(text[:4096], delimiters=",;\t|").delimiter
            except csv.Error:
                pass
        out = []
        for row in csv.reader(io.StringIO(text), delimiter=delim):
            out.append(row)
            if len(out) > MAX_ROWS:
                break
        return out
    if ext in ("xlsx", "xlsm"):
        from openpyxl import load_workbook
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        try:
            for ws in wb.worksheets:
                out = []
                for row in ws.iter_rows(values_only=True):
                    out.append(["" if c is None else c for c in row])
                    if len(out) > MAX_ROWS:
                        break
                if any(any(str(c).strip() for c in r) for r in out):
                    return out
            return []
        finally:
            wb.close()
    if ext == "json":
        j = json.loads(_decode(data))
        if isinstance(j, list) and j and all(isinstance(x, dict) for x in j):
            cols = list(dict.fromkeys(k for x in j[:MAX_ROWS] for k in x))
            return [cols] + [[x.get(c, "") for c in cols] for x in j[:MAX_ROWS]]
    return None


def _read_text(ext, data):
    if ext == "pdf":
        try:
            from pypdf import PdfReader
        except ImportError:
            raise ValueError("Reading PDF needs the 'pypdf' package on the server (pip install pypdf).")
        rd = PdfReader(io.BytesIO(data))
        if getattr(rd, "is_encrypted", False):
            raise ValueError("This PDF is password-protected.")
        txt = "\n".join((p.extract_text() or "") for p in rd.pages[:40])
        if not txt.strip():
            raise ValueError("No text found in the PDF (a scanned image needs OCR, which is not supported).")
        return txt[:300000]
    return _decode(data)[:300000]


def _table_answer(name, rows, question):
    head = [_norm(h) for h in rows[0]]
    body = [r for r in rows[1:] if any(str(c).strip() for c in r)]
    ncol = len(head)
    lines = [f"{name}: {len(body)} data rows, {ncol} columns."]
    stats = []
    for j, h in enumerate(head[:12]):
        vals = [r[j] if j < len(r) else "" for r in body]
        nums = [n for n in map(_num, vals) if n is not None]
        blanks = sum(1 for v in vals if str(v).strip() == "")
        if nums and len(nums) >= 0.6 * max(1, len(vals) - blanks):
            stats.append(f"{h or '(no name)'}: {len(nums)} numbers, min {min(nums):g}, average {sum(nums) / len(nums):.4g}, max {max(nums):g}, {blanks} blank")
        else:
            stats.append(f"{h or '(no name)'}: text, {blanks} blank")
    lines.append("Columns: " + "; ".join(stats) + ("; ..." if ncol > 12 else ""))
    idx = {h: i for i, h in enumerate(head) if h}
    present = [f for f in FIELDS.values() if f in idx]
    if "name" in idx and len(present) >= 3:
        rated, bad = [], 0
        for r in body:
            rec = {"name": str(r[idx["name"]]).strip() if idx["name"] < len(r) else ""}
            for f in FIELDS.values():
                x = _num(r[idx[f]]) if f in idx and idx[f] < len(r) else None
                lo, hi = RANGE[f]
                if x is not None and not lo <= x <= hi:
                    bad += 1
                    x = None
                rec[f] = x
            e = edi(rec)
            if e is not None:
                rated.append((e, rec["name"]))
        lines.append(f"EDI preview (not saved): {len(rated)} of {len(body)} rows have enough pillars (at least 3 of 5) for an EDI."
                     + (f" {bad} values were outside the valid range and were treated as missing." if bad else ""))
        if rated:
            rated.sort()
            lines.append(f"Simple average EDI of rated rows = {sum(e for e, _ in rated) / len(rated):.1f}. Lowest: "
                         + "; ".join(f"{n or '?'} {e}" for e, n in rated[:5]) + ".")
        missing_cols = [f for f in FIELDS.values() if f not in idx]
        if missing_cols:
            lines.append("Missing columns (treated as not available, never as zero): " + ", ".join(missing_cols) + ".")
    else:
        lines.append("This does not look like a village table (needs a 'name' column and at least 3 of: "
                     + ", ".join(FIELDS.values()) + "), so no EDI preview was made.")
    raw = [str(h).strip().lower() for h in rows[0]]   # import endpoint needs the exact column names
    return "\n".join(lines), ("name" in raw and "state" in raw and len(present) >= 1)


def analyze_file(name, data, question=""):
    ext = (name.rsplit(".", 1)[-1] if "." in name else "").lower()
    if ext not in ALLOWED_EXT:
        raise ValueError("Unsupported file type. Use: " + ", ".join(sorted(ALLOWED_EXT)) + ".")
    if not data:
        raise ValueError("The file is empty.")
    if len(data) > MAX_BYTES:
        raise ValueError("File is larger than 5 MB.")
    try:
        rows = _read_table(ext, data)
        can_import = False
        if rows is not None and len(rows) >= 2:
            txt, can_import = _table_answer(name, rows, question)
            can_import = can_import and ext == "csv"
            if ext != "csv" and "name" in [_norm(h) for h in rows[0]]:
                txt += "\nTo import these villages, save the sheet as CSV and upload it in Settings > Data."
        elif rows is not None:
            raise ValueError("No data rows found in the file.")
        else:
            text = _read_text(ext, data)
            words = re.findall(r"\w+", text, re.U)
            lines = [f"{name}: about {len(words)} words."]
            toks = [w for w in re.findall(r"[a-z0-9\u0900-\u097f]{4,}", (question or "").lower()) if w not in STOP]
            if toks:
                sents = [s.strip() for s in re.split(r"(?<=[.!?\n])\s+", text) if len(s.strip()) > 20]
                hit = sorted(((sum(t in s.lower() for t in toks), s) for s in sents), key=lambda x: -x[0])
                best = [s[:240] for n, s in hit[:3] if n > 0]
                lines.append("Passages that match your question: " + " | ".join(best) if best else "No passage matched the words in your question.")
            nums = re.findall(r"\b\d[\d,]*\.?\d*\s?(?:kwh|mwh|gwh|kw|mw|gw|%|hours?|hrs?|crore|lakh)\b", text, re.I)
            if nums:
                lines.append("Energy-style figures found in the text (not verified): " + ", ".join(dict.fromkeys(n.strip() for n in nums[:8])) + ".")
            lines.append("Start of document: " + " ".join(text.split())[:300] + ("..." if len(text) > 300 else ""))
            txt = "\n".join(lines)
    except ValueError:
        raise
    except Exception:
        raise ValueError("Could not read this file. Check that it is a valid " + ext.upper() + " file.")
    return {"answer": txt, "type": "calculated from uploaded file", "source": [name], "data_date": "uploaded now",
            "confidence": "low (uploaded file, not verified)", "confidence_score": None, "limitations": FILE_LIMITS, "can_import": can_import}
