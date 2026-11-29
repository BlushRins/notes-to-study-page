# Examples

`stacks-p1/` is a published sample lesson. Its "notes" photo is synthetic:
typed text on drawn lined paper, not anyone's handwriting. The lesson shows
every part of a study page:

- a fill-in after lines 1, 3 and 5;
- an unreadable word on line 5;
- a mistake on line 4 ("peek removes the top"), with a side-by-side replay;
- a stack example to step through, ending in an underflow.

Build it into a page (the build moves the folder, so copy it first):

```sh
mkdir -p /tmp/study-pages/_incoming
cp -r examples/stacks-p1 /tmp/study-pages/_incoming/
python3 notes-to-study-page/scripts/study.py build /tmp/study-pages/_incoming/stacks-p1 --root /tmp/study-pages
```

Open the printed `page.html` in your browser.
