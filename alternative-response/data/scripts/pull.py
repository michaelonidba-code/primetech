"""Download record-level rows for behavioral-health-relevant call types (2025 + 2026 YTD)."""
import json, subprocess, csv, sys
from concurrent.futures import ThreadPoolExecutor

B = "https://services1.arcgis.com/UWYHeuuJISiGmgXx/arcgis/rest/services/"
LAYERS = {"2025": "911_CallsForService_2025/FeatureServer/0", "2026": "CallsForService_CurrentYear/FeatureServer/0"}
FIELDS = "callDateTime,priority,description,PoliceDistrict,Neighborhood,CouncilDistrict"

# Call-type map: description -> (group, tier note)
CAT = {}
def add(group, *names):
    for n in names: CAT[n] = group
add("A_core_eligible", "BEHAVIOR CRISIS", "CHECK WELL-BEING", "CHECK WELL BEING", "WELLNESS CHECK", "WELFARE CHECK",
    "WELLCHECK", "CHECK WELLBEING", "CHK WELL BEING", "WELL BEING CHECK", "INTOXICATED PERS", "LYING IN STREET", "PANHANDLER")
add("B_screen_dependent", "DISORDERLY", "JUV DISTURBANCE", "STREET DISTURB", "SQUEEGEE DIST", "LOITERING", "TRESPASSING", "MISSING PERSON")
add("C_bh_police_ems_lead", "BEHAV CRISIS-VIO", "BEHAV CRISIS-WEA", "ATT SUICIDE-VIOL", "ATT SUICIDE-WEAP", "OVERDOSE",
    "NONBREATHING / A", "EP  PAPERS", "EP", "EMERG PETITION")

def page(layer, where, off, n=2000):
    args = ["curl", "-s", "-m", "300", "-G", B + layer + "/query", "--data-urlencode", "where=" + where,
            "--data-urlencode", "outFields=" + FIELDS, "--data-urlencode", "returnGeometry=false",
            "--data-urlencode", "orderByFields=ESRI_OID", "--data-urlencode", f"resultOffset={off}",
            "--data-urlencode", f"resultRecordCount={n}", "--data-urlencode", "f=json"]
    for attempt in range(4):
        out = subprocess.run(args, capture_output=True, text=True).stdout
        try:
            d = json.loads(out)
            if "error" not in d:
                return [f["attributes"] for f in d["features"]]
        except Exception:
            pass
    raise RuntimeError(f"page failed {layer} {off}")

def count(layer, where):
    out = subprocess.run(["curl", "-s", "-m", "120", "-G", B + layer + "/query", "--data-urlencode", "where=" + where,
                          "--data-urlencode", "returnCountOnly=true", "--data-urlencode", "f=json"], capture_output=True, text=True).stdout
    return json.loads(out)["count"]

names = ",".join("'" + n.replace("'", "''") + "'" for n in CAT)
where = f"description IN ({names})"
with open("bh_calls.csv", "w", newline="") as fh:
    w = csv.writer(fh)
    w.writerow(["year", "group", "callDateTime_ms", "priority", "description", "PoliceDistrict", "Neighborhood", "CouncilDistrict"])
    for yr, layer in LAYERS.items():
        total = count(layer, where)
        print(yr, "rows", total, file=sys.stderr)
        offs = range(0, total, 2000)
        with ThreadPoolExecutor(6) as ex:
            pages = list(ex.map(lambda o: page(layer, where, o), offs))
        got = 0
        for rows in pages:
            for a in rows:
                got += 1
                w.writerow([yr, CAT.get(a["description"], "?"), a["callDateTime"], a["priority"], a["description"],
                            a["PoliceDistrict"], a["Neighborhood"], a["CouncilDistrict"]])
        print(yr, "got", got, file=sys.stderr)
