import csv, json, collections as C, datetime as dt, statistics as st

# ---------- 911 CFS ----------
desc = {x["description"]: x["n"] for x in json.load(open("desc2025.json"))}
TOTAL_2025 = sum(desc.values())
OFFICER_ADMIN = ["Business Check", "Foot Patrol", "Traffic Stop", "Warrant Service", "Repairs/Service", "FOLLOW UP",
    "Personal Relief", "Lab Request", "Bike Patrol", "Transport", "COMMUNITY MEETIN", "INV STOP", "PICKUP ORDERS",
    "Field Interview", "ESCORT", "Court", "Traffic Control", "K9 Recanvasing", "Private Tow", "Repo", "TOWED VEHICLE",
    "POLICE NOTIFY ON", "SIGNAL OUT", "DEPT ACCIDENT", "SEARCH&SEIZURE", "WANTED ON WARR", "SUPV COMPLAINT",
    "Immediate Inc", "INVESTIGATE", "INVEST", "INVESTIGATE AUTO", "RECOVERED VEH", "HOME DETENTION V", "ShotSpot Alert"]
officer = sum(desc.get(k, 0) for k in OFFICER_ADMIN)
no_voice = desc.get("911/NO  VOICE", 0)
resident = TOTAL_2025 - officer

def parse(ms):
    return dt.datetime(1970, 1, 1) + dt.timedelta(milliseconds=int(ms))  # stored as local wall time

rows = list(csv.DictReader(open("bh_calls.csv")))
for r in rows:
    r["t"] = parse(r["callDateTime_ms"])

def norm(d):
    u = d.upper()
    if "WELL" in u or "WELFARE" in u: return "Well-being / welfare check"
    return d.strip()

out = {"total_2025": TOTAL_2025, "officer_admin_2025": officer, "resident_2025": resident, "no_voice_2025": no_voice}
groups = C.defaultdict(lambda: C.Counter())
bytype = {"2025": C.Counter(), "2026": C.Counter()}
for r in rows:
    groups[r["year"]][r["group"]] += 1
    bytype[r["year"]][(r["group"], norm(r["description"]))] += 1
out["groups"] = {y: dict(c) for y, c in groups.items()}
last2026 = max(r["t"] for r in rows if r["year"] == "2026")
days2026 = (last2026 - dt.datetime(2026, 1, 1)).days + 1
out["days2026"] = days2026; out["last2026"] = last2026.isoformat()
tbl = []
for (g, d), n in sorted(bytype["2025"].items(), key=lambda x: (x[0][0], -x[1])):
    n26 = bytype["2026"].get((g, d), 0)
    tbl.append({"group": g, "type": d, "n2025": n, "n2026ytd": n26, "n2026_annualized": round(n26 * 365 / days2026)})
out["types"] = tbl

A = [r for r in rows if r["group"] == "A_core_eligible"]
A25 = [r for r in A if r["year"] == "2025"]
out["A_priority_2025"] = dict(C.Counter(r["priority"] for r in A25).most_common())
hours = C.Counter(r["t"].hour for r in A25)
out["A_hour_2025"] = [hours.get(h, 0) for h in range(24)]
dow = C.Counter(r["t"].strftime("%a") for r in A25)
out["A_dow_2025"] = {d: dow[d] for d in ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]}
n = len(A25)
def share(h0, h1):
    return round(100 * sum(hours[h] for h in range(24) if (h0 <= h < h1 if h0 < h1 else (h >= h0 or h < h1))) / n, 1)
out["A_share_windows"] = {"07-19": share(7, 19), "08-24": share(8, 24), "10-22": share(10, 22), "14-02": share(14, 2), "00-07": share(0, 7)}
dist = C.Counter((r["PoliceDistrict"] or "Unknown").title() for r in A25)
out["A_district_2025"] = dict(dist.most_common())
mon = C.Counter((r["year"], r["t"].month) for r in A)
out["A_month"] = {f"{y}-{m:02d}": mon[(y, m)] for (y, m) in sorted(mon)}
out["A_per_day_2025"] = round(n / 365, 1)
out["A_peak_hour_per_hour_2025"] = round(max(hours.values()) / 365, 2)
# Behavior crisis alone
bc = [r for r in A25 if r["description"] == "BEHAVIOR CRISIS"]
bch = C.Counter(r["t"].hour for r in bc)
out["behavior_crisis_2025"] = {"n": len(bc), "per_day": round(len(bc) / 365, 1),
    "priority": dict(C.Counter(r["priority"] for r in bc).most_common()),
    "hour": [bch.get(h, 0) for h in range(24)]}
C25 = [r for r in rows if r["group"] == "C_bh_police_ems_lead" and r["year"] == "2025"]
out["C_district_2025"] = dict(C.Counter((r["PoliceDistrict"] or "Unknown").title() for r in C25).most_common())

# ---------- Diversion pilot ----------
d = [f["attributes"] for f in json.load(open("diversion.json"))["features"]]
for r in d: r["t"] = parse(r["callDateTime"])
P = {}
P["n"] = len(d)
P["range"] = [min(r["t"] for r in d).date().isoformat(), max(r["t"] for r in d).date().isoformat()]
P["by_year"] = dict(sorted(C.Counter(r["t"].year for r in d).items()))
P["responseType"] = dict(C.Counter(r["responseType"] for r in d).most_common())
P["eligibleByCallType"] = dict(C.Counter(r["eligibleByCallType"] for r in d))
P["agencies"] = dict(C.Counter((r["involvedAgencies"] or "Unknown").strip() for r in d).most_common())
P["callerDeclined"] = dict(C.Counter(r["callerDeclinedBCRI"] for r in d))
P["policeReport"] = dict(C.Counter(r["policeReportWritten"] for r in d))
def mct(s):
    s = (s or "").lower()
    if "hotline" in s: return "Handled on hotline, no mobile team needed"
    if "responded" in s: return "Mobile crisis team responded"
    if "declined" in s: return "Caller declined mobile team"
    if "not available" in s or "no mct" in s: return "No mobile team available"
    if "not dispatched" in s: return "Mobile team not dispatched"
    return "Other / unknown / NA"
P["mct"] = dict(C.Counter(mct(r["bcriMctOutcome"]) for r in d).most_common())
def disp(s):
    s = (s or "").lower()
    if "emergency petition" in s or "police called" in s: return "Police called / emergency petition"
    if "emergency services" in s: return "Emergency services (EMS)"
    if "mct" in s: return "Referred to mobile crisis team"
    if "failed" in s or "interrupted" in s or "terminated" in s: return "Call failed / interrupted"
    if "phone support" in s or "hotline" in s or "safety plan" in s or "general closure" in s or "information" in s: return "Resolved by phone (support, info, safety plan)"
    if "no disposition" in s or not s: return "No disposition recorded"
    return "Other"
P["disposition"] = dict(C.Counter(disp(r["bcriDisposition"]) for r in d).most_common())
lens = [int(r["bcriCallLength"]) for r in d if (r["bcriCallLength"] or "").strip().isdigit()]
P["call_len_min"] = {"n": len(lens), "median": st.median(lens), "p75": sorted(lens)[int(.75 * len(lens))], "p90": sorted(lens)[int(.9 * len(lens))]}
P["district"] = dict(C.Counter(r["policeDistrict"] for r in d).most_common())
P["fire_orig"] = dict(C.Counter(r["fireCallTypeOriginal"] for r in d).most_common(12))
P["police_orig"] = dict(C.Counter(r["policeCallTypeOriginal"] for r in d).most_common(12))
P["police_final"] = dict(C.Counter(r["policeCallTypeFinal"] for r in d).most_common(12))
out["pilot"] = P
json.dump(out, open("findings.json", "w"), indent=1, default=str)
print(json.dumps({k: v for k, v in out.items() if k != "types"}, indent=1, default=str)[:9000])
for t in tbl: print(t)
