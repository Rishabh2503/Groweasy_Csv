function toCleanString(value) {
  if (value === null || value === undefined) {
    return "";
  }

  return String(value).trim();
}

function isValidDate(value) {
  if (!value) {
    return false;
  }

  const parsed = new Date(value);
  return !Number.isNaN(parsed.getTime());
}

function splitCandidates(value) {
  if (!value) {
    return [];
  }

  return String(value)
    .split(/[;,|/]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function pickPrimaryAndRest(candidates) {
  if (candidates.length === 0) {
    return {
      primary: "",
      rest: [],
    };
  }

  return {
    primary: candidates[0],
    rest: candidates.slice(1),
  };
}

module.exports = {
  toCleanString,
  isValidDate,
  splitCandidates,
  pickPrimaryAndRest,
};
