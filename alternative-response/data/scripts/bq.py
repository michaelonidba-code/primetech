"""Group-by query helper for Open Baltimore ArcGIS feature services (server-side statistics)."""
import json, subprocess, sys

B = "https://services1.arcgis.com/UWYHeuuJISiGmgXx/arcgis/rest/services/"

def q(layer, where="1=1", group=None, stats=None, extra=None, timeout=300):
    stats = stats or [{"statisticType": "count", "onStatisticField": "ESRI_OID", "outStatisticFieldName": "n"}]
    args = ["curl", "-s", "-m", str(timeout), "-G", B + layer + "/query",
            "--data-urlencode", "where=" + where,
            "--data-urlencode", "outStatistics=" + json.dumps(stats),
            "--data-urlencode", "f=json"]
    if group:
        args += ["--data-urlencode", "groupByFieldsForStatistics=" + ",".join(group)]
    for k, v in (extra or {}).items():
        args += ["--data-urlencode", f"{k}={v}"]
    out = subprocess.run(args, capture_output=True, text=True).stdout
    d = json.loads(out)
    if "error" in d:
        raise RuntimeError(d["error"])
    rows = [f["attributes"] for f in d["features"]]
    if d.get("exceededTransferLimit"):
        print("WARN: transfer limit exceeded", file=sys.stderr)
    return rows
