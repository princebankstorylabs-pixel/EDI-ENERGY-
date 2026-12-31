"""Solar opportunity screening. A RESEARCH-LEAD score, never an investment decision: it can only say 'not suitable', 'weak lead' or
'promising research lead' and always lists what still has to be verified (land title, clearances, grid capacity, tariff route)."""
import math

ACRES_PER_MWP = 4.5        # ground-mount assumption, editable by the caller
LEGAL = (("land_title", "Land title / ownership verified"), ("environment", "Environmental & forest clearance checked"),
         ("grid_noc", "DISCOM / grid connection feasibility confirmed"), ("tariff", "Tariff or PPA / net-metering route identified"),
         ("community", "Local community consent obtained"))
WEIGHTS = {"resource": 30, "land": 20, "grid": 20, "demand": 15, "legal": 15}


def _clip(x):
    return max(0.0, min(100.0, x))


def _num(d, k, lo, hi, label):
    v = d.get(k)
    if v is None or v == "":
        return None
    try:
        v = float(v)
    except (TypeError, ValueError):
        raise ValueError(f"{label} must be a number")
    if not math.isfinite(v) or not lo <= v <= hi:
        raise ValueError(f"{label} must be between {lo} and {hi}")
    return v


def assess(d):
    ghi = _num(d, "ghi", 1, 9, "Solar irradiation (kWh/m2/day)")
    acres = _num(d, "land_acres", 0, 100000, "Land area (acres)")
    dist = _num(d, "grid_km", 0, 500, "Distance to substation (km)")
    demand = _num(d, "demand_kwh_day", 0, 10_000_000, "Daily demand (kWh)")
    pr = _num(d, "pr", 0.4, 0.95, "Performance ratio") or 0.75
    acres_mw = _num(d, "acres_per_mwp", 1, 20, "Acres per MWp") or ACRES_PER_MWP
    land_status = d.get("land_status") or "unknown"
    grid_cap = d.get("grid_capacity") or "unknown"
    if land_status not in ("government", "private_clear", "disputed", "unknown") or grid_cap not in ("yes", "no", "unknown"):
        raise ValueError("Unknown land status or grid capacity value")
    legal_done = {k: bool((d.get("legal") or {}).get(k)) for k, _ in LEGAL}

    kwp_land = None if acres is None else acres / acres_mw * 1000
    gen = None if ghi is None or kwp_land is None else kwp_land * ghi * 365 * pr           # kWh / year if the whole land is used
    kwp_dem = None if demand is None or ghi is None else demand / (ghi * pr)                # kWp to cover the stated demand
    kwp = None if kwp_land is None else (min(kwp_land, kwp_dem) if kwp_dem else kwp_land)

    f = {}
    f["resource"] = None if ghi is None else _clip((ghi - 4.0) / 2.0 * 100)                 # 4 -> 0, 6 -> 100
    if kwp_land is None:
        f["land"] = None
    elif land_status == "disputed":
        f["land"] = 0.0
    else:
        base = _clip(kwp_land / max(kwp_dem or 100, 1) * 100)                               # land covers the need?
        f["land"] = base * {"government": 1.0, "private_clear": 1.0, "unknown": 0.6}[land_status]
    if dist is None:
        f["grid"] = None
    else:
        g = _clip(100 - (dist - 1) / 14 * 100)                                              # <=1 km 100, >=15 km 0
        f["grid"] = min(g, 50) if grid_cap == "unknown" else (g * 0.3 if grid_cap == "no" else g)
    f["demand"] = None if gen is None or demand is None else _clip(min(1.0, demand * 365 / gen if gen else 0) * 100) if demand else None
    f["legal"] = 100 * sum(legal_done.values()) / len(LEGAL)

    have = [k for k, v in f.items() if v is not None]
    score = round(sum(WEIGHTS[k] * f[k] for k in have) / sum(WEIGHTS[k] for k in have), 1) if len(have) >= 3 else None

    stops = []
    if land_status == "disputed":
        stops.append("Land is disputed")
    if ghi is not None and ghi < 3.5:
        stops.append("Solar resource below 3.5 kWh/m2/day")
    if grid_cap == "no":
        stops.append("Grid capacity is not available")
    if kwp_land is not None and kwp_land < 5:
        stops.append("Land supports less than 5 kWp")
    if score is None:
        verdict = "Not enough data"
    elif stops:
        verdict = "Not suitable as it stands"
    elif score >= 65 and len(have) >= 4:
        verdict = "Promising research lead"
    else:
        verdict = "Weak lead"

    steps = [f"Verify: {label}" for k, label in LEGAL if not legal_done[k]]
    if ghi is None: steps.append("Get site solar irradiation from a measured / official dataset")
    if acres is None: steps.append("Measure the usable land area")
    if dist is None: steps.append("Measure distance to the nearest suitable substation")
    if grid_cap == "unknown": steps.append("Ask the DISCOM for available feeder / substation capacity")
    if land_status == "unknown": steps.append("Confirm the land status")
    if demand is None: steps.append("Estimate local daily electricity demand")
    steps.append("Get a costed engineering design before any investment decision")

    return {"score": score, "verdict": verdict, "hard_stops": stops, "factors": {k: (None if v is None else round(v, 1)) for k, v in f.items()},
            "weights": WEIGHTS, "factors_known": len(have), "kwp_land": None if kwp_land is None else round(kwp_land, 1),
            "kwp_for_demand": None if kwp_dem is None else round(kwp_dem, 1), "suggested_kwp": None if kwp is None else round(kwp, 1),
            "annual_kwh": None if kwp is None or ghi is None else round(kwp * ghi * 365 * pr), "next_steps": steps,
            "assumptions": f"Performance ratio {pr}; {acres_mw} acres per MWp; legal items count only when YOU mark them verified.",
            "label": "RESEARCH LEAD ONLY - not a confirmed project and not financially vetted. Missing inputs are skipped, never treated as zero."}
