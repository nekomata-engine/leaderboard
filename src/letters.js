/** Letters that nobody can sign with: rude or hateful ones, in the languages players are most likely to know. */
const REFUSED = new Set([
  "ASS", "CNT", "COK", "CUK", "CUM", "DIK", "FAG", "FAP", "FCK", "FUC", "FUK", "FUQ", "FUX", "JIZ", "KKK", "KNT",
  "KYS", "NGR", "NIG", "NZI", "PIS", "SEX", "SHT", "SLT", "TIT", "WTF",
  "CAZ", "CUL", "FIC", "PUT", "TRO",
]);

/** @param {string} letters three from A to Z */
export function areRefused(letters) {
  return REFUSED.has(letters);
}
