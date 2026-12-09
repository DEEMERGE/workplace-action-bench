/**
 * Deterministic, zero-storage workplace conversation analyzer powering:
 *   1. /tools/fire-check (runs 100% locally in the visitor's browser)
 *   2. oss/mcp-conversation-fire-detector (open-source MCP server)
 *
 * Extracts:
 *   - Silent owners (@mentioned or explicitly asked people who did not reply after being asked)
 *   - Reference IDs (PO-, INV-, SKU-, RMA-, BOL-, QTN-, TKT-, ASN-, MSCU-, #12345)
 *   - Dollar/currency amounts at stake
 *   - Committed deadlines vs proposed/tentative dates
 *   - Fire categories (unraised PO, unanswered pricing lead, churn risk, customs/shipping hold, scope creep)
 *   - Recommended human-approved AI agent execution plan
 */

const REF_ID_REGEX = /\b(?:PO|INV|SKU|RMA|BOL|QTN|TKT|ASN|RFQ|PR|OPS|ENG|SHP|TM|MSCU)[-# ]\d[A-Z0-9-]{1,9}\b|\b(?:PO|INV|SKU|RMA|BOL|QTN|TKT|ASN|RFQ|OPS|ENG|SHP|MSCU)\d{2,10}\b|\bOrder\s*#\d{3,8}\b/gi;
const MONEY_REGEX = /(?:US\$|\$|€|£)\s?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?(?:\s?[kKmM])?/g;
const MENTION_REGEX = /(?:^|[\s(\[])@([A-Za-z][a-zA-Z0-9_-]{1,24})\b/g;

const COMMITTED_DEADLINE_PATTERNS = [
  /\b(?:before|by|cutoff|due|deadline|must\s+\w+\s+by)\s+((?:today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|next\s+\w+|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))(?:\s+\d{1,2}:\d{2}(?:\s*(?:am|pm|cet|est|pst|utc))?)?)/gi,
  /\b(\d{1,2}:\d{2}\s*(?:CET|EST|PST|UTC|AM|PM))\b/gi,
];

const PROPOSED_DATE_PATTERNS = [
  /\b(?:hoping\s+for|maybe|tentatively|could\s+we\s+aim\s+for|proposed|thinking)\s+([a-zA-Z0-9\s:]{3,28})/gi,
];

const FIRE_RULES = [
  {
    id: "unraised_po",
    label: "Unraised Purchase Order / Stockout Risk",
    severity: "urgent",
    pattern: /\b(purchase orders?|PO[-# ]?\d+|stockouts?|safety stock|proforma|unit price|factory cutoff|reorders?)\b/i,
    suggestedApps: ["odoo", "netsuite", "outlook"],
    recommendedAction: "Draft the Purchase Order in your ERP (Odoo/NetSuite) and send confirmation back to the supplier before cutoff.",
  },
  {
    id: "unanswered_lead",
    label: "Unanswered Pricing / Inbound Lead",
    severity: "overdue",
    pattern: /\b(pricing|annual quote|seats|walkthrough|demo|rfqs?|unopened|no reply|unanswered|proposals?)\b/i,
    suggestedApps: ["hubspot", "google-calendar", "gmail"],
    recommendedAction: "Update the CRM deal stage (HubSpot/Salesforce), hold a calendar slot, and send an approved pricing reply.",
  },
  {
    id: "churn_escalation",
    label: "Customer Churn Signal / Escalation",
    severity: "urgent",
    pattern: /\b(competitors?|other options|churn\w*|cancel\w*|switching|timed out|timeouts?|defects?|damaged|unhappy|escalat\w*|qbr)\b/i,
    suggestedApps: ["jira", "salesforce", "notion"],
    recommendedAction: "Open a high-priority Jira/Linear ticket with thread evidence, flag account health in CRM/Notion, and align owners.",
  },
  {
    id: "customs_freight_hold",
    label: "Customs / Freight Cutoff & Demurrage Risk",
    severity: "urgent",
    pattern: /\b(customs|demurrage|hs code|tariff|containers?|bol|bill of lading|berth|eta|vessel|port|freight\s+(?:bill\w*|invoice\w*|forwarder\w*|charge\w*|rate\w*|hold|cutoff|shipment\w*)|3pl|overbill\w*|payment hold|carriers?)\b/i,
    suggestedApps: ["mcp", "odoo", "outlook"],
    recommendedAction: "Submit the required customs/ERP update via MCP or ERP connector and notify the broker/consignee before storage fees start.",
  },
  {
    id: "scope_approval",
    label: "Unbilled Scope Creep / Pending Sign-Off",
    severity: "due-soon",
    pattern: /\b(retainers?|addendums?|change orders?|redlines?|sign-offs?|approvals?|indemnity|scope|launch cutoff)\b/i,
    suggestedApps: ["notion", "hubspot", "linear"],
    recommendedAction: "Log the decision or change order in CRM/Notion and send a clear written confirmation before team capacity is burned.",
  },
];

/**
 * Parse raw pasted thread lines into structured messages.
 * Supports patterns like:
 *   "Marcus (Slack #supply-ops): @Elena did we raise PO-8492?"
 *   "Kenji Sato: Confirmed $11.40/unit..."
 *   Or raw paragraphs.
 */
export function parseMessages(rawText) {
  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const messages = [];
  for (const line of lines) {
    const m = line.match(/^([A-Za-z][A-Za-z0-9 ._-]{1,36})(?:\s*\(([^)]+)\))?\s*:\s*(.+)$/);
    if (m) {
      messages.push({
        sender: m[1].trim(),
        channel: m[2] ? m[2].trim() : "Thread",
        text: m[3].trim(),
      });
    } else if (messages.length > 0 && line.length < 400) {
      messages[messages.length - 1].text += " " + line;
    } else {
      messages.push({ sender: "Participant", channel: "Thread", text: line });
    }
  }
  return messages;
}

/**
 * Run deterministic Buried Fire analysis on any pasted conversation text.
 */
export function analyzeThread(rawText) {
  const text = String(rawText || "").trim();
  if (!text) {
    return {
      ok: false,
      error: "Paste a Slack, Teams, Gmail, Outlook, or WhatsApp thread first.",
    };
  }

  const messages = parseMessages(text);

  // 1. Reference IDs & currency amounts
  const refIds = Array.from(new Set((text.match(REF_ID_REGEX) || []).map((s) => s.trim())));
  const amounts = Array.from(new Set((text.match(MONEY_REGEX) || []).map((s) => s.trim())));

  // 2. Silent owners: anyone @mentioned who never sent a subsequent message
  const mentionedAtIndex = new Map();
  const repliedAfter = new Set();
  const senderFirstNames = messages.map((m) => m.sender.split(/\s+/)[0].toLowerCase());

  messages.forEach((msg, idx) => {
    const first = senderFirstNames[idx];
    for (const [nameLower, askedIdx] of mentionedAtIndex.entries()) {
      if (first === nameLower && idx > askedIdx) {
        repliedAfter.add(nameLower);
      }
    }
    MENTION_REGEX.lastIndex = 0;
    let m;
    while ((m = MENTION_REGEX.exec(msg.text)) !== null) {
      const target = m[1];
      const lower = target.toLowerCase();
      if (!mentionedAtIndex.has(lower)) {
        mentionedAtIndex.set(lower, idx);
      }
    }
  });

  const silentOwners = [];
  for (const [lower, idx] of mentionedAtIndex.entries()) {
    if (!repliedAfter.has(lower)) {
      const displayName = lower.charAt(0).toUpperCase() + lower.slice(1);
      silentOwners.push({
        name: displayName,
        askedBy: messages[idx].sender,
        reason: `Asked by ${messages[idx].sender} — has not replied since.`,
      });
    }
  }

  // Also detect unowned asks ("did anyone", "can someone", "still waiting on")
  const unownedAsks = [];
  for (const msg of messages) {
    if (/\b(did anyone|can someone|someone needs to|has anyone|nobody|no one|still waiting|unopened)\b/i.test(msg.text)) {
      unownedAsks.push({
        sender: msg.sender,
        excerpt: msg.text.slice(0, 140),
      });
    }
  }

  // 3. Committed vs Proposed dates
  const committedDeadlines = [];
  for (const re of COMMITTED_DEADLINE_PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      const val = (m[1] || m[0]).trim();
      const valLower = val.toLowerCase();
      if (!committedDeadlines.some((existing) => existing.toLowerCase().includes(valLower))) {
        committedDeadlines.push(val);
      }
    }
  }

  const proposedDates = [];
  for (const re of PROPOSED_DATE_PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      const val = (m[1] || m[0]).trim();
      if (!proposedDates.includes(val)) proposedDates.push(val);
    }
  }

  // 4. Classify buried fires
  const fires = [];
  const suggestedApps = new Set();
  for (const rule of FIRE_RULES) {
    if (rule.pattern.test(text)) {
      fires.push({
        id: rule.id,
        label: rule.label,
        severity: rule.severity,
        recommendedAction: rule.recommendedAction,
      });
      rule.suggestedApps.forEach((a) => suggestedApps.add(a));
    }
  }

  if (fires.length === 0 && (silentOwners.length > 0 || unownedAsks.length > 0 || committedDeadlines.length > 0)) {
    fires.push({
      id: "unresolved_obligation",
      label: "Unresolved Action / Decision Pending",
      severity: committedDeadlines.length > 0 ? "urgent" : "due-soon",
      recommendedAction: "Assign a single clear owner, confirm the deadline, and follow up in the original channel.",
    });
    suggestedApps.add("slack");
    suggestedApps.add("notion");
  }

  // Compute clean severity score (0-100)
  let riskScore = 15;
  riskScore += fires.length * 22;
  riskScore += silentOwners.length * 16;
  riskScore += unownedAsks.length * 12;
  riskScore += committedDeadlines.length * 14;
  riskScore += amounts.length > 0 ? 10 : 0;
  riskScore = Math.min(98, riskScore);

  const severityLevel = riskScore >= 70 ? "High" : riskScore >= 40 ? "Medium" : "Low";

  return {
    ok: true,
    messageCount: messages.length,
    riskScore,
    severityLevel,
    fires,
    silentOwners,
    unownedAsks,
    committedDeadlines,
    proposedDates,
    refIds,
    amounts,
    suggestedApps: Array.from(suggestedApps),
    shareableMarkdown: formatMarkdownReport({
      severityLevel,
      riskScore,
      fires,
      silentOwners,
      unownedAsks,
      committedDeadlines,
      refIds,
      amounts,
    }),
  };
}

function formatMarkdownReport(r) {
  const lines = [
    `## DEEMERGE Buried Fire Check — ${r.severityLevel} Risk (${r.riskScore}/100)`,
    "",
  ];
  if (r.fires.length > 0) {
    lines.push("### Fires Detected");
    for (const f of r.fires) {
      lines.push(`- **${f.label}** (${f.severity.toUpperCase()}): ${f.recommendedAction}`);
    }
    lines.push("");
  }
  if (r.silentOwners.length > 0) {
    lines.push("### Silent Owners (Asked, No Reply Yet)");
    for (const s of r.silentOwners) {
      lines.push(`- **${s.name}** — ${s.reason}`);
    }
    lines.push("");
  }
  if (r.committedDeadlines.length > 0) {
    lines.push(`- **Committed Deadlines:** ${r.committedDeadlines.join(", ")}`);
  }
  if (r.refIds.length > 0) {
    lines.push(`- **Reference IDs:** ${r.refIds.join(", ")}`);
  }
  if (r.amounts.length > 0) {
    lines.push(`- **Amounts Mentioned:** ${r.amounts.join(", ")}`);
  }
  lines.push("");
  lines.push("_Scanned locally in browser with DEEMERGE Buried Fire Checker (https://www.deemerge.ai/tools/fire-check)._");
  return lines.join("\n");
}
