// Proof that tools/whisper.mjs reproduces the published corpus.
//
//   node tools/verify.mjs <whisper-masters-dir> <glossary.json> [--write]
//
// --write publishes what the masters and glossary now give, for a change to
// the glossary's spelling corrections: it rewrites a transcript whose TEXT
// differs, and only where its paragraphs and timings come out exactly as
// committed, so a word changes and nothing the audio is joined to moves.
// Anything whose timings would differ is refused and reported.
//
// The Ann Davies transcripts were published by a Python pipeline. This
// repository now carries the rule in JavaScript, and the only honest way to
// know the port is faithful is to run it over every master and compare with
// what is committed. A difference in one paragraph boundary is a difference
// in every timing after it.
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildNormalize, publish } from "./whisper.mjs";

const WRITE = process.argv.includes("--write");
const [mastersDir, glossaryPath] = process.argv
  .slice(2)
  .filter((a) => a !== "--write");
if (!mastersDir) {
  console.error("usage: node tools/verify.mjs <masters-dir> [glossary.json]");
  process.exit(2);
}
const normalize = buildNormalize(
  glossaryPath && existsSync(glossaryPath)
    ? JSON.parse(readFileSync(glossaryPath, "utf8")).normalize
    : {},
);

const walk = (d) =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)],
  );

// slug -> the committed pair
const ROOT = join(import.meta.dirname, "..", "recordings");
const committed = new Map();
for (const speaker of readdirSync(ROOT)) {
  const sdir = join(ROOT, speaker);
  for (const group of readdirSync(sdir, { withFileTypes: true })) {
    if (!group.isDirectory()) continue;
    const gdir = join(sdir, group.name);
    for (const f of readdirSync(gdir)) {
      if (!f.endsWith(".md")) continue;
      const slug = f.slice(0, -3);
      committed.set(slug, {
        file: join(gdir, f),
        md: readFileSync(join(gdir, f), "utf8"),
        timings: JSON.parse(
          readFileSync(join(gdir, `${slug}.timings.json`), "utf8"),
        ),
      });
    }
  }
}

// Masters, slugged exactly as the original pipeline did: sorted source order,
// a "-N" suffix on a repeated title (a few talks sit in two groupings).
const slugify = (s) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-");
const taken = new Set();
let checked = 0,
  textDiff = [],
  timeDiff = [],
  noMaster = [],
  written = 0;
const bySlug = new Map();
for (const file of walk(mastersDir)
  .filter((f) => f.endsWith(".json"))
  .sort()) {
  const d = JSON.parse(readFileSync(file, "utf8"));
  let slug = slugify(d.slug ?? "");
  if (!slug) continue;
  if (taken.has(slug)) {
    let n = 2;
    while (taken.has(`${slug}-${n}`)) n++;
    slug = `${slug}-${n}`;
  }
  taken.add(slug);
  bySlug.set(slug, d.segments ?? []);
}

const canon = (s) => s.replace(/\s+/g, " ").trim();
for (const [slug, want] of committed) {
  const segs = bySlug.get(slug);
  if (!segs) {
    noMaster.push(slug);
    continue;
  }
  const got = publish(segs, normalize);
  checked++;
  const sameTimes =
    got.timings.length === want.timings.length &&
    got.timings.every((t, i) => Math.abs(t - want.timings[i]) <= 0.001);
  if (canon(got.md) !== canon(want.md)) {
    if (WRITE && sameTimes) {
      writeFileSync(want.file, got.md);
      written++;
    } else textDiff.push(slug);
  } else if (!sameTimes) timeDiff.push(slug);
}

console.log(
  `checked ${checked} of ${committed.size} committed transcripts` +
    (noMaster.length ? ` (${noMaster.length} with no master)` : ""),
);
if (WRITE) console.log(`  rewritten:       ${written} (text only)`);
console.log(`  text differs:    ${textDiff.length}`);
console.log(`  timings differ:  ${timeDiff.length}`);
for (const s of [...textDiff, ...timeDiff].slice(0, 8))
  console.log(`    ! ${s}`);
process.exit(textDiff.length + timeDiff.length ? 1 : 0);
