<img src="assets/icon.svg" width="64" height="64" alt="">

# notes-to-study-page

A Claude skill that turns a photo of your handwritten notes, on any subject,
into one offline, hands-on study page. Your words stay exactly as you wrote
them. The page works around them:

- your photo, with every line boxed so you can find it;
- your lines word for word, with any part Claude couldn't read marked;
- short fill-ins between your lines for what the notes leave out;
- a question card for each line that looks wrong. It first asks "I read line
  4 as ... Is that what you meant?" and only shows the fix after you answer.

Notes on data structures and algorithms also get a tested widget to step
through: stack, binary search tree, heap, AVL tree, BFS and DFS, Dijkstra,
Prim and Kruskal, or topological sort. When your line matches a known
mistake, the page plays your version next to the correct one.

## Install in Claude Code

You need Python 3 (no extra packages) and a web browser.

```sh
git clone https://github.com/BlushRins/notes-to-study-page.git
mkdir -p ~/.claude/skills
ln -s "$PWD/notes-to-study-page/notes-to-study-page" ~/.claude/skills/notes-to-study-page
```

## Use it

1. Save a photo of one page of notes as a JPEG, PNG or WebP, for example
   `~/study-pages/inbox/cells-1.jpg`. Take it in good light with the page
   flat. iPhones save HEIC by default: export the photo as JPEG, or set
   Settings > Camera > Formats to Most Compatible.
2. Ask Claude: "make a study page from ~/study-pages/inbox/cells-1.jpg".
3. Claude asks whether it's a new topic or the next page of one you have,
   then builds `~/study-pages/<topic>/p<page>/page.html`.
4. Open `page.html` in any browser. It works offline, and printing it gives
   you a PDF.

Your photos, lessons and pages stay in `~/study-pages/` (or `$STUDY_PAGES_DIR`)
and never go into this repo.

The Claude app on your phone isn't tested yet.

## Examples

`examples/` has eight sample lessons made from synthetic photos.
[examples/README.md](examples/README.md) shows how to build one into a page.

## Develop

```sh
npm test
```

runs the widget and page-logic tests (`node --test`) and the build-rule tests
(Python `unittest`). The design and its decisions are in
[docs/designs/notes-to-study-page.md](docs/designs/notes-to-study-page.md).

## License

[MIT](LICENSE): use it, change it and share it, as long as the license file
comes along.
