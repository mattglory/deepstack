#!/usr/bin/env bash
# Remove the second copies from the double run of post-6.sh (2026-12-01 20:10Z). Safe to run more than once.
R=mattglory/deepstack
for c in 7324186375 7324187809 7324189076 7324191635 7324192862; do
  gh api -X DELETE repos/$R/issues/comments/$c >/dev/null 2>&1 && echo "deleted $c" || echo "already gone: $c"
done
gh api -X PUT repos/$R/pulls/121/reviews/6139212116 -f body="(Duplicate, posted twice by mistake. See the review above.)" -q '"#121 duplicate shortened"'
