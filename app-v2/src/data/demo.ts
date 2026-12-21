import type {
  Opportunity,
  Story,
  AgentRun,
  NextAction,
  LiveTurn,
  LiveAnswer,
} from "./types";

/* ============================================================================
   Demo world (public repo — no real personal data).

   Candidate: 林一帆 (Lin Yifan) — invented, and he stays invented. His history,
   his resume, his interview notes: none of it belongs to a real person. Every
   screen reads the candidate from the `me` object below, so the name lives here
   and nowhere else.

   Companies, on the other hand, are real ones. Placeholders like "Meridian AI"
   and "Vantage" made every screen read as a mock-up: no logo could ever load for
   them (see lib/company-logo.ts — guessing a domain from an invented name pulls
   back somebody else's icon), and an invented job title gives nothing to judge
   the fit machinery against. So the pipeline now holds postings the way they are
   actually written — Databricks / Cloudflare / Canva in English, 腾讯 / 阿里巴巴 /
   小红书 in Chinese (data/demo-i18n.ts carries the Chinese cast).

   Two rules for anyone extending this:
   - Pick only from the BY_NAME table in lib/company-logo.ts. A company outside
     that table falls back to an initials block, which is the thing we are fixing.
   - Nothing here may imply a relationship with these companies. These are
     postings a candidate is tracking; every row also carries a "sample" tag in
     the UI. No named employees, no invented funding rounds, no claims about
     internal process — research cards say only what is public or what the
     candidate himself concluded.
   ============================================================================ */

export const me = {
  /* Personal names are not translated, so this one string serves both
     languages — demo-i18n.ts passes anything it has no entry for straight
     through, which is exactly right for a name. */
  name: "林一帆",
  handle: "linyifan",
  title: "AI Product Manager",
  tagline: "Agent products · growth · applied ML",
  location: "Remote · GMT+8",
  /* Two Han characters, not a Latin pair: the avatar falls back to initials
     until the user fills in their own profile, and "LY" would read as a
     different person's monogram than the name printed beside it. */
  initials: "林一",
  hue: "#0ea972",
};

export const stats = {
  active: 12,
  interviews: 3,
  offers: 1,
  responseRate: 34,
  weekApplied: 6,
};

/* ---- Pipeline --------------------------------------------------------------- */

export const opportunities: Opportunity[] = [
  {
    id: "databricks-mosaic-pm",
    company: "Databricks",
    companyShort: "DB",
    markHue: "#0ea972",
    role: "Staff Product Manager, Mosaic AI",
    location: "Singapore · Hybrid",
    remote: "Hybrid",
    source: "Recruiter · in-house sourcer",
    stage: "interviewing",
    fit: 92,
    fitFactors: [
      { label: "Hard skills", score: 95, note: "Direct match on agent eval, tool-use reliability, harness design" },
      { label: "Domain", score: 90, note: "Shipped an agent platform to 40k weekly runs" },
      { label: "Seniority", score: 88, note: "Led a 6-person pod; the role is scoped at staff level" },
      { label: "Comp", score: 84, note: "Band overlaps; equity refresh unclear" },
      { label: "Location", score: 96, note: "GMT+8, hybrid out of the Singapore office works" },
    ],
    comp: "S$180–220k + equity",
    updated: "18 min ago",
    nextAction: { label: "R2 eval-design case still unprepped", verb: "Prepare", due: "Today 18:00", agentic: true },
    risk: { level: "high", label: "They probe eval design hard" },
    tags: ["Agents", "Platform", "Staff", "Eval"],
    jd: "Own the agent surface of Mosaic AI: the framework teams build agents with, and the evaluation that tells them whether an agent is good enough to ship. You'll define the eval story end-to-end, drive tool-use reliability, and partner with research on the harness. Staff-level ownership expected.",
    requirements: [
      { requirement: "Agent evaluation & failure taxonomy", weight: "must", status: "strong", evidence: "Built the pass^k eval harness at Notion; cut silent failures 63%", storyId: "agent-harness" },
      { requirement: "Tool-use reliability at scale", weight: "must", status: "strong", evidence: "Three-layer tool reliability model shipped to prod", storyId: "agent-harness" },
      { requirement: "Platform / 0→1 product ownership", weight: "strong", status: "strong", evidence: "Took agent platform 0→40k weekly runs", storyId: "agent-harness" },
      { requirement: "Research partnership", weight: "strong", status: "partial", evidence: "Worked with applied research, not a core model team", storyId: "growth-loop" },
      { requirement: "Staff-level org influence", weight: "strong", status: "partial", evidence: "Led 6, influenced ~30; no formal staff title", storyId: "growth-loop" },
      { requirement: "Enterprise deployment", weight: "nice", status: "gap", evidence: "Consumer + prosumer, limited enterprise" },
    ],
    research: [
      { title: "Agent framework and eval ship together", body: "Their published agent story is eval-first: the framework, the traces and the evaluation live in one product surface, governed through the catalog. Lead with how you design an eval, not with model choice.", source: { label: "Product docs", kind: "web", date: "2026-06-28", confidence: "high" } },
      { title: "The pitch is the data layer, not a base model", body: "Public positioning keeps the moat at data governance plus evaluation rather than owning a frontier model. My harness story sits on that thesis instead of arguing with it.", source: { label: "Company blog", kind: "web", date: "2026-05-12", confidence: "medium" } },
      { title: "Interviewer: head of the platform group", body: "Infrastructure background. Pushes on failure modes and 'what breaks at 10x'. Prefers candidates who open with the eval rather than the model.", source: { label: "Recruiter brief", kind: "recruiter", date: "2026-07-02", confidence: "medium" } },
    ],
    questions: [
      { q: "How would you evaluate an agent product end-to-end?", why: "Head of platform · core screen", depth: "core", ready: true },
      { q: "Walk me through a failure taxonomy you actually shipped.", why: "Head of platform · depth probe", depth: "senior", ready: true },
      { q: "Where does tool-use reliability break at 10x, and what do you build first?", why: "Platform scaling", depth: "senior", ready: false },
      { q: "When is multi-agent the wrong call?", why: "Judgement check", depth: "core", ready: true },
      { q: "Tell me about a time you cut scope under pressure.", why: "Behavioral", depth: "warm-up", ready: true },
    ],
    rounds: [
      { id: "r1", kind: "debrief", round: "R1", title: "Recruiter + hiring manager screen", date: "2026-07-01", when: "6 days ago", summary: "Strong signal. The hiring manager flagged R2 as a live eval-design case. Liked the harness framing; wants less model talk.", body: ["Opened with the agent platform story — landed well.", "Got pushed on 'what breaks at 10x' — I was thin. Prep this.", "Next: R2 case, then panel."] },
      { id: "prep", kind: "prep", round: "R2", title: "Eval-design case prep", date: "2026-07-08", when: "due today", summary: "Case: design the eval for a coding agent from scratch. Anchor on task success, separate user outcome vs model metric, close the loop with failure taxonomy.", body: [] },
    ],
    artifacts: [
      { label: "Databricks resume variant", kind: "resume", status: "ready", updated: "2 days ago" },
      { label: "Fit report", kind: "report", status: "ready", updated: "18 min ago" },
      { label: "Company research", kind: "research", status: "ready", updated: "1 day ago" },
      { label: "R2 eval-case script", kind: "script", status: "draft", updated: "1 hour ago" },
    ],
    timeline: [
      { date: "Jun 24", event: "Sourced by an in-house recruiter" },
      { date: "Jun 27", event: "Resume tailored + submitted" },
      { date: "Jul 01", event: "R1 screen passed" },
      { date: "Jul 08", event: "R2 eval case" },
    ],
    starred: true,
  },
  {
    id: "cloudflare-workers-pm",
    company: "Cloudflare",
    companyShort: "CF",
    markHue: "#2e6ee6",
    role: "Senior Product Manager, Workers",
    location: "Remote (APAC)",
    source: "Referral · former colleague",
    stage: "offer",
    fit: 88,
    fitFactors: [
      { label: "Hard skills", score: 90, note: "Strong on platform + developer tooling" },
      { label: "Domain", score: 85, note: "Dev-tools adjacent, some ramp" },
      { label: "Seniority", score: 92, note: "Senior scope matches" },
      { label: "Comp", score: 90, note: "Above band, meaningful stock" },
      { label: "Location", score: 82, note: "Fully remote, US-hours overlap needed" },
    ],
    comp: "US$210k + RSUs",
    updated: "2 hours ago",
    nextAction: { label: "Offer expires Jul 12, decision needed", verb: "Decide", due: "Jul 12" },
    risk: { level: "medium", label: "US-hours overlap; short decision window" },
    tags: ["Platform", "Dev tools", "Offer"],
    jd: "Own the developer surface of the Workers platform: SDKs, the API, the docs, and the self-serve funnel that turns a first deploy into a team. Senior IC role, high autonomy.",
    requirements: [
      { requirement: "Developer platform PM", weight: "must", status: "strong", evidence: "Owned SDK + API surface at Notion", storyId: "agent-harness" },
      { requirement: "Self-serve growth", weight: "strong", status: "strong", evidence: "Built the activation loop, +38% D7", storyId: "growth-loop" },
      { requirement: "US-hours collaboration", weight: "nice", status: "partial", evidence: "GMT+8; overlap possible but partial" },
    ],
    research: [
      { title: "Offer on the table", body: "US$210k base plus RSUs. Strong for the level.", source: { label: "Referral", kind: "recruiter", date: "2026-07-05", confidence: "high" } },
    ],
    questions: [],
    rounds: [
      { id: "r-offer", kind: "note", round: "Offer", title: "Offer received", date: "2026-07-05", when: "3 days ago", summary: "US$210k + RSUs. Expires Jul 12. Weigh it against the Databricks pipeline." },
    ],
    artifacts: [
      { label: "Offer letter", kind: "doc", status: "ready", updated: "3 days ago" },
      { label: "Comp comparison", kind: "report", status: "draft", updated: "2 hours ago" },
    ],
    timeline: [
      { date: "Jun 10", event: "Referred by a former colleague" },
      { date: "Jun 28", event: "Final panel" },
      { date: "Jul 05", event: "Offer received" },
    ],
    starred: true,
  },
  {
    id: "canva-ai-group-pm",
    company: "Canva",
    companyShort: "CV",
    markHue: "#7358f6",
    role: "Group Product Manager, AI",
    location: "Sydney · On-site",
    source: "Applied · careers page",
    stage: "interviewing",
    fit: 87,
    fitFactors: [
      { label: "Hard skills", score: 88, note: "Strong on applied ML product" },
      { label: "Domain", score: 90, note: "Consumer AI, your home turf" },
      { label: "Seniority", score: 86, note: "Group role, people management" },
      { label: "Comp", score: 80, note: "Band unclear, likely below the Cloudflare offer" },
      { label: "Location", score: 78, note: "On-site Sydney" },
    ],
    comp: "A$260–300k",
    updated: "Yesterday",
    nextAction: { label: "Panel scheduling, pick 3 slots", verb: "Schedule" },
    risk: { level: "medium", label: "On-site relocation; comp band unconfirmed" },
    tags: ["Consumer AI", "Lead", "People mgmt"],
    jd: "Lead the AI product group for the consumer editor. Own the roadmap, manage a squad of 4 PMs, partner with the ML team.",
    requirements: [
      { requirement: "Consumer AI product", weight: "must", status: "strong", evidence: "Growth loop for a 2M MAU consumer surface", storyId: "growth-loop" },
      { requirement: "People management", weight: "must", status: "partial", evidence: "Led 6 ICs; no PM-of-PMs yet" },
      { requirement: "Roadmap ownership", weight: "strong", status: "strong", evidence: "Owned the annual roadmap at Notion" },
    ],
    research: [
      { title: "Growth runs on templates, not ad spend", body: "Their consumer growth has always leaned on creator-supplied templates and community distribution rather than paid acquisition. Frame my growth work around creative supply, not ROAS.", source: { label: "Company blog", kind: "web", date: "2026-04-18", confidence: "medium" } },
    ],
    questions: [
      { q: "How do you grow without a paid budget?", why: "Growth philosophy", depth: "core", ready: true },
      { q: "How do you manage PMs vs ICs?", why: "Management screen", depth: "core", ready: false },
    ],
    rounds: [
      { id: "r1", kind: "debrief", round: "R1", title: "Hiring manager screen", date: "2026-07-03", when: "5 days ago", summary: "Good rapport. Wants to see people-management depth in the panel. Growth-without-paid resonated." },
    ],
    artifacts: [
      { label: "Canva resume variant", kind: "resume", status: "ready", updated: "4 days ago" },
      { label: "Company research", kind: "research", status: "ready", updated: "5 days ago" },
    ],
    timeline: [
      { date: "Jun 20", event: "Applied" },
      { date: "Jul 03", event: "R1 passed" },
    ],
  },
  {
    id: "openai-api-platform-pm",
    company: "OpenAI",
    companyShort: "OA",
    markHue: "#c9820f",
    role: "Platform Product Manager",
    location: "San Francisco · On-site",
    source: "Recruiter · inbound",
    stage: "screening",
    fit: 84,
    fitFactors: [
      { label: "Hard skills", score: 82, note: "Model-layer roadmap is adjacent, not core" },
      { label: "Domain", score: 88, note: "Frontier lab, strong interest" },
      { label: "Seniority", score: 85, note: "Senior IC" },
      { label: "Comp", score: 86, note: "Top-of-market" },
      { label: "Location", score: 70, note: "On-site San Francisco; I'm GMT+8" },
    ],
    comp: "US$230k+",
    updated: "3 days ago",
    nextAction: { label: "Recruiter call, clarify scope vs harness", verb: "Prepare" },
    risk: { level: "high", label: "Scope may sit at the model layer, not where my proof is" },
    tags: ["Frontier", "Model", "Senior IC"],
    jd: "Shape what the API platform exposes: capability, cost and safety trade-offs, and how research work reaches developers.",
    requirements: [
      { requirement: "Model roadmap judgement", weight: "must", status: "partial", evidence: "Strong on harness/eval, lighter on base-model strategy" },
      { requirement: "Research → product translation", weight: "strong", status: "strong", evidence: "Turned eval research into a shipped harness" },
    ],
    research: [
      { title: "Confirm the scope first", body: "The posting reads model-layer; the recruiter call sounded closer to the application layer. Worth confirming before I spend a week prepping — this is the foot-in-the-door risk.", source: { label: "My own read", kind: "recruiter", date: "2026-07-05", confidence: "low" } },
    ],
    questions: [
      { q: "Where do you draw the line between model and harness?", why: "Scope fit", depth: "core", ready: true },
    ],
    rounds: [],
    artifacts: [
      { label: "OpenAI resume variant", kind: "resume", status: "draft", updated: "3 days ago" },
    ],
    timeline: [{ date: "Jul 04", event: "Sourced" }],
  },
  {
    id: "twilio-voice-ai-pm",
    company: "Twilio",
    companyShort: "TW",
    markHue: "#0ea972",
    role: "Voice AI Product Manager",
    location: "Remote · Global",
    source: "Inbound",
    stage: "matched",
    fit: 83,
    fitFactors: [
      { label: "Hard skills", score: 85, note: "Realtime + latency product sense" },
      { label: "Domain", score: 84, note: "Live voice assist, adjacent to your own live work" },
      { label: "Seniority", score: 80, note: "Senior IC" },
      { label: "Comp", score: 82, note: "Competitive" },
      { label: "Location", score: 84, note: "Remote-friendly" },
    ],
    comp: "US$195k",
    updated: "Yesterday",
    nextAction: { label: "Tailor resume to realtime + latency", verb: "Tailor", agentic: true },
    risk: { level: "low", label: "Clear fit; move fast before it fills" },
    tags: ["Realtime", "Latency"],
    jd: "Own the realtime voice surface: sub-second turn-taking, streaming responses, and what the caller hears while the model is still thinking.",
    requirements: [
      { requirement: "Realtime / streaming product", weight: "must", status: "strong", evidence: "Built a streaming teleprompter at 900ms p95" },
      { requirement: "Latency trade-offs", weight: "strong", status: "strong", evidence: "Owned the latency budget end-to-end" },
    ],
    research: [],
    questions: [],
    rounds: [],
    artifacts: [{ label: "Base resume", kind: "resume", status: "stale", updated: "3 weeks ago" }],
    timeline: [{ date: "Jul 06", event: "Inbound match" }],
  },
  {
    id: "goldman-growth-equity-vp",
    company: "Goldman Sachs",
    companyShort: "GS",
    markHue: "#7358f6",
    role: "Vice President, Growth Equity",
    location: "Hong Kong",
    source: "Network · warm intro",
    stage: "screening",
    fit: 79,
    fitFactors: [
      { label: "Hard skills", score: 72, note: "Operator → investor transition" },
      { label: "Domain", score: 88, note: "Deep AI product judgement" },
      { label: "Seniority", score: 80, note: "VP level" },
      { label: "Comp", score: 78, note: "Base lower, carry upside" },
      { label: "Location", score: 76, note: "Hong Kong, some travel" },
    ],
    comp: "Base + carry",
    updated: "4 days ago",
    nextAction: { label: "Draft investment thesis sample", verb: "Draft" },
    risk: { level: "medium", label: "Operator-to-investor framing needs work" },
    tags: ["Venture", "AI", "VP"],
    jd: "Source and diligence AI companies for the growth fund. Build a thesis, run diligence, support portfolio companies.",
    requirements: [
      { requirement: "AI product judgement", weight: "must", status: "strong", evidence: "Shipped and scaled agent products" },
      { requirement: "Thesis / market sizing", weight: "strong", status: "partial", evidence: "Informal; no published thesis" },
    ],
    research: [],
    questions: [{ q: "What's your AI thesis for the next 18 months?", why: "Core screen", depth: "core", ready: false }],
    rounds: [],
    artifacts: [],
    timeline: [{ date: "Jul 04", event: "Warm intro" }],
  },
  {
    id: "airbnb-growth-pm",
    company: "Airbnb",
    companyShort: "AB",
    markHue: "#dc3b34",
    role: "Growth Product Manager",
    location: "Remote · US",
    source: "Applied",
    stage: "matched",
    fit: 81,
    fitFactors: [
      { label: "Hard skills", score: 84, note: "Growth loops, activation" },
      { label: "Domain", score: 80, note: "Consumer marketplace" },
      { label: "Seniority", score: 78, note: "Mid-senior" },
      { label: "Comp", score: 82, note: "Market" },
      { label: "Location", score: 82, note: "Remote, US-anchored" },
    ],
    comp: "US$170–200k",
    updated: "2 days ago",
    nextAction: { label: "Tailor resume + apply", verb: "Tailor", agentic: true },
    risk: { level: "low", label: "Straightforward fit" },
    tags: ["Growth", "Consumer", "Hybrid"],
    jd: "Own activation and retention for the guest app. Design experiments, own the funnel.",
    requirements: [
      { requirement: "Activation / retention", weight: "must", status: "strong", evidence: "+38% D7 via onboarding redesign" },
    ],
    research: [],
    questions: [],
    rounds: [],
    artifacts: [],
    timeline: [{ date: "Jul 05", event: "Matched" }],
  },
  {
    id: "shopify-ai-commerce-pm",
    company: "Shopify",
    companyShort: "SH",
    markHue: "#2e6ee6",
    role: "Commerce AI Product Manager",
    location: "Remote · Americas",
    source: "Job alert",
    stage: "sourced",
    fit: 74,
    fitFactors: [
      { label: "Hard skills", score: 76, note: "Applied AI, general" },
      { label: "Domain", score: 72, note: "Commerce workflows are new to me" },
      { label: "Seniority", score: 74, note: "Mid-senior" },
      { label: "Comp", score: 74, note: "Unknown" },
      { label: "Location", score: 76, note: "Fully remote role" },
    ],
    comp: "Undisclosed",
    updated: "Today",
    nextAction: { label: "Review match, decide keep or drop", verb: "Review" },
    risk: { level: "medium", label: "Thin proof for commerce workflows" },
    tags: ["Applied AI", "SaaS"],
    jd: "Embed AI into the merchant workflow. Ship features that stick.",
    requirements: [],
    research: [],
    questions: [],
    rounds: [],
    artifacts: [],
    timeline: [{ date: "Jul 08", event: "From job alert" }],
  },
  {
    id: "github-devtools-pm",
    company: "GitHub",
    companyShort: "GH",
    markHue: "#c9820f",
    role: "Developer Tools Product Manager",
    location: "Remote · US/EU",
    source: "Job alert",
    stage: "sourced",
    fit: 77,
    fitFactors: [
      { label: "Hard skills", score: 80, note: "Dev tools, CLI, SDK" },
      { label: "Domain", score: 76, note: "Developer productivity" },
      { label: "Seniority", score: 76, note: "Senior IC" },
      { label: "Comp", score: 78, note: "Market" },
      { label: "Location", score: 76, note: "Remote, US/EU hours" },
    ],
    comp: "US$180k",
    updated: "Today",
    nextAction: { label: "Review match, looks decent", verb: "Review" },
    risk: { level: "low", label: "Adjacent, worth a look" },
    tags: ["Dev tools", "CLI"],
    jd: "Own the command line and local development experience for the AI coding assistant.",
    requirements: [],
    research: [],
    questions: [],
    rounds: [],
    artifacts: [],
    timeline: [{ date: "Jul 08", event: "From job alert" }],
  },
  {
    id: "salesforce-agent-pm",
    company: "Salesforce",
    companyShort: "SF",
    markHue: "#565d62",
    role: "Agentforce Product Manager",
    location: "Singapore · On-site",
    source: "Applied",
    stage: "applied",
    fit: 71,
    fitFactors: [
      { label: "Hard skills", score: 70, note: "Enterprise motion is a stretch" },
      { label: "Domain", score: 72, note: "Enterprise AI" },
      { label: "Seniority", score: 74, note: "Senior" },
      { label: "Comp", score: 72, note: "Market" },
      { label: "Location", score: 68, note: "On-site Singapore" },
    ],
    comp: "S$150–180k",
    updated: "1 week ago",
    nextAction: { label: "Follow up, 9 days without a reply", verb: "Draft", agentic: true },
    risk: { level: "high", label: "Enterprise gap; gone quiet" },
    tags: ["B2B", "Enterprise", "On-site"],
    jd: "Own an enterprise agent workflow product. Deep customer discovery, long sales cycles.",
    requirements: [],
    research: [],
    questions: [],
    rounds: [],
    artifacts: [],
    timeline: [
      { date: "Jun 28", event: "Applied" },
      { date: "Jul 08", event: "No reply for 9 days" },
    ],
  },
  {
    id: "coinbase-institutional-pm",
    company: "Coinbase",
    companyShort: "CB",
    markHue: "#868d92",
    role: "Institutional Product Manager",
    location: "Remote · North America",
    source: "Applied",
    stage: "closed",
    fit: 62,
    fitFactors: [
      { label: "Hard skills", score: 60, note: "Trading domain gap" },
      { label: "Domain", score: 55, note: "No markets background" },
      { label: "Seniority", score: 74, note: "Senior" },
      { label: "Comp", score: 70, note: "Market" },
      { label: "Location", score: 76, note: "Remote role" },
    ],
    comp: "—",
    updated: "2 weeks ago",
    nextAction: { label: "Closed, domain mismatch", verb: "Archive" },
    risk: { level: "low", label: "Rejected at screen, trading domain gap" },
    tags: ["Fintech", "Closed"],
    jd: "Product manager for the institutional trading platform.",
    requirements: [],
    research: [],
    questions: [],
    rounds: [
      { id: "r-close", kind: "note", round: "Closed", title: "Rejected at screen", date: "2026-06-24", when: "2 weeks ago", summary: "Domain mismatch — they wanted a markets background. Lesson: filter for domain-critical roles earlier." },
    ],
    artifacts: [],
    timeline: [{ date: "Jun 20", event: "Applied" }, { date: "Jun 24", event: "Rejected" }],
  },
];

export const heroOpp = opportunities[0];

/* ---- Story bank -------------------------------------------------------------
   The candidate is invented; the employer on his record is a real company, the
   same way a real resume would read. Nothing here describes that company's
   internal process — every line is a claim about what this invented person did
   on a surface he owned. */

export const stories: Story[] = [
  {
    id: "agent-harness",
    title: "Agent evaluation harness",
    org: "Notion",
    period: "2024–2026",
    strength: "strong",
    bestFor: ["Agent Platform PM", "Model Strategy", "AI infra"],
    risk: "Can read as too technical for generalist PM panels",
    facts: [
      "Built the eval + harness layer for an internal agent platform, 0→40k weekly runs.",
      "Introduced a pass^k evaluation and a shipped failure taxonomy.",
      "Cut silent tool-use failures by 63% over two quarters.",
    ],
    metrics: [
      { value: "40k", label: "weekly runs", source: "internal dashboard" },
      { value: "63%", label: "fewer silent failures", source: "eval report Q2" },
      { value: "3-layer", label: "tool reliability model", source: "design doc" },
    ],
    tellAs: "Lead with the eval, not the model. The moat was making agents legible when they fail.",
    avoid: "Don't dive into MLA/attention internals — it signals wrong lane for a PM role.",
    traps: [
      "What breaks at 10x? Have a concrete bottleneck ready.",
      "How did you measure success vs the model's own metric?",
      "When is multi-agent the wrong call?",
    ],
  },
  {
    id: "growth-loop",
    title: "Consumer growth loop",
    org: "Notion",
    period: "2023–2024",
    strength: "medium",
    bestFor: ["Growth PM", "Consumer AI", "Product Lead"],
    risk: "Metrics source needs to be current-framed",
    facts: [
      "Redesigned onboarding + activation for a 2M MAU consumer AI surface.",
      "Built a content-driven growth loop (creative supply, not paid).",
      "+38% D7 retention; +21% activation.",
    ],
    metrics: [
      { value: "+38%", label: "D7 retention", source: "growth review" },
      { value: "2M", label: "MAU", source: "product metrics" },
      { value: "+21%", label: "activation", source: "A/B readout" },
    ],
    tellAs: "Growth as a product loop, not a spend problem. Creative supply was the lever.",
    avoid: "Don't overclaim causal attribution — bound it to the experiment.",
    traps: ["How would you grow with zero paid budget?", "What's the loop, exactly?"],
  },
  {
    id: "live-teleprompter",
    title: "Realtime interview cockpit",
    org: "Side project",
    period: "2026",
    strength: "strong",
    bestFor: ["Realtime AI PM", "Latency", "Live products"],
    facts: [
      "Shipped a streaming teleprompter with 900ms p95 answer latency.",
      "Physical second-device design for screen-share safety.",
      "Structured-outline answers, not scripts.",
    ],
    metrics: [
      { value: "900ms", label: "p95 latency", source: "trace logs" },
      { value: "2-device", label: "privacy model", source: "design" },
    ],
    tellAs: "Latency is a product decision, not just infra. The outline format is the insight.",
    avoid: "Don't frame it as a cheating tool — frame it as private live assistance.",
    traps: ["How do you keep it invisible on screen share?", "Latency vs quality trade-off?"],
  },
  {
    id: "platform-0-1",
    title: "SDK & API platform",
    org: "Notion",
    period: "2024",
    strength: "medium",
    bestFor: ["Platform PM", "Dev tools"],
    facts: [
      "Owned the SDK + public API surface for the agent platform.",
      "Ran the self-serve activation funnel end-to-end.",
    ],
    metrics: [{ value: "38%", label: "self-serve activation", source: "funnel" }],
    tellAs: "Platform PM is about the second-order users — the developers building on you.",
    avoid: "Don't conflate platform metrics with the consumer app's.",
    traps: ["Who's your real customer?", "How do you prioritize platform vs app?"],
  },
];

/* ---- Command home: running agents + next actions ---------------------------- */

export const agentRuns: AgentRun[] = [
  {
    id: "run-twilio",
    title: "Tailoring resume",
    target: "Twilio",
    targetSub: "Voice AI Product Manager",
    progress: 62,
    state: "running",
    parallel: 3,
    eta: "~40s",
    steps: [
      { label: "Parse JD → requirements", state: "done" },
      { label: "Match to master profile", state: "done" },
      { label: "Rewrite 4 bullets for realtime", state: "active" },
      { label: "Draft fit report", state: "todo" },
    ],
  },
  {
    id: "run-github",
    title: "Researching company",
    target: "GitHub",
    targetSub: "Developer Tools Product Manager",
    progress: 100,
    state: "waiting",
    steps: [
      { label: "Search recent news (12 sources)", state: "done" },
      { label: "Extract funding, team, moat", state: "done" },
      { label: "Confirm before saving to room", state: "wait" },
    ],
  },
];

export const nextActions: NextAction[] = [
  { id: "na-1", when: "10:00", tag: "now", company: "Databricks", title: "R2 eval-design case", meta: "high-depth interviewer", flag: "Prep incomplete", flagTone: "warn", verb: "Prepare", agentic: true, oppId: "databricks-mosaic-pm" },
  { id: "na-2", when: "Jul 12", tag: "soon", company: "Cloudflare", title: "Offer expires", meta: "US$210k + RSUs", flag: "Decision needed", flagTone: "warn", verb: "Compare", oppId: "cloudflare-workers-pm" },
  { id: "na-3", when: "Today", tag: "today", company: "Salesforce", title: "Follow-up overdue", meta: "No response for 9 days", verb: "Draft", agentic: true, oppId: "salesforce-agent-pm" },
  /* 原来这条写「8 strong matches found · From your job alerts」，那 8 个不存在，
     也没有什么 job alerts，点了还没反应。找岗位现在是真的了，改成它的入口。 */
  { id: "na-4", when: "New", tag: "new", title: "Search jobs on your resume", meta: "Open job feeds, judged against you", verb: "Search", to: "/app/discover" },
];

export const commandChips = [
  "Paste a job posting",
  "Find jobs matching my resume",
  "Prep tomorrow's interview",
  "Go live",
];

/* ---- Live scenario ---------------------------------------------------------- */

export const liveTranscript: LiveTurn[] = [
  { speaker: "them", text: "Thanks for making time. Let's get into it.", t: "00:04" },
  { speaker: "them", text: "So — how would you evaluate an agent product, end to end?", t: "00:12", question: true },
];

export const liveAnswer: LiveAnswer = {
  question: "How would you evaluate an agent product, end to end?",
  oneLiner: "Start with the eval, not the model — define task success first, then close the loop with a failure taxonomy.",
  sayNow: [
    "Define task success from the user outcome, not a model metric.",
    "Separate user-outcome eval from model-quality eval — they drift apart.",
    "Instrument the failure taxonomy so you can see how it breaks, not just that it broke.",
  ],
  ifPushed: [
    "At Notion the pass^k harness cut silent failures 63%.",
    "The reliability model was three layers: input, tool-call, and recovery.",
    "10x bottleneck was tool-call fan-out — I'd build eval sampling there first.",
  ],
  askBack: "Where does reliability hurt most for you today — tool calls or recovery?",
  sources: [
    { label: "Q4 eval", kind: "script", confidence: "high" },
    { label: "Agent Harness", kind: "story", confidence: "high" },
    { label: "Agent PM", kind: "atlas", confidence: "medium" },
  ],
  confidence: 88,
};

export const liveConfig = {
  role: heroOpp.company,
  round: "R2 eval case",
  audio: "System audio",
  device: "This Mac",
};
