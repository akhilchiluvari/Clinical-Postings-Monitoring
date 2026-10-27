# Team Collaboration & Git Conflict Prevention Guide
### For Akhil Chiluvari & Shanmuka Priya

This guide outlines our team engineering workflow to ensure smooth, rapid development with **zero git merge conflicts**, clear module ownership, and seamless synchronization.

---

## 1. Golden Rule: Clean Architectural Decoupling

The repository is structured into distinct, isolated modules. When each developer works inside their own module, **git merge conflicts drop to virtually zero**.

```
Placement Officer's Website/
├── web/              # Placement Officer Command Portal (Next.js 14+)
├── mobile/           # Student Mobile Application (React Native / Expo)
├── shared/           # Shared TypeScript types, geofence math, contracts
├── docs/             # Specs, architecture, and guides
└── README.md         # Master overview
```

### Recommended Module Ownership:
| Role / Focus | Primary Owner | Secondary / Reviewer | Primary Directory |
| :--- | :--- | :--- | :--- |
| **Placement Officer Command Portal & Backend** | **Akhil Chiluvari** | Shanmuka Priya | `web/`, server APIs, database |
| **Student Mobile Application (Android/iOS)** | **Shanmuka Priya** | Akhil Chiluvari | `mobile/`, camera, location |
| **Data Contracts & Types** | **Joint / Contract-First** | Both approve | `shared/` |

> [!TIP]
> **Because Akhil works primarily in `web/` and Shanmuka Priya works primarily in `mobile/`, git will never have conflicting line edits on daily tasks.**

---

## 2. "Contract-First" Workflow (Never Block Each Other)

To work concurrently without waiting for backend endpoints:
1. **Step 1 - Define the Contract**: Before building a feature, both agree on the TypeScript types in `shared/types.ts` (e.g. `AttendanceSession`, `GeofenceAlert`).
2. **Step 2 - Commit the Contract**: Push `shared/types.ts` to `main` branch first.
3. **Step 3 - Parallel Execution**:
   - Mobile developer uses the types and mock responses to build the mobile screens immediately.
   - Web / Backend developer implements the database tables, API routes, and admin dashboard simultaneously.
4. **Step 4 - Plug & Play**: When the API is ready, mobile switches from mock to live API with zero schema mismatches.

---

## 3. Git Branching Strategy

```
main (Production / Stable)
  │
  ├── develop (Integration branch)
  │     │
  │     ├── feature/mobile-checkin-gauge (Shanmuka Priya)
  │     │
  │     └── feature/web-hospital-editor (Akhil Chiluvari)
```

### Branch Naming Conventions:
* `feature/mobile-<feature-name>` (e.g., `feature/mobile-liveness-prompt`)
* `feature/web-<feature-name>` (e.g., `feature/web-sangareddy-radar`)
* `feature/shared-<feature-name>` (e.g., `feature/shared-dwell-math`)
* `fix/<module>-<bug-description>`

### Daily Git Routine:
```bash
# 1. Before starting any new work, always pull latest main
git checkout main
git pull origin main

# 2. Create your personal feature branch
git checkout -b feature/mobile-camera-liveness

# 3. Work and commit frequently with descriptive messages
git add .
git commit -m "feat(mobile): add front-camera selfie capture with timestamp"

# 4. Before merging or creating a PR, rebase with main to stay up to date
git fetch origin
git rebase origin/main

# 5. Push to remote
git push -u origin feature/mobile-camera-liveness
```

---

## 4. Conflict Avoidance Checklist

1. **Never edit `package-lock.json` manually**: Always run `npm install` inside the specific folder (`web/` or `mobile/`).
2. **Do not touch each other's configuration files**: Leave `web/next.config.js` to Akhil and `mobile/app.json` to Shanmuka Priya.
3. **Never push directly to `main` without a quick heads-up**: Use Pull Requests (PRs) or fast Slack/WhatsApp check-ins:
   > *"Hey, pushing new shared type `ClinicalLog` to main now."*
4. **Clean `.gitignore` is mandatory**: Ensure `.env`, `node_modules/`, `.next/`, `.expo/`, and build artifacts are strictly ignored.

---

## 5. What To Do If A Conflict Ever Occurs

If git reports a conflict during a pull/merge:
1. Run `git status` to see the exact file.
2. If it's a shared file (e.g., `shared/types.ts`), do **NOT** guess. Hop on a 2-minute call and resolve it together.
3. Accept both changes or keep the newer schema additions.
4. Stage and commit:
   ```bash
   git add <conflicted-file>
   git commit -m "chore: resolve merge conflict in shared types"
   ```
