# SOP: 911 Call Diversion to the Alternative Response Division

| Field | Value |
|---|---|
| SOP number | AR-SOP-001 [ASSUMPTION: numbering scheme] |
| Owner | Division Director, Alternative Response |
| Partner owners | Emergency Communications Center (ECC) Director; BPD Patrol / Crisis Intervention Team (CIT) Coordinator; Baltimore City Fire Department (BCFD) EMS Medical Director |
| Status | DRAFT for review. Not in effect until the approval block (Section 13) is signed. |
| Version | 0.3 (draft): adds the City's Para. 97 obligations (ECF No. 643) and Monitor findings through 1 Dec 2026, on top of v0.2's Baltimore 911 data and decree text |
| Data baseline | `alternative-response/data/baltimore-911-baseline.md` (sources, methods and figures cited in this SOP) |
| Effective date | ____ / ____ / ______ |
| Review date | 6 months after effective date, then every 12 months (see Section 12) |

> **How to read this document.** **[ASSUMPTION]** marks a working value chosen to make the SOP usable now; replace it with the locally agreed value. **[VERIFY]** marks a fact, code, legal point or source text that must be confirmed by the named owner before adoption. All examples use synthetic data.

---

## 1. Purpose

This SOP sets out how calls to Baltimore 911 that are suitable for a non-law-enforcement response are identified, screened, triaged and routed so that:

1. Residents in behavioral health, substance use, or basic-needs crisis get the **right responder the first time**: a trained alternative response team, a crisis line, a co-response, or police/EMS.
2. Police involvement in calls where police are not needed goes down, **without** lowering resident or responder safety.
3. Every diverted call produces consistent data for performance management, consent decree reporting, and quality improvement.

### 1.1 Policy anchors

| Anchor | How this SOP serves it | Status of source text |
|---|---|---|
| **Consent Decree, Paragraphs 98 and 114** (*United States v. Police Department of Baltimore City et al.*, No. 1:17-cv-00099-JKB, D. Md., filed 12 Jan 2017) | Para. 98 requires "a preference for the least police-involved response possible consistent with public safety" and, except in Emergency Petition situations, diversion to the behavioral health system "rather than jail or a hospital emergency room whenever appropriate." Para. 114 requires that "calls related to crises that do not necessitate a police response will be sent to other crisis services, such as a Mobile Crisis Team," and that dispatchers make "all reasonable efforts" to send a CIT officer when police are needed. These two paragraphs are the legal basis for Tiers 0–2 and the EP exclusion. | Quoted from the decree as filed. **[VERIFY: Law Department to confirm whether either paragraph has been modified, found in compliance or terminated since 2017, and which Monitor-approved dispatch policy implements Para. 114.]** |
| **Consent Decree, Paragraph 97**, as defined by the City–DOJ agreement filed 25 Sept 2023 (ECF No. 643, Exhibit A); this is the paragraph the Division Director job description cites | Para. 97 began as a gap assessment (published Dec 2019; Implementation Plan approved by the Monitor 18 July 2022). The 2023 agreement defines what the City must now do, and the Monitor assesses the City against it. Duties this SOP carries out: **(1)** a 9-1-1 diversion program **operating 24/7** that sends appropriate behavioral health calls and on-scene police contacts to a behavioral health crisis response instead of police. That includes enough qualified 911 staff with access to a behavioral health specialist, screening protocols and training for 911 operators, the ability to connect callers to non-BPD responders, promotion of 988, and a **public dashboard** of diverted and non-diverted behavioral health emergencies. **(2)** Mobile crisis teams with peer support, working toward 24/7 coverage and **face-to-face response on average within one hour** of referral. **(4)** 24/7 homeless outreach that police, EMS and hospitals can reach. **(5)** Sentinel event review. **(6)** A multi-agency QA/QI process with a **semiannual random audit of behavioral health CAD incidents**. **(7)** A revised MOU among the City (including BPD and BCFD) and Behavioral Health System Baltimore (BHSB). | From the filed agreement. The Monitor has said a separate "Paragraph 97 Report" assessing the City's compliance is coming (Twelfth Semiannual Report, July 2026; Second Crisis Intervention Assessment, ECF No. 947, 1 Dec 2026). **[VERIFY: Law Department to confirm the final assessment method and any later amendments.]** |
| **Consent Decree, Paragraphs 99, 110, 113, 119–122** | Para. 99: crisis can be identified from caller, witness or informant information given to dispatch (basis for the screening script). Paras. 110 and 119–120: CIT officers available in all districts at all times, and an annual review of how call-takers and dispatchers handle crisis calls (Tier 2 co-response; Section 11). Para. 113: crisis training for all dispatchers and supervisors (Section 11A). Paras. 121–122: collect and report behavioral health / crisis data, including on calls for service (Section 9). | Quoted or summarized from the decree as filed. **[VERIFY: current compliance status with the Monitor.]** |
| **Violence Prevention Strategy** | Frees police capacity for violent and high-risk calls; links residents at elevated risk of violence (victims, those in conflict) to community violence intervention and services. | **[VERIFY: current strategy title, edition and the specific pillar/goal this SOP maps to.]** |
| **Overdose Response Strategic Plan** | Puts naloxone-carrying, harm-reduction-trained responders on overdose-adjacent and substance-use calls; creates warm hand-offs to treatment, including buprenorphine induction pathways. | **[VERIFY: current plan edition and the objective numbers to cite.]** |
| **Department vision / Executive Director priorities** | Right response, equity, and measurable outcomes. | **[VERIFY: current priority statement from the Executive Director.]** |

Evidence base informing the design (for context, not as binding standards): SAMHSA *National Guidelines for Behavioral Health Crisis Care* (2020) and 988 integration guidance; CAHOOTS (Eugene, OR); Denver STAR; Albuquerque Community Safety. Local differences (call volume, geography, partner capacity) mean these models are reference points, not templates.

---

## 2. Scope

**In scope**
- All calls received by the Baltimore City ECC (911 and the non-emergency line [VERIFY: whether 311 or a separate non-emergency number routes through this protocol]) that meet any screening trigger in Section 5.
- Calls handed to the ECC by BPD or BCFD units in the field requesting an alternative response team (ART) hand-off.
- All Alternative Response Division staff, ECC call-takers and dispatchers, and BPD/BCFD units interacting with ART on a call.

**Out of scope**
- Calls originating directly on 988 that never touch 911 (governed by the 988 center's own protocols and the 988–911 interoperability agreement [VERIFY: whether a signed agreement exists]).
- Involuntary emergency petitions (EP) under Maryland law. ART staff do **not** initiate or execute EPs; they request the appropriate authority (Section 8.4). [VERIFY: Law Department to confirm which ART job classes, if any, may act as petitioners under Md. Code, Health–General § 10-622.]
- Planned/scheduled outreach not triggered by a 911 call.

**Service hours / geography:** The **diversion program runs 24/7**, as the Para. 97 agreement requires: ECC screening, the ART Desk clinician, Tier 0 transfers to 988, and mobile crisis referral are always available. **ART field units** start 7 days a week, **08:00–24:00**, citywide, and expand toward 24/7 as volume and staffing allow. This window is based on 2025 BPD data: 78.7% of call types eligible for ART (Section 5.4, Group A) arrived between 08:00 and midnight, volume was nearly flat across days of the week, and the peak was 15:00–17:00 (about 4.3 calls an hour). Overnight (00:00–07:00, 18.4% of eligible calls), Tier 1 calls go to the 988 / mobile crisis path (Section 6.3, row 10), held to the Para. 97 target of face-to-face response on average within one hour, or are handled as Tier 2 with a CIT officer.

**Phased rollout (from 2025 volumes):**
- **Phase 1:** BEHAVIOR CRISIS, INTOXICATED PERS, LYING IN STREET and PANHANDLER calls, about 5,900 a year (16 a day). Plan 2–3 ART units per shift.
- **Phase 2:** add well-being checks and the other Group A types, about 26,500 a year (72.5 a day). Plan 7–8 units at the 15:00–17:00 peak.
- **Phase 3:** Group B types (for example DISORDERLY, MISSING PERSON) once ECC narrative screening is in place.

Unit counts assume about 75 minutes per call for travel, scene time and documentation. [ASSUMPTION: replace with measured ART handling time after 90 days.] Districts with the most eligible calls in 2025 were Northeastern (11.4 a day), Central (9.9) and Northwestern (8.7); stage units there first.

---

## 3. Definitions

| Term | Meaning in this SOP |
|---|---|
| **ART** | Alternative Response Team. A two-person non-law-enforcement unit [ASSUMPTION: one behavioral health clinician or crisis counselor + one peer recovery specialist or EMT] dispatched by the ECC. |
| **ECC** | Baltimore City Emergency Communications Center (911 / Public Safety Answering Point). [VERIFY: current organizational home and formal name.] |
| **CAD** | Computer-Aided Dispatch system used by the ECC. |
| **Call-taker** | ECC staff member who answers the call and runs the screening script. |
| **Dispatcher** | ECC staff member who assigns units. May be the same person as the call-taker on some consoles. |
| **ART Desk / Clinician-in-ECC** | [ASSUMPTION] A behavioral health clinician embedded in or virtually linked to the ECC who can take a warm transfer for further triage and authorize Tier 1 dispatch on borderline calls. |
| **988 / Crisis line** | The 988 Suicide & Crisis Lifeline call center serving Baltimore [VERIFY: current operator and direct transfer number/trunk], plus any regional crisis hotline. In the City's 911 Behavioral Health Diversion pilot (June 2021 to April 2026), Baltimore Crisis Response, Inc. (BCRI) took the diverted calls: 43% were resolved by phone, with a median call of 6 minutes. |
| **Mobile crisis team (MCT)** | The behavioral health system's mobile crisis service dispatched by the 988/crisis center. [VERIFY: provider and dispatch arrangement.] |
| **Co-response** | ART and police (preferably a CIT-trained officer) and/or EMS dispatched together, with police/EMS present for safety or medical need and ART leading engagement once the scene is safe. |
| **Warm hand-off** | A live, person-to-person transfer (in person, phone or video) where the receiving provider accepts the client before ART leaves. A pamphlet or phone number alone is a **referral**, not a warm hand-off. |
| **Upgrade / Downgrade** | Changing a call's tier mid-response because new information raises or lowers risk. |
| **ALS / BLS** | Advanced / Basic Life Support levels of EMS care. |
| **PHI / SUD record** | Protected health information under HIPAA; substance use disorder treatment records protected by 42 CFR Part 2. |
| **Minimum necessary** | Sharing only the least information needed for the receiving party's legitimate purpose. |

---

## 4. Roles and Responsibilities

| Role | Responsibilities under this SOP |
|---|---|
| **Division Director, Alternative Response** | Owns the SOP; staffing and coverage; partner agreements; QA program; monthly KPI report; escalates policy questions to the Executive Director. |
| **Executive Director, Dept. of Neighborhood Safety** [VERIFY: department name] | Approves the SOP and any change to eligibility criteria; final internal escalation point. |
| **ECC Director / Operations Manager** | Implements the screening script and CAD codes; trains call-takers; ensures CAD data feed to ART; co-chairs the monthly triage review. |
| **ECC Call-taker** | Runs the safety-first screening (Section 5); assigns the tier per the decision table (Section 6); documents answers and disposition in CAD. |
| **ECC Dispatcher** | Dispatches the correct unit(s); monitors ART status timers; processes upgrade/downgrade requests immediately. |
| **ART Desk Clinician** [ASSUMPTION] | Takes warm transfers for borderline calls; approves Tier 1 on "Unsure" screens; provides phone de-escalation while units are en route. |
| **ART Field Supervisor** | Real-time supervision of ART units; approves scene departures without resolution; first call for responder safety concerns; reviews every upgrade and every critical incident within the shift. |
| **ART Responders** | Respond, assess scene safety, deliver on-scene services, complete warm hand-offs, document, and request upgrade when criteria are met. |
| **BPD Patrol / CIT Officers** | Respond to Tier 2 and Tier 3; secure scene; hand off to ART when criteria in Section 8.3 are met; never use ART as a substitute for a required law enforcement action. Governed by BPD Policy 712, *Crisis Intervention Program* (published 7 July 2025), and the BPD Crisis Intervention Plan (revised October 2025). In the Monitor's samples (ECF No. 947, 1 Dec 2026), a mobile crisis team was on scene in 0–4% of police behavioral health incidents and 2–9% ended in a community referral. The Monitor stresses that officers must make 988 / mobile crisis referrals when appropriate under Paras. 98 and 114. Police-to-ART hand-offs (Section 8.3, `ARHO`) are this SOP's route for those referrals. |
| **BCFD EMS** | Medical response and transport; co-respond on Tier 2 medical-plus-behavioral calls; medical direction on the naloxone protocol. BCFD was involved in 1,329 of 2,330 pilot diversion calls. |
| **Baltimore City Sheriff's Office** | Serves emergency petition (EP) papers and court orders. BPD logged 1,356 "EP PAPERS" calls in 2025. These stay Tier 3; ART may be asked for follow-up once the order is executed. [VERIFY: Sheriff vs. BPD role on EP service, and a follow-up referral channel.] |
| **Other law enforcement agencies in Baltimore City** (for example Baltimore City School Police, MTA Police, Maryland Transportation Authority Police, university police departments) | Their crisis calls do not appear in the public BPD calls-for-service data. Where they contact the ECC, the same screening and tiers apply. [VERIFY: which agencies dispatch through the ECC; draft referral or MOU language so their crisis calls can reach ART.] |
| **988 / Crisis Center** | Accepts transfers for phone-resolvable crisis calls; dispatches mobile crisis where applicable; transfers back to 911 when imminent risk emerges. |
| **Mayor's Office of Homeless Services (MOHS)** | Receives housing navigation referrals; provides shelter/bed availability information to ART. Under the Para. 97 agreement, the City is setting up 24/7 homeless outreach reachable by police, EMS and hospitals; the Monitor reported (July 2026) that a dedicated phone number for officers is planned. [VERIFY: referral channel, hours and whether the 24/7 line is live.] |
| **Behavioral Health System Baltimore (BHSB)** | The City's behavioral health system manager. Holds the mobile crisis contracts (with BCRI) and is party to the Para. 97 MOU among the City, BPD, BCFD and BHSB. [VERIFY: MOU status and ART's place in it.] |
| **Baltimore City Behavioral Health Collaborative** (formerly the CPIC) | Receives QA/QI gap findings and advocates for resources (Para. 97 agreement, item 6). The Division Director reports ART data and gaps to it. |
| **City Law Department** | Reviews legal sections (EP, consent, duty-to-warn, data sharing) and signs off. |
| **Data & QA Analyst (ART)** | Maintains data dictionary, runs data quality checks, produces KPI dashboards, prepares cases for QA review. |

---

## 5. Call-Taker Screening

### 5.1 Principles
- **Safety questions come first.** Any "yes" to a safety screen (S1–S5) stops diversion screening and routes to Tier 3 (or Tier 2 if criteria allow).
- Use plain language. Do not use clinical labels with the caller ("Is he psychotic?"). Ask about behavior.
- If the caller is the person in crisis, speak **to** them, not about them. Stay on the line if they are at risk.
- Use the language line for non-English callers and TTY/text-to-911 as needed. Do not let language barriers push a call to a police response by default.
- If you are unsure, **warm-transfer to the ART Desk** (or the supervisor if the desk is unstaffed). "Unsure" is never a reason by itself to send police alone.

### 5.2 Scripted screening questions

Read the questions in order. Record each answer in the CAD screening fields (Section 9.1) as **Y / N / Unknown**.

**Part A: Location and callback (standard ECC intake)**
- A1. "What is the address of the emergency?"
- A2. "What is the phone number you're calling from?"
- A3. "Tell me exactly what happened."

**Part B: Safety screen (any YES → stop, go to Section 6 Tier 3 / Tier 2 rules)**

| # | Question (read as written) | If YES |
|---|---|---|
| S1 | "Does anyone there have a gun, knife, or any other weapon, or are they threatening to use one?" | Tier 3 |
| S2 | "Is anyone hurting someone else right now, or threatening to hurt someone right now?" | Tier 3 |
| S3 | "Is anyone hurting themselves right now, or have they already done something to hurt themselves, like taking pills or cutting?" | Tier 3 with EMS (or Tier 2 if no weapon and person allows contact; see table) |
| S4 | "Is anyone unconscious, not breathing normally, having a seizure, bleeding badly, or having chest pain?" | EMS-lead (Tier 3 medical). If suspected overdose, see S4a. |
| S4a | "Do you think they may have taken drugs or too much medication? Do you have Narcan (naloxone)?" | EMS-lead; give naloxone + rescue-breathing instructions per ECC medical protocol; ART may be added as Tier 2 support for post-reversal engagement. |
| S5 | "Is a crime happening right now, or did someone just break in, rob, or attack someone?" | Tier 3 |

**Part C: Need screen (if all of Part B is NO)**

| # | Question | Purpose |
|---|---|---|
| N1 | "Who needs help? Are they with you now?" | Identify subject, whether caller is subject |
| N2 | "What are they doing or saying that worries you?" | Behavioral description |
| N3 | "Has the person talked about wanting to die or kill themselves?" If yes: "Have they said how or when?" | Suicide risk; plan/means → upgrade consideration |
| N4 | "Do they seem confused, very upset, hearing or seeing things others don't, or not making sense?" | Behavioral health indicator |
| N5 | "Do they seem drunk or high? Do you know what they took?" | Substance use indicator; overdose risk |
| N6 | "Does the person have a place to stay tonight? Are they outside in the cold or heat?" | Housing / exposure need |
| N7 | "Is the person willing to talk to a counselor or a crisis worker, either on the phone or in person?" | Engagement / 988 suitability |
| N8 | "Has anything like this happened before? Do you know if they see a doctor or counselor?" | Context (do not require details) |
| N9 | "Are there any animals, other people, or anything at the location our team should know about for safety?" | Scene safety for ART |
| N10 | "Is the person a child or teenager?" If yes: "Is a parent or guardian there?" | Youth path [VERIFY: youth mobile crisis provider] |

**Part D: Closing instructions to caller (Tier 1 / Tier 2)**
- "I'm sending a crisis response team. They are trained counselors, not police." (Tier 1)
- "I'm sending a crisis team along with [an officer / an ambulance] to make sure everyone is safe." (Tier 2)
- "If anything changes — if anyone gets a weapon or gets hurt — call 911 back right away."
- "Can you stay where you are and keep your phone on? The team may call you when they're close."

### 5.3 Placeholder CAD codes

All codes below are placeholders. **[VERIFY: ECC CAD administrator to assign final nature codes, priority values and disposition codes, and confirm they do not collide with existing codes.]**

**Nature (call-type) codes**

| Placeholder code | Description |
|---|---|
| `ARBH` | Behavioral health crisis, no safety flags |
| `ARWC` | Welfare check, non-medical, no safety flags |
| `ARSU` | Intoxicated / substance use, conscious, breathing, no safety flags |
| `ARHN` | Unhoused person needing services / exposure risk |
| `ARSI` | Suicidal ideation, no plan or means at hand, no self-harm in progress |
| `ARCO` | Co-response (ART + police and/or EMS) |
| `ARHO` | Field hand-off request from police/EMS to ART |
| `AR988` | Transferred to 988 / crisis line |

**Disposition codes (closed by ART or ECC)**

| Placeholder code | Disposition |
|---|---|
| `AR-R1` | Resolved on scene, no referral needed |
| `AR-R2` | Resolved on scene with referral (non-warm) |
| `AR-WH` | Warm hand-off completed (specify receiving partner) |
| `AR-TX` | Voluntary transport by ART to service location |
| `AR-EMS` | Transferred to EMS / ED |
| `AR-UPG` | Upgraded to police (specify reason code) |
| `AR-DNG` | Downgraded / handed off from police to ART |
| `AR-GOA` | Gone on arrival / unable to locate |
| `AR-REF` | Client declined services |
| `AR-988C` | 988 transfer completed (caller connected) |
| `AR-988F` | 988 transfer failed; returned to 911 queue |
| `AR-CAN` | Cancelled before arrival (reason required) |

### 5.4 Existing Baltimore call types mapped to tiers (2025 volumes)

These are the call types already used in BPD calls-for-service data (Open Baltimore), with 2025 counts. The new `AR` codes above are added alongside them. The tier still depends on the screening answers; the call type only says which calls are screened for ART.

| Group | Existing call type(s) | 2025 calls | Default path under this SOP |
|---|---|---:|---|
| **A: eligible by call type** | CHECK WELL-BEING (and variants: WELLNESS CHECK, WELFARE CHECK, WELLCHECK, CHK WELL BEING) | 20,580 | Screen → Tier 1 (`ARWC`) if all safety screens are NO |
| A | BEHAVIOR CRISIS | 3,740 | Screen → Tier 0 or 1 (`ARBH` / `AR988`) |
| A | INTOXICATED PERS | 1,430 | Screen → Tier 1 (`ARSU`); Tier 2 with EMS if unable to care for self |
| A | LYING IN STREET | 374 | Screen → Tier 1 (`ARHN`); EMS if not alert or breathing abnormally |
| A | PANHANDLER | 345 | Tier 1 (`ARHN`) |
| **B: eligible after more questions** | DISORDERLY | 65,725 | Tier 1 or 2 only if the narrative points to a behavioral health need with no violence; otherwise police |
| B | MISSING PERSON | 6,739 | Police lead; ART supports for wandering or vulnerable adults |
| B | SQUEEGEE DIST, JUV DISTURBANCE, STREET DISTURB, LOITERING, TRESPASSING | 4,452 | Screen; Tier 1 or 2 where there is no crime in progress |
| **C: behavioral health, police/EMS lead** | OVERDOSE; NONBREATHING / A | 3,848 | Tier 3, EMS lead; ART follow-up for harm reduction |
| C | EP PAPERS, EP, EMERG PETITION | 1,519 | Tier 3 (excluded by Para. 98) |
| C | BEHAV CRISIS-VIO, BEHAV CRISIS-WEA, ATT SUICIDE-VIOL, ATT SUICIDE-WEAP | 1,093 | Tier 3; Tier 2 or hand-off once the scene is safe |

**Data gap:** call types seen in the diversion pilot (ATT SUICIDE, SUICIDE THREAT, SUIC ALERT, SUIC INTENT, PSYCH ALERT, DIVERSION NOTIFY) do not appear in the public calls-for-service data. **[VERIFY: ECC to supply the full internal call-type list so those types can be mapped; Tier 0 / `ARSI` likely applies to many of them.]**

---

## 6. Triage Decision Table and Response Tiers

### 6.1 Tier definitions

| Tier | Who responds | Use when |
|---|---|---|
| **Tier 0 — 988 / Crisis line transfer** | 988 call center counselor (phone); may dispatch mobile crisis | Caller (or subject on the line) is in emotional distress, is safe, consents to talk, and needs support that can be delivered by phone. No in-person need. |
| **Tier 1 — ART only** | Alternative Response Team | Behavioral health, substance use, welfare or basic-needs call; **all** safety screens NO; no ALS medical need; in-person help needed. |
| **Tier 2 — Co-response** | ART + police (CIT preferred) and/or EMS | A behavioral health need **plus** one specific risk factor that needs police or EMS presence but not police/EMS lead (see table). ART leads engagement once scene is declared safe. |
| **Tier 3 — Police / EMS lead** | BPD and/or BCFD EMS; ART may be requested later | Any exclusion criterion is present. Police/EMS may request ART after the scene is secured (Section 8.3). |

### 6.2 Exclusion criteria (automatic Tier 3)
Any one of these **excludes** Tier 0 and Tier 1:
1. Weapon present, reported, or threatened (S1 = YES).
2. Violence in progress or threatened imminently toward others (S2 = YES).
3. Self-harm in progress or completed with injury, or suicide attempt with means in hand (S3 = YES with means/injury).
4. Medical emergency needing ALS: unconscious, not breathing normally, seizure, major bleeding, chest pain, suspected overdose with altered breathing (S4 = YES).
5. Crime in progress or just occurred with suspect on scene (S5 = YES).
6. Known premise/officer-safety hazard flag at the address in CAD. [VERIFY: whether CAD premise flags are available to call-takers and the policy on their use, given equity concerns about stale flags.]
7. Caller reports the person is attempting to drive a vehicle while impaired or is on a roadway/bridge/rooftop.
8. Court order execution, warrant service or custody dispute requiring law enforcement.

### 6.3 Decision table

Read top to bottom. **The first row that matches decides the tier.**

| # | Condition(s) | Tier | CAD nature | Notes |
|---|---|---|---|---|
| 1 | Any of S1, S2, S5 = YES, or exclusion 6–8 | **3 (Police lead)** | Existing police code | Note behavioral-health indicators in CAD so CIT can be requested. |
| 2 | S4 = YES (ALS need), including suspected overdose with breathing problems | **3 (EMS lead)** | Existing EMS code | Give naloxone/CPR instructions. Add ART as Tier 2 support if behavioral or SUD follow-up is likely [ASSUMPTION]. |
| 3 | S3 = YES with injury or means in hand | **3 (EMS + police)** | Existing codes | ART notified for follow-up. |
| 4 | N3 = suicidal ideation **with** plan and means accessible, no attempt in progress, no weapon | **2 (ART + police CIT; EMS staged)** | `ARCO` | Police stage nearby; ART leads contact if scene safe. |
| 5 | Subject intoxicated, conscious and breathing, but unable to walk or care for self, or BLS-level injury | **2 (ART + EMS BLS)** | `ARCO` | — |
| 6 | Unknown answers to S1 or S2 that the caller cannot resolve, but strong behavioral health indicators | **2 (ART + police)**, or warm transfer to ART Desk to resolve | `ARCO` | Do not default to police-only on "unknown." |
| 7 | Prior documented violence toward responders at the address in the last [ASSUMPTION: 12] months, all current screens NO | **2 (ART + police staged)** | `ARCO` | Supervisor may downgrade to Tier 1 after review. |
| 8 | All safety screens NO; caller/subject safe, consents to phone support, no in-person need | **0 (988 transfer)** | `AR988` | Warm transfer; stay on line until 988 answers (Section 7.4). |
| 9 | All safety screens NO; behavioral health, SUD, welfare check, or basic needs; in-person help needed | **1 (ART only)** | `ARBH` / `ARWC` / `ARSU` / `ARHN` / `ARSI` | — |
| 10 | Tier 1 match but ART unavailable (outside hours or no unit within [ASSUMPTION: 30] min) | **0 (988 / mobile crisis)** if suitable; else **2** | `AR988` / `ARCO` | Record "ART unavailable" reason code for capacity KPI. |
| 11 | Youth subject (N10) meeting Tier 1 | **1** with youth-trained ART if available, or youth mobile crisis | `ARBH` + youth flag | [VERIFY: youth consent and guardian notification rules with Law Department.] |

### 6.4 Example call types (synthetic)

| Example | Likely tier |
|---|---|
| Neighbor reports a man talking loudly to himself at a bus stop, not threatening anyone. | Tier 1 |
| Adult daughter says her mother with dementia wandered from home and is found confused at a corner store. | Tier 1 (EMS if injured) |
| Caller says she "can't stop crying," is home alone, is safe, wants to talk to someone. | Tier 0 (988) |
| Store manager reports a person asleep in the vestibule, breathing, will not leave, cold night. | Tier 1 (`ARHN`) |
| Man says he has pills in his hand and is going to take them all. | Tier 3 EMS + police; ART notified |
| Roommate reports a person in mental health crisis breaking dishes; no weapon seen; no one hurt. | Tier 2 |
| Person found unresponsive, blue lips, in alley. | Tier 3 EMS; naloxone instructions |

---

## 7. Procedure Steps

### 7.1 Call intake and screening (ECC)
1. Answer the call; run ECC standard intake (A1–A3).
2. Run safety screen S1–S5. On any YES, apply the decision table rows 1–3 and dispatch immediately. Do not continue diversion screening if it delays a Tier 3 dispatch.
3. If all NO, run need screen N1–N10.
4. Apply the decision table (Section 6.3). Record the matching row number in CAD field `AR_TRIAGE_ROW` [VERIFY field name].
5. If unsure, warm-transfer to the ART Desk Clinician. Target: ART Desk answers within [ASSUMPTION: 60 seconds]; if not answered, call-taker assigns the more protective tier (Tier 2) and notes "ART Desk unavailable."
6. Give caller closing instructions (Part D).

### 7.2 Dispatch (ECC)
1. Assign the nearest available ART unit for Tier 1/Tier 2 via CAD. Include screening answers, triage row, and any scene-safety notes (N9) in the dispatch narrative.
2. For Tier 2, dispatch police/EMS on the same incident number, flagged `ARCO`, and tell all units who will lead engagement.
3. If no ART unit can arrive within the target time, follow decision table row 10.
4. Start CAD timers: dispatch, en route, on scene, clear.

### 7.3 Target response times

All targets are **[ASSUMPTION]** pending capacity modeling and agreement with the ECC; set final values after 90 days of baseline data. The public BPD calls-for-service data has no dispatch, arrival or clear times, so these targets cannot yet be checked against current police response times for the same call types. **[VERIFY: ECC to provide 2025 dispatch-to-arrival times for the Section 5.4 call types.]** Of the eligible calls in 2025, BPD coded 75.6% "Low" and 23.8% "Medium" priority; ART targets should beat the current police response for those priorities.

| Interval | Tier 1 target | Tier 2 target |
|---|---|---|
| Call answer → tier assigned | ≤ 3 min (90th percentile) | ≤ 2 min |
| Tier assigned → unit dispatched | ≤ 2 min | ≤ 1 min |
| Dispatch → ART arrival | ≤ 20 min median; ≤ 30 min 90th percentile | ≤ 15 min median (police/EMS per their own standards) |
| 988 transfer → counselor answers | ≤ 60 sec | n/a |

### 7.4 988 / crisis-line transfer (Tier 0)
1. Tell the caller: "I'm going to connect you with a crisis counselor who can talk with you now. I'll stay on until they pick up."
2. Conference-transfer to 988 via the designated trunk/line [VERIFY number and technical method].
3. Give the 988 counselor a brief summary (minimum necessary: callback number, location, reason for call, safety screen all NO).
4. Remain on the line until the counselor confirms they have the caller. Then disconnect and close CAD with `AR-988C`.
5. If 988 does not answer within [ASSUMPTION: 2 minutes] or the caller declines, reassess: offer Tier 1 dispatch, or close per caller wishes if no risk; record `AR-988F`.
6. 988 transfers back to 911 any call where imminent risk emerges; ECC treats these as new Tier 3 calls. [VERIFY: reciprocal protocol in the 988–911 agreement.]

### 7.5 ART en route
1. ART acknowledges dispatch in CAD/mobile data terminal and marks en route.
2. Review dispatch narrative; call the caller (if appropriate) when [ASSUMPTION: ~5 min] out to update information and ask about safety.
3. If en-route information meets an exclusion criterion, request an upgrade (Section 8.1) **before** arrival.

### 7.6 Arrival and scene-safety assessment
On arrival ART will:
1. Mark on scene in CAD.
2. Stage at a safe distance and observe for 30–60 seconds before approaching.
3. Run the **SAFE check** [ASSUMPTION: local mnemonic]:
   - **S**urroundings: exits, lighting, crowd, animals, traffic, hazards.
   - **A**rms/weapons: any visible weapon or item being used as one.
   - **F**ocus of the person: agitation level, responsiveness, intent toward self or others.
   - **E**xit plan: both responders know the route out; vehicle positioned for departure.
4. Approach together; never separate out of line of sight. Keep a reactionary gap and do not enter a residence until the person invites entry and the room is assessed.
5. Introduce themselves by first name and role: "We're from the city's crisis response team. We're not police."
6. If the SAFE check fails at any point: withdraw to a safe location, request upgrade, and notify the field supervisor.

### 7.7 On-scene services
Within scope of practice of each responder's license/certification [VERIFY: scope of practice by job class with Law Department and HR]:
- De-escalation and crisis counseling; safety planning (e.g., Stanley-Brown Safety Plan for suicidal ideation).
- Brief behavioral health and suicide risk screening using an approved tool [ASSUMPTION: C-SSRS screener].
- Basic needs: water, food, weather-appropriate clothing, phone charging, hygiene supplies.
- Harm reduction: naloxone kits, fentanyl test strips [VERIFY: current state/local legal status and department policy], education.
- Voluntary transport to a service location (crisis center, stabilization center, shelter, detox, family) in an ART vehicle per transport policy. ART does not transport anyone against their will.
- Connection to benefits, ID, case management.

### 7.8 Overdose and naloxone protocol
Every ART responder carries at least [ASSUMPTION: two 4 mg intranasal] naloxone doses and a CPR face shield/bag-valve-mask as trained.

1. **Recognize:** unresponsive or barely responsive, slow/absent breathing, blue/gray lips or fingertips, pinpoint pupils.
2. **Call:** radio ECC for EMS (upgrade to Tier 3 EMS lead) immediately. Do not delay naloxone to make the call if alone; partner calls while the other acts.
3. **Administer:** naloxone 4 mg intranasal; begin rescue breathing/CPR per training.
4. **Repeat:** second dose after 2–3 minutes if no response.
5. **Recovery position** once breathing; stay with the person until EMS arrives; monitor for re-sedation (naloxone can wear off before opioids do).
6. **Hand over** to EMS: time(s) of naloxone, doses, response.
7. **After reversal engagement:** offer treatment linkage (e.g., ED-initiated or bridge-clinic buprenorphine, peer recovery support) and a naloxone kit for the person and those around them. Respect a refusal.
8. **Document** in the overdose fields (Section 9.1); report to the Overdose Response program per the data flow in Section 9.3. [VERIFY: whether Health Department overdose surveillance requires real-time notification.]
9. **Responder care:** supervisor check-in after any reversal; replace kits before returning to service.

### 7.9 Warm hand-offs and referrals

| Need | Receiving partner (placeholder) | Warm hand-off method | ART action |
|---|---|---|---|
| Acute behavioral health crisis, voluntary | Crisis stabilization / walk-in crisis center [VERIFY provider] | Phone ahead + transport + in-person handover | Stay until intake staff accept |
| Substance use treatment | Bridge clinic / SUD treatment provider [VERIFY] | Phone or in-person | Schedule appointment while with client where possible |
| Ongoing behavioral health care | Client's existing provider (with consent) or local behavioral health system access line [VERIFY] | Three-way call | Document consent |
| Housing / shelter | **Mayor's Office of Homeless Services** (see below) | Referral + phone call | — |
| Community violence risk | Community violence intervention program aligned with the Violence Prevention Strategy [VERIFY program name] | Phone introduction with consent | — |
| Older adults / disability | Adult Protective Services or aging services [VERIFY]; APS reports when mandated | Phone | Mandated reporting rules apply |
| Youth | Youth mobile crisis / family services [VERIFY] | Phone + guardian involvement | — |

**Housing navigation referral to MOHS**
1. Ask: "Where did you sleep last night? Where will you sleep tonight?" Record answers (housing status field).
2. If unhoused or at imminent risk, and the person consents, contact the MOHS coordinated entry / shelter access line [VERIFY number, hours, and whether ART has a direct-referral portal].
3. Share minimum necessary: name or alias, DOB if given, current location, immediate needs (e.g., mobility, medical device, pet), and consent confirmation.
4. If a bed is available and the person accepts, transport or arrange transport.
5. If no bed tonight: provide cold/heat weather resources [VERIFY: Code Blue/Code Red procedures], a follow-up plan, and log the unmet need (`HOUSING_UNMET` = Y) for gap reporting.
6. ART case manager follows up within [ASSUMPTION: 2 business days] to confirm the referral was received.

### 7.10 Clearing the call
1. Confirm the client's immediate safety plan and the follow-up plan.
2. Select disposition code (Section 5.3); clear in CAD.
3. Complete the ART record within [ASSUMPTION: end of shift] (Section 9).

---

## 8. Safety and Escalation

### 8.1 Upgrade: ART requests police and/or EMS
Request an upgrade **immediately** when:
- A weapon is seen or threatened.
- Anyone becomes violent or threatens violence that responders believe is imminent.
- The person attempts self-harm or a suicide attempt is in progress.
- A medical condition needs ALS, or an overdose is suspected.
- A crime in progress is observed.
- Responders feel unsafe for any reason. **Responder judgment alone is sufficient; no justification is needed in the moment.**

**How:**
1. Withdraw to safety first.
2. Radio ECC with the plain-language upgrade phrase: "ART [unit] requesting [police / EMS / both], [priority], [reason]." Use the emergency button/code word for immediate danger [VERIFY: radio emergency procedure].
3. Dispatcher upgrades the incident to Tier 2 or Tier 3, dispatches, and notifies the ART field supervisor.
4. When police/EMS arrive, ART gives a brief verbal handover (what happened, who is there, what has been tried, any known health needs — minimum necessary).
5. ART may remain on scene in support if safe and helpful, and resume lead if police declare the scene safe and the remaining need is behavioral health.
6. Record CAD `AR-UPG` with reason code; the supervisor reviews within the shift.

### 8.2 Downgrade within a call
- **Tier 2 → Tier 1:** Police (or EMS) on scene confirm the risk factor is resolved (e.g., no weapon found, person calm, no medical need). Police clear; ART continues. Dispatcher records the downgrade time and reason.
- **Tier 1 → Tier 0:** ART determines on scene or by phone that the person prefers phone support and is safe; ART may conference the person to 988 and clear.

### 8.3 Police or EMS hand-off to ART (field-initiated)
Police/EMS may request ART on a Tier 3 call when **all** are true:
1. The scene is secure; no weapon accessible; no ongoing threat.
2. No arrest is being made, or the person is being released.
3. No ALS medical need remains (or EMS has cleared the person).
4. The remaining need is behavioral health, substance use, or basic needs.
5. The person does not object to talking with a crisis worker (or cannot be asked but appears to need welfare support).

**How:** officer/medic requests `ARHO` via ECC; ECC dispatches ART; the officer/medic **stays until ART arrives and accepts the hand-off** [ASSUMPTION: unless ART ETA > 30 minutes, in which case the field supervisor and police supervisor agree a plan]. Hand-off is verbal, minimum necessary. Record `AR-DNG`.

ART may decline a hand-off if the criteria are not met; the ART field supervisor and police supervisor resolve disagreements in real time and the call is reviewed at the monthly triage review.

### 8.4 Emergency petitions and involuntary holds
ART does not physically restrain anyone and does not execute emergency petitions. If ART believes the criteria for an emergency evaluation may be met, ART requests police/CIT and/or an authorized petitioner per Maryland law and supports the person through the process. [VERIFY: Law Department to confirm EP petitioner roles, ART's role in supporting the petition, and documentation required.]

### 8.5 Duty to warn / mandated reporting
- Child abuse/neglect and vulnerable adult abuse: ART staff are mandated reporters per Maryland law [VERIFY specific statutes and reporting lines].
- Threats against identifiable third parties: follow the duty-to-warn/protect policy approved by the Law Department [VERIFY: Md. Code, Courts & Judicial Proceedings § 5-609 applicability to ART job classes].

### 8.6 Responder safety and support
- Two-person minimum on every in-person contact. No solo responses.
- Continuous GPS/AVL tracking of ART vehicles; status check by dispatcher if on scene > [ASSUMPTION: 45] minutes without update.
- Body-worn cameras are **not** used by ART [ASSUMPTION; VERIFY policy decision with Executive Director and Law Department].
- Any staff injury, assault, threat, or use of force by a partner agency in ART presence → immediate supervisor notification and critical incident report within 24 hours.
- Supervisor-led debrief after critical incidents; Employee Assistance Program and peer support offered.

### 8.7 Escalation matrix

| Issue | First contact | Then | Then |
|---|---|---|---|
| Real-time safety on scene | ECC dispatcher (radio) | ART field supervisor | Police supervisor on scene |
| Tier disagreement (ECC vs. ART) | ART Desk Clinician | ECC shift supervisor + ART field supervisor | Division Director (next business day review) |
| Police/ART hand-off disagreement | ART field supervisor + BPD sergeant | ART operations manager + BPD lieutenant | Division Director + BPD CIT Coordinator |
| Critical incident (injury, death, use of force) | ART field supervisor | Division Director (within 1 hour) | Executive Director, Law Department, as required |
| Privacy breach / misdirected data | ART supervisor | Department privacy officer | Law Department (breach assessment) |

---

## 9. Documentation, Data Flow and KPIs

### 9.1 Required documentation fields

Fields marked (C) are captured in CAD by the ECC; (A) in the ART record system. [VERIFY: system of record for ART documentation and whether it is HIPAA-compliant.]

| Field | Source | Notes |
|---|---|---|
| CAD incident number | C | Join key between systems |
| Call received / tier assigned / dispatched / en route / on scene / clear timestamps | C | Response-time KPIs |
| Screening answers S1–S5, N1–N10 (Y/N/Unknown) | C | No narrative PHI in CAD beyond what is operationally necessary |
| Triage row number and assigned tier | C | Fidelity audits |
| ART Desk consulted (Y/N) | C | |
| ART unavailable reason (if applicable) | C | Capacity gap tracking |
| Upgrade/downgrade: time, direction, reason code, requested by | C/A | |
| Unit IDs (ART, police, EMS) | C | |
| Client identifier | A | Name/alias, DOB if given; client may remain anonymous |
| Demographics (self-reported): age band, gender, race/ethnicity, preferred language | A | Equity KPIs; record "declined" rather than guess |
| Housing status | A | |
| Presenting needs (checklist) | A | BH, SUD, basic needs, medical, housing, other |
| Risk screen results (e.g., C-SSRS) | A | |
| Services provided (checklist) | A | |
| Naloxone administered (Y/N), doses, response, EMS handover time | A | Overdose plan KPIs |
| Naloxone kits distributed (count) | A | |
| Referrals made (partner, type: warm / non-warm) | A | |
| Warm hand-off accepted by (organization, role; no staff names in shared extracts) | A | |
| Transport (Y/N, destination type) | A | |
| Consent obtained for each disclosure (Y/N, scope) | A | Privacy |
| Disposition code | C/A | |
| Staff safety incident (Y/N) | A | |
| Follow-up due date and outcome at 7 / 30 days | A | Referral completion KPIs |
| Narrative | A | Objective, behavior-based, no speculative diagnoses |

### 9.2 Documentation standards
- Complete the ART record by end of shift [ASSUMPTION].
- Write facts and observations, not labels. ("Person stated he had not slept in 3 days," not "manic.")
- Do not copy clinical or SUD details into CAD narrative fields, which are visible to police.

### 9.3 Data flow

```
Caller ──► ECC / CAD ──(dispatch data: location, triage, safety notes)──► ART mobile terminal
                │                                                             │
                │◄──── status updates & disposition code only ───────────────┘
                │
                ▼
     CAD nightly extract (operational fields only, no PHI)
                │
                ▼
     ART Data Warehouse ◄──── ART clinical record (PHI; role-based access)
                │
                ├──► Internal KPI dashboard (identifiable, restricted)
                └──► De-identified / aggregate reports ──► Executive Director, Council,
                                                            Consent Decree Monitor, funders, public
```

- What flows **back to CAD**: unit status, timestamps, disposition code, upgrade/downgrade reason codes. **Not** clinical details.
- Data transfer between ECC and ART systems requires an executed data sharing agreement. [VERIFY: whether an inter-agency DUA/MOU between ECC, BPD and the Department exists or must be drafted.]

### 9.4 KPIs fed by this SOP

| KPI | Definition | Target |
|---|---|---|
| Eligible calls | Calls meeting decision table rows 8–11 | Baseline |
| Diversion rate | Tier 0 + Tier 1 calls ÷ eligible calls | [ASSUMPTION: set after 90-day baseline] |
| ART answer rate | Tier 1 calls served by ART ÷ Tier 1 calls | ≥ 85% [ASSUMPTION] |
| ART unavailable rate | Tier 1 calls not served because no unit/hours | Track; drives staffing decisions |
| Response time | Dispatch → arrival, median and 90th percentile | Section 7.3 |
| On-scene time | Arrival → clear, median | Monitor |
| Resolution mix | % resolved on scene; % needing police backup; % EMS/ED transport | Monitor; police backup < 5% [ASSUMPTION] |
| Upgrade rate | Tier 1 → Tier 2/3 ÷ Tier 1 | Monitor; review every upgrade |
| Police-to-ART hand-offs | Count of `ARHO`/`AR-DNG` | Growth trend |
| 988 transfer success | `AR-988C` ÷ (`AR-988C` + `AR-988F`) | ≥ 90% [ASSUMPTION] |
| Warm hand-off rate | Warm hand-offs ÷ referrals | ≥ 50% [ASSUMPTION] |
| Referral completion | Client connected to service within 7 / 30 days | Baseline |
| Repeat contacts | Same client, ≥ 3 calls in 30 days | Monitor; triggers case review |
| Overdose reversals | Naloxone administrations with documented response | Report to Overdose Response program |
| Housing referrals / placements | MOHS referrals; shelter same-night; unmet need count | Report to MOHS |
| Staff safety incidents | Count, severity | Zero serious injuries |
| Client satisfaction | Brief survey at follow-up | ≥ 80% satisfied [ASSUMPTION] |
| Equity | All KPIs above, broken down by neighborhood/police district, race/ethnicity, age band, language | Disparities > [ASSUMPTION: 10 points] trigger review |
| Screening fidelity | % audited calls where tier matched the decision table | ≥ 95% [ASSUMPTION] |

**Starting baselines (2025 and the 2021–2026 pilot), from the data baseline:**

| Measure | Baseline | Source |
|---|---|---|
| Eligible calls (Group A) | 26,469 in 2025 (72.5 a day); about 28,200 annualized for 2026 | BPD calls for service |
| Calls handled through diversion | About 500 a year (509 in 2025), about 2% of Group A | Diversion pilot |
| Share of pilot calls where police and/or fire were still sent | 46% (co-notification) | Diversion pilot |
| In-person mobile crisis response | 7% of pilot calls; 22% "not dispatched" or "no team available" | Diversion pilot |
| Resolved by phone (Tier 0 proxy) | 43% of pilot calls; median call 6 minutes | Diversion pilot |
| Escalated, or police called / emergency petition | 13% escalated; 12% police called or EP | Diversion pilot |
| Police report written | 12.3% of pilot calls | Diversion pilot |
| Data quality: failed or interrupted, or no disposition | 13% and 5% of pilot calls | Diversion pilot. Target: under 5% combined [ASSUMPTION] |
| Mobile crisis team present on police behavioral health incidents | 0% (Jan 2024 to Feb 11, 2025) and 4.3% (Feb 12 to June 30, 2025) of sampled incidents; EMS co-responded on 50–61% | Monitor, ECF No. 947, Table 2 |
| Sampled police behavioral health incidents ending in an emergency petition | 74.7% and 66.3% (same two periods); arrests about 4% | Monitor, ECF No. 947 |
| Police behavioral health forms completed | 5,392 incidents (Jan 2024 to Feb 11, 2025); 2,849 (Feb 12 to June 30, 2025) | Monitor, ECF No. 947 |
| BPD patrol officers who are CIT-trained | 27% (need: 20%) | Monitor, ECF No. 947 |

**Public dashboard (Para. 97 agreement, item 1e):** the City must publish and maintain a public dashboard of diverted and non-diverted behavioral health emergencies. The KPIs above, aggregated and de-identified, feed it. The existing Open Baltimore "911 Behavioral Health Diversion" dataset is the current public release. [VERIFY: dashboard owner and refresh schedule.]

---

## 10. Privacy and Information Sharing

### 10.1 Legal framework
- **HIPAA** (45 CFR Parts 160 and 164): applies to ART if the Division is, or acts on behalf of, a covered entity. [VERIFY: Law Department determination of the Division's HIPAA status (covered entity, hybrid entity component, or business associate) — this drives every sharing rule below.]
- **42 CFR Part 2**: applies to records of a federally assisted SUD treatment program. If ART provides SUD treatment or referral that meets the Part 2 program definition, records are Part 2 protected; redisclosure to law enforcement is prohibited without patient consent or a qualifying court order. [VERIFY: Part 2 applicability and the 2024 Part 2 final rule changes.]
- **Maryland Confidentiality of Medical Records Act** (Md. Code, Health–General § 4-301 et seq.) and other state law. [VERIFY.]
- **FERPA**: only if education records are received (e.g., from schools on youth calls).

### 10.2 Rules for staff
1. **Minimum necessary.** Share only what the receiving party needs for its role in this specific call.
2. **Consent first** for any non-emergency disclosure to a service partner. Record consent and scope.
3. **Emergency exception.** Information may be shared to prevent or lessen a serious and imminent threat to health or safety, consistent with 45 CFR 164.512(j). Record what was shared, to whom, and why. [VERIFY with Law Department.]
4. **No identifiable client data** in email, text messages, or personal devices. Use approved systems only.
5. **Aggregate/de-identified data** for all public, Council, monitor, and funder reporting. Suppress cells with small counts [ASSUMPTION: < 11].

### 10.3 What may and may not be shared with police

| May be shared with police (operational, minimum necessary) | May **not** be shared with police without consent, court order, or a documented legal exception |
|---|---|
| ART unit status, location, arrival/clear times | Diagnoses, clinical assessments, risk screen scores |
| That ART is on scene and whether police are needed | Substance use history, treatment status, or anything that is a Part 2 record |
| Upgrade request and the immediate safety reason ("weapon seen," "person threatening partner") | Statements the client made in counseling that are not an imminent threat |
| Physical description needed to locate a missing/at-risk person in an emergency | Referral destinations or service history |
| Disposition code on the CAD incident | Immigration status, sexual orientation/gender identity, other sensitive details |
| Information required to respond to a serious and imminent threat (documented) | Client lists or bulk data for investigative purposes |

Requests from police for ART records (subpoenas, investigative requests) go to the Department privacy officer and Law Department. Staff do not release records directly.

---

## 11. Quality Assurance, After-Action Review and Training

### 11.1 QA program

| Activity | Frequency | Owner | Sample |
|---|---|---|---|
| Call screening fidelity audit (recording + CAD) | Monthly | ECC QA + ART Data/QA Analyst | Random [ASSUMPTION: 30] diversion-screened calls + all Tier 3 calls with BH flags marked "unknown" |
| ART chart audit | Monthly | ART supervisors | [ASSUMPTION: 10%] of records or 20 per supervisor |
| Upgrade review | Every upgrade, within 72 h | ART field supervisor | 100% |
| 988 transfer failure review | Weekly | ECC + 988 liaison | 100% of `AR-988F` |
| Joint triage review meeting | Monthly | Division Director + ECC Director (co-chairs), BPD CIT, BCFD EMS, 988, MOHS | Cases flagged above; KPI dashboard |
| Equity review | Quarterly | Division Director + Data Analyst | All KPIs by subgroup |
| Community/lived-experience input | Quarterly | Community engagement lead | Advisory board review of de-identified trends |
| **Para. 97 behavioral health CAD audit** | **Semiannual** | City multi-agency QA/QI team (ART, ECC, BPD, BCFD, BHSB, 988) | A random audit of behavioral health CAD incidents and a review of crisis-related calls for service, under the City's *Behavioral Health Crisis Incident Review Protocol for Sentinel Events and Quality Assurance Audits*. It specifically looks for calls sent to ART that should not have been, and calls and on-scene police contacts that should have been referred to a behavioral health response but were not. |
| **Sentinel event review** | Per event | City sentinel event review group | Any ART-involved event meeting the protocol's sentinel criteria; findings go to the Behavioral Health Collaborative |

### 11.2 After-action review (AAR)
Required for: any death or serious injury; any use of force by partners on an ART call; any staff assault; any call where a Tier 1 call should have been Tier 3 (or vice versa) and harm or near-harm resulted; and any privacy breach.

1. **Within 1 hour:** notify Division Director.
2. **Within 24 hours:** critical incident report; preserve CAD, audio, and records.
3. **Within 10 business days:** structured AAR using a blameless format: What was expected? What happened? Why was there a difference? What do we sustain, and what do we change?
4. **Root-cause analysis** for serious events; corrective actions with owner and due date.
5. **Closing the loop:** changes to screening questions, the decision table, or training are logged in the revision history (Section 13) and communicated to all staff within [ASSUMPTION: 14 days]. Track impact through PDSA cycles.
6. Coordinate with any separate BPD, BCFD, or Law Department review; the AAR does not replace them. [VERIFY: whether AARs are protected from disclosure and how to label them.]

---

## 11A. Training and Certification Requirements

*(Training is listed under the SOP's "Training requirement" heading; it sits here to keep QA and training together.)*

### Call-takers and dispatchers

| Competency | Modality | Hours [ASSUMPTION] | Certification / renewal |
|---|---|---|---|
| This SOP, screening script, decision table, CAD codes | Classroom + CAD sandbox | 4 | Pass scenario test (≥ 90%) before taking live calls; annual refresher |
| Behavioral health crisis recognition and telephone de-escalation | Classroom | 8 | Annual refresher |
| Suicide risk recognition (e.g., QPR or equivalent) | Classroom/online | 2–3 | Every 2 years |
| 988 transfer procedure | Hands-on | 1 | Annual |
| Overdose recognition and naloxone pre-arrival instructions | Classroom | 1 | Per ECC medical protocol |
| Privacy basics for CAD narratives | Online | 1 | Annual |
| Equity and bias in call triage | Classroom | 2 | Annual |

### ART responders and supervisors

| Competency | Modality | Hours [ASSUMPTION] | Certification / renewal |
|---|---|---|---|
| This SOP, radio procedures, CAD/MDT | Classroom + ride-along | 8 + 2 shifts | Supervisor sign-off |
| Crisis intervention and de-escalation | Classroom + scenarios | 24 | Annual 8-hour refresher |
| Trauma-informed care and cultural humility | Classroom | 8 | Annual |
| Suicide risk assessment and safety planning (C-SSRS, Safety Planning Intervention) | Classroom | 8 | Every 2 years |
| Harm reduction and naloxone administration | Hands-on | 4 | Annual hands-on check |
| CPR / First Aid (BLS for EMTs) | Certified course | 4–8 | Every 2 years |
| Field safety, situational awareness, scene withdrawal | Scenario-based | 8 | Annual |
| Documentation, HIPAA, 42 CFR Part 2 | Online + case examples | 4 | Annual |
| Housing navigation and MOHS referral process | Classroom + MOHS site visit | 2 | When process changes |
| Mandated reporting | Online | 1 | Annual |
| Working with police and EMS (joint scenarios with BPD CIT and BCFD) | Joint drills | 4 | Annual |
| Supervisors only: critical incident management, AAR facilitation, secondary trauma | Classroom | 8 | Annual |

No staff member works independently on live calls until all initial training is complete and documented in the training record. [VERIFY: any licensure, certification board or Maryland Behavioral Health Administration requirements for peer recovery specialists and clinicians in field roles.]

---

## 12. Review Date

- **First review:** 6 months after effective date, using the first 90+ days of KPI data and QA findings, to set final response-time and diversion targets.
- **Then:** every 12 months, or sooner after a critical incident, a change in law, a consent decree monitor recommendation, or a change in ECC/CAD systems.
- **Next review due:** ____ / ____ / ______

---

## 13. Revision and Approval

### Revision history

| Version | Date | Summary of change | Author |
|---|---|---|---|
| 0.1 | 2026-12-08 | Initial draft for partner review | Division Director, Alternative Response |
| | | | |

### Approvals

| Role | Name | Signature | Date |
|---|---|---|---|
| Executive Director, Department of Neighborhood Safety [VERIFY department name] | | | |
| City Law Department (Solicitor's designee) | | | |
| Director, Emergency Communications Center | | | |
| *Acknowledgment (recommended):* BPD Consent Decree Implementation Unit / CIT Coordinator | | | |
| *Acknowledgment (recommended):* BCFD EMS Medical Director (naloxone and EMS-lead criteria) | | | |

Decisions outside the Division Director's authority and requiring the signatories above include: final eligibility/exclusion criteria, CAD code adoption, the Division's HIPAA/Part 2 status, the police information-sharing table, any EP-related role, and any consent decree submission. Consent decree monitor review may be required before implementation. [VERIFY with Law Department.]

---

## Appendix A. Triage Flowchart

```mermaid
flowchart TD
    A[911 call received<br/>Intake: location, callback, what happened] --> B{Safety screen<br/>S1 weapon / S2 violence /<br/>S5 crime in progress?}
    B -- Any YES --> P[Tier 3: POLICE lead<br/>Flag BH indicators for CIT]
    B -- All NO --> C{S4: ALS medical need<br/>or suspected overdose<br/>with breathing problem?}
    C -- YES --> E[Tier 3: EMS lead<br/>Naloxone / CPR instructions<br/>ART optional for follow-up]
    C -- NO --> D{S3: self-harm in progress<br/>or means in hand?}
    D -- YES --> EP[Tier 3: EMS + Police<br/>ART notified]
    D -- NO --> F{Specific risk factor?<br/>SI with plan + means, BLS need,<br/>unknown safety answers,<br/>recent violence toward responders}
    F -- YES --> T2[Tier 2: CO-RESPONSE<br/>ART + police CIT and/or EMS]
    F -- Unsure --> DESK[Warm transfer to ART Desk Clinician]
    DESK --> F
    F -- NO --> G{Safe, consents, phone<br/>support is enough?}
    G -- YES --> T0[Tier 0: 988 / crisis line<br/>warm transfer]
    G -- NO --> H{ART unit available<br/>within target?}
    H -- YES --> T1[Tier 1: ART ONLY]
    H -- NO --> T0B[988 / mobile crisis if suitable<br/>else Tier 2]
    T1 --> S{On-scene SAFE check passes?}
    S -- NO --> UP[Withdraw; request upgrade<br/>to Tier 2/3]
    S -- YES --> SVC[Services, naloxone if needed,<br/>warm hand-off, MOHS referral]
    P -. scene secured, BH need remains .-> HO[Police/EMS hand-off to ART<br/>ARHO]
    E -. post-reversal / stabilized .-> HO
    HO --> SVC
    T0 -. imminent risk emerges .-> B
```

**Text version (for radio cards / printouts)**
1. Weapon, violence, or crime in progress? → **Police lead (Tier 3).**
2. Not breathing right, unconscious, seizure, bleeding, chest pain, overdose? → **EMS lead (Tier 3).**
3. Hurting self now, or means in hand? → **EMS + police (Tier 3).** ART notified.
4. Specific risk factor (plan + means, BLS need, unknown safety, prior violence to responders)? → **Co-response (Tier 2).** Unsure → ART Desk.
5. Safe and phone support enough? → **988 transfer (Tier 0).**
6. Otherwise → **ART only (Tier 1).** No unit available → 988/mobile crisis or Tier 2.
7. At any point, new danger → **upgrade**. Danger resolved → **downgrade / hand-off to ART**.

---

## Appendix B. Synthetic Example Record (training use only)

| Field | Example value |
|---|---|
| CAD incident | `2026-000000-SYN` |
| Nature code | `ARHN` |
| Screening | S1–S5: N; N4: N; N5: Y (alcohol); N6: N (no place to stay); N7: Y |
| Triage row / tier | Row 9 / Tier 1 |
| Dispatch → arrival | 17 min |
| Client | "Client A," age band 45–54, declined race/ethnicity, English |
| Services | Water, blanket, brief screen, naloxone kit offered (accepted) |
| Referral | MOHS shelter access, warm hand-off by phone; same-night bed accepted |
| Transport | Yes, to shelter |
| Disposition | `AR-WH` |
| Follow-up | 7-day check: client stayed 3 nights, connected to case manager |
