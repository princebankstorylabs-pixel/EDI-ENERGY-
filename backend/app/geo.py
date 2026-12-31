"""GeoJSON validation for boundary uploads. Pure functions."""
import json

TYPES = {"FeatureCollection", "Feature", "Polygon", "MultiPolygon", "LineString", "MultiLineString"}
MAX_BYTES = 3 * 1024 * 1024
MAX_FEATURES = 5000
LEVELS = ("state", "district", "block", "village")


def _coords_ok(c, depth=0):
    if depth > 6:
        return False
    if isinstance(c, (list, tuple)) and len(c) >= 2 and all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in c[:2]) and (len(c) <= 3 or depth >= 0):
        lon, lat = c[0], c[1]
        return -180 <= lon <= 180 and -90 <= lat <= 90
    return isinstance(c, (list, tuple)) and len(c) > 0 and all(_coords_ok(x, depth + 1) for x in c)


def _geom_ok(g):
    return isinstance(g, dict) and g.get("type") in TYPES - {"FeatureCollection", "Feature"} and _coords_ok(g.get("coordinates"))


def validate(obj):
    """Return a normalised FeatureCollection dict or raise ValueError. Coordinates must be [longitude, latitude] (WGS84)."""
    if not isinstance(obj, dict) or obj.get("type") not in TYPES:
        raise ValueError("Not a GeoJSON object")
    t = obj["type"]
    if t == "FeatureCollection":
        feats = obj.get("features")
        if not isinstance(feats, list) or not feats:
            raise ValueError("FeatureCollection has no features")
    elif t == "Feature":
        feats = [obj]
    else:
        feats = [{"type": "Feature", "properties": {}, "geometry": obj}]
    if len(feats) > MAX_FEATURES:
        raise ValueError(f"Too many features (max {MAX_FEATURES})")
    out = []
    for i, f in enumerate(feats):
        if not isinstance(f, dict) or f.get("type") != "Feature" or not _geom_ok(f.get("geometry")):
            raise ValueError(f"Feature {i + 1}: invalid geometry or coordinates (use [longitude, latitude] in degrees)")
        p = f.get("properties") if isinstance(f.get("properties"), dict) else {}
        out.append({"type": "Feature", "properties": {str(k)[:40]: (v if isinstance(v, (str, int, float, bool)) or v is None else str(v)[:100]) for k, v in list(p.items())[:30]},
                    "geometry": f["geometry"]})
    res = {"type": "FeatureCollection", "features": out}
    if len(json.dumps(res)) > MAX_BYTES:
        raise ValueError("Boundary file is larger than 3 MB after cleaning")
    return res
