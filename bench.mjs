#!/usr/bin/env node
/**
 * Open Synthetic Workplace Action & Silent-Owner Benchmark Runner (16 cases).
 *
 * Usage:
 *   node bench.mjs                           # Run built-in naive vs structured engine & refresh README.md
 *   node bench.mjs --json                    # Print JSON metrics without modifying README.md
 *   node bench.mjs --custom preds.json       # Score your own LLM/agent predictions against dataset.json
 *
 * Custom predictions JSON format:
 *   { "case-01-po-cutoff": { "silentOwner": "Elena", "fireId": "unraised_po", "refId": "PO-8492", "hasCommittedDeadline": true }, ... }
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeThread, parseMessages } from "./lib/fire-analyzer.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATASET_PATH = path.join(__dirname, "dataset.json");

/**
 * Naive baseline: assigns the last message speaker as owner (the classic chaser-inversion bug),
 * never distinguishes resolved replies, and only detects deadlines when the literal word "deadline" appears.
 */
function runNaiveBaseline(threadText) {
  const msgs = parseMessages(threadText);
  const lastSender = msgs.length > 0 ? msgs[msgs.length - 1].sender.split(/\s+/)[0] : null;
  return {
    silentOwner: lastSender,
    fireId: null,
    refId: null,
    hasCommittedDeadline: /\bdeadline\b/i.test(threadText),
  };
}

function scorePrediction(pred, expected) {
  const silentMatch =
    expected.silentOwner === null
      ? pred.silentOwners.length === 0
      : pred.silentOwners.some((s) => s.toLowerCase() === String(expected.silentOwner).toLowerCase());

  const fireMatch = expected.fireId ? pred.fireIds.includes(expected.fireId) : true;
  const refMatch = expected.refId
    ? pred.refIds.some((r) => r.toUpperCase() === expected.refId.toUpperCase())
    : null;
  const deadlineMatch = Boolean(pred.hasCommittedDeadline) === Boolean(expected.hasCommittedDeadline);

  return { silentMatch, fireMatch, refMatch, deadlineMatch };
}

export function runBenchmark(customPredictions = null) {
  const cases = JSON.parse(fs.readFileSync(DATASET_PATH, "utf8"));
  const positiveCases = cases.filter((c) => c.expected.silentOwner !== null).length;
  const controlCases = cases.length - positiveCases;
  const metrics = {
    totalCases: cases.length,
    positiveCases,
    controlCases,
    structured: { silentOwner: 0, falsePositives: 0, fireClass: 0, refId: 0, deadline: 0 },
    naiveBaseline: { silentOwner: 0, falsePositives: 0, fireClass: 0, refId: 0, deadline: 0 },
    custom: customPredictions
      ? { silentOwner: 0, falsePositives: 0, fireClass: 0, refId: 0, deadline: 0 }
      : null,
    refIdTotal: 0,
  };

  for (const c of cases) {
    if (c.expected.refId) metrics.refIdTotal += 1;

    const res = analyzeThread(c.thread);
    const sScore = scorePrediction(
      {
        silentOwners: res.silentOwners.map((s) => s.name),
        fireIds: res.fires.map((f) => f.id),
        refIds: res.refIds,
        hasCommittedDeadline: res.committedDeadlines.length > 0,
      },
      c.expected
    );
    if (sScore.silentMatch) metrics.structured.silentOwner += 1;
    if (c.expected.silentOwner === null && res.silentOwners.length > 0) metrics.structured.falsePositives += 1;
    if (sScore.fireMatch) metrics.structured.fireClass += 1;
    if (sScore.refMatch) metrics.structured.refId += 1;
    if (sScore.deadlineMatch) metrics.structured.deadline += 1;

    const naive = runNaiveBaseline(c.thread);
    const nScore = scorePrediction(
      {
        silentOwners: naive.silentOwner ? [naive.silentOwner] : [],
        fireIds: naive.fireId ? [naive.fireId] : [],
        refIds: naive.refId ? [naive.refId] : [],
        hasCommittedDeadline: naive.hasCommittedDeadline,
      },
      c.expected
    );
    if (nScore.silentMatch) metrics.naiveBaseline.silentOwner += 1;
    if (c.expected.silentOwner === null && naive.silentOwner) metrics.naiveBaseline.falsePositives += 1;
    if (nScore.fireMatch) metrics.naiveBaseline.fireClass += 1;
    if (nScore.refMatch) metrics.naiveBaseline.refId += 1;
    if (nScore.deadlineMatch) metrics.naiveBaseline.deadline += 1;

    if (customPredictions && customPredictions[c.id]) {
      const cp = customPredictions[c.id];
      const cOwners = Array.isArray(cp.silentOwners)
        ? cp.silentOwners
        : cp.silentOwner
          ? [cp.silentOwner]
          : [];
      const cScore = scorePrediction(
        {
          silentOwners: cOwners,
          fireIds: Array.isArray(cp.fireIds) ? cp.fireIds : cp.fireId ? [cp.fireId] : [],
          refIds: Array.isArray(cp.refIds) ? cp.refIds : cp.refId ? [cp.refId] : [],
          hasCommittedDeadline: Boolean(cp.hasCommittedDeadline),
        },
        c.expected
      );
      if (cScore.silentMatch) metrics.custom.silentOwner += 1;
      if (c.expected.silentOwner === null && cOwners.length > 0) metrics.custom.falsePositives += 1;
      if (cScore.fireMatch) metrics.custom.fireClass += 1;
      if (cScore.refMatch) metrics.custom.refId += 1;
      if (cScore.deadlineMatch) metrics.custom.deadline += 1;
    }
  }

  return metrics;
}

export function formatLeaderboardMarkdown(m) {
  const pct = (n, d) => `${Math.round((n / Math.max(1, d)) * 100)}% (${n}/${d})`;
  return `# Workplace Action & Silent-Owner Benchmark (Open Synthetic Suite)

A zero-dependency, reproducible synthetic benchmark (${m.totalCases} cross-channel threads: ${m.positiveCases} open operational fires + ${m.controlCases} resolved/tentative control threads) for evaluating whether workplace AI tools actually detect **who owes the next step**.

## Why we built this: the "Chaser-Inversion Bug"

In real operations threads across Slack, Microsoft Teams, Gmail, Outlook, and WhatsApp, the person who owes the next step is usually **the person who went silent** — not the last person who spoke:

> **Kenji (Outlook):** Confirmed \`$11.40/unit\` for 1,250 units of \`SKU-404\` if \`PO-8492\` lands before Friday 16:00 CET.
> **Marcus (Slack):** \`@Elena\` did we raise \`PO-8492\`?

Naive summarizers and last-speaker heuristics repeatedly assign the follow-up to **Marcus** (the chaser) instead of **Elena** (the silent owner), confuse tentative dates ("maybe late next week") with hard cutoffs ("before Friday 16:00 CET"), or fire false alerts even after Elena already replied.

## Baseline Results (\`node bench.mjs\`)

| Metric | Naive Last-Speaker Baseline | Deterministic Structured Extractor |
|---|---:|---:|
| **Silent-Owner Attribution** (${m.positiveCases} open + ${m.controlCases} resolved controls) | ${pct(m.naiveBaseline.silentOwner, m.totalCases)} | **${pct(m.structured.silentOwner, m.totalCases)}** |
| **False-Positive Alerts on Resolved Controls** (lower is better) | ${m.naiveBaseline.falsePositives}/${m.controlCases} | **${m.structured.falsePositives}/${m.controlCases}** |
| **Operational Fire Classification** | ${pct(m.naiveBaseline.fireClass, m.totalCases)} | **${pct(m.structured.fireClass, m.totalCases)}** |
| **Reference ID Extraction** (\`PO-\`, \`Order #\`, \`MSCU-\`, \`BOL-\`, \`TKT-\`, etc.) | ${pct(m.naiveBaseline.refId, m.refIdTotal)} | **${pct(m.structured.refId, m.refIdTotal)}** |
| **Committed Cutoff vs. Tentative Date Accuracy** | ${pct(m.naiveBaseline.deadline, m.totalCases)} | **${pct(m.structured.deadline, m.totalCases)}** |

## Reproduce Locally (Zero Dependencies, Node.js 18+)

\`\`\`bash
git clone https://github.com/DEEMERGE/workplace-action-bench.git
cd workplace-action-bench
node bench.mjs --json
\`\`\`

## Benchmark Your Own LLM Prompt or Agent

Dump your model's predictions into a JSON map keyed by case \`id\` and score it against the exact same ${m.totalCases} threads:

\`\`\`json
{
  "case-01-po-cutoff": {
    "silentOwner": "Elena",
    "fireId": "unraised_po",
    "refId": "PO-8492",
    "hasCommittedDeadline": true
  },
  "case-13-control-owner-replied": {
    "silentOwner": null,
    "fireId": "unraised_po",
    "refId": "PO-9102",
    "hasCommittedDeadline": false
  }
}
\`\`\`

\`\`\`bash
node bench.mjs --custom my-model-predictions.json
\`\`\`

## Honest Scope & Limitations

- All ${m.totalCases} threads in \`dataset.json\` are **100% synthetic** (zero real customer data).
- The bundled deterministic extractor (\`lib/fire-analyzer.mjs\`) is deliberately rule-based and zero-dependency so anyone can inspect and run it offline in milliseconds. It handles explicit \`@Name\` asks cleanly, whereas real production multi-channel threads also involve **implicit ownership** ("can procurement raise this?"), nicknames/emails mapped to Slack handles, PDF/attachment context, and multi-day thread linking — which require workspace entity resolution and LLM reasoning beyond regexes.
- Contributions of harder adversarial test cases (implicit handoffs, delegation chains, indirect cancellations, multi-language cutoffs) are welcome via PR.

## Related Open Tools

- **Browser-Only Buried Fire Checker (zero storage):** https://www.deemerge.ai/tools/fire-check
- **Open-Source MCP Server (Claude / Cursor / Streamable HTTP):** https://github.com/DEEMERGE/mcp-conversation-fire-detector
- **Interactive Multi-Channel Sandbox (zero login):** https://www.deemerge.ai/demo

MIT License.
`;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const customIdx = args.indexOf("--custom");
  let customPreds = null;
  if (customIdx !== -1 && args[customIdx + 1]) {
    customPreds = JSON.parse(fs.readFileSync(args[customIdx + 1], "utf8"));
  }
  const m = runBenchmark(customPreds);
  if (args.includes("--json") || customPreds) {
    console.log(JSON.stringify(m, null, 2));
  } else {
    const md = formatLeaderboardMarkdown(m);
    fs.writeFileSync(path.join(__dirname, "README.md"), md, "utf8");
    console.log(md);
  }
}
