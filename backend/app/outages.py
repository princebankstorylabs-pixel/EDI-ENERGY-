"""Outage-record metrics (IEEE 1366 style). Pure functions."""
from datetime import datetime, timedelta, timezone


def parse_ts(s):
    s = str(s or "").strip().replace("Z", "+00:00")
    for fmt in (None, "%Y-%m-%d %H:%M", "%Y-%m-%d", "%d-%m-%Y %H:%M", "%d/%m/%Y %H:%M", "%d-%m-%Y", "%d/%m/%Y"):
        try:
            d = datetime.fromisoformat(s) if fmt is None else datetime.strptime(s, fmt)
            return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def metrics(events, customers, period_days, include_planned=False, now=None):
    """events: dicts with start_ts, duration_min, customers_affected, planned.  customers: customers served (> 0).
    SAIFI = sum(affected) / customers | SAIDI = sum(affected x minutes) / customers | CAIDI = SAIDI / SAIFI | ASAI = 1 - SAIDI / (period minutes)."""
    if customers is None or customers <= 0:
        raise ValueError("Total customers must be greater than 0")
    if period_days is None or not 1 <= period_days <= 3650:
        raise ValueError("Period must be 1-3650 days")
    now = now or datetime.now(timezone.utc)
    since = now - timedelta(days=period_days)
    used, ignored = [], []
    for e in events:
        t = parse_ts(e.get("start_ts"))
        if t is None or t < since or t > now:
            continue
        if e.get("planned") and not include_planned:
            continue
        a, d = e.get("customers_affected") or 0, e.get("duration_min") or 0
        if a > customers:
            ignored.append({"id": e.get("id"), "reason": f"affects {a} customers but only {customers} are served"})
            continue
        if a <= 0 or d <= 0:
            ignored.append({"id": e.get("id"), "reason": "duration and customers affected must be above 0"})
            continue
        used.append((a, d))
    saifi = sum(a for a, _ in used) / customers
    saidi = sum(a * d for a, d in used) / customers
    asai = max(0.0, 1 - saidi / (period_days * 1440))
    return {"events_used": len(used), "events_ignored": ignored, "customers": customers, "period_days": period_days,
            "saifi": round(saifi, 3), "saidi_min": round(saidi, 2), "saidi_hours": round(saidi / 60, 2),
            "caidi_min": round(saidi / saifi, 2) if saifi else None, "asai_pct": round(asai * 100, 3),
            "supply_hours_per_day": round(24 * asai, 2), "planned_included": include_planned}
