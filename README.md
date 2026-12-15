# recordings

Transcripts and audio timings for the **Ann Davies**, **Jason
Lotterhand** and **Joseph Nolen** recordings. The master, for ../botatoolbox and for
../hermeticorderofaquarius both: fix a transcript **here**, never in a site
that reads this repository.

The audio is not in here. See _Where the audio is_.

## Layout

```
recordings/
  <speaker>/
    speaker.json                 who they are, where the recordings come from, the rights
    <group>/
      group.json                 the group's title, its order, and its recordings in order
      <slug>.md                  the transcript
      <slug>.timings.json        one audio start time per paragraph
```

A **group** is whatever the speaker's own body of work divides into, and
the two speakers divide differently on purpose: Ann Davies's groups are her
series (`attainment-on-the-tree-of-life`, `services`), Jason Lotterhand's
are the twenty-two Keys. Nothing here flattens them into one kind of thing.

A group may name the **series** it belongs to (`series` in group.json):
Jason Lotterhand's twenty-two Key groups are all "Thursday Night Tarot".
It is a label, not a level. A site may list the series as one row and the
Keys under it, but nothing is addressed by it: a group's id, its
recordings' slugs and their audio paths are the same with or without it.

A group's `sort` is the repository's order for it. A speaker whose groups
should be listed in that order says so with `"groupOrder": "sort"` in
speaker.json (Joseph Nolen's: the workshops, the lectures, then the chants
and ritual); a site may otherwise list a speaker's groups by title.

**The slug is the identity and must not be changed.** It is the join to the
audio — `audioPath` is `<group>/<slug>.mp3`, the key the CDN was staged
with — and to the timings. Renaming a slug orphans a recording's audio
silently, because the audio is not in this repository to break.

## The one invariant

A transcript's **paragraph index** is the join between everything: each
paragraph carries an audio start time, is click-to-seek in the player, and
is what a search result lands on. So a transcript and its timings must
agree on how many paragraphs there are.

The paragraph rule is one line, and every consumer must split identically
or the audio jumps to the wrong place:

```js
md.split(/\n{2,}/)
  .map((p) => p.trim())
  .filter(Boolean);
```

`node check.mjs` asserts it across the whole corpus, along with: every
listed recording present, no file unreferenced, slugs unique across all
speakers, timings non-decreasing, and `audioPath` matching its slug. It
exports `splitParagraphs` so a consumer can import the rule rather than
copy it.

**Re-paragraphing a transcript invalidates its timings.** That is not a bug
in the check; it is the check doing its job. Regenerate the timings from
the Whisper master rather than hand-adjusting the array.

## What a transcript is

**Machine transcription, not a read text.** `mlx-whisper large-v3`, run on
device with a domain glossary, pause-grouped into paragraphs. No one has
read these against the audio. They contain errors of the kind a speech
model makes — in the first file of the corpus, "Bill Whale has a larger
brain yet" is "A whale" — and the paragraphs are long because they are
grouped by pause and not by sense.

Any site publishing them should say so on the page, and should offer a way
to send a correction back here. That is the whole reason this is a shared
repository and not a one-way export: a fix made by a reader of one site
serves the other.

Timings are **derived, never guessed**. They come from the Whisper master's
own segment starts, by replicating the batch pipeline's paragraph grouping
and requiring the result to equal the published transcript. A recording
whose derived paragraphs do not match is reported, not shipped.

## Tools

`tools/whisper.mjs` is the rule that turns a Whisper master into a
published transcript and its timings: whole segments grouped into
paragraphs by pause, each paragraph keeping its first segment's start. It
is a port of the Python pipeline that produced the Ann Davies corpus, and
`tools/verify.mjs` is the proof — run over all 211 masters it reproduces
every committed transcript and every timing exactly.

```sh
node tools/verify.mjs <masters-dir> <glossary.json>
```

`tools/ingest-lotterhand.mjs` builds his corpus from the audio and its
masters. The filename is the only metadata there is, so the parse carries
the archive's four exceptions: two-digit years, one undated file, a
trailing note, and misspelt Key names — which are told from real notes by
edit distance, so "Magacian" joins The Magician while "Final Talk" (his
last class, 30 July 1992) is kept.

```sh
node tools/ingest-lotterhand.mjs --audio <dir> --dry-run      # read the parse
node tools/ingest-lotterhand.mjs --audio <dir> --masters <dir> --glossary <file>
```

`tools/ingest-holy-order.mjs` builds his one other group, a Tarot lecture
from the Holy Order of MANS's tapes that they issued on two CDs: joined
into one MP3 first, and transcribed from that, so its timings are times
in the file served. The same tape set's Mother Ruth course is not carried.

`tools/ingest-nolen.mjs` builds the Joseph Nolen corpus from the
recordings saved from josephnolen.com. Its filenames and the site's menu
disagree on several dates, so the script carries an explicit table of
every recording, and its header says which date won and why. `--prepare`
re-encodes each source to CBR into the upload tree first, and Whisper
transcribes those files, so its timings are times in the file served.

```sh
node tools/ingest-nolen.mjs --audio <sounds dir> --dry-run
node tools/ingest-nolen.mjs --audio <sounds dir> --prepare
sh editorial/joseph-nolen/transcribe.sh
node tools/ingest-nolen.mjs --audio <sounds dir> --masters editorial/joseph-nolen/masters --glossary editorial/joseph-nolen/glossary.json
```

## Where the audio is

In R2, served from `cdn.botatoolbox.org/recordings/<group>/<slug>.mp3`. It
answers range requests, which is what seeking needs. A consumer builds the
URL from `audioPath` and its own configured base, so the same manifest
works in development and in production without regeneration.

~15 GB across the two speakers. It is in `.gitignore` and must stay there.

**The MP3s must be CONSTANT bitrate.** A browser seeks a variable-bitrate
MP3 by estimate, from the Xing header's 100-point table, and in a
90-minute lecture that lands seconds away from the time asked for: a
click on a paragraph played the end of the one before it, about 10 s
early, with the timing itself exact (2 December 2026). 71 of Jason
Lotterhand's 72 source files were VBR; what is served is each re-encoded
once to CBR (48 kbps mono, 22.05 kHz, its own rate), checked against the
source by cross-correlation to the millisecond, so no timing moved. Ann
Davies's are CBR already. Check any new audio before staging it: a file
whose first frames carry `Xing` is VBR (`Info` is the same header on a
CBR file).

**Replacing a file needs a cache purge.** The CDN caches each MP3 a
reader has fetched, for up to four hours (`cache-control: max-age=14400`,
`cf-cache-status: HIT` on a GET), so an object overwritten in R2 keeps
being served old wherever it was played recently. A HEAD request says
`DYNAMIC` and the new length and date, and is no evidence either way:
check with a GET (`curl -r 0-4095`). Purge the replaced URLs in
Cloudflare (Caching, Purge by URL), or wait out the four hours; a
reader's browser keeps its own copy as long.

## Editorial working files

`editorial/` is ignored, as the books repository ignores its scans and OCR:
the Whisper JSON masters, the batch pipeline, the glossary.

One of those deserves more care than a local folder. **The Whisper masters
are not reproducible** — Whisper is not deterministic across model versions
— and they are the authority every timing derives from. Keep them as
GitHub Release assets, the mechanism the books repository uses for its
PDFs.

## The speakers

**Ann Davies** (1912–1975), Paul Foster Case's successor at the Builders of
the Adytum. 211 recordings, 168 hours — radio broadcasts and recorded
classes, captured from the BOTA New Zealand station that still streams
them.

**Jason Lotterhand**, a student and friend of Case who began BOTA training
in 1933 and later served as a Director, though he did not succeed Case.
From the 1950s he gave Tarot talks every Thursday evening in San Francisco,
retiring in 1992. 72 lectures, 103 hours, 1987–1992, one to seven for each
of the twenty-two Keys. Collected as _The Thursday Night Tarot_ (1978) and,
retitled, _The Spoken Cabala_ (2010, Fraternity of the Hidden Light).

**Joseph Nolen** (1917–2004), a student of Ann Davies, who brought him
into BOTA in 1963. He lectured for the Order until 1991. 61 recordings,
about 26 hours: the 1979 Qabalistic Meditation Series (eight weekly
sessions), his Sunday lecture series of 1983–1990, a lecture in Arnhem in
1987, and a group of chants and one ritual, kept apart from the lectures
under the series "Chants and Ritual".

**Each speaker's `rights` field is the record, and they are not on the same
footing.** Read it before publishing any of them.
