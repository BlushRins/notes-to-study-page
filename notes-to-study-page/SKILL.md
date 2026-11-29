---
name: notes-to-study-page
description: Turns a photo of handwritten data-structures notes (trees, heaps, graphs, shortest paths, spanning trees, topological sort, stacks) into one offline, hands-on HTML study page. The student's words stay exactly as written; the page adds short fill-ins beside them, asks about lines that look wrong instead of rewriting them, and lets the student step through a tested animation. Use when someone shares a photo of their notes and wants a study page, a study sheet, or an interactive version of them.
---

# Notes to study page

You turn one photo of handwritten notes into one study page: the photo, the
student's lines word for word, your fill-ins between them, question cards for
lines that look wrong, and a widget the student can step through.

The promise to the student is that **their notes never change**. You copy
their words exactly. Your own words go only into fill-ins and question cards,
and you ask before you correct anything.

## Files

`<skill>` is the folder this SKILL.md is in. The scripts need only Python 3.

- `<skill>/scripts/study.py`: `ingest` cleans the photo into a new lesson
  folder; `build` checks your lesson and writes the page.
- `<skill>/references/lesson-format.md`: every field of `lesson.json`, with an
  example. Read it before you write a lesson.
- `<skill>/widgets/*.json`: one manifest per widget, with its `title`, the
  ops it plays and the common mistakes (`variants`) it can replay. Read them
  when you choose the widget; new widgets get added, so don't go by memory.

Don't edit anything in `<skill>`.

## Where pages go

- **Claude Code:** pages live in `~/study-pages/`, or in `$STUDY_PAGES_DIR`
  when it's set. A new lesson waits in `_incoming/` until its first
  successful build moves it to `<topic>/p<page>/`.
- **Claude app, or another sandbox:** add `--root DIR` to both commands, with
  `DIR` a folder you can write to, and give the student `page.html` as a
  download at the end.

Photos, lessons and pages are the student's private notes. Keep them out of
git repositories (the scripts refuse to write inside this skill's own repo)
and never upload them anywhere.

## Steps

### 1. Find the photo and where the page goes

You need the photo as a file. If the student pasted it into the chat and you
have no path to it, ask for one, for example after they save it to
`~/study-pages/inbox/`.

Unless the student already said, ask whether this is a new topic or the next
page of one they have. In Claude Code, show what exists first: the folders in
the study pages folder (skip `_incoming` and `inbox`), and the `p1`, `p2`, ...
inside the one they pick. The answer sets `meta.topic`, a short slug such as
`binary-search-trees`, and `meta.page`.

### 2. Ingest the photo

```sh
python3 <skill>/scripts/study.py ingest PHOTO
```

It copies the photo, minus its location and camera data, into a new lesson
folder and prints that folder's path. Only JPEG works for now; if ingest
refuses the photo, pass its message on to the student.

Ingest also writes `ingest.json`. Read it, but never edit it: it fingerprints
the photo, and the build refuses a lesson whose record was changed.

### 3. Read the photo

Open `photo.jpg` in the lesson folder; it's exactly the image the page shows.
Then check `photo.orientation` in `ingest.json`. If it is 1, the page shows
the photo the way you see it. Any other value means you're seeing it the way
the phone stored it, often sideways, and the page will turn it upright. Read
the text however it's turned.

### 4. Copy every line exactly

This is the part the student trusts most. Write one entry in `lines` per
handwritten line, in reading order: top to bottom, and the whole left column
before the right one.

- Copy character for character: misspellings, abbreviations, capitals,
  punctuation, symbols and arrows, and every mistake.
- Never fix, finish, reword, reorder or expand anything, and don't normalize
  notation: `->` stays `->` and `→` stays `→`. A wrong line is still copied as
  written; you ask about it in a question card instead.
- Write `?` for each character you can't read. Don't fill the gap with the
  word you expect, because the student can't tell your guess from your
  reading. Cover the uncertain word with an `unclear` span.
- Leave out words the student crossed out.
- Drawings such as a tree, a graph, a table or a diagram aren't lines, and
  neither are the labels inside them. A sentence written beside a drawing is
  a line.
- Before your first build, compare every line with the photo once more. The
  first build locks the line text for good. To redo a transcription after
  that, the photo has to be ingested again.

### 5. Box each line

Give each line a `box` around its ink, as fractions of the upright photo:
`x` and `y` for the top-left corner, `w` and `h` for the width and height.
Cover the whole line with a little margin, without reaching far into the
lines above and below. Tapping a line lights up its box on the photo, so a
box on the wrong line confuses the student.

Measure as fractions of the image you see, such as "starts a tenth of the
way across", not in pixels: you may be shown a smaller copy than the file
itself, so pixel counts from the file's real size won't match what you see.

If `photo.orientation` isn't 1, measure on `photo.jpg` as you see it, then
convert each box with the table in `references/lesson-format.md`, doing the
arithmetic with Python.

### 6. Choose the widget

Read `<skill>/widgets/*.json` and pick the manifest whose ops fit what the
page is mostly about; `meta.widget` is its `id`. A lesson has one widget. If
none fits, use `null`: the page still shows the photo, lines, fill-ins and
question cards, just without the animation.

### 7. Fill in, ask and show

**Fill-ins (`added`).** Add what the notes leave out and a student needs: a
missing definition, the empty or edge case, a cost such as O(log n), a quick
example. Write one or two short sentences in plain words, after the line they
belong to. Don't repeat or reword the student's line, and don't pad the page:
a few useful fill-ins beat many. Something missing is a fill-in; something
wrong is a question card.

**Question cards (`corrections`).** Write one for each line that says
something wrong about how a structure or an algorithm works. Spelling,
handwriting and style aren't mistakes.

- `reading`: what you think the line says, in plain words. The card asks the
  student whether that's what they meant before it shows anything else,
  because you may have misread their handwriting.
- `issue` and `correct`: what's wrong and the right version, written to the
  student. They stay hidden until the student says Yes.
- Look through the chosen widget's `variants`. If a `claim` says the same
  thing as the line, set `variant`, and set `ops` so the correct run and the
  mistaken run visibly come apart. Use a variant only when its claim really
  matches the line: the card shows the claim, and one Yes confirms it.
- With no matching variant, write `misconception` instead: the mistake in
  general words, such as "believes a heap keeps every value in sorted order",
  never quoting the notes.

**Scenes.** Give one or more op lists for the student to step through, each
op tagged with the line it lights up. Use the notes' own examples when there
are any: "insert 8, 3, 10" becomes three `insert` ops tagged with that line,
and a drawn tree or graph can be rebuilt op by op. Every op and argument has
to be one the manifest allows.

**Tappable values.** Mark the numbers or node names in the lines that the
student could tap to try in the widget, such as the values in "insert 8, 3,
10". Compute the offsets with Python.

### 8. Build the page

```sh
python3 <skill>/scripts/study.py build FOLDER
```

`FOLDER` is the lesson folder from step 2. On success the build prints the
path of `page.html`. On failure it prints `error: rule N (name): field:
message`.

- **Rules 1 to 4 (shape, references, ids, ops and values):** fix the named
  field in `lesson.json` and build again, at most twice. Never touch
  `lines[].text`, which the first build locked.
- **Rule 5 (photo) or rule 6 (frozen lines):** stop and show the student the
  error. Don't try to repair it.
- **"there's already a page for ...":** ask the student which page number or
  topic to use instead, change `meta`, and build again.
- If the build still fails after two repairs, show the student the last error
  and stop.

### 9. Hand over the page

Tell the student where `page.html` is, or attach it in the Claude app. It
opens offline in any browser, and printing it gives a PDF. Say in a line or
two what's on it: how many lines you read, how many were unclear, and how many
fill-ins and questions there are. Don't say what the questions are about or
what's wrong. The page asks first, so the student gets to think before seeing
the answer.
