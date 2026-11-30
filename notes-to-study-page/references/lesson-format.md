# Lesson format (`lesson.json`)

`lesson.json` is the one file you write for a study page. It holds data only:
the student's lines word for word, your fill-ins, your questions about lines
that look wrong, and the steps the widget plays. `scripts/lesson.py` checks
it every time `study.py build` runs. This page describes those checks; if the
two ever disagree, the code is right.

Any field not listed here is an error, at every level.

## Top level

| Field | Required | What it holds |
|---|---|---|
| `meta` | yes | which topic and page this is, and which widget it uses |
| `lines` | yes | the student's lines, exactly as written |
| `added` | no | your fill-ins, shown between the student's lines |
| `corrections` | no | a question card for each line that looks wrong |
| `scenes` | no | op lists the student steps through in the widget |

## `meta`

- `topic`: a slug, `a-z`, `0-9` and `-`, at most 40 characters, such as
  `cell-biology` or `binary-search-trees`. Every page of one topic uses the
  same slug; it is the folder name.
- `page`: a whole number from 1. The next unused page number in that topic.
- `widget`: the `id` of one manifest in `widgets/*.json` (the file name
  without `.json`), or `null` when no widget fits the page. The widgets
  cover data structures and algorithms, so notes on most other subjects
  use `null`.

## `lines[]`

One entry per handwritten line, in reading order.

- `n`: the line number: 1, 2, 3, ... in order, with no gaps.
- `text`: the line exactly as written, with `?` for each character you can't
  read.
- `box`: where the line's ink is on the **upright** photo, as fractions of
  its width and height: `{"x": ..., "y": ..., "w": ..., "h": ...}`.
  - `x` and `y` are the top-left corner; `w` and `h` are the width and height.
  - Every number is from 0 to 1; `w` and `h` are more than 0.
  - The box stays inside the photo: `x + w` and `y + h` are at most 1.
  - If the page turns the photo, convert your measurements first (see
    "Boxes on a turned photo" below).
- `unclear` (optional): `[start, end]` spans over the parts you aren't sure
  you read right. The page shows them as `[unclear: ...]`.
- `values` (optional): `[start, end]` spans over data values the student can
  tap to try in the widget. See "Tappable values" below. Leave it out when
  `meta.widget` is `null`.

Spans count characters in `text` from 0, and `end` is not included, so
`text[start:end]` in Python is exactly the span. Count with Python
(`text.index(token)`), not by eye.

## `added[]`

- `after_line`: the line number the fill-in goes after.
- `text`: your words, one or two short sentences.

## `corrections[]`

Each one becomes a card under its line. Before the student answers, the card
only asks: "I read line N as “reading”. Is that what you meant?" The student
answers Yes, No (you misread the line), or "right words, wrong meaning".

- `line`: the line number.
- `reading`: what you understand the line to say, in plain words.
- `issue`: what is wrong with it. Hidden until the student says Yes.
- `correct`: the right version. Hidden until the student says Yes.
- `variant` (optional): the id of a mistake in the widget manifest's
  `variants`. Use it only when that variant's `claim` says the same thing as
  the line: the card adds "meaning <claim>" to the question, and one Yes
  confirms both. Needs `ops`.
- `ops` (needed with `variant`): an op list that starts from an empty
  structure. After Yes, the page plays it twice side by side, once the right
  way and once with the mistake, and points at the first step where they
  differ. Pick ops where the mistake really changes something. Each op may
  have a `line`.
- `misconception`: required when the lesson has a widget and this correction
  has no `variant`. Describe the mistake in general words, such as "believes
  BST search is always O(log n)". Never quote the notes here: this field is
  meant to be readable without them.
- `unverified_steps` (optional): when no variant fits, a list of short
  strings, one per state, such as `"queue: A, B"`. The page labels them as
  steps no tested widget checked.

## `scenes[]`

Each scene is `{"ops": [...]}` with at least one op. The student steps
through the ops one at a time, starting from an empty structure, and each
op lights up its `line`, which every scene op must have.

## Ops

Every op is an object: `op` is its name, `arg` its argument and `line` the
line it lights up, as in `{"op": "insert", "arg": 8, "line": 2}`. The
widget's manifest lists its ops, and each op's `arg` there says what argument
it takes:

| `arg` in the manifest | Write the argument as | Example |
|---|---|---|
| `int` | a JSON whole number, not a string | `3`, `-12` |
| `label` | a string of 1 to 8 letters or digits | `"A"`, `"shirt"` |
| `edge` | two labels joined by `-` | `"A-B"` |
| `weighted_edge` | an edge, `:`, and a whole number of up to 3 digits | `"A-B:4"`, `"B-C:-2"` |
| `none` | leave `arg` out | |

When an op lists `choices`, the argument must be one of them.

Widgets with a `step` op run an algorithm one move at a time: build the
structure first, then start the algorithm, then add one `step` per move.

## Tappable values

The manifest's `insert_op` is the op a tap runs. Each `values` span must hold
text that fits that op's argument: a whole number such as `42` or `-3` when
it takes `int`, and otherwise a label such as `A`. Mark only values the
student would want to try, such as the numbers in "insert 8, 3, 10".

## Boxes on a turned photo

Phones often save a photo sideways and record how to turn it upright.
`study.py ingest` removes that record and saves the turn as
`photo.orientation` in `ingest.json`; the page turns the photo upright
itself. The photo in the lesson folder (`photo.file` in `ingest.json`:
`photo.jpg`, `photo.png` or `photo.webp`) has no record left, so it opens as
stored, which is sideways unless `photo.orientation` is 1.

Measure each box on the photo as it opens, then convert it with the row for
`photo.orientation`. On the right, `x`, `y`, `w` and `h` are your
measurements; the result goes in `lines[].box`. Do the arithmetic with Python.

| orientation | The page | box x | box y | box w | box h |
|---|---|---|---|---|---|
| 1 | shows it as stored | x | y | w | h |
| 2 | mirrors it left to right | 1 - x - w | y | w | h |
| 3 | turns it 180° | 1 - x - w | 1 - y - h | w | h |
| 4 | mirrors it top to bottom | x | 1 - y - h | w | h |
| 5 | turns it 90° clockwise, then mirrors it | y | x | h | w |
| 6 | turns it 90° clockwise | 1 - y - h | x | h | w |
| 7 | mirrors it, then turns it 90° clockwise | 1 - y - h | 1 - x - w | h | w |
| 8 | turns it 90° counter-clockwise | y | 1 - x - w | h | w |

## Example

Four lines about binary search trees, using the `bst` widget. Line 3 has a
mistake the widget can replay, line 4 one it can't, and line 4 has a word
that was hard to read.

```json
{
  "meta": {"topic": "binary-search-trees", "page": 1, "widget": "bst"},
  "lines": [
    {"n": 1, "text": "BST: left < root < right", "box": {"x": 0.08, "y": 0.10, "w": 0.62, "h": 0.06}},
    {"n": 2, "text": "insert 8, 3, 10, 1", "box": {"x": 0.08, "y": 0.18, "w": 0.48, "h": 0.06},
     "values": [[7, 8], [10, 11], [13, 15], [17, 18]]},
    {"n": 3, "text": "inorder = root, left, right", "box": {"x": 0.08, "y": 0.26, "w": 0.66, "h": 0.06}},
    {"n": 4, "text": "search = O(log n) alw?ys", "box": {"x": 0.08, "y": 0.34, "w": 0.58, "h": 0.06},
     "unclear": [[18, 24]]}
  ],
  "added": [
    {"after_line": 1, "text": "This holds at every node: its whole left subtree is smaller and its whole right subtree is bigger."}
  ],
  "corrections": [
    {
      "line": 3,
      "reading": "inorder visits the root first, then the left subtree, then the right",
      "issue": "Root first is preorder. Inorder visits the root between its two subtrees.",
      "correct": "inorder = left, root, right. In a BST that lists the values from smallest to largest.",
      "variant": "inorder_as_preorder",
      "ops": [
        {"op": "insert", "arg": 8, "line": 2},
        {"op": "insert", "arg": 3, "line": 2},
        {"op": "insert", "arg": 10, "line": 2},
        {"op": "inorder", "line": 3},
        {"op": "step", "line": 3},
        {"op": "step", "line": 3},
        {"op": "step", "line": 3}
      ]
    },
    {
      "line": 4,
      "reading": "searching a BST always takes O(log n) time",
      "issue": "Only when the tree is balanced. Inserting 1, 2, 3, 4 in order makes a straight line, and a search walks all of it.",
      "correct": "Search takes O(h), the height of the tree: O(log n) when it's balanced, O(n) at worst.",
      "misconception": "believes BST search is always O(log n), even when the tree is unbalanced"
    }
  ],
  "scenes": [
    {"ops": [
      {"op": "insert", "arg": 8, "line": 2},
      {"op": "insert", "arg": 3, "line": 2},
      {"op": "insert", "arg": 10, "line": 2},
      {"op": "insert", "arg": 1, "line": 2},
      {"op": "search", "arg": 1, "line": 1}
    ]}
  ]
}
```
