// Build the Jason Lotterhand corpus from his audio and its Whisper masters.
//
//   node tools/ingest-lotterhand.mjs --audio <dir> [--masters <dir>] \
//       [--glossary <file>] [--dry-run] [--stage <dir>]
//
// --stage writes the R2 upload tree: <dir>/<group>/<slug>.mp3, a symlink to
// each source file, so the object keys are exactly the audioPaths. Then
//   rclone copy --copy-links --progress <dir> rosicruciandev:botatoolbox/recordings
//
// --dry-run reads only the filenames and prints the manifest it would
// write, which is how the parse below was settled before any audio was
// transcribed.
//
// THE FILENAME IS THE ONLY METADATA. It reads `Key N <name> <M-D-YYYY>`,
// and the archive has four shapes of exception, all handled here:
//
//   - two-digit years  (9-19-91)          -> 1991; he taught 1987-1992
//   - no date          (Key 4 Emperor Unknown 1)
//   - a trailing note  (Key 21 The World 7-30-1992 Final Talk)
//   - misspelt names   (Magacian x2, and Fool/The Fool, Tower/The Tower)
//
// The NAME IN THE FILENAME IS NOT USED. A Key's title comes from the table
// below, so "Magacian" and "Magician" land in one group and every title is
// spelt the way the rest of the site spells it. The filename's name is
// checked against it only to catch a file that is not what it claims.

import {
  readFileSync,
  readdirSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { join, basename, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { buildNormalize, publish } from "./whisper.mjs";

/** The Major Arcana, as the site spells them (content/study/en/tarot.json). */
const KEYS = [
  "The Fool",
  "The Magician",
  "The High Priestess",
  "The Empress",
  "The Emperor",
  "The Hierophant",
  "The Lovers",
  "The Chariot",
  "Strength",
  "The Hermit",
  "The Wheel of Fortune",
  "Justice",
  "The Hanged Man",
  "Death",
  "Temperance",
  "The Devil",
  "The Tower",
  "The Star",
  "The Moon",
  "The Sun",
  "Judgement",
  "The World",
];

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};
const DRY = process.argv.includes("--dry-run");
const STAGE = arg("stage");
const AUDIO = arg("audio");
const MASTERS = arg("masters");
const GLOSSARY = arg("glossary");
if (!AUDIO) {
  console.error(
    "usage: node tools/ingest-lotterhand.mjs --audio <dir> [--masters <dir>] [--dry-run]",
  );
  process.exit(2);
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const pad2 = (n) => String(n).padStart(2, "0");

/** Levenshtein distance, for telling a typo from a note. */
function distance(a, b) {
  const m = Array.from({ length: a.length + 1 }, (_, i) => [
    i,
    ...Array(b.length).fill(0),
  ]);
  for (let j = 0; j <= b.length; j++) m[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      m[i][j] = Math.min(
        m[i - 1][j] + 1,
        m[i][j - 1] + 1,
        m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
  return m[a.length][b.length];
}

/** Is this word a (possibly misspelt) piece of the Key's own name? */
function near(word, keyName) {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return true;
  if (w === "unknown" || /^\d+$/.test(word)) return true;
  return keyName
    .toLowerCase()
    .split(" ")
    .some(
      (part) => distance(w, part) <= Math.max(1, Math.floor(part.length / 4)),
    );
}

/** `Key 10 Wheel of Fortune 11-21-91` -> what it says. */
function parse(name) {
  const m = /^Key (\d{1,2})\s+(.*?)\s*$/.exec(name);
  if (!m) return { error: "does not begin 'Key N'" };
  const key = Number(m[1]);
  if (!(key >= 0 && key <= 21)) return { error: `Key ${key} is not 0-21` };
  let rest = m[2];

  // A date anywhere in the tail, with a 2- or 4-digit year.
  const d = /(\d{1,2})-(\d{1,2})-(\d{4}|\d{2})\b/.exec(rest);
  let date = null;
  if (d) {
    const [mo, day] = [Number(d[1]), Number(d[2])];
    let year = Number(d[3]);
    // He taught from the 1950s and these files run 1987-1992, so a bare
    // two-digit year is 19xx with no ambiguity to resolve.
    if (year < 100) year += 1900;
    if (
      mo >= 1 &&
      mo <= 12 &&
      day >= 1 &&
      day <= 31 &&
      year >= 1950 &&
      year <= 1999
    )
      date = { year, month: mo, day };
    rest = rest.replace(d[0], " ");
  }
  // Whatever is left after the Key's own name is a note ("Final Talk").
  const spoken = rest.replace(/\s+/g, " ").trim();
  const canonical = KEYS[key];
  const bare = canonical.replace(/^The /, "");
  let note = spoken;
  for (const variant of [canonical, bare, "Unknown"]) {
    const re = new RegExp(
      `^${variant.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`,
      "i",
    );
    if (re.test(note)) {
      note = note.replace(re, "").trim();
      break;
    }
  }
  // What is left is either the speaker's own spelling of the Key (which we
  // do not use) or a real note. Tell them apart by edit distance rather
  // than by a list: "Magacian" is one letter from "Magician" and is a
  // typo; "Final Talk" is nowhere near "The World" and is his last class.
  if (note) {
    const words = note.split(" ");
    while (words.length && near(words[0], bare)) words.shift();
    note = words.join(" ").trim();
  }
  note = note
    .replace(/^Unknown\b\s*/i, "")
    .replace(/^\d+$/, "")
    .trim();
  return { key, date, note: note || null, spoken };
}

const files = readdirSync(AUDIO).filter((f) =>
  f.toLowerCase().endsWith(".mp3"),
);
const groups = new Map();
const problems = [];

for (const file of files.sort()) {
  const name = basename(file, ".mp3");
  const p = parse(name);
  if (p.error) {
    problems.push(`${name}: ${p.error}`);
    continue;
  }
  const title = KEYS[p.key];
  const gslug = `key-${pad2(p.key)}-${title
    .toLowerCase()
    .replace(/^the /, "the-")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;
  const stamp = p.date
    ? `${p.date.year}-${pad2(p.date.month)}-${pad2(p.date.day)}`
    : "undated";
  const slug = `${gslug}-${stamp}`;
  const label = p.date
    ? `${p.date.day} ${MONTHS[p.date.month - 1]} ${p.date.year}`
    : "Date unknown";
  if (!groups.has(gslug))
    groups.set(gslug, { id: gslug, key: p.key, title, sort: p.key, items: [] });
  groups.get(gslug).items.push({
    slug,
    file,
    title: label,
    date: p.date ? stamp : null,
    ...(p.note ? { note: p.note } : {}),
    audioPath: `${gslug}/${slug}.mp3`,
  });
}

// A Key's classes in the order he gave them, the undated one last. The
// files sort by name, which put 1991 before 1987 (the month is not padded).
for (const g of groups.values())
  g.items.sort((a, b) =>
    a.date && b.date ? a.date.localeCompare(b.date) : a.date ? -1 : b.date ? 1 : 0,
  );

// A slug collides only if two files claim the same Key and date.
const seen = new Set();
for (const g of groups.values())
  for (const r of g.items)
    if (seen.has(r.slug))
      problems.push(`${r.slug}: two files claim this Key and date`);
    else seen.add(r.slug);

const total = [...groups.values()].reduce((n, g) => n + g.items.length, 0);
console.log(
  `${files.length} files -> ${groups.size} groups, ${total} recordings`,
);
for (const g of [...groups.values()].sort((a, b) => a.sort - b.sort)) {
  console.log(`\n  ${g.id}  (${g.items.length})`);
  for (const r of g.items)
    console.log(
      `    ${r.title.padEnd(18)} ${r.slug}${r.note ? `   [${r.note}]` : ""}`,
    );
}
if (problems.length) {
  console.error(`\n${problems.length} problems:`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
if (STAGE) {
  // Built fresh each time, so a renamed slug cannot leave a stale key behind.
  rmSync(STAGE, { recursive: true, force: true });
  for (const g of groups.values())
    for (const r of g.items) {
      mkdirSync(join(STAGE, g.id), { recursive: true });
      symlinkSync(resolve(AUDIO, r.file), join(STAGE, r.audioPath));
    }
  console.log(`\nstaged ${total} files under ${STAGE}`);
}
if (DRY) {
  console.log("\n--dry-run: nothing written");
  process.exit(0);
}

// ---- write the corpus ---------------------------------------------------
if (!MASTERS) {
  console.error("\n--masters is needed to write (or pass --dry-run)");
  process.exit(2);
}
const normalize = buildNormalize(
  GLOSSARY && existsSync(GLOSSARY)
    ? JSON.parse(readFileSync(GLOSSARY, "utf8")).normalize
    : {},
);
const OUT = join(import.meta.dirname, "..", "recordings", "jason-lotterhand");
// The length of the audio that is THERE, from its last packet, never the
// header's `format=duration`: "Key 10 Wheel of Fortune 11-21-91" is a
// truncated copy whose header still claims the whole class (5,738 s) over
// 431 s of audio, and the player would draw a scrubber 13 times too long.
const duration = (f) => {
  const last = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "a:0",
      "-show_entries",
      "packet=pts_time,duration_time",
      "-of",
      "csv=p=0",
      join(AUDIO, f),
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  )
    .toString()
    .trim()
    .split("\n")
    .at(-1)
    .split(",")
    .map(Number);
  return Math.floor(last[0] + (last[1] || 0));
};

for (const g of groups.values()) {
  const dir = join(OUT, g.id);
  mkdirSync(dir, { recursive: true });
  const recordings = [];
  for (const r of g.items) {
    const master = join(MASTERS, `${basename(r.file, ".mp3")}.json`);
    if (!existsSync(master)) {
      problems.push(`${r.slug}: no master at ${master}`);
      continue;
    }
    const { md, timings } = publish(
      JSON.parse(readFileSync(master, "utf8")).segments ?? [],
      normalize,
      { dropNonSpeech: true },
    );
    writeFileSync(join(dir, `${r.slug}.md`), md);
    writeFileSync(
      join(dir, `${r.slug}.timings.json`),
      JSON.stringify(timings) + "\n",
    );
    recordings.push({
      slug: r.slug,
      title: r.title,
      durationSeconds: duration(r.file),
      audioPath: r.audioPath,
      ...(r.date ? { date: r.date } : {}),
      ...(r.note ? { note: r.note } : {}),
    });
  }
  writeFileSync(
    join(dir, "group.json"),
    JSON.stringify(
      // The series these classes were: his Thursday evening Tarot group in
      // San Francisco. A LABEL over the Keys, not a level: a site may list
      // the Keys under it, and every address and audio path stays the
      // group's own.
      {
        id: g.id,
        title: g.title,
        series: "Thursday Night Tarot",
        key: g.key,
        sort: g.sort,
        recordings,
      },
      null,
      2,
    ) + "\n",
  );
}
console.log(
  problems.length ? `\nwritten, with ${problems.length} problems` : "\nwritten",
);
if (problems.length) {
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
