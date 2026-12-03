// The repository checks itself: node check.mjs
//
// A transcript's PARAGRAPH INDEX is the join between everything — each
// paragraph carries an audio start time, is click-to-seek, and is what a
// search result lands on. So the one invariant that matters is that a
// transcript and its timings agree on how many paragraphs there are, and
// it is asserted here rather than in each site that reads this repo.
//
// The paragraph rule is one line and must never drift: blank-line
// separated, trimmed, empties dropped. Every consumer splits the same way
// or the audio jumps to the wrong place.

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "recordings");

/** How a published transcript divides into paragraphs. Defined once. */
export function splitParagraphs(md) {
  return md
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

const problems = [];
const seen = new Map(); // slug -> where, so a slug collision is caught across speakers
let speakers = 0;
let groups = 0;
let recordings = 0;
let seconds = 0;

const dirs = (at) =>
  readdirSync(at, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();

for (const speaker of dirs(ROOT)) {
  const sdir = join(ROOT, speaker);
  const srec = join(sdir, "speaker.json");
  if (!existsSync(srec)) {
    problems.push(`${speaker}: no speaker.json`);
    continue;
  }
  const s = JSON.parse(readFileSync(srec, "utf8"));
  if (s.id !== speaker)
    problems.push(`${speaker}: speaker.json id is "${s.id}"`);
  for (const field of ["name", "provenance", "rights"]) {
    if (!s[field]) problems.push(`${speaker}: speaker.json has no ${field}`);
  }
  speakers++;

  const gs = dirs(sdir);
  if (gs.length === 0) {
    // A real state, not a fault: permission settled, nothing transcribed yet.
    console.log(`  ${speaker}: no groups yet`);
    continue;
  }
  for (const group of gs) {
    const gdir = join(sdir, group);
    const grec = join(gdir, "group.json");
    if (!existsSync(grec)) {
      problems.push(`${speaker}/${group}: no group.json`);
      continue;
    }
    const g = JSON.parse(readFileSync(grec, "utf8"));
    if (g.id !== group) problems.push(`${speaker}/${group}: id is "${g.id}"`);
    if (!g.title) problems.push(`${speaker}/${group}: no title`);
    if (!Array.isArray(g.recordings) || g.recordings.length === 0) {
      problems.push(`${speaker}/${group}: lists no recordings`);
      continue;
    }
    groups++;

    const listed = new Set();
    for (const r of g.recordings) {
      const where = `${speaker}/${group}/${r.slug}`;
      if (seen.has(r.slug))
        problems.push(`${where}: slug also used by ${seen.get(r.slug)}`);
      seen.set(r.slug, where);
      listed.add(`${r.slug}.md`);
      listed.add(`${r.slug}.timings.json`);

      if (!r.title) problems.push(`${where}: no title`);
      if (!(r.durationSeconds > 0))
        problems.push(`${where}: durationSeconds is ${r.durationSeconds}`);
      // The audio is not in this repository; the path is the key to it, and
      // it must be the one the CDN was staged with.
      if (r.audioPath !== `${group}/${r.slug}.mp3`)
        problems.push(
          `${where}: audioPath is "${r.audioPath}", expected "${group}/${r.slug}.mp3"`,
        );

      const md = join(gdir, `${r.slug}.md`);
      const tm = join(gdir, `${r.slug}.timings.json`);
      if (!existsSync(md)) {
        problems.push(`${where}: no transcript`);
        continue;
      }
      if (!existsSync(tm)) {
        problems.push(`${where}: no timings`);
        continue;
      }
      const paras = splitParagraphs(readFileSync(md, "utf8"));
      const times = JSON.parse(readFileSync(tm, "utf8"));
      // THE INVARIANT.
      if (paras.length !== times.length) {
        problems.push(
          `${where}: ${paras.length} paragraphs but ${times.length} timings` +
            ` — re-paragraphing a transcript invalidates its timings; regenerate them`,
        );
      }
      if (
        times.some(
          (t, i) =>
            typeof t !== "number" || t < 0 || (i > 0 && t < times[i - 1]),
        )
      )
        problems.push(
          `${where}: timings are not non-decreasing, non-negative numbers`,
        );
      // NOT "the first paragraph starts at 0": a lecture has a second or two
      // of room before the first words, and Whisper times the speech, not the
      // file. Nor an exact end: `durationSeconds` is whole seconds, so the last
      // paragraph legitimately starts a fraction past it (four of the 211 do,
      // by 0.1-0.6s). The tolerance is for that rounding and nothing else — a
      // timing minutes past the end is still a real fault.
      const END_SLACK = 2;
      if (
        r.durationSeconds &&
        times[times.length - 1] > r.durationSeconds + END_SLACK
      )
        problems.push(
          `${where}: last paragraph starts at ${times[times.length - 1]}s,` +
            ` past the end (${r.durationSeconds}s)`,
        );
      recordings++;
      seconds += r.durationSeconds ?? 0;
    }

    // Nothing unreferenced: a file no group.json names is invisible to every
    // reader and is almost always a half-finished edit.
    for (const f of readdirSync(gdir)) {
      if (f === "group.json") continue;
      if (!listed.has(f))
        problems.push(`${speaker}/${group}/${f}: named by no recording`);
    }
  }
}

console.log(
  `\n${speakers} speakers, ${groups} groups, ${recordings} recordings, ` +
    `${(seconds / 3600).toFixed(1)} hours`,
);
if (problems.length) {
  console.error(`\n${problems.length} problems:`);
  for (const p of problems.slice(0, 40)) console.error(`  ${p}`);
  if (problems.length > 40)
    console.error(`  … and ${problems.length - 40} more`);
  process.exit(1);
}
console.log("ok");
