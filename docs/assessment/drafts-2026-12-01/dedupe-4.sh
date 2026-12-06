#!/usr/bin/env bash
# Delete the duplicate (second) reviews on #104, #112, #113, #121. Keeps the first one; refuses if
# the first is missing. Safe to run more than once.
R=mattglory/deepstack
for t in 104:6091602731:6091606924 112:6091602131:6091606421 113:6091602434:6091606680 121:6139204916:6139212116; do
  IFS=: read -r p keep dup <<<"$t"
  gh api repos/$R/pulls/$p/reviews/$keep >/dev/null 2>&1 || { echo "#$p: original review missing, NOT deleting"; continue; }
  n=$(gh api repos/$R/pulls/$p/reviews/$dup -q .node_id 2>/dev/null) || { echo "#$p: duplicate already gone"; continue; }
  gh api graphql -f query='mutation($id:ID!){deletePullRequestReview(input:{pullRequestReviewId:$id}){pullRequestReview{id}}}' -f id="$n" >/dev/null 2>&1 \
    && echo "#$p: duplicate deleted" || echo "#$p: GitHub refused the delete"
done
