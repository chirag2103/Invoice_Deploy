# Invoice Manager

A full-stack billing application for managing customers, sellers, sales documents, purchases, payments, and financial-year reports. The frontend uses React and Redux Toolkit; the API uses Express and MongoDB through Mongoose. PDFs are generated in the browser with pdfmake.

## Features

| Area                     | Available functions                                                                                                                                                                                                                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accounts                 | Registration, login, logout, profile updates, password updates, and password-reset API with configurable email delivery. Business records are scoped to the logged-in account.                                                                                                                                                  |
| Company profile          | Company details, GST information, bank details, logo, signature, and a preferred PDF template.                                                                                                                                                                                                                                  |
| Customers and sellers    | Create and edit parties, opening balances, search, sorting, pagination, archive, and restore. Archived parties remain available in historical documents and reports. Customer and seller pickers are sorted by name.                                                                                                            |
| Invoices                 | Create, edit, list, search, sort, filter by financial year, and download original or duplicate copies. Supports products, quantity, rate, UOM, HSN, line discounts, invoice discounts, GST, shipping details, order and challan references, delivery date, dispatch document number, transport, destination, and payment terms. |
| Invoice cancellation     | Void an invoice with a required reason. Preserve its number, original amount, contents, cancellation date, and cancelling user. Void invoices remain visible in lists and are excluded from financial totals. Further edits are blocked. PDF reprints show VOID.                                                                |
| Other sales documents    | Quotations, delivery challans, proforma invoices, and purchase orders, with document lists, editing, printing, and supported conversion flows into invoices.                                                                                                                                                                    |
| Purchases                | Record seller purchase invoices and seller payments, and view purchase transactions and summaries.                                                                                                                                                                                                                              |
| Customer payments        | Record, edit, and delete receipts independently of invoices. View customer payments and outstanding balances.                                                                                                                                                                                                                   |
| Statements and summaries | Customer and seller statements with date ranges, opening balances, invoices or purchases, payments, and running balances. Billing summaries include totals across matching records and an option to hide settled parties.                                                                                                       |
| Dashboard                | Financial-year revenue, receipts, purchases, seller payments, receivables, payables, cash flow, monthly figures, recent invoices, and monthly invoice PDF exports.                                                                                                                                                              |
| PDFs                     | Classic, modern, and minimal templates; original and duplicate invoice copies; saved tax breakdowns and rounding; company branding; and legacy print previews.                                                                                                                                                                  |
| Numbering and history    | Document sequences by account, document type, and April-to-March financial year. New invoices capture customer and company printing snapshots. Legacy invoices remain readable with fallback values.                                                                                                                            |
| Interface                | Responsive forms and navigation, pagination, search, sorting, financial-year selectors, and loading/error feedback.                                                                                                                                                                                                             |

### Current account and admin model

Each login owns its own business data. Shared company memberships, multiple users within one company, and company-specific administrator permissions have **not** been implemented.

The backend has an `admin` role and protected endpoints to read, update, or delete an individual user at `/api/admin/user/:id`. There is no dedicated frontend user-management screen or admin user-list endpoint. Frontend paths beginning with `/admin/` are ordinary authenticated billing pages; their names do not imply an admin-role restriction.

Invoice voiding currently requires ownership of the invoice and authentication; it is not restricted to an admin role.

## Repository structure

```text
Invoice_Deploy/
|-- backend/
|   |-- config/          # Validated configuration and MongoDB connection
|   |-- controller/      # Request handling and account-scoped operations
|   |-- middlewares/     # Authentication, authorization, and error handling
|   |-- migrations/      # Database indexes and legacy-data backfills
|   |-- models/          # Mongoose schemas and document sequences
|   |-- routes/          # API routes
|   |-- scripts/         # Administrator promotion command
|   |-- services/        # Totals, numbering, snapshots, and billing summaries
|   |-- tests/           # API integration and regression tests
|   |-- utils/           # Financial-year, pagination, and other helpers
|   |-- app.js           # Express application and middleware
|   `-- server.js        # Database connection and HTTP startup
|-- frontend/
|   |-- public/
|   `-- src/
|       |-- components/ # Forms, document lists, navigation, and printing
|       |-- hooks/      # Shared React hooks
|       |-- pages/      # Dashboard, parties, payments, and statements
|       |-- services/   # PDF generation, totals, sessions, and API helpers
|       |-- slices/     # Redux Toolkit state and async actions
|       `-- styles/     # Shared CSS and SCSS
|-- .github/workflows/  # Backend, frontend-build, and migration CI checks
|-- package.json        # Optional repository development tooling
`-- README.md
```

## Requirements

- Git, Node.js, and npm. The repository CI configuration uses Node.js 20; local checks have also run with Node.js 22.
- A MongoDB database. MongoDB Atlas or another replica set is required when transactions are enabled.
- SMTP credentials if password-reset email delivery is needed.

The frontend and backend have separate dependencies and start commands. Installing only the root package does not install either application.

## Clone and install

```sh
git clone --branch main https://github.com/chirag2103/Invoice_Deploy.git
cd Invoice_Deploy
npm ci --prefix backend
npm ci --prefix frontend
```

Optionally run `npm ci` at the repository root to install Husky, lint-staged, and Prettier tooling.

## Backend configuration

Copy `backend/.env.example` to `backend/config/config.env`, then edit the copied file. Do not overwrite an existing configuration when updating a working installation.

PowerShell:

```powershell
Copy-Item backend/.env.example backend/config/config.env
```

macOS/Linux:

```sh
cp backend/.env.example backend/config/config.env
```

Example for a standalone local development database:

```dotenv
NODE_ENV=development
PORT=4000
MONGOURI=mongodb://127.0.0.1:27017/invoice_manager
JWT_SECRET=replace-with-a-long-random-secret
JWT_EXPIRE=5d
COOKIE_EXPIRE=5
FRONTEND_URL=http://localhost:3000
CORS_ORIGINS=http://localhost:3000
SESSIONS_ENABLED=false
```

Generate a secret and paste its output into `JWT_SECRET`:

```sh
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

| Variable                                 | Purpose                                                                                                     |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `MONGOURI`                               | MongoDB connection string, including the database name.                                                     |
| `JWT_SECRET`                             | Authentication signing secret; use a long random value.                                                     |
| `PORT`                                   | Backend port; defaults to `4000`.                                                                           |
| `NODE_ENV`                               | `development`, `test`, or `production`.                                                                     |
| `JWT_EXPIRE`, `COOKIE_EXPIRE`            | Token lifetime and cookie lifetime in days, respectively.                                                   |
| `FRONTEND_URL`                           | Frontend base URL used for password-reset links.                                                            |
| `CORS_ORIGINS`                           | Comma-separated allowed browser origins. Set explicitly in production.                                      |
| `SESSIONS_ENABLED`                       | Enables transactions; defaults to true in production and false otherwise. Requires a replica set when true. |
| `SMPT_SERVICE`, `SMPT_HOST`, `SMPT_PORT` | Email provider, host, and port; defaults support Gmail on port 465.                                         |
| `SMPT_MAIL`, `SMPT_PASSWORD`             | Email account and password or provider app password.                                                        |

The `SMPT_` spelling is intentional: these are the names currently read by the code. Login and billing do not require email configuration, but password-reset email does. Password-reset endpoints exist in the API; the current frontend does not provide a complete reset-screen flow.

## Frontend configuration

Create `frontend/.env.development.local` for your local API URL:

```dotenv
REACT_APP_API_URL=http://localhost:4000
```

The repository already contains development and production API defaults. Local overrides avoid changing shared defaults. For your own deployment, set `REACT_APP_API_URL` in the build environment or `frontend/.env.production.local` to your backend's public URL. Frontend environment values are embedded into the JavaScript bundle at build time, so rebuild after changing them. Never put secrets in `REACT_APP_*` variables.

## Run locally

Start MongoDB or configure an accessible Atlas database first. Open two terminals at the repository root.

Terminal 1 - backend with automatic restart:

```sh
npm run dev --prefix backend
```

Terminal 2 - frontend:

```sh
npm start --prefix frontend
```

Open `http://localhost:3000`. The API listens at `http://localhost:4000` with the example configuration. `GET http://localhost:4000/api/health` returns database readiness and server uptime.

To run the backend without its development watcher:

```sh
npm start --prefix backend
```

## Using the application

1. Register an account and sign in.
2. Open Profile and enter company, GST, bank, logo, signature, and template details.
3. Add customers and sellers, including any opening balances.
4. Create an invoice or another sales document, add products and tax details, and save or download it using the available form actions.
5. Record customer receipts under Payments and seller bills/payments in the purchase sections.
6. Use statements, billing summaries, and dashboard financial-year reports to review balances and monthly activity.
7. When an issued invoice must be cancelled, click **Void** in an invoice list, enter a reason, and confirm. Its amount stops contributing to reports and balances, while its number and history remain visible. Voiding cannot be undone through the application.

Payments belong to a customer rather than a specific invoice. Voiding an invoice leaves those payments in place, so a customer's balance can become a credit. The original invoice amount remains visible for reference with an excluded-from-totals label. Monthly invoice exports omit void invoices; individual reprints carry a VOID marking.

## Billing assistant and product scanner

After signing in, open **Ask assistant**. Try “ABC Engineering pending payment”, “આજે કેટલું વેચાણ થયું છે?”, “Compare November and December sales”, “Show top five customers”, or “Download invoice 125”. The app calculates balances using opening balances, active invoices and receipts. Sales and collections default to the current April–March financial year. Named months use the latest occurrence through the current month. Report replies show the dates used.

1. Type “Create invoice for ABC Engineering”. Choose a customer if asked.
2. Enter “Add 5 bearings at 200” or select **Scan products**. The scanner is also available on the invoice form. Photograph one page at a time. The default order is unit rate, description, quantity. Explicit column headings take precedence.
3. Check every row against the image, correct unclear values, then append the reviewed items. Repeat for additional pages. Try “Change the first item quantity to 6” or “Apply 12% GST”.
4. Check the customer, date, tax type and total. Confirm to save and download the PDF, or **Edit in full form** for more fields. For a receipt, try “Record 5000 received from ABC Engineering by NEFT”. Each assistant draft has a single confirmation ID. After a connection failure, check the list before creating another draft.

**Speak** records up to 30 seconds in a supported browser on HTTPS or localhost. Stop recording, check the English, Gujarati or mixed transcript, then send it. Recognition quality varies. Manual typing and the existing forms remain available. Drafts live in browser memory for 30 minutes and are cleared on logout or reload. Closing the assistant hides the draft.

### Cloud setup

Use the AI settings in [backend/.env.example](backend/.env.example) in the server environment or ignored config file. Restart the backend after changes. Set `AI_ENABLED=true`, `AI_FREE_ONLY=true` and `AI_AUTO_FALLBACK=true`. Supply one or more of `GEMINI_API_KEY`, the pair `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`, or `OPENROUTER_API_KEY`. Cloudflare needs Workers AI access. Never put credentials in frontend variables.

The comma-separated `AI_CHAT_PROVIDERS`, `AI_VISION_PROVIDERS` and `AI_VOICE_PROVIDERS` settings control preference. The backend supports Gemini 3.1 Flash Lite, Cloudflare Workers AI, and OpenRouter Free. The message composer offers Gemini and Cloudflare. Cloudflare uses Llama 3.1 8B Fast for text, Mistral Small 3.1 for images and Whisper Large V3 Turbo for audio. Voice skips OpenRouter. Missing credentials are skipped. Disabling cloud inference still allows built-in commands.

Recognized commands run locally on the app server. Use the model picker in the message composer to select Gemini or Cloudflare for requests that need cloud processing. Cloudflare is the default for customer documents. Use Gemini Free with sample data under its data-use terms. Gemini can fall back to Cloudflare when unavailable. OpenRouter configuration remains available for backend benchmarking.

Attach a photo or a PDF from the composer and send it with an optional note. The browser renders up to 10 PDF pages from a file under 16 MB and sends the page images for extraction. The assistant prepares the invoice items and available order, delivery, and shipping details. It matches a buyer against active customers by GSTIN or exact name. Choose a customer if there is no unique match. Review the extracted values and select the tax rate and type if the document did not establish them. You can then confirm the draft or open it in the full invoice form. Files are processed without saving the source document. Usage shows the configured assistant providers, calls, and cooldowns.

Use accounts on free plans with billing disabled. The app selects free-capable models, limits OpenRouter to zero-priced routes and never upgrades a plan. It cannot verify or cap charges on a Gemini or Cloudflare account with billing already enabled. The assistant tries the next eligible service on an error or invalid response. If none succeeds, use manual entry. The authenticated API under `/api/ai` offers POST routes `chat`, `scan-products`, `transcribe`, `import-page`, `import-customers` and `confirm`, and GET `usage`. Only confirmation can write a billing record.

### Reproducing the provider comparison

Run `node scripts/benchmarkAssistant.js` from `backend/` with free-tier credentials. This sends 40 synthetic classification prompts per provider and consumes quota. Pass `gemini` or `cloudflare` to select one provider and an optional zero-based starting index to resume. For non-sensitive media, put files and a JSON array named `cases.json` under the ignored `backend/ai-samples/` directory. Each file is sent to both providers when running the full benchmark.

Run `node scripts/benchmarkAssistant.js --local-only` to check the command parser without provider calls. Run `node scripts/benchmarkAssistant.js --media-only` to compare the two providers on just the photos and recordings in the manifest. Use `openrouter` to test the optional backup separately for text or photos. The benchmark reports exact matches, unavailable replies, and average and peak response times by capability.

```json
[
  {"kind":"vision","file":"items.jpg","mime":"image/jpeg","expected":{"items":[{"name":"Bearing","quantity":5,"rate":200}]}},
  {"kind":"voice","file":"receipt.wav","mime":"audio/wav","expected":{"text":"Record a payment of 5000 from Example Engineering"}}
]
```

The initial live comparison measured action labels only. Gemini matched 35 of 40 across two batches, including a paced retry after the first batch stalled. Cloudflare matched 27 of 40. Invalid or unavailable replies counted as misses. Both read all five rows across two synthetic images and correctly transcribed the amount in one synthesized English receipt. The second image tested explicit headings, decimal values, and a product code. Vision timings varied by image. Gemini took 1.70 and 2.99 seconds, and Cloudflare took 3.13 and 2.71 seconds. Audio took 2.05 seconds on Gemini and 2.83 seconds on Cloudflare. A separate test simulated a Gemini quota error and successfully used Cloudflare.

The local parser handled all 30 supported prompts without calling an AI provider. It also redirected seven unsupported commands to help. Three unsupported prompts still needed classification. In a live smoke test, OpenRouter classified a balance prompt correctly in 10.7 seconds and returned a rate limit for the image request. It remains an optional backup. The real-media comparison is pending handwritten samples and Gujarati or mixed-language recordings.

## Existing data and migrations

Switching branches or updating application files does not itself migrate or replace MongoDB data. The database selected by `MONGOURI` determines which records the app uses. Existing invoices without a status continue to be treated as active. Historical invoices without a printing snapshot use available current profile/customer data; historical values are not invented.

Migration commands run from `backend/`:

```sh
cd backend
npm run migrate:status
npm run migrate:up
```

The migration set creates indexes and backfills financial-year metadata, timestamps, and tax breakdowns. The tax backfill preserves stored invoice totals; financial-year collisions and tax variances are logged for manual review. Review the migration files and back up an existing database before applying them. Migration rollback support varies by file; do not assume `migrate:down` restores a previous database state. Migrations are not automatically applied by `npm start`.

## Administrator command

Register the intended account first, then run from `backend/` against the intended database:

```sh
npm run make-admin -- owner@example.com
```

This changes that existing user's role to `admin`. It does not create a shared company, add company staff, or provide a frontend admin console.

## Tests and checks

Backend:

```sh
npm run lint --prefix backend
npm test --prefix backend
```

Backend tests use a temporary MongoDB instance through `mongodb-memory-server`, not the configured business database. The first run may download a MongoDB binary.

Frontend:

```sh
npm test --prefix frontend -- --watchAll=false --runInBand
npm run build --prefix frontend
```

There is currently no frontend `lint` script. For an explicit ESLint check, run from `frontend/`:

```sh
npx eslint src
```

The root `lint:frontend` shortcut currently targets that missing script; use the direct command above. CI runs backend lint/tests, the frontend production build, and migrations against a throwaway database.

## Production operation

- Deploy the backend as a Node service with `backend/` as its working directory, install dependencies, and run `npm start`.
- Set `NODE_ENV=production`, a production database URI, a strong `JWT_SECRET`, the public `FRONTEND_URL`, and the allowed `CORS_ORIGINS`. Use a replica set with transactions enabled.
- Run `npm run build --prefix frontend` with the correct API URL. Deploy `frontend/build/` to a static host with a fallback to `index.html` for React Router routes. The backend does not serve the frontend build.
- Configure HTTPS, database backups, and health monitoring at `/api/health`.
- Deploy frontend and backend together when changing their API contract. Keep database credentials and email secrets in server configuration; `backend/config/config.env` is ignored by Git.

## Troubleshooting

| Symptom                                 | Check                                                                                                                                                             |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API fails to start                      | Confirm `MONGOURI` and `JWT_SECRET` are present, MongoDB is reachable, and the configured port is free.                                                           |
| Transaction or replica-set error        | Use Atlas/a replica set, or explicitly set `SESSIONS_ENABLED=false` for standalone local development.                                                             |
| Browser cannot reach API                | Check `REACT_APP_API_URL`, backend availability, and the exact frontend origin in `CORS_ORIGINS`. Restart/rebuild the frontend after changing environment values. |
| Refreshing a frontend route returns 404 | Configure the static host's SPA fallback to `index.html`.                                                                                                         |
| Password-reset email fails              | Configure the server's `SMPT_*` values and provider credentials.                                                                                                  |
| Reports show unexpected records         | Check the account, selected financial year, date range, opening balances, and the database in `MONGOURI`. Void invoices do not contribute to totals.              |
