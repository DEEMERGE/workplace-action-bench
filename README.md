# Workplace Action & Silent-Owner Benchmark (Open Synthetic Suite)

A zero-dependency, reproducible synthetic benchmark (16 cross-channel threads: 12 open operational fires + 4 resolved/tentative control threads) for evaluating whether workplace AI tools actually detect **who owes the next step**.

## Why we built this: the "Chaser-Inversion Bug"

In real operations threads across Slack, Microsoft Teams, Gmail, Outlook, and WhatsApp, the person who owes the next step is usually **the person who went silent** — not the last person who spoke:

> **Kenji (Outlook):** Confirmed `$11.40/unit` for 1,250 units of `SKU-404` if `PO-8492` lands before Friday 16:00 CET.
> **Marcus (Slack):** `@Elena` did we raise `PO-8492`?

Naive summarizers and last-speaker heuristics repeatedly assign the follow-up to **Marcus** (the chaser) instead of **Elena** (the silent owner), confuse tentative dates ("maybe late next week") with hard cutoffs ("before Friday 16:00 CET"), or fire false alerts even after Elena already replied.

## Baseline Results (`node bench.mjs`)

| Metric | Naive Last-Speaker Baseline | Deterministic Structured Extractor |
|---|---:|---:|
| **Silent-Owner Attribution** (12 open + 4 resolved controls) | 0% (0/16) | **100% (16/16)** |
| **False-Positive Alerts on Resolved Controls** (lower is better) | 4/4 | **0/4** |
| **Operational Fire Classification** | 0% (0/16) | **100% (16/16)** |
| **Reference ID Extraction** (`PO-`, `Order #`, `MSCU-`, `BOL-`, `TKT-`, etc.) | 0% (0/12) | **100% (12/12)** |
| **Committed Cutoff vs. Tentative Date Accuracy** | 38% (6/16) | **100% (16/16)** |

## Reproduce Locally (Zero Dependencies, Node.js 18+)

```bash
git clone https://github.com/DEEMERGE/workplace-action-bench.git
cd workplace-action-bench
node bench.mjs --json
```

## Benchmark Your Own LLM Prompt or Agent

Dump your model's predictions into a JSON map keyed by case `id` and score it against the exact same 16 threads:

```json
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
```

```bash
node bench.mjs --custom my-model-predictions.json
```

## Honest Scope & Limitations

- All 16 threads in `dataset.json` are **100% synthetic** (zero real customer data).
- The bundled deterministic extractor (`lib/fire-analyzer.mjs`) is deliberately rule-based and zero-dependency so anyone can inspect and run it offline in milliseconds. It handles explicit `@Name` asks cleanly, whereas real production multi-channel threads also involve **implicit ownership** ("can procurement raise this?"), nicknames/emails mapped to Slack handles, PDF/attachment context, and multi-day thread linking — which require workspace entity resolution and LLM reasoning beyond regexes.
- Contributions of harder adversarial test cases (implicit handoffs, delegation chains, indirect cancellations, multi-language cutoffs) are welcome via PR.

## Related Open Tools

- **Browser-Only Buried Fire Checker (zero storage):** https://www.deemerge.ai/tools/fire-check
- **Open-Source MCP Server (Claude / Cursor / Streamable HTTP):** https://github.com/DEEMERGE/mcp-conversation-fire-detector
- **Interactive Multi-Channel Sandbox (zero login):** https://www.deemerge.ai/demo

MIT License.
