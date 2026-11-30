const STATUS = [
  [/COMPLIED|CMPLY/, "Fixed"],
  [/CLOSEDCASE|CLOSED|RESOLVE/, "Closed"],
  [/SVN ISSUED, BALANCE DUE|BALANCE DUE/, "Fine unpaid"],
  [/SVN ISSUED|CVN ISSUED/, "Fine issued"],
  [/IN VIOLATION - COURT/, "Not yet fixed"],
  [/IN VIOLATION|UNDER INVESTIGATION/, "Not yet fixed"],
  [/^OPEN$/, "Open"],
];

export function statusLabel(violationStatus, caseStatus) {
  const primary = String(violationStatus || "").toUpperCase().trim();
  const fallback = String(caseStatus || "").toUpperCase().trim();
  const source = primary || fallback;
  if (!source) return "Other";
  for (const [pattern, label] of STATUS) {
    if (pattern.test(source)) return label;
  }
  if (/BALANCE DUE/.test(fallback) && /SVN|CVN/.test(primary)) return "Fine unpaid";
  return "Other";
}

export function statusTone(violationStatus, caseStatus) {
  const label = statusLabel(violationStatus, caseStatus);
  if (label === "Open" || label === "Not yet fixed") return "open";
  if (label === "Fixed" || label === "Closed") return "closed";
  return "other";
}

export function displayViolationTitle(value) {
  const words = String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  let title = words.join(" ");
  title = title.replace(/\bPest Elimination Infestation\b/g, "Pest infestation");
  return title || "Violation";
}

export function categoryPhrase(name) {
  return String(name || "").toLowerCase();
}
