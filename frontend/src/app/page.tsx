"use client";

import Papa from "papaparse";
import { useEffect, useMemo, useRef, useState } from "react";

type CsvRecord = Record<string, string>;

type ImportResponse = {
  meta: {
    model: string;
    provider: string;
    used_fallback: boolean;
    fallback_reason: string;
    extraction_notice: string;
    total_input_rows: number;
    csv_headers: string[];
  };
  imported_records: CsvRecord[];
  skipped_records: Array<{
    row_number: number;
    reason: string;
    raw_row: CsvRecord;
  }>;
  total_imported: number;
  total_skipped: number;
};

type ProviderStatus = {
  active_provider: string;
  active_model: string;
  has_openai_key: boolean;
  fallback_enabled: boolean;
  fallback_provider: string;
  fallback_model: string;
  note: string;
};

const apiBase =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") || "http://localhost:4000";

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function parseCsv(file: File): Promise<{ headers: string[]; rows: CsvRecord[] }> {
  return new Promise((resolve, reject) => {
    Papa.parse<CsvRecord>(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (header) => header.trim(),
      complete: (result) => {
        const hardErrors = result.errors.filter(
          (error) => error.code !== "UndetectableDelimiter",
        );

        if (hardErrors.length > 0) {
          reject(new Error(hardErrors.map((error) => error.message).join("; ")));
          return;
        }

        resolve({
          headers: result.meta.fields || [],
          rows: result.data,
        });
      },
      error: (error) => reject(error),
    });
  });
}

function DataTable({
  title,
  subtitle,
  headers,
  rows,
  emptyState,
}: {
  title: string;
  subtitle?: string;
  headers: string[];
  rows: CsvRecord[];
  emptyState: string;
}) {
  return (
    <section className="rounded-2xl border border-teal-100 bg-white/90 p-4 shadow-sm md:p-5">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
          {subtitle ? <p className="text-sm text-slate-500">{subtitle}</p> : null}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-teal-200 bg-teal-50/70 px-4 py-8 text-center text-sm text-slate-500">
          {emptyState}
        </div>
      ) : (
        <div className="max-h-[26rem] overflow-auto rounded-xl border border-slate-200">
          <table className="min-w-full border-separate border-spacing-0 text-sm">
            <thead className="sticky top-0 z-10 bg-slate-100/95 backdrop-blur">
              <tr>
                {headers.map((header) => (
                  <th
                    key={header}
                    className="border-b border-slate-200 px-3 py-2 text-left font-semibold whitespace-nowrap text-slate-700"
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`row-${index}`} className="odd:bg-white even:bg-slate-50/80">
                  {headers.map((header) => (
                    <td
                      key={`${index}-${header}`}
                      className="border-b border-slate-100 px-3 py-2 text-slate-700 align-top"
                    >
                      <div className="max-w-[18rem] whitespace-pre-wrap break-words">
                        {row[header] || "-"}
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function Home() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewHeaders, setPreviewHeaders] = useState<string[]>([]);
  const [previewRows, setPreviewRows] = useState<CsvRecord[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [error, setError] = useState<string>("");
  const [result, setResult] = useState<ImportResponse | null>(null);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const [providerStatusError, setProviderStatusError] = useState<string>("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const samplePreviewRows = useMemo(() => previewRows.slice(0, 12), [previewRows]);

  useEffect(() => {
    async function loadProviderStatus() {
      try {
        const response = await fetch(`${apiBase}/api/import/provider`);
        if (!response.ok) {
          throw new Error("Provider check failed");
        }

        const payload = (await response.json()) as ProviderStatus;
        setProviderStatus(payload);
        setProviderStatusError("");
      } catch {
        setProviderStatus(null);
        setProviderStatusError("Could not load extractor pre-check.");
      }
    }

    void loadProviderStatus();
  }, []);

  async function handleFile(file: File) {
    setError("");
    setResult(null);

    if (!file.name.toLowerCase().endsWith(".csv")) {
      setError("Please upload a valid CSV file.");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setError("File is too large. Maximum size is 5MB.");
      return;
    }

    try {
      const parsed = await parseCsv(file);
      setSelectedFile(file);
      setPreviewHeaders(parsed.headers);
      setPreviewRows(parsed.rows);
    } catch (uploadError) {
      const message =
        uploadError instanceof Error ? uploadError.message : "Failed to parse CSV";
      setError(message);
    }
  }

  async function confirmImport() {
    if (!selectedFile) {
      setError("Please upload a file before confirming import.");
      return;
    }

    setError("");
    setIsImporting(true);

    const formData = new FormData();
    formData.append("file", selectedFile);

    try {
      const response = await fetch(`${apiBase}/api/import/process`, {
        method: "POST",
        body: formData,
      });

      const payload = (await response.json()) as ImportResponse | { error: string };
      if (!response.ok) {
        throw new Error("error" in payload ? payload.error : "Import failed");
      }

      setResult(payload as ImportResponse);
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : "Import failed";
      setError(message);
    } finally {
      setIsImporting(false);
    }
  }

  function resetAll() {
    setSelectedFile(null);
    setPreviewHeaders([]);
    setPreviewRows([]);
    setError("");
    setResult(null);
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 md:px-8 md:py-10">
      <section className="animate-rise-in rounded-3xl border border-teal-100 bg-white/90 p-5 shadow-sm md:p-8">
        <p className="mb-2 text-xs font-semibold tracking-[0.18em] text-teal-700 uppercase">
          Software Developer Assignment
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 md:text-4xl">
          GrowEasy AI CSV Importer
        </h1>
        <p className="mt-3 max-w-3xl text-sm text-slate-600 md:text-base">
          Upload any valid CSV, preview the original data, and then confirm AI-powered
          extraction into GrowEasy CRM fields.
        </p>
      </section>

      <section className="animate-rise-in rounded-2xl border border-teal-100 bg-white/90 p-4 shadow-sm md:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Step 1: Upload CSV</h2>
            <p className="mt-1 text-sm text-slate-500">
              Drag and drop or use the file picker. Max size: 5MB.
            </p>
          </div>
          <a
            href="/sample-template.csv"
            className="inline-flex items-center justify-center rounded-full border border-teal-200 px-4 py-2 text-sm font-semibold text-teal-700 transition hover:bg-teal-50"
          >
            Download Sample CSV Template
          </a>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              void handleFile(file);
            }
          }}
        />

        <button
          type="button"
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            const file = event.dataTransfer.files?.[0];
            if (file) {
              void handleFile(file);
            }
          }}
          onClick={() => inputRef.current?.click()}
          className={cn(
            "mt-4 w-full rounded-2xl border-2 border-dashed px-5 py-10 text-center transition",
            isDragging
              ? "border-teal-500 bg-teal-50"
              : "border-teal-200 bg-teal-50/60 hover:bg-teal-50",
          )}
        >
          <p className="text-lg font-semibold text-slate-800">Drop your CSV here</p>
          <p className="mt-1 text-sm text-slate-500">or click to browse from your device</p>
          {selectedFile ? (
            <p className="mt-4 inline-flex rounded-full bg-white px-3 py-1 text-xs font-semibold text-teal-700">
              Selected: {selectedFile.name}
            </p>
          ) : null}
        </button>
      </section>

      <DataTable
        title="Step 2: CSV Preview"
        subtitle={
          previewRows.length > 0
            ? `Showing ${samplePreviewRows.length} of ${previewRows.length} rows`
            : undefined
        }
        headers={previewHeaders}
        rows={samplePreviewRows}
        emptyState="Upload a CSV to preview parsed rows. AI processing will only run after confirmation."
      />

      <section className="animate-rise-in rounded-2xl border border-teal-100 bg-white/90 p-4 shadow-sm md:p-6">
        <h2 className="text-xl font-semibold text-slate-900">Step 3: Confirm Import</h2>
        <p className="mt-1 text-sm text-slate-500">
          This sends the file to the backend and triggers AI extraction in batches.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          {providerStatus ? (
            <span className="rounded-full border border-teal-200 bg-teal-50 px-3 py-1 font-semibold text-teal-700">
              Active extractor: {providerStatus.active_provider} ({providerStatus.active_model})
            </span>
          ) : null}
          {providerStatus?.fallback_enabled ? (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-semibold text-amber-700">
              Fallback: {providerStatus.fallback_provider} ({providerStatus.fallback_model})
            </span>
          ) : null}
          {providerStatusError ? (
            <span className="rounded-full border border-red-200 bg-red-50 px-3 py-1 font-semibold text-red-700">
              {providerStatusError}
            </span>
          ) : null}
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => void confirmImport()}
            disabled={!selectedFile || isImporting}
            className="inline-flex items-center justify-center rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {isImporting ? "Processing with AI..." : "Confirm and Import"}
          </button>
          <button
            type="button"
            onClick={resetAll}
            className="inline-flex items-center justify-center rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Reset
          </button>
        </div>

        {error ? (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}
      </section>

      <section className="grid gap-4 md:grid-cols-4">
        <div className="rounded-2xl border border-teal-100 bg-white/90 p-4 shadow-sm">
          <p className="text-sm text-slate-500">Total Input Rows</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {result?.meta.total_input_rows ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-teal-100 bg-white/90 p-4 shadow-sm">
          <p className="text-sm text-slate-500">Total Imported</p>
          <p className="mt-2 text-2xl font-bold text-emerald-700">
            {result?.total_imported ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-teal-100 bg-white/90 p-4 shadow-sm">
          <p className="text-sm text-slate-500">Total Skipped</p>
          <p className="mt-2 text-2xl font-bold text-amber-600">
            {result?.total_skipped ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-teal-100 bg-white/90 p-4 shadow-sm">
          <p className="text-sm text-slate-500">Extractor</p>
          <p className="mt-2 text-sm font-semibold text-slate-900">
            {result
              ? `${result.meta.provider}: ${result.meta.model}${result.meta.used_fallback ? " (fallback)" : ""}`
              : "-"}
          </p>
        </div>
      </section>

      {result?.meta.extraction_notice ? (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <p className="font-semibold">Fallback Notice</p>
          <p className="mt-1">{result.meta.extraction_notice}</p>
          {result.meta.fallback_reason ? <p className="mt-1">Reason: {result.meta.fallback_reason}</p> : null}
        </section>
      ) : null}

      <DataTable
        title="Step 4: Parsed CRM Records"
        subtitle={result ? `Successfully extracted ${result.total_imported} records` : undefined}
        headers={
          result?.imported_records.length
            ? Object.keys(result.imported_records[0])
            : [
                "created_at",
                "name",
                "email",
                "country_code",
                "mobile_without_country_code",
                "company",
                "city",
                "state",
                "country",
                "lead_owner",
                "crm_status",
                "crm_note",
                "data_source",
                "possession_time",
                "description",
              ]
        }
        rows={result?.imported_records || []}
        emptyState="Parsed CRM records will appear here after confirmation."
      />

      <DataTable
        title="Skipped Records"
        subtitle={result ? `${result.total_skipped} skipped rows` : undefined}
        headers={["row_number", "reason", "raw_row"]}
        rows={(result?.skipped_records || []).map((row) => ({
          row_number: String(row.row_number),
          reason: row.reason,
          raw_row: JSON.stringify(row.raw_row),
        }))}
        emptyState="Skipped rows (if any) will appear here with reasons."
      />
    </main>
  );
}
