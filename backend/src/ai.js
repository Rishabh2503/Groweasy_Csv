const OpenAI = require("openai");
const { ALLOWED_CRM_STATUSES, ALLOWED_DATA_SOURCES } = require("./constants");

const BATCH_SIZE = 15;
const RETRY_LIMIT = 2;

const systemPrompt = `You are an expert CRM data extraction engine.
Your task is to map arbitrary CSV row objects into GrowEasy CRM fields.

Rules:
1) Output JSON object: {"records":[...]}. No markdown.
2) Keep exactly one output record per input row index.
3) Only these crm_status values are allowed:
${ALLOWED_CRM_STATUSES.join(", ")}
4) Only these data_source values are allowed:
${ALLOWED_DATA_SOURCES.join(", ")}
5) If data_source is unclear, leave blank.
6) If created_at is invalid date, leave it blank.
7) If multiple emails/mobiles exist, place first in main field and append extras in crm_note.
8) crm_note can hold any useful notes or overflow data.
9) Return only fields:
created_at,name,email,country_code,mobile_without_country_code,company,city,state,country,lead_owner,crm_status,crm_note,data_source,possession_time,description
`;

function chunkArray(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function isQuotaOrRateLimitError(error) {
  const message = String(error?.message || "").toLowerCase();
  const status = Number(error?.status || error?.code || 0);
  return (
    status === 429 ||
    message.includes("quota") ||
    message.includes("rate limit") ||
    message.includes("429")
  );
}

function toErrorMessage(error) {
  if (!error) {
    return "unknown error";
  }

  return String(error.message || error);
}

function normalizeGeminiModel(model) {
  return String(model || "gemini-2.0-flash").replace(/^models\//, "");
}

function heuristicExtractRow(row) {
  const entries = Object.entries(row || {});
  const byKey = Object.fromEntries(
    entries.map(([key, value]) => [String(key).toLowerCase().trim(), value]),
  );

  const findAny = (...keys) => {
    for (const key of keys) {
      if (key in byKey && byKey[key] !== undefined && byKey[key] !== null && String(byKey[key]).trim()) {
        return String(byKey[key]).trim();
      }
    }

    return "";
  };

  return {
    created_at: findAny("created_at", "created at", "date", "date created", "timestamp"),
    name: findAny("name", "lead name", "full name", "customer name"),
    email: findAny("email", "email address", "mail"),
    country_code: findAny("country_code", "country code", "dial code", "phone code"),
    mobile_without_country_code: findAny("mobile", "phone", "phone number", "mobile number", "contact"),
    company: findAny("company", "organization", "business"),
    city: findAny("city", "town"),
    state: findAny("state", "province", "region"),
    country: findAny("country", "nation"),
    lead_owner: findAny("lead owner", "owner", "assigned to", "agent"),
    crm_status: "",
    crm_note: findAny("note", "notes", "remark", "remarks", "comment", "comments"),
    data_source: "",
    possession_time: findAny("possession_time", "possession", "delivery time"),
    description: findAny("description", "details", "summary"),
  };
}

async function extractBatchWithAi(client, rows, model) {
  const userPrompt = `Input rows JSON:\n${JSON.stringify(rows)}\n\nReturn JSON only.`;

  const response = await client.chat.completions.create({
    model,
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
  });

  const content = response.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("AI returned empty content");
  }

  const parsed = JSON.parse(content);
  if (!Array.isArray(parsed.records)) {
    throw new Error("AI response schema invalid. Expected records array.");
  }

  return parsed.records;
}

async function extractBatchWithGemini(rows, model, apiKey) {
  const normalizedModel = normalizeGeminiModel(model);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${normalizedModel}:generateContent?key=${apiKey}`;
  const userPrompt = `Input rows JSON:\n${JSON.stringify(rows)}\n\nReturn JSON only with shape {"records":[...]}.`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!response.ok) {
    const rawError = await response.text();
    throw new Error(`Gemini request failed (${response.status}): ${rawError}`);
  }

  const payload = await response.json();
  const content = payload?.candidates?.[0]?.content?.parts?.[0]?.text || "";

  if (!content) {
    throw new Error("Gemini returned empty content");
  }

  const parsed = JSON.parse(content);
  if (!Array.isArray(parsed.records)) {
    throw new Error("Gemini response schema invalid. Expected records array.");
  }

  return parsed.records;
}

async function extractWithGemini(rows, reason) {
  const apiKey = process.env.GEMINI_API_KEY || "";
  const preferredModel = normalizeGeminiModel(process.env.GEMINI_MODEL || "gemini-2.0-flash");

  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured");
  }

  const modelCandidates = [
    preferredModel,
    "gemini-2.0-flash",
    "gemini-flash-latest",
    "gemini-2.5-flash",
  ].filter((value, index, self) => self.indexOf(value) === index);

  let lastError;

  for (const model of modelCandidates) {
    try {
      const chunks = chunkArray(rows, BATCH_SIZE);
      const allRecords = [];

      for (const chunk of chunks) {
        const batchRecords = await extractBatchWithGemini(chunk, model, apiKey);
        if (batchRecords.length !== chunk.length) {
          throw new Error(`Gemini returned ${batchRecords.length} records for ${chunk.length} rows`);
        }

        allRecords.push(...batchRecords);
      }

      return {
        records: allRecords,
        usedFallback: true,
        model,
        provider: "gemini",
        fallbackReason: reason,
        extractionNotice: `OpenAI unavailable. Used Gemini fallback model: ${model}.`,
      };
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error("Gemini fallback failed");
}

async function extractBatchWithHuggingFace(rows, model, apiKey) {
  const endpoint = `https://api-inference.huggingface.co/models/${model}`;
  const userPrompt = `Input rows JSON:\n${JSON.stringify(rows)}\n\nReturn JSON only with shape {"records":[...]}.`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      inputs: `${systemPrompt}\n\n${userPrompt}`,
      parameters: {
        temperature: 0,
        max_new_tokens: 1400,
        return_full_text: false,
      },
    }),
  });

  if (!response.ok) {
    const rawError = await response.text();
    throw new Error(`Hugging Face request failed (${response.status}): ${rawError}`);
  }

  const payload = await response.json();

  let content = "";
  if (Array.isArray(payload) && payload[0]?.generated_text) {
    content = payload[0].generated_text;
  } else if (payload?.generated_text) {
    content = payload.generated_text;
  } else if (typeof payload === "string") {
    content = payload;
  }

  if (!content) {
    throw new Error("Hugging Face returned empty content");
  }

  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  const jsonString = start >= 0 && end > start ? content.slice(start, end + 1) : content;

  const parsed = JSON.parse(jsonString);
  if (!Array.isArray(parsed.records)) {
    throw new Error("Hugging Face response schema invalid. Expected records array.");
  }

  return parsed.records;
}

async function extractWithHuggingFace(rows, reason) {
  const model = process.env.HF_MODEL || "mistralai/Mistral-7B-Instruct-v0.3";
  const apiKey = process.env.HF_API_KEY || "";
  const chunks = chunkArray(rows, BATCH_SIZE);
  const allRecords = [];

  for (const chunk of chunks) {
    const batchRecords = await extractBatchWithHuggingFace(chunk, model, apiKey);
    if (batchRecords.length !== chunk.length) {
      throw new Error(
        `Hugging Face returned ${batchRecords.length} records for ${chunk.length} rows`,
      );
    }

    allRecords.push(...batchRecords);
  }

  return {
    records: allRecords,
    usedFallback: true,
    model,
    provider: "huggingface",
    fallbackReason: reason,
    extractionNotice: `OpenAI unavailable. Used free hosted fallback model: ${model} (Hugging Face).`,
  };
}

async function extractBatchWithOllama(rows, model, baseUrl) {
  const userPrompt = `Input rows JSON:\n${JSON.stringify(rows)}\n\nReturn JSON only.`;
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      stream: false,
      format: "json",
      options: {
        temperature: 0,
      },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });

  if (!response.ok) {
    const rawError = await response.text();
    throw new Error(`Ollama request failed (${response.status}): ${rawError}`);
  }

  const payload = await response.json();
  const content = payload?.message?.content;
  if (!content) {
    throw new Error("Ollama returned empty content");
  }

  const parsed = JSON.parse(content);
  if (!Array.isArray(parsed.records)) {
    throw new Error("Ollama response schema invalid. Expected records array.");
  }

  return parsed.records;
}

async function extractWithOllama(rows, reason) {
  const model = process.env.OLLAMA_MODEL || "llama3.1:8b";
  const baseUrl = (process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/$/, "");

  const chunks = chunkArray(rows, BATCH_SIZE);
  const allRecords = [];

  for (const chunk of chunks) {
    const batchRecords = await extractBatchWithOllama(chunk, model, baseUrl);
    if (batchRecords.length !== chunk.length) {
      throw new Error(
        `Ollama returned ${batchRecords.length} records for ${chunk.length} rows`,
      );
    }

    allRecords.push(...batchRecords);
  }

  return {
    records: allRecords,
    usedFallback: true,
    model,
    provider: "ollama",
    fallbackReason: reason,
    extractionNotice: `OpenAI unavailable. Used free open-source fallback model: ${model}.`,
  };
}

function heuristicFallback(rows, reason) {
  return {
    records: rows.map(heuristicExtractRow),
    usedFallback: true,
    model: "heuristic-local",
    provider: "heuristic",
    fallbackReason: reason,
    extractionNotice:
      "OpenAI unavailable and no open-source model configured. Used local heuristic extraction.",
  };
}

async function extractLeadsWithAi(rows) {
  const apiKey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";
  const enableGeminiFallback =
    process.env.ENABLE_GEMINI_FALLBACK === "true" || Boolean(process.env.GEMINI_API_KEY);
  const enableHuggingFaceFallback = process.env.ENABLE_HF_FALLBACK === "true";
  const enableOllama = process.env.ENABLE_OLLAMA_FALLBACK === "true";

  if (!apiKey) {
    let geminiFailure = "";
    if (enableGeminiFallback) {
      try {
        return await extractWithGemini(rows, "OPENAI_API_KEY is not configured.");
      } catch (error) {
        geminiFailure = toErrorMessage(error);
        if (!enableHuggingFaceFallback) {
          return heuristicFallback(
            rows,
            `OPENAI_API_KEY is not configured and Gemini fallback failed: ${toErrorMessage(error)}`,
          );
        }
      }
    }

    if (enableHuggingFaceFallback) {
      try {
        return await extractWithHuggingFace(rows, "OPENAI_API_KEY is not configured.");
      } catch (error) {
        const geminiChainMessage = geminiFailure
          ? ` Gemini fallback also failed: ${geminiFailure}`
          : "";
        return heuristicFallback(
          rows,
          `OPENAI_API_KEY is not configured and Hugging Face fallback failed: ${toErrorMessage(error)}.${geminiChainMessage}`,
        );
      }
    }

    if (enableOllama) {
      try {
        return await extractWithOllama(rows, "OPENAI_API_KEY is not configured.");
      } catch (error) {
        return heuristicFallback(
          rows,
          `OPENAI_API_KEY is not configured and open-source fallback could not be reached: ${toErrorMessage(error)}`,
        );
      }
    }

    return heuristicFallback(rows, "OPENAI_API_KEY is not configured.");
  }

  const client = new OpenAI({ apiKey });
  const chunks = chunkArray(rows, BATCH_SIZE);
  const allRecords = [];

  for (const chunk of chunks) {
    let lastError;
    for (let attempt = 0; attempt <= RETRY_LIMIT; attempt += 1) {
      try {
        const batchRecords = await extractBatchWithAi(client, chunk, model);
        if (batchRecords.length !== chunk.length) {
          throw new Error(
            `AI returned ${batchRecords.length} records for ${chunk.length} rows`,
          );
        }

        allRecords.push(...batchRecords);
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
      }
    }

    if (lastError) {
      let geminiFailure = "";
      if (enableGeminiFallback && isQuotaOrRateLimitError(lastError)) {
        try {
          return await extractWithGemini(
            rows,
            "OpenAI quota/rate limit reached for current key or project.",
          );
        } catch (error) {
          geminiFailure = toErrorMessage(error);
          if (!enableHuggingFaceFallback) {
            return heuristicFallback(
              rows,
              `OpenAI quota/rate limit reached and Gemini fallback failed: ${toErrorMessage(error)}`,
            );
          }
        }
      }

      if (enableHuggingFaceFallback && isQuotaOrRateLimitError(lastError)) {
        try {
          return await extractWithHuggingFace(
            rows,
            "OpenAI quota/rate limit reached for current key or project.",
          );
        } catch (error) {
          const geminiChainMessage = geminiFailure
            ? ` Gemini fallback also failed: ${geminiFailure}`
            : "";
          return heuristicFallback(
            rows,
            `OpenAI quota/rate limit reached and Hugging Face fallback failed: ${toErrorMessage(error)}.${geminiChainMessage}`,
          );
        }
      }

      if (enableOllama && isQuotaOrRateLimitError(lastError)) {
        try {
          return await extractWithOllama(
            rows,
            "OpenAI quota/rate limit reached for current key or project.",
          );
        } catch (error) {
          return heuristicFallback(
            rows,
            `OpenAI quota/rate limit reached and open-source fallback failed: ${toErrorMessage(error)}`,
          );
        }
      }

      throw lastError;
    }
  }

  return {
    records: allRecords,
    usedFallback: false,
    model,
    provider: "openai",
    fallbackReason: "",
    extractionNotice: "",
  };
}

module.exports = {
  extractLeadsWithAi,
};
