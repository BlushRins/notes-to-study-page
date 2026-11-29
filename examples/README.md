# Examples

Eight published sample lessons. Their "notes" photos are synthetic: typed
text on drawn lined paper, not anyone's handwriting.

- `trees-p1/`: binary search tree insert and inorder/preorder walks, with
  the mistake "smaller values go right" replayed against the real tree.
- `graphs-p1/`: BFS and DFS one visit at a time, with the queue or stack,
  adjacency list and matrix, and the mistake "no need to mark visited".
- `heaps-p1/`: a min-heap where each step does one swap, with the array
  shown under the tree, and the mistake "swap with either child".
- `avl-trees-p1/`: LL and LR rotations with balance factors on every node,
  and the mistake "one rotation fixes the LR case".
- `shortest-paths-p1/`: Dijkstra with a distance under every node and a
  distance table, and the mistake "a distance is final once you reach it".
- `spanning-trees-p1/`: Kruskal (skipping edges that make a cycle) and
  Prim, with the mistake "Prim only uses edges from the newest node".
- `topological-sort-p1/`: Kahn's algorithm and the DFS method on arrows
  between clothes, with the mistake "write DFS nodes down when you reach
  them", whose order ends with arrows pointing backwards.
- `stacks-p1/`: the first example. It shows every part of a study page:
  - a fill-in after lines 1, 3 and 5;
  - an unreadable word on line 5;
  - a mistake on line 4 ("peek removes the top"), with a side-by-side replay;
  - a stack example to step through, ending in an underflow.

Build one into a page (the build moves the folder, so copy it first):

```sh
mkdir -p /tmp/study-pages/_incoming
cp -r examples/stacks-p1 /tmp/study-pages/_incoming/
python3 notes-to-study-page/scripts/study.py build /tmp/study-pages/_incoming/stacks-p1 --root /tmp/study-pages
```

Open the printed `page.html` in your browser.
