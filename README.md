HEAD
# TransitOps — Smart Transport Operations Platform

A working, end-to-end transport operations platform: vehicle registry, driver management,
trip dispatch, maintenance workflow, fuel/expense tracking, and analytics — with RBAC and
all mandatory business rules enforced server-side.

## Why it's built this way

Zero external npm packages. The backend uses only Node's built-in `http`, `fs`, and `crypto`
modules, and the frontend is plain HTML/CSS/JS. That means **no `npm install` is required** —
it runs anywhere Node runs, instantly, with no dependency/version issues.

Data persists to a local `data.json` file (acting as the database), which is auto-created
with seed data on first run.

## Run it

```bash
node server.js
```

Then open **http://localhost:3000** in your browser.

(Optional: `PORT=4000 node server.js` to use a different port.)

## Demo logins (password for all: `password123`)

| Role | Email |
|---|---|
| Fleet Manager | fleet@transitops.com |
| Driver | driver@transitops.com |
| Safety Officer | safety@transitops.com |
| Financial Analyst | finance@transitops.com |

Each role sees a different set of nav items and has different write permissions
(enforced both in the UI and — more importantly — on every API endpoint).

## What's implemented

- **Auth + RBAC**: token-based sessions, 4 roles, permission checks on every API route.
- **Dashboard**: live KPIs (active/available/in-maintenance vehicles, active/pending trips,
  drivers on duty, fleet utilization %), a status-breakdown chart, and filters by type/status/region.
- **Vehicle Registry**: CRUD, unique registration number enforced, status enum
  (Available / On Trip / In Shop / Retired).
- **Driver Management**: CRUD, license expiry tracking (flags expired licenses), status enum
  (Available / On Trip / Off Duty / Suspended).
- **Trip Management**: Draft → Dispatched → Completed → Cancelled lifecycle, with validation:
  - vehicle/driver must be Available
  - Retired/In Shop vehicles never selectable
  - Suspended drivers / expired licenses never selectable
  - cargo weight must not exceed vehicle max load
  - dispatch/complete/cancel automatically flips vehicle & driver status
- **Maintenance**: opening a record locks the vehicle to "In Shop" (hidden from dispatch);
  closing it releases the vehicle back to Available (unless Retired).
- **Fuel & Expense tracking**: per-vehicle fuel logs and misc. expenses (tolls, fines, etc.),
  rolled up into total operational cost.
- **Reports & Analytics**: fuel efficiency (km/L), fleet utilization, operational cost, and
  ROI per vehicle, plus **CSV export**.

## A note on the ROI formula

The spec defines `ROI = (Revenue − (Maintenance + Fuel)) / Acquisition Cost`, but the data
model (per the spec's own "Expected Database Entities") has no field for trip revenue/billing.
So this build estimates revenue at a flat ₹25/km against completed-trip distance, and includes
"other expenses" (tolls, fines) alongside fuel + maintenance in the cost side. This is called
out directly in the Reports view — swap in real billing data if you have it.

## Project structure

```
transitops/
  server.js          — backend: routing, auth, RBAC, business rules, persistence
  data.json           — auto-created on first run (seed data + all records)
  public/
    index.html        — app shell (login screen + dashboard shell)
    styles.css         — design system (tokens, layout, components)
    app.js             — frontend logic: views, forms, API calls
```

## Extending it

- **Bonus features not built** (per the spec's "optional/bonus" list): PDF export, email
  reminders for expiring licenses, document uploads, dark mode. The architecture (a plain
  REST API + vanilla JS frontend) makes all of these straightforward to bolt on.
- To move off the JSON file to a real database, only `server.js`'s `loadDB`/`saveDB` and the
  route handlers' array lookups need to change — the API contract can stay identical.
=======
# Odoo-hackathon-2026
444370733b146358e557549f5c8f3ea7da0af333
