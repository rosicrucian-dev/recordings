// From a Whisper master to published paragraphs — the rule, in one place.
//
// A transcript is NOT hand-divided. Whisper emits timed segments; whole
// segments are grouped into paragraphs by pause, and each paragraph's start
// is simply its first segment's start. That is what makes the timings
// AUTHORITATIVE rather than aligned after the fact: nothing is matched by
// text, so nothing can drift.
//
// Ported faithfully from the pipeline that produced the Ann Davies corpus
// (../botatoolbox local/transcription-pilot/batch.py, and the derivation in
// its scripts/gen-recordings-timings.ts). Verified by reproducing all 211
// published Davies transcripts from their masters — see tools/verify.mjs.
// Changing any constant here re-paragraphs every future transcript, so the
// check in check.mjs will tell you what you broke.

/** Seconds of silence after a sentence end that begins a new paragraph. */
export const GAP_S = 0.8;
/** A paragraph is closed at the next sentence end past this many words. */
export const MAX_WORDS = 160;

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const endsSentence = (t) => /[.!?]["')]?$/.test(t.trim());
const wordCount = (t) => t.split(/\s+/).filter(Boolean).length;

/** Whole-word find/replace from a glossary, keeping the first letter's case. */
export function buildNormalize(map) {
  if (!map || Object.keys(map).length === 0) return (t) => t;
  const re = new RegExp(
    "\\b(" +
      Object.keys(map)
        .sort((a, b) => b.length - a.length)
        .map(escapeRegExp)
        .join("|") +
      ")\\b",
    "gi",
  );
  return (text) =>
    text.replace(re, (m) => {
      const tgt = map[m.toLowerCase()];
      return /[A-Z]/.test(m[0]) ? tgt[0].toUpperCase() + tgt.slice(1) : tgt;
    });
}

// Lower-cased words ending in "." that do NOT end a sentence, so the word
// after them is not capitalized. Mr./Dr. are deliberately absent: a name
// after them should be.
const ABBREV = new Set([
  "etc",
  "e.g",
  "i.e",
  "vs",
  "cf",
  "al",
  "viz",
  "a.m",
  "p.m",
  "p.s",
]);

/**
 * Sentence-case a paragraph, conservatively: the word before a terminal
 * .?! must end in a LOWERCASE letter, which skips acronyms (USA.),
 * initials (R. V. Ch.), ellipses and decimals (3.14).
 */
export function capitalize(text) {
  return text
    .replace(/^(["'([]?\s*)([a-z])/, (_, pre, c) => pre + c.toUpperCase())
    .replace(
      /((\b[A-Za-z][A-Za-z.']*[a-z])[.!?]["')\]]?\s+)([a-z])/g,
      (whole, pre, word, c) =>
        ABBREV.has(word.toLowerCase()) ? whole : pre + c.toUpperCase(),
    )
    .replace(/\bi\b/g, "I");
}

/**
 * Group timed segments into paragraphs.
 *
 * Returns [{ start, text }]. `start` is the first segment's start, in
 * seconds — the value that becomes one entry of the .timings.json array,
 * so this function's output length IS the invariant check.mjs asserts.
 */
export function paragraphsFrom(
  all,
  normalize = (t) => t,
  { dropNonSpeech = false } = {},
) {
  // dropNonSpeech: a segment with no letter or digit in it is not speech.
  // Whisper writes them over what it cannot hear -- "==" and "." -- and in
  // Jason Lotterhand's classes they run fifty deep (837 of his 88,253
  // segments). They go BEFORE grouping, so the pause that decides a
  // paragraph is measured between the words on either side of them.
  // OFF for Ann Davies: her published corpus was made without it, and with
  // it 6 of the 211 would change (2 texts, 4 timings), so tools/verify.mjs
  // runs with it off and still reproduces all 211.
  const segments = dropNonSpeech
    ? all.filter((s) => /[\p{L}\p{N}]/u.test(normalize(s.text)))
    : all;
  const out = [];
  let cur = [];
  let words = 0;
  let start = 0;
  for (let i = 0; i < segments.length; i++) {
    const t = normalize(segments[i].text).trim();
    if (!t) continue;
    if (cur.length === 0) start = segments[i].start;
    cur.push(t);
    words += wordCount(t);
    // No next segment means an infinite gap: the last paragraph always closes.
    const gap =
      i + 1 < segments.length ? segments[i + 1].start - segments[i].end : 999;
    if (
      (gap >= GAP_S && endsSentence(t)) ||
      (words >= MAX_WORDS && endsSentence(t)) ||
      i + 1 === segments.length
    ) {
      out.push({ start, text: capitalize(normalize(cur.join(" "))) });
      cur = [];
      words = 0;
    }
  }
  if (cur.length)
    out.push({ start, text: capitalize(normalize(cur.join(" "))) });
  return out;
}

/** The published pair: the transcript body and its timings. */
export function publish(segments, normalize, options) {
  const paras = paragraphsFrom(segments, normalize, options);
  return {
    md: paras.map((p) => p.text).join("\n\n") + "\n",
    timings: paras.map((p) => p.start),
  };
}
