# Technical Architecture & System Specification

## 1. High-Level Architecture Overview

```mermaid
flowchart TB
    subgraph MobileApp ["Student Mobile Application (React Native / Expo)"]
        UI["Clinical UI & Gauge"]
        LocEng["Fused Location Engine (expo-location)"]
        CamMod["Liveness Camera (expo-camera)"]
        SecStore["Secure Hardware Store (expo-device)"]
        OfflineSync["Offline Heartbeat Queue"]
    end

    subgraph BackendAPI ["Backend & Realtime Services"]
        AuthSvc["Auth & Device Binding"]
        GeoSvc["PostGIS / Geofence Service"]
        DwellEng["Dwell-Time Engine"]
        AntiCheat["Anti-Spoofing & Liveness Guard"]
        RosterSvc["Posting Roster Manager"]
    end

    subgraph Database ["PostgreSQL + PostGIS"]
        T_Hosp[("hospitals & polygons")]
        T_Stud[("students & devices")]
        T_Rost[("posting_rosters")]
        T_Sess[("attendance_sessions")]
        T_Heart[("heartbeats")]
        T_Logs[("clinical_logs")]
        T_Alert[("geofence_alerts")]
    end

    subgraph WebPortal ["Placement Officer Command Center (Next.js 14+)"]
        RadarMap["Live Sangareddy Radar (Leaflet)"]
        PolyEditor["Geofence Boundary Editor"]
        SchedAdmin["Batch Roster Scheduler"]
        AuditFeed["Anomaly & Fraud Stream"]
        ExportNMC["NMC / NAAC Report Exporter"]
    end

    LocEng -->|Heartbeats every 5-10m| GeoSvc
    CamMod -->|Selfie verification| AntiCheat
    SecStore -->|Device Fingerprint| AuthSvc
    OfflineSync -->|Sync queue| DwellEng

    GeoSvc --> Database
    DwellEng --> Database
    AntiCheat --> Database
    RosterSvc --> Database

    Database <--> WebPortal
```

---

## 2. Geofence & Dwell-Time Mathematical Formulations

### A. Great-Circle Distance (Haversine Formula)
Given student coordinates $P_1 = (\phi_1, \lambda_1)$ and hospital center $P_2 = (\phi_2, \lambda_2)$:

$$\Delta\phi = \phi_2 - \phi_1, \quad \Delta\lambda = \lambda_2 - \lambda_1$$
$$a = \sin^2\left(\frac{\Delta\phi}{2}\right) + \cos(\phi_1)\cos(\phi_2)\sin^2\left(\frac{\Delta\lambda}{2}\right)$$
$$c = 2 \cdot \text{atan2}\left(\sqrt{a}, \sqrt{1-a}\right)$$
$$d = R \cdot c \quad \text{where } R = 6,371,000 \text{ meters}$$

### B. Point-in-Polygon (Ray-Casting Algorithm)
To test if student location $(x, y)$ is inside a hospital campus polygon vertices $(x_i, y_i)$:
A horizontal ray cast to the right from $(x, y)$ intersects edge $(i, j)$ if:
$$(y_i > y \neq y_j > y) \land \left(x < \frac{(x_j - x_i)(y - y_i)}{y_j - y_i} + x_i\right)$$
If total intersections are odd, the student is **inside** the hospital polygon.

### C. Dwell-Time Compliance Formulation (The 80% Rule)
Let:
- $T_{\text{in}}$ = Cumulative minutes recorded inside the hospital perimeter.
- $T_{\text{out}}$ = Cumulative minutes recorded outside the hospital perimeter.
- $B_{\text{allowed}}$ = Permitted break allowance (default 45 minutes).
- $T_{\text{unexcused\_out}} = \max(0, T_{\text{out}} - B_{\text{allowed}})$
- $T_{\text{effective\_total}} = T_{\text{in}} + T_{\text{unexcused\_out}}$

$$\text{Dwell Percentage } (D) = \min\left(100, \left\lfloor\frac{T_{\text{in}}}{T_{\text{effective\_total}}} \times 100\right\rfloor\right)$$

$$\text{Attendance Status} = \begin{cases} 
\text{PRESENT} & \text{if } D \ge 80\% \land \text{Liveness} = \text{VERIFIED} \land \text{Log} = \text{SUBMITTED} \\ 
\text{INCOMPLETE} & \text{if } D < 80\% \\ 
\text{FLAGGED\_ANOMALY} & \text{if Mock GPS or Device Mismatch Detected} 
\end{cases}$$

---

## 3. Database Schema Specification

### Table: `hospitals`
* `id` (UUID, Primary Key)
* `code` (VARCHAR(20), Unique - e.g. 'MNR-MCH', 'SRD-GDH')
* `name` (VARCHAR(150))
* `address` (TEXT)
* `latitude` (DECIMAL(10, 8))
* `longitude` (DECIMAL(11, 8))
* `boundary_polygon` (JSONB / GEOMETRY(Polygon, 4326))
* `default_radius_meters` (INTEGER, e.g. 150)
* `departments` (TEXT[] - e.g. ['Physiotherapy OPD', 'Ortho', 'Surgery'])
* `contact_person` (VARCHAR(100))
* `contact_phone` (VARCHAR(20))

### Table: `students`
* `id` (UUID, Primary Key)
* `roll_number` (VARCHAR(50), Unique - e.g. '22SAHS-BPT-042')
* `name` (VARCHAR(100))
* `college` (VARCHAR(50) - 'Medical' | 'SAHS Physiotherapy' | 'Nursing')
* `department` (VARCHAR(100))
* `academic_year` (VARCHAR(50))
* `bound_device_id` (VARCHAR(150), Unique - hardware UUID)
* `device_model` (VARCHAR(100))
* `profile_photo_url` (TEXT)
* `phone` (VARCHAR(20))
* `email` (VARCHAR(100))

### Table: `posting_rosters`
* `id` (UUID, Primary Key)
* `student_id` (UUID, FK -> students.id)
* `hospital_id` (UUID, FK -> hospitals.id)
* `department` (VARCHAR(100))
* `start_date` (DATE)
* `end_date` (DATE)
* `shift_start_time` (TIME, e.g. '09:00:00')
* `shift_end_time` (TIME, e.g. '16:00:00')
* `required_dwell_percentage` (INTEGER, default 80)
* `break_allowance_minutes` (INTEGER, default 45)

### Table: `attendance_sessions`
* `id` (UUID, Primary Key)
* `roster_id` (UUID, FK -> posting_rosters.id)
* `student_id` (UUID, FK -> students.id)
* `hospital_id` (UUID, FK -> hospitals.id)
* `shift_date` (DATE)
* `check_in_time` (TIMESTAMP WITH TIME ZONE)
* `check_out_time` (TIMESTAMP WITH TIME ZONE, NULLABLE)
* `total_shift_minutes` (INTEGER)
* `in_perimeter_minutes` (INTEGER)
* `out_perimeter_minutes` (INTEGER)
* `break_minutes_used` (INTEGER)
* `dwell_percentage` (FLOAT)
* `status` (VARCHAR(30) - 'ON_DUTY' | 'PRESENT' | 'INCOMPLETE' | 'FLAGGED_ANOMALY' | 'ABSENT')
* `check_in_selfie_url` (TEXT)
* `liveness_status` (VARCHAR(20) - 'NOT_REQUIRED' | 'PENDING' | 'VERIFIED' | 'FAILED' | 'EXPIRED')
* `liveness_prompt_time` (TIMESTAMP WITH TIME ZONE)
* `liveness_verified_time` (TIMESTAMP WITH TIME ZONE)
* `mock_location_detected` (BOOLEAN, default FALSE)
* `flag_reason` (TEXT)

### Table: `heartbeats`
* `id` (UUID, Primary Key)
* `session_id` (UUID, FK -> attendance_sessions.id)
* `recorded_at` (TIMESTAMP WITH TIME ZONE)
* `latitude` (DECIMAL(10, 8))
* `longitude` (DECIMAL(11, 8))
* `accuracy_meters` (FLOAT)
* `is_inside_geofence` (BOOLEAN)
* `is_mock_gps` (BOOLEAN)
* `battery_level` (FLOAT)

### Table: `clinical_logs`
* `id` (UUID, Primary Key)
* `session_id` (UUID, FK -> attendance_sessions.id)
* `student_id` (UUID, FK -> students.id)
* `hospital_id` (UUID, FK -> hospitals.id)
* `date` (DATE)
* `cases_count` (INTEGER)
* `procedures_performed` (TEXT[])
* `case_notes` (TEXT)
* `supervisor_name` (VARCHAR(100))
* `supervisor_designation` (VARCHAR(100))
* `signed_off` (BOOLEAN, default FALSE)

### Table: `geofence_alerts`
* `id` (UUID, Primary Key)
* `session_id` (UUID, FK -> attendance_sessions.id)
* `student_id` (UUID, FK -> students.id)
* `hospital_id` (UUID, FK -> hospitals.id)
* `type` (VARCHAR(50) - 'OUT_OF_BOUNDS_PROLONGED' | 'MOCK_GPS_DETECTED' | 'DEVICE_MISMATCH' | 'LIVENESS_MISSED')
* `severity` (VARCHAR(20) - 'INFO' | 'WARNING' | 'CRITICAL')
* `message` (TEXT)
* `timestamp` (TIMESTAMP WITH TIME ZONE)
* `resolved` (BOOLEAN, default FALSE)
* `resolution_note` (TEXT)
