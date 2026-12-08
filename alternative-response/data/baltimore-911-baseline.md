# Baltimore 911 Data Baseline for the Alternative Response Division

**What this is:** a check of the 911 call diversion SOP (AR-SOP-001) and the Alternative Response Division Director role against Baltimore's own public data. It also adds the text of the 2017 Consent Decree.
**Data pulled:** 8 December 2026, from Open Baltimore (`data.baltimorecity.gov`) and the U.S. Department of Justice.
**Rebuild it:** run the scripts in `scripts/` (`pull.py`, then `analyze.py`). The raw results are in `findings-2025-2026.json`.

---

## Bottom line

1. **About 26,500 calls a year (72.5 a day) are call types a non-police team could handle once screened.** Most are well-being checks (20,580) and "Behavior Crisis" calls (3,740). Another 76,900 calls, mostly "Disorderly", could be eligible only after the call-taker asks more questions.
2. **The current diversion pilot reaches about 2% of that.** The city's 911 Behavioral Health Diversion pilot logged 2,330 calls from June 2021 to April 2026, about 500 a year. In 46% of them police and/or fire were still sent ("co-notification"). A mobile crisis team went out on only 163 (7%).
3. **79% of eligible calls arrive between 08:00 and midnight, and they come in evenly across all seven days.** They peak at 15:00–17:00, at about 4.3 calls an hour. That supports a 7-day, 08:00–24:00 first phase. The SOP had assumed 07:00–23:00.
4. **Most eligible calls are low priority.** BPD coded 76% of them "Low" and 24% "Medium"; under 1% were "High". Every "Behavior Crisis" call was coded "Medium".
5. **The job description is right to cite Paragraph 97.** As filed in 2017, Paragraph 97 required a gap assessment. A City–DOJ agreement filed 25 September 2023 (ECF No. 643) turned it into specific duties:
   - a **24/7 911 diversion program**,
   - mobile crisis teams that reach people **face to face within one hour on average**,
   - a **public dashboard**,
   - **semiannual random audits** of behavioral health 911 records,
   - 24/7 homeless outreach, and
   - an MOU among the City, BPD, BCFD and BHSB.

   Paragraphs 98 and 114 set the matching duties for police ("least police-involved response"). On 1 December 2026 the Monitor found BPD in initial compliance with all the provisions within its control. The City's own Paragraph 97 assessment is still to come.
6. **The public 911 data leaves gaps.**
   - Suicide and psychiatric call codes that appear in the pilot data ("ATT SUICIDE", "SUICIDE THREAT", "PSYCH ALERT", "SUIC ALERT") do not appear in the public calls-for-service data. So the public data undercounts behavioral health calls.
   - The public data has no dispatch or arrival times, so it can't support response-time targets.
   - It covers only calls dispatched to BPD. Other law enforcement agencies in the city aren't in it.

---

## Sources

| Dataset | Owner | Rows | Period |
|---|---|---|---|
| 911 Calls for Service 2025 | BPD / Open Baltimore | 2,001,447 | 1 Jan to 31 Dec 2025 |
| 911 Calls for Service 2026 (current year) | BPD / Open Baltimore | 2,066,595 | 1 Jan to 8 Dec 2026 |
| 911 Behavioral Health Diversion | City / Open Baltimore | 2,330 | 16 Jun 2021 to 1 Apr 2026 |
| Consent Decree, *U.S. v. Police Department of Baltimore City*, No. 1:17-cv-00099-JKB (D. Md., filed 12 Jan 2017) | U.S. DOJ | 227 pp. | Text as filed |
| Notice of agreement on the City's Paragraph 97 obligations (ECF No. 643, with Exhibit A) | Monitor (bpdmonitor.com) | 9 pp. | Filed Sept 2023 |
| Twelfth Semiannual Report | Monitor | — | July 2026 (posted Aug 2026) |
| Second Compliance Review & Outcome Assessment: Behavioral Health / Crisis (ECF No. 947) | Monitor | 52 pp. | 1 Dec 2026 (covers Jan 2024 to June 2025) |

**Notes on the data**
- Call times are local wall-clock time.
- 2026 is through 8 December (342 days); where a 2026 figure is annualized, it says so.
- The calls-for-service data records everything BPD logs in its dispatch system, including officer-initiated activity.

---

## 1. What is in the 2025 data

| Category | Records | Share |
|---|---:|---:|
| Officer-initiated or administrative (business checks 682,884; foot patrol 439,021; traffic stops 148,968; warrant service; follow-ups; and so on) | 1,445,650 | 72.2% |
| All other call types (includes 70,706 "911/no voice" calls) | 555,797 | 27.8% |
| **Total** | **2,001,447** | 100% |

The alternative-response analysis uses only the call types below.

## 2. Baltimore call types mapped to SOP tiers

**Group A: eligible by call type (SOP Tier 0 or 1, after the safety screen)**

| Baltimore call type(s) | 2025 | 2026 to 8 Dec | 2026 annualized |
|---|---:|---:|---:|
| CHECK WELL-BEING and variants (WELLNESS CHECK, WELFARE CHECK, WELLCHECK, CHK WELL BEING, and so on) | 20,580 | 20,760 | 22,156 |
| BEHAVIOR CRISIS | 3,740 | 3,759 | 4,012 |
| INTOXICATED PERS | 1,430 | 1,351 | 1,442 |
| LYING IN STREET | 374 | 275 | 293 |
| PANHANDLER | 345 | 303 | 323 |
| **Group A total** | **26,469** | **26,448** | **≈28,200** |

**Group B: eligible only after more questions (SOP Tier 1 or 2, depending on answers)**

| Call type | 2025 | 2026 to 8 Dec |
|---|---:|---:|
| DISORDERLY | 65,725 | 62,504 |
| MISSING PERSON (for example, vulnerable or wandering adults) | 6,739 | 6,901 |
| SQUEEGEE DIST | 2,258 | 962 |
| JUV DISTURBANCE | 988 | 1,117 |
| STREET DISTURB | 881 | 743 |
| LOITERING | 169 | 264 |
| TRESPASSING | 156 | 174 |
| **Group B total** | **76,916** | **72,665** |

**Group C: behavioral health calls where police or EMS lead (SOP Tier 3; the team follows up)**

| Call type | 2025 | 2026 to 8 Dec | Why police or EMS lead |
|---|---:|---:|---|
| OVERDOSE | 3,645 | 2,327 | Advanced life support (ALS) medical need; naloxone |
| EP PAPERS / EP / EMERG PETITION | 1,519 | 1,607 | Maryland law: a peace officer executes an emergency petition. Paragraph 98 also exempts EP situations from diversion. |
| BEHAV CRISIS-VIO | 801 | 670 | Violence |
| NONBREATHING / A | 203 | 190 | ALS |
| BEHAV CRISIS-WEA | 138 | 106 | Weapon |
| ATT SUICIDE-VIOL / ATT SUICIDE-WEAP | 154 | 123 | Violence or weapon |
| **Group C total** | **6,460** | **5,023** | |

Overdose calls dispatched through BPD fell 32% (2026 annualized: 2,483, against 3,645 in 2025). Check this against BCFD EMS overdose data before reading it as a trend.

## 3. When and where Group A calls happen (2025)

- **Volume:** 72.5 a day, with little difference by day of week (Sunday 3,538 up to Thursday 3,901).
- **By hour:** lowest 04:00–06:00, about 1.4 an hour; highest 15:00–17:00, about 4.3 an hour.
- **Share by time window:**

| Window | Share of Group A calls |
|---|---:|
| 08:00–24:00 | 78.7% |
| 07:00–19:00 | 58.5% |
| 10:00–22:00 | 62.1% |
| 00:00–07:00 | 18.4% |

- **By season:** highest in July (2,554), lowest in February (1,898).
- **"Behavior Crisis" alone:** 10.2 a day, peaking 15:00–16:00 at about 0.64 an hour.

| Police district | Group A 2025 | Per day |
|---|---:|---:|
| Northeastern | 4,146 | 11.4 |
| Central | 3,597 | 9.9 |
| Northwestern | 3,163 | 8.7 |
| Southeastern | 3,062 | 8.4 |
| Southern | 3,027 | 8.3 |
| Northern | 2,867 | 7.9 |
| Southwestern | 2,710 | 7.4 |
| Eastern | 2,060 | 5.6 |
| Western | 1,820 | 5.0 |

**Group A by BPD priority:** Low 20,008 (75.6%), Medium 6,288 (23.8%), High 172 (0.6%).

### Staffing estimate

This rests on one assumption: about 75 minutes per call, covering travel, time on scene and documentation. That figure is not in the data.

| Scope | Calls a day | Average teams busy, 08:00–24:00 | Teams busy at the 15:00–17:00 peak | Teams to plan per shift |
|---|---:|---:|---:|---:|
| Phase 1: Behavior Crisis, Intoxicated Person, Lying in Street, Panhandler | 16.1 | about 1 | about 1.5 | 2–3 |
| Phase 2: all of Group A, including well-being checks | 72.5 | about 4.5 | about 5.4 | 7–8 |

## 4. What the diversion pilot shows (June 2021 to April 2026)

**Calls by year**

| 2021 (partial) | 2022 | 2023 | 2024 | 2025 | 2026 (to April) |
|---:|---:|---:|---:|---:|---:|
| 367 | 529 | 446 | 325 | 509 | 154 |

**Response type**

| Response type | Calls | Share |
|---|---:|---:|
| Co-notification (police and/or fire also sent) | 1,075 | 46% |
| Diversion | 581 | 25% |
| Unable to divert | 357 | 15% |
| Escalated diversion | 313 | 13% |
| Other | 4 | <1% |

**Agencies involved**

| Agencies | Calls |
|---|---:|
| BCRI alone | 774 |
| BCRI + BCFD + BPD | 722 |
| BCRI + BCFD | 604 |
| BCRI + BPD | 224 |

- **Eligible by call type:** 1,403 yes, 927 no. The dataset's "eligible by 911 narrative" field is "no" on every record, so that field doesn't appear to be used.
- **How BCRI closed calls:**

| Outcome | Calls |
|---|---:|
| Resolved by phone (support, information or a safety plan) | 1,009 |
| Call failed or was interrupted | 293 |
| Police called or emergency petition | 275 |
| Other | 259 |
| Referred to a mobile crisis team | 213 |
| EMS | 155 |
| No disposition recorded | 126 |

- **Mobile crisis team:**

| Outcome | Calls |
|---|---:|
| Handled on the hotline, no team needed | 772 |
| Team not dispatched | 468 |
| Caller declined the team | 232 |
| Team responded | 163 (7%) |
| No team available | 52 |
| Other or unknown | 643 |

- **Length of the BCRI phone call:** median 6 minutes; 75th percentile 11; 90th percentile 18 (based on the 1,667 records that have a length).
- **Caller declined BCRI:** 58 (2.5%). **A police report was written:** 286 (12.3%).
- **What the calls came in as:** fire/EMS call types were mostly PSYCH ALERT (472), SUICIDE THREAT (294), SUIC ALERT (230) and SUIC INTENT (117). Police call types were mostly DIVERSION NOTIFY (130), BEHAVIOR CRISIS (98) and BEHAV CRISIS-VIO (91).

**What this means for the SOP**
1. Tier 0, the phone path, works: 43% of pilot calls were resolved by phone, and the median call was 6 minutes.
2. Under the pilot, in-person non-police response was rare. A mobile team responded in only 7% of calls, and "no team available" or "not dispatched" covered 22%. A city-run in-person team is the gap Tier 1 fills.
3. 13% of calls were "escalated diversion" and 12% ended with police called or an emergency petition. Plan for upgrades: the SOP's upgrade rules in Section 8.1 are needed.
4. The "failed or interrupted" (13%) and "no disposition" (5%) rates are data-quality targets for the KPIs in SOP Section 9.4.

## 5. Consent Decree text that applies to this SOP

From the decree as filed, Section VI, "Responding to and Interacting with People with Behavioral Health Disabilities or in Crisis":

| Paragraph | What it requires (from the filed text) | Where the SOP uses it |
|---|---|---|
| **96** | BPD responds to people with behavioral health disabilities or in crisis in a way that respects civil rights, connects them to the behavioral health system, and decreases "inappropriate criminal justice involvement." | Purpose |
| **97** | "The City will coordinate with the Collaborative Planning and Implementation Committee ('CPIC') to conduct an assessment to identify gaps in the behavioral health service system, recommend solutions, and assist with implementation…". **The 2023 agreement (ECF No. 643)** defines "assist with implementation" as seven duties: (1) a 24/7 911 diversion program, with 911 access to a behavioral health specialist, operator protocols and training, connection to non-BPD responders, 988 promotion and a public dashboard; (2) mobile crisis teams with peers, working toward 24/7 and face-to-face response on average within 1 hour; (3) peer support funding; (4) housing and 24/7 homeless outreach; (5) sentinel event review; (6) multi-agency QA/QI with semiannual random behavioral health CAD audits; (7) a revised City–BPD–BCFD–BHSB MOU. | The whole SOP: 24/7 diversion (Scope), ART as a non-BPD responder (Tier 1), Tier 0 and mobile crisis, QA audits (Section 11), dashboard (Section 9.4), MOHS and BHSB roles |
| **98** | BPD's policy will set "a preference for the least police-involved response possible consistent with public safety"; except where an emergency petition is involved, BPD "will divert people with Behavioral Health Disabilities or in crisis to the Behavioral Health service system rather than jail or a hospital emergency room whenever appropriate." | Triage tiers; emergency-petition exclusion |
| **99** | Crisis status can be identified from self-report, witnesses or informants to dispatch, prior knowledge, or observation. | Screening questions |
| **110 / 119–120** | CIT officers available at all times and in all districts; an annual Crisis Intervention Plan that analyzes whether call-takers and dispatchers respond appropriately. | Tier 2 co-response with CIT officers; annual review |
| **113** | All BPD dispatchers and supervisors receive crisis intervention training. | Training requirements |
| **114** | Dispatch protocols are revised with input from the CPIC, the Monitor and DOJ; "calls related to crises that do not necessitate a police response will be sent to other crisis services, such as a Mobile Crisis Team." When police are needed, dispatchers make "all reasonable efforts" to send a CIT officer. | Core legal basis for diverting calls to the team and to 988 |
| **121–122** | Collect, analyze and report behavioral health / crisis status data, including on calls for service. | Documentation fields and KPIs |

**Where compliance stands (Monitor):**
- **Police (Section VI, the parts within BPD's control):** initial compliance with all provisions (ECF No. 947, 1 Dec 2026).
  - 27% of patrol officers are CIT-trained, against a 20% need.
  - In sampled behavioral health incidents, 66–75% ended in an emergency petition and about 4% in arrest.
  - EMS co-responded on 50–61%; a mobile crisis team on 0–4.3%; 2–9% ended in a community referral.
- **City (Para. 97):** a separate assessment is pending.
  - The July 2026 report says behavioral health 911 calls fell when 988 was promoted but are now rising again, while 988 calls keep growing.
  - The City has added clinicians at the 911 center.
  - Mobile crisis teams sometimes miss their response-time target.
  - 24/7 homeless outreach with a dedicated line for officers is being set up.

**Still to verify:** the decree quotes are from the decree as filed in 2017. The Law Department must confirm whether any paragraph has since been modified, found in compliance, or terminated, and which deliverables the Monitor has approved.

## 6. Law enforcement and partner agencies

| Agency | In this data? | What the SOP needs from it |
|---|---|---|
| Baltimore Police Department (BPD) | Yes: all 911 calls-for-service records; also in pilot records | Tier 2 and 3 response; CIT officers; hand-offs to the team |
| Baltimore City Fire Department (BCFD) EMS | Pilot records only (1,329 pilot calls involved BCFD) | EMS lead on overdose and ALS calls; medical direction for naloxone |
| Baltimore Crisis Response, Inc. (BCRI) | Pilot records (2,325 calls) | The pilot's crisis line and mobile crisis partner; Tier 0 transfer path. **Verify:** whether BCRI is still the current 988 / mobile crisis provider. |
| Baltimore City Sheriff's Office | No; the data has only Sheriff district boundaries | Serves emergency petition papers and court orders. **Verify:** its role on "EP PAPERS" calls (1,356 in 2025). |
| Other law enforcement agencies in the city: Baltimore City School Police, MTA Police, Maryland Transportation Authority Police, and university police departments | No: they don't dispatch through BPD's system, or their data isn't public | **Verify:** which of them send crisis calls to the 911 center. Draft referral or MOU language so their crisis calls can reach the team. |
| Mayor's Office of Homeless Services | No | Housing navigation hand-offs (relevant to the Lying in Street and Panhandler call types) |

## 7. Data the SOP still needs from the 911 center (not public)

1. **Dispatch, en-route, arrival and clear times** for each call type, to set response-time targets (SOP 7.3).
2. **The full list of call types, including suicide and psychiatric codes** that the public data leaves out (see "Bottom line" item 6), to finish the tier mapping.
3. **Call narratives or screening flags**, to split "Disorderly" and "Missing Person" into Tier 1 and Tier 2. The pilot's narrative-eligibility field is never used.
4. **Call volumes from 988 and BCRI** that never reach 911.
5. **Data from BCFD on overdose and "psych" call types**, to check the overdose trend and find EMS-origin diversions.
