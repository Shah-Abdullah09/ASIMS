# ASIMS

Automated Scholarship and Internship Management System, Air University Multan Campus (FYP).

Release `v2.0` covers both modules.

**Scholarship module:** the Need Based Financial Grant application (Form 1) and stamp-paper income declarations
(Form 2), the approval chain (Placement Office, DAC, Director, Registrar, Vice Chancellor), Finance's fee adjustment
and the award letter, an automatic document check (OCR), notifications, reports and the Administrator's management
screens.

**Internship module:** the student's internship request with a shared company list; review by the Departmental
Internship Coordinator (DIC) and approval by the Placement Office; the Internship Recommendation Letter (PDF, signed
copy and scan); the Faculty Supervisor assigned by the DIC; the joining form and internship documents; the weekly
activity log (Form E) and progress reports (Form D) reviewed by the Faculty Supervisor, with deadlines and reminders;
the final work, the site supervisor's evaluation (Form C) and the grade; DIC verification and the Placement Office's
final check of every document; the completion summary; printed and blank Forms C, D and E; dashboards for each role,
internship reports with CSV export and company merging.

**Interface:** one layout for every role: a sidebar showing only the pages the role may open (a drawer on tablets
and phones), a top bar with notifications and the account menu, and a dashboard with the work waiting for the role
in both modules. One white-and-blue theme (Air University blue #2086BF on white), also on devices set to dark mode;
pages print without the navigation.

## Stack
- Backend: Django 5 + Django REST Framework, JWT (SimpleJWT), PostgreSQL; ReportLab (letters as PDF);
  Tesseract through pytesseract and pypdf (document check)
- Frontend: React (Vite), React Router
- Tests: pytest, Vitest + Testing Library, Playwright (end to end, with screenshots)
- API docs: OpenAPI at `/api/v1/docs/`

## Layout
- `backend/` Django project (`config/`) and apps in `backend/apps/`:
  `accounts` (login, roles, departments, programs), `scholarships` (application, chain, finance, award letter,
  reports), `internships` (request, companies, chain, recommendation letter, supervisor, documents, Forms D and E),
  `workflow` (shared approval engine and chain runner), `audit` (append-only audit log), `documents` (uploads,
  file checks, OCR, letterhead PDF), `notifications`
- `frontend/` React app: `src/AppShell.jsx` and `src/nav.js` (layout and role menu), `src/index.css` (design
  tokens and layout), `src/common/` (shared form fields, decision box, timeline, letter panel, icons, page styles),
  `src/scholarship/`, `src/review/`, `src/internship/`, `src/manage/`; `frontend/e2e/` the Playwright tests
- `.github/workflows/ci.yml` runs the backend, frontend and end-to-end tests on every push

## Run the backend
```
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env      # then set DB_PASSWORD (see .env.example for email and production settings)
python manage.py migrate
python manage.py runserver
```
Test: `pytest -q`

Optional: install Tesseract OCR (on Windows the UB Mannheim build) so the automatic document check can read photos
and scans; without it, PDFs with text are still checked.

Emails print in the backend console unless `EMAIL_HOST` is set in `.env`. For testing,
`python manage.py password_link <email>` prints a reset link (`--invite` for an invitation link).

Reminders: run `python manage.py send_reminders` once a day (Windows Task Scheduler or cron). It reminds students
of overdue internship work and Faculty Supervisors of work waiting for review, each at most once a week.

## Run the frontend
```
cd frontend
npm install
npm run dev      # http://localhost:5173
```
Tests: `npm test` (unit), `npm run e2e` (the scholarship and internship chains, the main screens at phone size and the
theme on a device set to dark mode, in Chrome on a throwaway database; screenshots in `frontend/e2e/screenshots/`
and its `internship/`, `mobile/` and `theme/` folders). On Windows run `npm test`
from a path with an upper-case drive letter (`D:\...`): Vitest fails to start from `d:\...`.

## Accounts
Students register themselves (choosing their department and program) and verify their email. Staff accounts are
created by the Administrator under Manage > Users (an emailed invitation lets them choose their own password); DAC
members, DICs and Faculty Supervisors belong to a department. Programs are managed under Manage > Programs.

## Production
Set `DJANGO_DEBUG=False`, a long random `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS` and `CORS_ALLOWED_ORIGINS`.
HTTPS redirect, secure cookies and HSTS switch on automatically; behind an HTTPS proxy also set
`DJANGO_BEHIND_PROXY=True`. Run `python manage.py check --deploy`.

## Internship settings
Policy values are kept in one place, `backend/apps/internships/choices.py`: the 6 or 8 week duration, the Form C
statements, the marks (Forms D and E 20, final report 30, viva 20, Form C 30) and the letter-grade scale
(`GRADE_SCALE`, to be checked against the university's official scale). The final deadline of each year is set under
Manage > Internship deadlines.

## Development workflow
One branch per phase (`phase-N-name`). A phase is merged into `main` and tagged only after its tests pass on CI
(backend, frontend and end-to-end; the CI runners use Ubuntu 24.04 and UTC, the app uses Asia/Karachi).
