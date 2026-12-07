#!/usr/bin/env node
/**
 * Open Synthetic Workplace Action & Silent-Owner Benchmark Runner.
 * Compares naive keyword/sender-last baseline vs structured fire/silent-owner extraction.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeThread, parseMessages } from "./lib/fire-analyzer.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATASET_PATH = path.join(__dirname, "dataset.json");

/** Naive baseline: assigns the last message speaker as owner (the classic chaser-inversion bug!). */
function runNaiveBaseline(threadText) {
  const msgs = parseMessages(threadText);
  const lastSender = msgs.length > 0 ? msgs[msgs.length - 1].sender.split(/\s+/)[0] : null;
  return {
    silentOwner: lastSender,
    fireId: null,
    refIds: [],
    hasCommittedDeadline: /\bdeadline\b/i.test(threadText),
  };
}

export function runBenchmark() {
  const cases = JSON.parse(fs.readFileSync(DATASET_PATH, "utf8"));
  const metrics = {
    totalCases: cases.length,
    structured: { silentOwner: 0, fireClass: 0, refId: 0, deadline: 0 },
    naiveBaseline: { silentOwner: 0, fireClass: 0, refId: 0, deadline: 0 },
    refIdTotal: 0,
  };

  for (const c of cases) {
    const res = analyzeThread(c.thread);
    const naive = runNaiveBaseline(c.thread);

    const foundSilent = res.silentOwners.some(
      (s) => s.name.toLowerCase() === String(c.expected.silentOwner).toLowerCase()
    );
    if (foundSilent) metrics.structured.silentOwner += 1;
    if (naive.silentOwner?.toLowerCase() === String(c.expected.silentOwner).toLowerCase()) {
      metrics.naiveBaseline.silentOwner += 1;
    }

    if (res.fires.some((f) => f.id === c.expected.fireId)) metrics.structured.fireClass += 1;

    if (c.expected.refId) {
      metrics.refIdTotal += 1;
      if (res.refIds.some((r) => r.toUpperCase() === c.expected.refId.toUpperCase())) {
        metrics.structured.refId += 1;
      }
    }

    if ((res.committedDeadlines.length > 0) === c.expected.hasCommittedDeadline) {
      metrics.structured.deadline += 1;
    }
    if (naive.hasCommittedDeadline === c.expected.hasCommittedDeadline) {
      metrics.naiveBaseline.deadline += 1;
    }
  }

  return metrics;
}

export function formatLeaderboardMarkdown(m) {
  const pct = (n, d) => `${Math.round((n / Math.max(1, d)) * 100)}% (${n}/${d})`;
  return `# Workplace Action & Silent-Owner Benchmark (Open Synthetic Suite)

Evaluates whether workplace AI tools catch **who actually owes the next action** (preventing the chaser-inversion bug), extract concrete business IDs (\`PO-\`, \`BOL-\`, \`MSCU-\`, \`OPS-\`), classify operational fires, and separate hard cutoffs from casual talk.

| Metric | Naive Chaser/Summary Baseline | Structured Fire & Silent-Owner Engine |
|---|---:|---:|
| **Silent-Owner Attribution** (chaser ≠ owner) | ${pct(m.naiveBaseline.silentOwner, m.totalCases)} | **${pct(m.structured.silentOwner, m.totalCases)}** |
| **Operational Fire Classification** | ${pct(m.naiveBaseline.fireClass, m.totalCases)} | **${pct(m.structured.fireClass, m.totalCases)}** |
| **Reference ID Extraction** | ${pct(m.naiveBaseline.refId, m.refIdTotal)} | **${pct(m.structured.refId, m.refIdTotal)}** |
| **Committed Cutoff Detection** | ${pct(m.naiveBaseline.deadline, m.totalCases)} | **${pct(m.structured.deadline, m.totalCases)}** |

> All test cases in \`dataset.json\` are 100% synthetic. Reproduce anytime with \`node bench.mjs\`.
> Built by **DEEMERGE** — try the live interactive multi-channel board at https://www.deemerge.ai/demo.
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const m = runBenchmark();
  const md = formatLeaderboardMarkdown(m);
  fs.writeFileSync(path.join(__dirname, "README.md"), md, "utf8");
  console.log(md);
}
