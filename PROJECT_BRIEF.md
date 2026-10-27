# Client Brief & Operational Context: MNR University

## 1. Institution & Client Profile
* **Client**: Placement & Clinical Training Cell, MNR University.
* **Campus Location**: Fasalwadi, Sangareddy, Telangana.
* **Institutes Covered**:
  * **MNR Medical College & Hospital**: MBBS students in clinical postings and CRMI (Compulsory Rotating Medical Internship).
  * **School of Allied and Healthcare Sciences (SAHS)**:
    * Bachelor of Physiotherapy (BPT) - 4.5 years program including 6 months mandatory internship.
    * Master of Physiotherapy (MPT) - Specialized clinical rotations in Neuro, Ortho, Cardio-Pulmonary, and Sports.
    * B.Sc Medical Laboratory Technology (MLT), Radiology & Imaging, Emergency Medicine.
  * **MNR College of Nursing**: B.Sc & M.Sc Nursing students undergoing clinical ward rounds.

---

## 2. Sangareddy Partner Hospitals Network
MNR University maintains clinical affiliation MOUs with major healthcare centers across the Sangareddy district:

1. **MNR Medical College & Hospital (Parent Campus)**
   * Location: Fasalwadi, Sangareddy (17.6256° N, 78.0892° E)
   * High bed capacity, multispeciality blocks, ICU, physiotherapy rehab centers.
2. **Sangareddy Government District Area Hospital**
   * Location: Collectorate Road, Sangareddy (17.6180° N, 78.0815° E)
   * Key clinical posting for high-volume casualty, orthopedic trauma, and general surgery.
3. **Balaji Multispeciality Hospital**
   * Location: Opp. Old Bus Stand, Sangareddy (17.6110° N, 78.0840° E)
   * Specialized orthopedic and neurological rehabilitation center.
4. **Mythri Hospital & Neuro-Rehab Center**
   * Location: Tara Govt College Road, Sangareddy (17.6145° N, 78.0870° E)
   * Sub-acute rehab, pediatric physiotherapy, stroke recovery.
5. **MNR Rural Health Training Centre (RHTC)**
   * Location: Patancheru-Sangareddy Highway, Kandi (17.6380° N, 78.0710° E)
   * Community health postings, rural outpatient physiotherapy camps.

---

## 3. Fraud Analysis & Systematic Countermeasures

### Fraud Vector 1: Physical Register Signing & Rapid Disappearance ("Ghosting")
* **Student Behavior**: Arrives at 9:00 AM, signs the hospital register, leaves at 9:05 AM to sit in hostels or cafes, returns at 4:00 PM to sign out.
* **Countermeasure**: Continuous Geofenced Dwell-Time Engine. The app measures continuous presence. If a student is absent for more than their allowed break time (e.g. 45 mins), their dwell percentage drops below 80%, automatically marking them **INCOMPLETE / ABSENT**.

### Fraud Vector 2: Hospital Staff Collusion & Proxy Endorsement
* **Student Behavior**: Befriends or bribes ward attendants, nursing staff, or clerks to mark "Present" on paper registers.
* **Countermeasure**: The paper register is completely stripped of its authority. The Placement Officer relies strictly on digital, cryptographically signed heartbeats and dwell metrics.

### Fraud Vector 3: GPS Mocking & Fake Coordinates
* **Student Behavior**: Installs "Fake GPS", "Mock Location", or runs simulated coordinates via Android Developer Options / iOS tethered spoofing.
* **Countermeasure**: 
  * App queries `Location.isFromMockProvider()` / `location.isMock()`.
  * Detects active mock location apps and developer options flags.
  * Cross-verifies GPS speed and network/cell triangulation. Check-in is blocked if compromised.

### Fraud Vector 4: Phone Swapping / "Buddy Punching"
* **Student Behavior**: Student A gives their phone to Student B. Student B carries both phones to the hospital. Both get 100% geofence time.
* **Countermeasure**:
  1. **Single-Device Cryptographic Binding**: Accounts are locked to a single physical device UUID.
  2. **Surprise Mid-Shift AI Liveness Challenge**: A randomized prompt triggers during the shift giving the student 7 minutes to take a front-facing selfie in the ward. A classmate carrying 3 phones cannot produce the real face of Student A.

### Fraud Vector 5: Indoor Hospital GPS Drift
* **Physical Challenge**: Lead-lined X-ray rooms, basement physiotherapy units, and thick concrete ward walls block satellite signals.
* **Countermeasure**: Hybrid Geofencing. Rather than a naive 50m circular radius, we use:
  * Full-campus polygon geometry.
  * Adaptive GPS accuracy buffer (75m–150m) based on reported location accuracy.
  * Option to verify against Hospital Wi-Fi SSID / BSSID.

---

## 4. Key Metrics & Business Rules

* **Shift Duration**: Typically 6 to 8 hours (e.g., 09:00 to 16:00 = 7 hours / 420 mins).
* **Target Dwell Percentage**: **$\ge 80\%$** of shift time spent inside hospital perimeter.
* **Permitted Break**: Up to 45 minutes for lunch/refreshment (does not reduce compliance score).
* **Late Entry Grace Period**: Up to 15 minutes past shift start time.
* **Attendance Classifications**:
  * `PRESENT`: $\ge 80\%$ dwell time, mid-shift liveness verified, clinical log submitted.
  * `INCOMPLETE`: $< 80\%$ dwell time or shift ended early without supervisor sign-off.
  * `FLAGGED_ANOMALY`: Mock GPS detected, prolonged perimeter breach, or missed selfie challenge.
  * `ABSENT`: No check-in recorded for scheduled shift.
