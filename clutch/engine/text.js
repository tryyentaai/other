// Small text utilities: edit distance (optimal string alignment, i.e. Levenshtein
// plus adjacent transpositions — the most common typo) with an early-exit bound.

/** Edit distance between a and b; returns max+1 as soon as it must exceed `max`. */
export function levenshtein(a, b, max = Infinity) {
  a = String(a); b = String(b);
  if (a === b) return 0;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  if (!la) return lb;
  if (!lb) return la;
  const d = [];
  for (let i = 0; i <= la; i++) { d[i] = new Array(lb + 1); d[i][0] = i; }
  for (let j = 0; j <= lb; j++) d[0][j] = j;
  for (let i = 1; i <= la; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 1);
      d[i][j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
  }
  return d[la][lb];
}

/** Allowed typo distance for a term of length n. */
export function fuzzBudget(n) {
  if (n < 4) return 0;
  if (n < 7) return 1;
  return 2;
}

export function titleCase(s) {
  return String(s || '').toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase());
}
