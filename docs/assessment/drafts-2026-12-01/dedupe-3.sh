#!/usr/bin/env bash
# Shorten the duplicate (second) reviews on #104, #112, #113, #121 via GraphQL (REST edit returned 404).
# Safe to run more than once: skips reviews already shortened.
R=mattglory/deepstack
NOTE="(Duplicate, posted twice by mistake. See the review above.)"
for pr_id in 104:6091606924 112:6091606421 113:6091606680 121:6139212116; do
  p=${pr_id%%:*}; id=${pr_id##*:}
  j=$(gh api repos/$R/pulls/$p/reviews/$id -q '{node: .node_id, body: .body}') || { echo "#$p: cannot read review $id"; continue; }
  node=$(jq -r .node <<<"$j"); body=$(jq -r .body <<<"$j")
  [ "$body" = "$NOTE" ] && { echo "#$p: already shortened"; continue; }
  gh api graphql -f query='mutation($id:ID!,$b:String!){updatePullRequestReview(input:{pullRequestReviewId:$id,body:$b}){pullRequestReview{id}}}' -f id="$node" -f b="$NOTE" >/dev/null 2>&1 \
    && echo "#$p: shortened" || echo "#$p: GitHub refused the edit"
done
