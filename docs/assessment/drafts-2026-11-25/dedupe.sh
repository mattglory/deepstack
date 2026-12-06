#!/usr/bin/env bash
# Remove the second copies from the double run of post-4.sh (2026-11-27 17:33Z). Run once.
set -euo pipefail
R=mattglory/deepstack
gh api -X DELETE repos/$R/issues/comments/7224545534 && echo "deleted #101 dup"
gh api -X DELETE repos/$R/issues/comments/7224546197 && echo "deleted #111 dup"
# Submitted reviews can't be deleted; shorten the duplicate bodies instead.
gh api -X PUT repos/$R/pulls/104/reviews/6091606924 -f body="(Duplicate, posted twice by mistake. See the review above.)" -q '"#104 dup shortened"'
gh api -X PUT repos/$R/pulls/112/reviews/6091606421 -f body="(Duplicate, posted twice by mistake. See the review above.)" -q '"#112 dup shortened"'
gh api -X PUT repos/$R/pulls/113/reviews/6091606680 -f body="(Duplicate, posted twice by mistake. See the review above.)" -q '"#113 dup shortened"'
