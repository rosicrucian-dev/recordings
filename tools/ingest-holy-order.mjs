// Build Jason Lotterhand's Holy Order of MANS group from its Whisper master.
//
//   node tools/ingest-holy-order.mjs --audio <dir> --masters <dir> \
//       --glossary <file> [--stage <dir>]
//
// ONE LECTURE, FROM TWO CDS. The Holy Order of MANS tape set carries a
// Tarot lecture of his as CD 205 ("Tarot 1") and CD 206 ("Tarot 2"), both
// from his "Tape 1207", and the archivist's own voice says so: CD 205 opens
// "This is the beginning of a lecture on the Tarot … The rest of this
// lecture can be heard on the next CD", CD 206 "This is the conclusion".
// So it is published as the one recording it is. The two .m4a files were
// joined and encoded once to MP3 (editorial/holy-order-of-mans/joined/),
// and the master is Whisper's reading of THAT file, so every timing is a
// time in the audio the CDN serves.
//
// The same set's CDs 207-213 are Mother Ruth's own course on the Tarot
// (1R-7R), a different speaker; they are not carried (Jonathan's call,
// 2 December 2026).
//
// The group sorts FIRST on his page (sort -1, the Keys being 0-21), by
// Jonathan's call: it is the one thing there that is not a Thursday class,
// and at the foot of twenty-two Keys it would not be found.

import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { join, basename, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { buildNormalize, publish } from "./whisper.mjs";

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};
const AUDIO = arg("audio");
const MASTERS = arg("masters");
const GLOSSARY = arg("glossary");
const STAGE = arg("stage");
if (!AUDIO || !MASTERS) {
  console.error(
    "usage: node tools/ingest-holy-order.mjs --audio <dir> --masters <dir> [--glossary <file>] [--stage <dir>]",
  );
  process.exit(2);
}

const GROUP = {
  id: "holy-order-of-mans",
  title: "Holy Order of MANS",
  sort: -1,
};
const ITEMS = [
  {
    file: "Tape 1207 Tarot Jason Lotterhand.mp3",
    slug: "holy-order-of-mans-tarot-lecture",
    title: "A Lecture on the Tarot",
    note: "Tape 1207, issued as CDs 205 and 206",
  },
];

// The length of the audio that is there, from its last packet (as the
// Thursday-class ingest measures it; a header can lie).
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
      f,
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

const normalize = buildNormalize(
  GLOSSARY && existsSync(GLOSSARY)
    ? JSON.parse(readFileSync(GLOSSARY, "utf8")).normalize
    : {},
);
const dir = join(
  import.meta.dirname,
  "..",
  "recordings",
  "jason-lotterhand",
  GROUP.id,
);
mkdirSync(dir, { recursive: true });
if (STAGE) rmSync(join(STAGE, GROUP.id), { recursive: true, force: true });

const recordings = [];
for (const item of ITEMS) {
  const audio = join(AUDIO, item.file);
  const master = join(MASTERS, `${basename(item.file, ".mp3")}.json`);
  if (!existsSync(audio)) throw new Error(`no audio at ${audio}`);
  if (!existsSync(master)) throw new Error(`no master at ${master}`);
  const { md, timings } = publish(
    JSON.parse(readFileSync(master, "utf8")).segments ?? [],
    normalize,
    { dropNonSpeech: true },
  );
  writeFileSync(join(dir, `${item.slug}.md`), md);
  writeFileSync(
    join(dir, `${item.slug}.timings.json`),
    JSON.stringify(timings) + "\n",
  );
  const audioPath = `${GROUP.id}/${item.slug}.mp3`;
  recordings.push({
    slug: item.slug,
    title: item.title,
    durationSeconds: duration(audio),
    audioPath,
    note: item.note,
  });
  if (STAGE) {
    mkdirSync(join(STAGE, GROUP.id), { recursive: true });
    symlinkSync(resolve(audio), join(STAGE, audioPath));
  }
}
writeFileSync(
  join(dir, "group.json"),
  JSON.stringify({ ...GROUP, recordings }, null, 2) + "\n",
);
console.log(
  `written: ${GROUP.id}, ${recordings.length} recording${recordings.length === 1 ? "" : "s"}` +
    (STAGE ? `; staged under ${STAGE}` : ""),
);
