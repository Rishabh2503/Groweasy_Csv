const { z } = require("zod");
const {
  ALLOWED_CRM_STATUSES,
  ALLOWED_DATA_SOURCES,
  CRM_FIELDS,
} = require("./constants");
const {
  toCleanString,
  isValidDate,
  splitCandidates,
  pickPrimaryAndRest,
} = require("./utils");

const extractedLeadSchema = z.object({
  created_at: z.string().optional().nullable(),
  name: z.string().optional().nullable(),
  email: z.string().optional().nullable(),
  country_code: z.string().optional().nullable(),
  mobile_without_country_code: z.string().optional().nullable(),
  company: z.string().optional().nullable(),
  city: z.string().optional().nullable(),
  state: z.string().optional().nullable(),
  country: z.string().optional().nullable(),
  lead_owner: z.string().optional().nullable(),
  crm_status: z.string().optional().nullable(),
  crm_note: z.string().optional().nullable(),
  data_source: z.string().optional().nullable(),
  possession_time: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
});

function normalizeLead(input) {
  const parsed = extractedLeadSchema.safeParse(input || {});
  const safeLead = parsed.success ? parsed.data : {};

  const normalized = {};
  for (const field of CRM_FIELDS) {
    normalized[field] = toCleanString(safeLead[field]);
  }

  if (normalized.created_at && !isValidDate(normalized.created_at)) {
    normalized.created_at = "";
  }

  const emailParts = pickPrimaryAndRest(splitCandidates(normalized.email));
  normalized.email = emailParts.primary;

  const mobileParts = pickPrimaryAndRest(
    splitCandidates(normalized.mobile_without_country_code),
  );
  normalized.mobile_without_country_code = mobileParts.primary;

  const additionalNotes = [];
  if (emailParts.rest.length > 0) {
    additionalNotes.push(`Additional emails: ${emailParts.rest.join(", ")}`);
  }

  if (mobileParts.rest.length > 0) {
    additionalNotes.push(`Additional numbers: ${mobileParts.rest.join(", ")}`);
  }

  if (additionalNotes.length > 0) {
    normalized.crm_note = [normalized.crm_note, ...additionalNotes]
      .filter(Boolean)
      .join(" | ");
  }

  if (!ALLOWED_CRM_STATUSES.includes(normalized.crm_status)) {
    normalized.crm_status = "";
  }

  if (!ALLOWED_DATA_SOURCES.includes(normalized.data_source)) {
    normalized.data_source = "";
  }

  return normalized;
}

function hasContactInfo(lead) {
  return Boolean(toCleanString(lead.email) || toCleanString(lead.mobile_without_country_code));
}

module.exports = {
  normalizeLead,
  hasContactInfo,
};
