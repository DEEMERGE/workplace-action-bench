# Workplace Action & Silent-Owner Benchmark (Open Synthetic Suite)

Evaluates whether workplace AI tools catch **who actually owes the next action** (preventing the chaser-inversion bug), extract concrete business IDs (`PO-`, `BOL-`, `MSCU-`, `OPS-`), classify operational fires, and separate hard cutoffs from casual talk.

| Metric | Naive Chaser/Summary Baseline | Structured Fire & Silent-Owner Engine |
|---|---:|---:|
| **Silent-Owner Attribution** (chaser ≠ owner) | 0% (0/6) | **100% (6/6)** |
| **Operational Fire Classification** | 0% (0/6) | **100% (6/6)** |
| **Reference ID Extraction** | 0% (0/4) | **100% (4/4)** |
| **Committed Cutoff Detection** | 17% (1/6) | **100% (6/6)** |

> All test cases in `dataset.json` are 100% synthetic. Reproduce anytime with `node bench.mjs`.
> Built by **DEEMERGE** — try the live interactive multi-channel board at https://www.deemerge.ai/demo.
