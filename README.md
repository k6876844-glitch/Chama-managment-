# Umoja Chama: Chama Management System

A web-based system (installable as a PWA, a Progressive Web App) for managing a chama's members, contributions,
loans and repayments, fines, expenses, meetings and attendance, and reports, with role-based access control.

It is **multi-chama**: one installation hosts many savings groups. Anyone can start a chama (and becomes
its chairperson), members join with the chama's join code, and each chama only ever sees its own records.
One person can belong to several chamas with the same phone number. The app always shows who is logged in,
with their role and chama.

The backend is **Node.js + Express + MySQL** and implements the API in [docs/api.md](docs/api.md).

```
chama/
├── frontend/            PWA: plain HTML, CSS and JavaScript, no build step
│   ├── index.html       Landing page
│   ├── app.html         The system (login + all modules)
│   ├── js/config.js     ← set API_BASE to the backend you are running
│   ├── js/api.js        fetch wrapper (token, errors, loading events)
│   ├── js/ui.js         Shared UI: icons, forms + validation, dialogs, tables, toasts, CSV export
│   ├── js/charts.js     Dependency-free SVG charts (work offline)
│   ├── js/core.js       Roles, view registry, request cache, routing helpers
│   ├── js/app.js        Shell: login/sign-up, sidebar/drawer, search, notifications
│   ├── js/views/        One file per module (dashboard, members, loans, reports…)
│   ├── css/app.css      App design system (light + dark, responsive, print/PDF)
│   ├── css/style.css    Landing page
│   └── sw.js, manifest.webmanifest, icon.svg
├── database/
│   └── schema.sql       MySQL schema: one source for the ERD and the Node backend
├── docs/
│   └── api.md           Endpoints, request/response shapes, who may call what
└── backend-node/        Node.js + Express + mysql2 + JWT
    ├── src/server.js, src/app.js
    ├── src/routes.js    Every route and the roles allowed on it
    ├── src/middleware/  authenticate, authorize(roles), error handler
    ├── src/controllers/ One file per module
    └── scripts/         init-db.js, migrate-multi-chama.js, create-admin.js
```

## Modules and roles

| Module | Chairperson | Treasurer | Secretary | Member |
|---|---|---|---|---|
| Members | add, edit, assign roles, deactivate | view | add, edit | own profile |
| Contributions | view all, record | record, edit | view all | own only |
| Loans | approve / reject | record repayments | view all | apply, own only |
| Fines | waive | add, mark paid | add | own only |
| Expenses | view | record, edit, delete | view | view |
| Meetings & attendance | schedule, minutes | view | schedule, minutes, attendance | view |
| Reports | group summary, any statement | same | same | own statement |

## Prerequisites

- **MySQL 8** (or MariaDB 10.5+). XAMPP is fine on Windows
- Node.js 20+

## Run the backend

```bash
cd backend-node
cp .env.example .env              # then set DB_PASSWORD and JWT_SECRET
npm install
npm run db:init                   # creates the database and tables
npm run dev                       # API on http://localhost:3000/api
```

Then open the app and choose **New chama** to create the first chama and its chairperson. Or from the command line:
`npm run create-admin -- "Jane Wanjiru" 0712345678 secret123 "Umoja Chama"`.

**Upgrading a database from the single-chama version?** Run `npm run migrate` once. It creates one chama from the
old settings, moves every existing member and record into it, and prints its join code. Running it again is harmless.

## Run the frontend

Set `API_BASE` in [frontend/js/config.js](frontend/js/config.js) (the backend runs on port 3000). Then serve the folder:

```bash
cd frontend
python3 -m http.server 5500       # or VS Code "Live Server"
```

Open http://localhost:5500/app.html and log in with the chairperson's phone number and password.
Add the treasurer, secretary and members from the Members page, or share the chama's join code
(Settings → My chama) so members can sign up themselves with **Join a chama**.

## Notes

- Interest is flat: KES 10,000 at 10% means KES 11,000 to repay. The default rate lives in the `settings` table.
- `cash_at_hand = contributions + repayments + fines paid − loans issued − expenses`.
- Members are deactivated, never deleted, so the financial history stays complete.
- The `reminders` table is in place for payment and meeting reminders. The SMS/email sending
  (e.g. Africa's Talking) and M-Pesa Daraja integration are the next things to build.
