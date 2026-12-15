// Build the Joseph Nolen corpus from the josephnolen.com recordings.
//
//   node tools/ingest-nolen.mjs --audio <sounds dir> --dry-run
//   node tools/ingest-nolen.mjs --audio <sounds dir> --prepare
//   sh editorial/joseph-nolen/transcribe.sh
//   node tools/ingest-nolen.mjs --audio <sounds dir> \
//       --masters editorial/joseph-nolen/masters \
//       --glossary editorial/joseph-nolen/glossary.json
//   node check.mjs
//
// The audio is the site Barry Ira Geller kept for Nolen (2005-2021), saved
// from the Wayback Machine in December 2026: its sounds/ folder.
//
// --prepare re-encodes each source once to CONSTANT bitrate into
// editorial/joseph-nolen/audio/<group>/<slug>.mp3, which is at once the R2
// upload tree (the object keys are the audioPaths) and what Whisper
// transcribes, so a timing is a time in the file served with nothing to
// reconcile. The sources are a mix of CBR and VBR (README, "Where the audio
// is"). Then
//   rclone copy --progress editorial/joseph-nolen/audio rosicruciandev:botatoolbox/recordings
//
// THE TABLE BELOW IS THE METADATA. The filenames carry a date in some form
// (MMDDYY, usually) and the site's menu carries a title; neither alone is
// complete and they disagree in places. Where they do, the filename (the
// tape's own label, as Geller named it) wins, unless it is plainly a typo:
//
//   solutionspathreturn-9_042086    20 April 1986   (menu: 2 April)
//   solutionspathreturn-10_051806   18 May 1986     (filename typo for 051886)
//   solutionspathreturn-15_021587   15 February 1987 (menu: 18 Feb; his notes: 15)
//   solutionspathreturn-1_072185    21 July 1985    (his notes agree; "What's New": 18 July)
//   solutionspathreturn-8_011986    19 January 1986 (menu: 11 January)
//   jn-wisdom071987                 19 July 1987    (menu: 19 May)
//   whattaughtexpect-082103         21 August 1983  (filename typo for 082183)
//
// Left out: older copies the site kept beside the newer ones
// (aspirations1/2, trestleboard1, 4holynames2.mp3/.ogg, doxology.wav,
// kether.wav).

import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { buildNormalize, publish } from "./whisper.mjs";

const WORKSHOPS = "Workshops in Esoteric Qabalah";
const LECTURES = "Qabalah Lecture Series";
const CHANTS = "Chants and Ritual";

// Spoken recordings are served as Jason Lotterhand's are; sung and chanted
// ones keep more of the music.
const SPEECH = ["-ac", "1", "-ar", "22050", "-b:a", "48k"];
const MUSIC = ["-ac", "1", "-ar", "44100", "-b:a", "96k"];

const GROUPS = [
  {
    id: "qabalistic-meditation-series",
    title: "The Qabalistic Meditation Series",
    series: WORKSHOPS,
    year: "1979",
    sort: 0,
    // Eight weekly sessions, each on two tapes. The site says the second
    // of each is the session's questions and answers; read the transcripts
    // before titling them so.
    recordings: [
      ["jnmed1a-102579", "1979-10-25", "Session 1, Part 1"],
      ["jnmed1b-102579", "1979-10-25", "Session 1, Part 2"],
      ["jnmed2a-110179", "1979-11-01", "Session 2, Part 1"],
      ["jnmed2b-110179", "1979-11-01", "Session 2, Part 2"],
      ["jnmed3a-110879", "1979-11-08", "Session 3, Part 1"],
      ["jnmed3b-110879", "1979-11-08", "Session 3, Part 2"],
      ["jnmed4a-111579", "1979-11-15", "Session 4, Part 1"],
      ["jnmed4b-111579", "1979-11-15", "Session 4, Part 2"],
      ["jnmed5a-112979", "1979-11-29", "Session 5, Part 1"],
      ["jnmed5b-112979", "1979-11-29", "Session 5, Part 2"],
      ["jnmed6a-120679", "1979-12-06", "Session 6, Part 1"],
      ["jnmed6b-120679", "1979-12-06", "Session 6, Part 2"],
      ["jnmed7a-122079", "1979-12-20", "Session 7, Part 1"],
      ["jnmed7b-122079", "1979-12-20", "Session 7, Part 2"],
      ["jnmed8a-122779", "1979-12-27", "Session 8, Part 1"],
      ["jnmed8b-122779", "1979-12-27", "Session 8, Part 2"],
    ].map(([file, date, title]) => ({
      file,
      date,
      title,
      slug: `qabalistic-meditation-${date}-${file.at(-8) === "a" ? 1 : 2}`,
    })),
  },
  {
    id: "arnhem",
    title: "Arnhem",
    series: WORKSHOPS,
    year: "1987",
    sort: 1,
    recordings: [
      { file: "jn-arn121587-1", date: "1987-12-15", title: "Lecture", slug: "arnhem-1987-12-15-lecture" },
      { file: "jn-arn121587-2", date: "1987-12-15", title: "Questions and answers", slug: "arnhem-1987-12-15-questions" },
    ],
  },
  {
    id: "reversals-on-the-path-of-return",
    title: "Reversals on the Path of Return",
    series: LECTURES,
    year: "1983–1984",
    sort: 2,
    recordings: [
      ["reversalpathreturn-1_091583", "1983-09-15", "Lamed, the Equilibriator of Tiphareth"],
      ["reversalpathreturn-2_100283", "1983-10-02", "Am I on the Right Path? How to Know"],
      ["reversalpathreturn-3_101683", "1983-10-16", "Karma Elimination and Releasing Pain"],
      ["reversalpathreturn-4_112083", "1983-11-20", "Key 15, the Devil: King of Deluders"],
      ["reversalpathreturn-5_121883", "1983-12-18", "The Secret of the Great Work"],
      ["reversalpathreturn-6_011584", "1984-01-15", "What Total Alignment with Reality Is"],
      ["reversalpathreturn-7_021984", "1984-02-19", "We Are All Children of the One Self"],
    ].map(([file, date, title]) => ({ file, date, title, slug: `reversals-on-the-path-of-return-${date}` })),
  },
  {
    id: "qabalistic-solutions-to-lifes-problems",
    title: "Qabalistic Solutions to Life's Problems",
    series: LECTURES,
    year: "1984",
    sort: 3,
    recordings: [
      ["divineguidance1-081484", "1984-08-14", "Divine Guidance of the Higher Self, I"],
      ["divineguidance2-091584", "1984-09-15", "Divine Guidance of the Higher Self, II"],
    ].map(([file, date, title]) => ({ file, date, title, slug: `qabalistic-solutions-to-lifes-problems-${date}` })),
  },
  {
    id: "solutions-to-problems-on-the-path-of-return",
    title: "Solutions to Problems on the Path of Return",
    series: LECTURES,
    year: "1985–1987",
    sort: 4,
    recordings: [
      ["solutionspathreturn-1_072185", "1985-07-21", "Ingestion, the Endocrine System, and Spiritual Growth"],
      ["solutionspathreturn-2_081885", "1985-08-18", "Methods of the Mystery School Compared to College"],
      ["solutionspathreturn-3_091585", "1985-09-15", "Mystery Schools as Behavioral Modification"],
      ["solutionspathreturn-4_092985", "1985-09-29", "We Are the Project of the Inner Teacher"],
      ["solutionspathreturn-5_102085", "1985-10-20", "Difficulties Sharpen Our Intellect: What Busyness Is"],
      ["solutionspathreturn-6_111785", "1985-11-17", "What Are the Basic Reasons We Are on the Path?"],
      ["solutionspathreturn-7_121585", "1985-12-15", "Group Work, the Proven Tool of the Inner School"],
      ["solutionspathreturn-8_011986", "1986-01-19", "Adepts, Evolution, and the Western Mysteries"],
      ["solutionspathreturn-9_042086", "1986-04-20", "The Responsibility of Students"],
      ["solutionspathreturn-10_051806", "1986-05-18", "The Dynamic Connectiveness of Everything"],
      ["solutionspathreturn-11_101986", "1986-10-19", "Masters of Wisdom Work Through Groups"],
      ["solutionspathreturn-12_111686", "1986-11-16", "Enlightenment: How Do We Pursue Happiness?"],
      ["solutionspathreturn-13_113086", "1986-11-30", "Enlightenment: The Growth of Self"],
      ["solutionspathreturn-14_011887", "1987-01-18", "Our Journey and the Divine Plan"],
      ["solutionspathreturn-15_021587", "1987-02-15", "Becoming the Watcher of the Higher Self"],
    ].map(([file, date, title]) => ({ file, date, title, slug: `solutions-to-problems-on-the-path-of-return-${date}` })),
  },
  {
    id: "special-techniques-on-the-qabalistic-path",
    title: "Special Techniques on the Qabalistic Path",
    series: LECTURES,
    year: "1988",
    sort: 5,
    recordings: [
      // qbltechniques-050888 is left out: it is this same talk, posted twice
      // (the same opening and closing words; two Whisper passes agree on
      // 92% of the words). The menu's "Divine Feminine Principle of
      // Condensation and Liberation" of 8 May 1988 was never online.
      ["qbltechniques-051588", "1988-05-15", "Healing, Karmic Expression, and How to Approach Death"],
      ["qbltechniques-061088", "1988-06-10", "The Cosmic Sense of Humor of Adepts"],
    ].map(([file, date, title]) => ({ file, date, title, slug: `special-techniques-on-the-qabalistic-path-${date}` })),
  },
  {
    id: "lectures",
    title: "Single Lectures",
    series: LECTURES,
    year: "1983–1990",
    sort: 6,
    recordings: [
      ["trialstemptationspath-072483", "1983-07-24", "Trials and Temptations on the Path", "His first lecture in a year and a half, after his return from South America."],
      ["whattaughtexpect-082103", "1983-08-21", "What Have You Been Taught to Expect?"],
      ["jn-mysteryschool-051787", "1987-05-17", "The Transformational Process of the Mystery School"],
      ["spiritlinkage-060787", "1987-06-07", "Spiritual Linkage to the One Self"],
      ["jn-wisdom071987", "1987-07-19", "The Wisdom of the Inner Guide"],
      ["mysterytimespace", "1989-02-12", "Mysteries of Time and Space"],
      ["opposites-042990", "1990-04-29", "The Purpose of the Pairs of Opposites"],
    ].map(([file, date, title, note]) => ({ file, date, title, slug: `lectures-${date}`, ...(note ? { note } : {}) })),
  },
  {
    id: "ritual",
    title: "Ritual",
    series: CHANTS,
    sort: 7,
    music: true,
    recordings: [
      {
        file: "qblsoundcolor-bilbao-1983",
        date: "1983",
        title: "Qabalistic Sound and Color Meditation, Bilbao",
        slug: "qabalistic-sound-and-color-meditation-bilbao-1983",
        note: "With a Spanish interpreter.",
      },
    ],
  },
  {
    id: "chants-and-affirmations",
    title: "Chants and Affirmations",
    series: CHANTS,
    sort: 8,
    music: true,
    recordings: [
      { file: "doxology", date: "1975", title: "The Aquarian Doxology", slug: "aquarian-doxology-1975", note: "Words written in Hawaii about 1960, music after he met Ann Davies." },
      { file: "aspirations-1", date: "1979-10-25", title: "Aspiration before Qabalistic Work", slug: "aspiration-1979-10-25", note: "From the Qabalistic Meditation Series, session 1." },
      { file: "aspirations-2", date: "1979-11-01", title: "Affirmations before Qabalistic Work and Meditation", slug: "affirmations-1979-11-01", note: "From the Qabalistic Meditation Series, session 2." },
      { file: "4holynames-110179", date: "1979-11-01", title: "Chanting the Holy Names", slug: "holy-names-1979-11-01", note: "With the group, from the Qabalistic Meditation Series, session 2." },
      { file: "jn-trestleboard1", title: "The Pattern on the Trestleboard", slug: "pattern-on-the-trestleboard" },
      { file: "jn-kether", title: "Mystery Schools and the Higher Self", slug: "mystery-schools-and-the-higher-self" },
      { file: "4angel+holynames-100187", date: "1987-10-01", title: "Chanting the Holy Names to Key 14", slug: "holy-names-key-14-1987-10-01", note: "From a guided meditation on Keys 13, 14 and 15." },
      { file: "hat-100187", date: "1987-10-01", title: "The Adoration (Holy Art Thou)", slug: "holy-art-thou-1987-10-01", note: "From a guided meditation on Keys 13, 14 and 15." },
      { file: "jn-xmas1967", date: "1967", title: "Christmas Songs at B.O.T.A.", slug: "christmas-at-bota-1967" },
    ],
  },
];

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};
const AUDIO = arg("audio");
const MASTERS = arg("masters");
const GLOSSARY = arg("glossary");
const DRY = process.argv.includes("--dry-run");
const PREPARE = process.argv.includes("--prepare");
const ROOT = join(import.meta.dirname, "..");
const SERVED = join(ROOT, "editorial", "joseph-nolen", "audio");
const OUT = join(ROOT, "recordings", "joseph-nolen");
if (!AUDIO) {
  console.error("usage: node tools/ingest-nolen.mjs --audio <sounds dir> [--dry-run | --prepare | --masters <dir> --glossary <file>]");
  process.exit(2);
}

const problems = [];
const seen = new Set();
let total = 0;
for (const g of GROUPS)
  for (const r of g.recordings) {
    total++;
    r.source = join(AUDIO, `${r.file}.mp3`);
    r.audioPath = `${g.id}/${r.slug}.mp3`;
    if (!existsSync(r.source)) problems.push(`${r.slug}: no source at ${r.source}`);
    if (seen.has(r.slug)) problems.push(`${r.slug}: slug used twice`);
    seen.add(r.slug);
  }

console.log(`${GROUPS.length} groups, ${total} recordings`);
for (const g of GROUPS) {
  console.log(`\n  ${g.id}  (${g.recordings.length})  [${g.series}]`);
  for (const r of g.recordings)
    console.log(`    ${(r.date ?? "undated").padEnd(10)} ${r.slug.padEnd(58)} ${r.title}`);
}
if (problems.length) {
  console.error(`\n${problems.length} problems:`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
if (DRY) {
  console.log("\n--dry-run: nothing written");
  process.exit(0);
}

// The length of the audio that is there, from its last packet (see
// ingest-lotterhand.mjs: a header can claim more than the file holds).
const duration = (f) => {
  const last = execFileSync(
    "ffprobe",
    ["-v", "error", "-select_streams", "a:0", "-show_entries", "packet=pts_time,duration_time", "-of", "csv=p=0", f],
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

if (PREPARE) {
  for (const g of GROUPS)
    for (const r of g.recordings) {
      const out = join(SERVED, r.audioPath);
      if (existsSync(out)) continue;
      mkdirSync(join(SERVED, g.id), { recursive: true });
      execFileSync("ffmpeg", [
        "-v", "error", "-i", r.source, "-map", "0:a:0", "-map_metadata", "-1",
        "-c:a", "libmp3lame", ...(g.music ? MUSIC : SPEECH), out,
      ]);
      // A CBR encode carries an `Info` header, never `Xing` (README).
      const head = readFileSync(out).subarray(0, 8192).toString("latin1");
      if (head.includes("Xing")) problems.push(`${r.slug}: encoded as VBR`);
      const [a, b] = [duration(r.source), duration(out)];
      if (Math.abs(a - b) > 1) problems.push(`${r.slug}: ${a}s in the source, ${b}s encoded`);
      console.log(`  ${r.audioPath}  ${b}s`);
    }
  if (problems.length) {
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log(`\nprepared ${total} files under ${SERVED}`);
  process.exit(0);
}

// ---- write the corpus ---------------------------------------------------
if (!MASTERS) {
  console.error("\n--masters is needed to write (or pass --dry-run / --prepare)");
  process.exit(2);
}
// Whisper's inventions, measured on this corpus (December 2026). Almost all
// sit where the room chants the holy names or where music plays: there it
// writes "front" ninety times over, "Thank you." in runs of seven, "Hey Hey
// Hey", and stock lines from its training (a YouTube credit, the last line
// of the US anthem). Lotterhand's classes have no chanting, which is why
// the shared publish() has nothing for this; it is cleaned here, in the
// segments, before paragraphs are made. The masters keep everything.
const INVENTED = [
  /Satsang with Mooji/i,
  /land of the free and the home of the brave/i,
  /\u00a9/, // "\u00a9 transcript Emily Beynon", "\u00a9 BF-WATCH TV 2021"
  /(?:em|me){6,}/i,
  /^\W*front\W*$/i,
  /^\W*the\W*$/i,
];
function cleanSegments(segments) {
  const kept = [];
  for (const seg of segments) {
    let t = seg.text
      .replace(/\bfront(?:\W+front)+\b\W*/gi, " ")
      // a unit of one to three words said four or more times running: once
      .replace(/\b((?:[\w'-]+[\s,.?!]+){1,3}?)(?:\1){3,}/gi, "$1")
      // a sentence said three or more times running: once
      .replace(/([^.?!]{12,}[.?!]\s*)(?:\1){2,}/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
    if (!t || INVENTED.some((re) => re.test(t))) continue;
    kept.push({ ...seg, text: " " + t });
  }
  // the same short text in three or more segments running: the first only
  const out = [];
  for (let i = 0; i < kept.length; i++) {
    const t = kept[i].text.trim();
    let j = i;
    while (j + 1 < kept.length && kept[j + 1].text.trim() === t) j++;
    out.push(kept[i]);
    if (j - i + 1 >= 3) i = j;
  }
  return out;
}

const normalize = buildNormalize(
  GLOSSARY && existsSync(GLOSSARY) ? JSON.parse(readFileSync(GLOSSARY, "utf8")).normalize : {},
);
for (const g of GROUPS) {
  const dir = join(OUT, g.id);
  mkdirSync(dir, { recursive: true });
  const recordings = [];
  for (const r of g.recordings) {
    const master = join(MASTERS, g.id, `${r.slug}.json`);
    if (!existsSync(master)) {
      problems.push(`${r.slug}: no master at ${master}`);
      continue;
    }
    const { md, timings } = publish(
      cleanSegments(JSON.parse(readFileSync(master, "utf8")).segments ?? []),
      normalize,
      { dropNonSpeech: true },
    );
    writeFileSync(join(dir, `${r.slug}.md`), md);
    writeFileSync(join(dir, `${r.slug}.timings.json`), JSON.stringify(timings) + "\n");
    recordings.push({
      slug: r.slug,
      title: r.title,
      durationSeconds: duration(join(SERVED, r.audioPath)),
      audioPath: r.audioPath,
      ...(r.date ? { date: r.date } : {}),
      ...(r.note ? { note: r.note } : {}),
    });
  }
  writeFileSync(
    join(dir, "group.json"),
    JSON.stringify(
      {
        id: g.id,
        title: g.title,
        series: g.series,
        ...(g.year ? { year: g.year } : {}),
        sort: g.sort,
        recordings,
      },
      null,
      2,
    ) + "\n",
  );
}
console.log(problems.length ? `\nwritten, with ${problems.length} problems` : "\nwritten");
if (problems.length) {
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
