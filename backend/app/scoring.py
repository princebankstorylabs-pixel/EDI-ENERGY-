"""EDI scoring engine (EXPERIMENTAL - weights and mappings are not validated).

v4 rules that matter:
* A missing indicator is None, never silently 0. Its dimension is skipped and the remaining weights are re-normalised.
* EDI needs at least MIN_DIMS of the 5 dimensions; otherwise it is None ("insufficient data").
* Every record gets a 0-100 confidence score built from: verified, source, freshness, completeness.
"""
import math
from datetime import date, datetime

WEIGHTS = {"A": 0.20, "R": 0.25, "F": 0.20, "H": 0.25, "E": 0.10}
FIELDS = {"A": "access_pct", "R": "supply_hours", "F": "cost_pct_income", "H": "clean_cooking_pct", "E": "equity_pct"}
LABELS = {"A": "Access", "R": "Reliability", "F": "Affordability", "H": "Human impact (clean cooking)", "E": "Equity"}
MIN_DIMS = 3
SEV_ORDER = {"critical": 0, "high": 1, "medium": 2, "low": 3}


def clip(x):
    return max(0.0, min(100.0, float(x)))


def dims(v):
    """Each dimension on a 0-100 scale (higher = better). None = indicator missing."""
    out = {}
    for k, f in FIELDS.items():
        x = v.get(f)
        if x is None:
            out[k] = None
            continue
        x = float(x)
        out[k] = clip({"A": x, "R": x / 24 * 100, "F": 100 - (x - 2) / 13 * 100, "H": x, "E": x}[k])
    return out


def missing(v):
    return [k for k, x in dims(v).items() if x is None]


def status_of(v):
    n = 5 - len(missing(v))
    return "complete" if n == 5 else "partial" if n >= MIN_DIMS else "insufficient"


def edi(v, w=WEIGHTS):
    d = dims(v)
    have = [k for k in w if d.get(k) is not None]
    if len(have) < MIN_DIMS:
        return None
    return round(sum(w[k] * d[k] for k in have) / sum(w[k] for k in have), 1)


def priority(v):
    e = edi(v)
    return None if e is None else round((100 - e) * math.log10((v.get("population") or 0) + 10), 1)


def invest_score(v):
    """Priority = ((100 - EDI) x (population / 1000) x expected impact) / cost in lakh. None if EDI or cost unknown."""
    e, cost = edi(v), v.get("project_cost_lakh") or 0
    if e is None or cost <= 0:
        return None
    return round((100 - e) * ((v.get("population") or 0) / 1000) * (v.get("expected_impact") or 1) / cost, 2)


def level(v):
    e = edi(v)
    return "unrated" if e is None else "critical" if e < 50 else "moderate" if e <= 70 else "strong"


def parse_date(s):
    s = (s or "").strip()
    for fmt in ("%Y-%m-%d", "%Y-%m", "%Y", "%d-%m-%Y", "%d/%m/%Y"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            pass
    return None


def freshness(v, today=None):
    """('fresh' <=1y | 'aging' <=2y | 'stale' | 'unknown', age in days or None)"""
    d = parse_date(v.get("data_date"))
    if not d:
        return "unknown", None
    age = ((today or date.today()) - d).days
    return ("fresh" if age <= 365 else "aging" if age <= 730 else "stale"), max(age, 0)


def has_source(v):
    s = v.get("source")
    return bool(s) and s != "unknown" and not str(s).upper().startswith("DEMO")


def confidence_score(v):
    """0-100: verified 35 + real source 20 + freshness up to 25 + completeness up to 20."""
    fr = freshness(v)[0]
    return int(round(35 * bool(v.get("verified")) + 20 * has_source(v)
                     + {"fresh": 25, "aging": 12, "stale": 4, "unknown": 0}[fr] + 20 * (5 - len(missing(v))) / 5))


def confidence(v):
    """'high' only if verified + source + date (same rule as v1-v3) AND score >= 70; 'medium' >= 40; else 'low'."""
    s = confidence_score(v)
    ok = v.get("verified") and v.get("source") not in (None, "", "unknown") and v.get("data_date")
    return "high" if ok and s >= 70 else "medium" if s >= 40 else "low"


def record_status(v):
    """insufficient | partial (EDI is an estimate) | unverified | verified"""
    st = status_of(v)
    if st == "insufficient":
        return "insufficient"
    if st == "partial":
        return "partial"
    return "verified" if confidence(v) == "high" else "unverified"


def problems(v):
    """Rule-based problem detection. kind 'energy' = service problem, 'data' = data-quality problem."""
    d, out = dims(v), []

    def add(sev, kind, code, title, evidence, action):
        out.append({"severity": sev, "kind": kind, "code": code, "title": title, "evidence": evidence, "action": action})

    if d["A"] is not None and d["A"] < 70:
        add("critical" if d["A"] < 50 else "high", "energy", "access", "Low electricity access",
            f"{d['A']:.0f}% of households connected", "Survey unconnected hamlets; study grid extension or a solar mini-grid.")
    h = v.get("supply_hours")
    if h is not None and h < 8:
        add("critical" if h < 5 else "high", "energy", "reliability", "Unreliable supply (<8h/day)",
            f"{h:g} h/day supply ({24 - h:g} h outage)", "Review feeder/transformer outage records; assess solar + battery backup.")
    c = v.get("cost_pct_income")
    if c is not None and c > 10:
        add("critical" if c > 15 else "high", "energy", "affordability", "Energy unaffordable (>10% income)",
            f"{c:g}% of income spent on electricity", "Check tariff, billing and metering; consider targeted subsidy.")
    if d["H"] is not None and d["H"] < 30:
        add("high" if d["H"] < 15 else "medium", "energy", "human", "Low clean cooking",
            f"{d['H']:.0f}% households use clean cooking", "Clean cooking programme (LPG/induction) with reliable supply.")
    if d["E"] is not None and d["E"] < 40:
        add("high" if d["E"] < 25 else "medium", "energy", "equity", "Equity gap",
            f"Equity indicator {d['E']:.0f}/100", "Identify excluded households and hamlets; targeted connections.")
    miss = [LABELS[k] for k in missing(v)]
    st = status_of(v)
    if st == "insufficient":
        add("medium", "data", "insufficient", "Not enough data to calculate EDI",
            "Missing: " + ", ".join(miss), "Collect the missing indicators (at least 3 of 5 are needed).")
    elif st == "partial":
        add("low", "data", "partial", "EDI is estimated from incomplete data", "Missing: " + ", ".join(miss),
            "Collect the missing indicators to get a full score.")
    fr, age = freshness(v)
    if fr == "stale":
        add("medium", "data", "stale", "Data is stale", f"Data date {v.get('data_date')} ({age // 365} years old)", "Refresh from the source.")
    elif fr == "unknown":
        add("low", "data", "nodate", "No data date recorded", "data_date is empty", "Record when the data was collected.")
    if not has_source(v):
        add("low", "data", "nosource", "No real data source recorded", f"source = {v.get('source') or 'empty'}", "Record the source and permission.")
    elif not v.get("verified"):
        add("low", "data", "unverified", "Record is not verified", "verified = false", "Verify against the original source.")
    return sorted(out, key=lambda p: SEV_ORDER[p["severity"]])


def flags(v):
    return [p["title"] for p in problems(v) if p["kind"] == "energy"]


def evaluate(v):
    fr, age = freshness(v)
    return {"dims": dims(v), "edi": edi(v), "priority": priority(v), "invest_score": invest_score(v), "level": level(v),
            "flags": flags(v), "confidence": confidence(v), "confidence_score": confidence_score(v),
            "freshness": fr, "age_days": age, "data_status": status_of(v), "status": record_status(v),
            "missing": [LABELS[k] for k in missing(v)], "experimental": True}


def wavg(rows):
    """Population-weighted EDI over rated rows only. None if no row can be rated."""
    rated = [(edi(r), r.get("population") or 0) for r in rows if edi(r) is not None]
    if not rated:
        return None
    tot = sum(p for _, p in rated)
    if tot == 0:
        return round(sum(e for e, _ in rated) / len(rated), 1)
    return round(sum(e * p for e, p in rated) / tot, 1)
