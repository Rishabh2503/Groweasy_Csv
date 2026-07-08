require("dotenv").config();

const cors = require("cors");
const express = require("express");
const multer = require("multer");
const { parseCsvBuffer } = require("./csv");
const { extractLeadsWithAi } = require("./ai");
const { normalizeLead, hasContactInfo } = require("./normalizer");

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
});

app.use(
  cors({
    origin: process.env.CORS_ORIGIN || "*",
  }),
);
app.use(express.json({ limit: "1mb" }));

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "groweasy-csv-ai-importer-backend",
  });
});

app.get("/api/import/provider", (_req, res) => {
  const hasOpenAiKey = Boolean(process.env.OPENAI_API_KEY);
  const openAiModel = process.env.OPENAI_MODEL || "gpt-4.1-mini";
  const enableGeminiFallback =
    process.env.ENABLE_GEMINI_FALLBACK === "true" || Boolean(process.env.GEMINI_API_KEY);
  const geminiModel = process.env.GEMINI_MODEL || "gemini-1.5-flash";
  const enableHuggingFaceFallback = process.env.ENABLE_HF_FALLBACK === "true";
  const huggingFaceModel = process.env.HF_MODEL || "mistralai/Mistral-7B-Instruct-v0.3";
  const enableOllamaFallback = process.env.ENABLE_OLLAMA_FALLBACK === "true";
  const ollamaModel = process.env.OLLAMA_MODEL || "llama3.1:8b";

  let activeProvider = "heuristic";
  let activeModel = "heuristic-local";

  if (hasOpenAiKey) {
    activeProvider = "openai";
    activeModel = openAiModel;
  } else if (enableGeminiFallback) {
    activeProvider = "gemini";
    activeModel = geminiModel;
  } else if (enableHuggingFaceFallback) {
    activeProvider = "huggingface";
    activeModel = huggingFaceModel;
  } else if (enableOllamaFallback) {
    activeProvider = "ollama";
    activeModel = ollamaModel;
  }

  return res.json({
    active_provider: activeProvider,
    active_model: activeModel,
    has_openai_key: hasOpenAiKey,
    fallback_enabled: enableGeminiFallback || enableHuggingFaceFallback || enableOllamaFallback,
    fallback_provider: enableGeminiFallback
      ? "gemini"
      : enableHuggingFaceFallback
        ? "huggingface"
        : enableOllamaFallback
          ? "ollama"
          : "heuristic",
    fallback_model: enableGeminiFallback
      ? geminiModel
      : enableHuggingFaceFallback
        ? huggingFaceModel
        : enableOllamaFallback
          ? ollamaModel
          : "heuristic-local",
    note:
      "Active provider is a pre-check based on current config; quota/rate-limit can trigger runtime fallback.",
  });
});

app.post("/api/import/process", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        error: "CSV file is required. Send multipart/form-data with key 'file'.",
      });
    }

    const { records: rawRows, headers } = parseCsvBuffer(req.file.buffer);
    if (rawRows.length === 0) {
      return res.status(400).json({
        error: "CSV does not contain any data rows.",
      });
    }

    const aiResult = await extractLeadsWithAi(rawRows);

    const importedRecords = [];
    const skippedRecords = [];

    aiResult.records.forEach((record, index) => {
      const normalized = normalizeLead(record);
      if (!hasContactInfo(normalized)) {
        skippedRecords.push({
          row_number: index + 2,
          reason: "Record has neither email nor mobile number.",
          raw_row: rawRows[index],
        });
        return;
      }

      importedRecords.push(normalized);
    });

    return res.json({
      meta: {
        model: aiResult.model,
        provider: aiResult.provider,
        used_fallback: aiResult.usedFallback,
        fallback_reason: aiResult.fallbackReason,
        extraction_notice: aiResult.extractionNotice,
        total_input_rows: rawRows.length,
        csv_headers: headers,
      },
      imported_records: importedRecords,
      skipped_records: skippedRecords,
      total_imported: importedRecords.length,
      total_skipped: skippedRecords.length,
    });
  } catch (error) {
    return res.status(500).json({
      error: error.message || "Import processing failed",
    });
  }
});

const PORT = Number(process.env.PORT || 4000);
app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`Backend listening on http://localhost:${PORT}`);
});
