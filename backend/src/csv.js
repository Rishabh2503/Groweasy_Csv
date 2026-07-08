const Papa = require("papaparse");

function parseCsvBuffer(buffer) {
  const rawCsv = buffer.toString("utf8");

  const result = Papa.parse(rawCsv, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (header) => header.trim(),
  });

  if (result.errors.length > 0) {
    const hardErrors = result.errors.filter((error) => error.code !== "UndetectableDelimiter");
    if (hardErrors.length > 0) {
      const message = hardErrors.map((error) => error.message).join("; ");
      throw new Error(`CSV parsing failed: ${message}`);
    }
  }

  return {
    records: result.data,
    headers: result.meta.fields || [],
  };
}

module.exports = {
  parseCsvBuffer,
};
