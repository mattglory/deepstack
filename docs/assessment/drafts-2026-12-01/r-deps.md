**Approve.** Checked together with #114, #72 and #73 merged on main (`197b449`):
- typecheck clean, root tests 546 pass / 0 fail;
- clarinet tests 127 pass / 0 fail (6 files) with `clarinet-sdk` 4.1.0 and `vitest-environment-clarinet` 4.0.0 together. They share one copy of `clarinet-sdk`, and vitest is 4.1.12;
- the lockfiles resolve only from registry.npmjs.org, with no new packages and no new install scripts. #114 drops `cross-fetch`.

#73 needs vitest ≥ 4 (we're on 4.1) and Node ≥ 22.12 (CI uses Node 22). #72 and #73 touch the same lockfile, so merge them back to back. #114 touches `@stacks/transactions`, which is the signing library, so deploy it like any other change: by SHA, with a check that the next cycle is healthy.
