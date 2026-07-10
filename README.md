# GrowEasy AI CSV Importer Assignment

This project implements the full assignment with:

- Frontend: Next.js + TypeScript + Tailwind CSS
- Backend: Node.js + Express
- AI extraction: OpenAI (with a local heuristic fallback when API key is not configured)

## Project Structure

- `frontend` -> Next.js app for upload, preview, confirm, and result display
- `backend` -> Express API for CSV processing and AI field extraction

## Functional Flow

1. Upload CSV (drag-drop or file picker)
2. Preview parsed CSV rows on the frontend (no AI call yet)
3. Confirm Import triggers backend API
4. Backend parses CSV, runs AI extraction in batches, normalizes output, skips invalid records, and returns structured JSON
5. Frontend displays imported and skipped records with totals

## CRM Rules Implemented

- Allowed `crm_status`: `GOOD_LEAD_FOLLOW_UP`, `DID_NOT_CONNECT`, `BAD_LEAD`, `SALE_DONE`
- Allowed `data_source`: `leads_on_demand`, `meridian_tower`, `eden_park`, `varah_swamy`, `sarjapur_plots`
- Invalid `created_at` values are cleared
- Multiple emails/mobile numbers:
  - first value kept in primary field
  - remaining values appended to `crm_note`
- Records with neither email nor mobile are skipped

## Local Setup

## 1) Backend

```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

Backend runs on `http://localhost:4000`.

Set in `backend/.env`:

- `OPENAI_API_KEY=...` (required for real AI extraction)
- `OPENAI_MODEL=gpt-4.1-mini` (optional)
- `CORS_ORIGIN=http://localhost:3000`

Optional free/open-source fallback:

- `ENABLE_GEMINI_FALLBACK=true`
- `GEMINI_API_KEY=...`
- `GEMINI_MODEL=gemini-1.5-flash`

- `ENABLE_HF_FALLBACK=true`
- `HF_API_KEY=` (optional for quick demo, recommended to avoid strict anonymous limits)
- `HF_MODEL=mistralai/Mistral-7B-Instruct-v0.3`

- `ENABLE_OLLAMA_FALLBACK=true`
- `OLLAMA_BASE_URL=http://localhost:11434`
- `OLLAMA_MODEL=llama3.1:8b`

Fallback priority when OpenAI is unavailable: Gemini -> Hugging Face -> Ollama -> local heuristic.

If all external providers fail, backend uses local heuristic extraction and still returns valid CRM schema.

## 2) Frontend

```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

Frontend runs on `http://localhost:3000`.

Set in `frontend/.env.local`:

- `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000`

## API

### POST `/api/import/process`

- Content-Type: `multipart/form-data`
- Form key: `file` (CSV)

Response:

```json
{
  "meta": {
    "model": "gpt-4.1-mini",
    "used_fallback": false,
    "total_input_rows": 100,
    "csv_headers": ["name", "email", "phone"]
  },
  "imported_records": [],
  "skipped_records": [],
  "total_imported": 95,
  "total_skipped": 5
}
```

## Live Deployment

- Frontend: https://groweasy-8y4ofkjg5-rishabh2503s-projects.vercel.app/
- Backend: https://groweasy-csv-iyq9.vercel.app/

## Deployment Notes (Two Vercel Projects)

This project is deployed as two separate Vercel projects:

- `frontend` (Next.js)
- `backend` (Express API)

### Frontend Environment Variables (Vercel)

Set in frontend project settings:

- `NEXT_PUBLIC_API_BASE_URL=https://groweasy-csv-iyq9.vercel.app`

### Backend Environment Variables (Vercel)

Set in backend project settings:

- `CORS_ORIGIN=https://groweasy-8y4ofkjg5-rishabh2503s-projects.vercel.app`
- `OPENAI_API_KEY=...`
- `OPENAI_MODEL=gpt-4.1-mini`

Optional fallback providers:

- `ENABLE_GEMINI_FALLBACK=true`
- `GEMINI_API_KEY=...`
- `GEMINI_MODEL=gemini-flash-latest`
- `ENABLE_HF_FALLBACK=true`
- `HF_API_KEY=...`
- `HF_MODEL=mistralai/Mistral-7B-Instruct-v0.3`

Notes:

- Do not set `PORT` on Vercel.
- Keep `CORS_ORIGIN` without trailing slash.
- If frontend env variables are changed, trigger a frontend redeploy.

## UI Screenshots

Add screenshots under `docs/images/` and reference them here.

Suggested files:

- `docs/images/home-upload-preview.png`
- `docs/images/import-result.png`

Example markdown:

```md
![Upload and preview](docs/images/home-upload-preview.png)
![Import result](docs/images/import-result.png)
```

## Submission Checklist

Email to `varun@groweasy.ai` with:

- Hosted application URL
- GitHub repository URL
- Position applied: `Software Developer (Full-Time)`
