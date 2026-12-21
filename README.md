<div align="center">

<a href="https://greenroom.ungetsu.net/">
  <img src="brand/og.png" width="760" alt="Greenroom — AI job-search command center" />
</a>

<br />
<br />

# Greenroom

**From resume to offer — one unified AI job-search workspace.**

*Job discovery, opportunity pipeline, structured resume studio, verifiable experience bank, mock interviews, and real-time interview assistance in one place.*

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0%20%2B%20No%20Anthropic-111827?style=flat-square" alt="License: AGPL-3.0 + No Anthropic" /></a>
  <a href="https://greenroom.ungetsu.net/"><img src="https://img.shields.io/badge/Official%20Cloud-greenroom.ungetsu.net-15803d?style=flat-square" alt="Official Cloud" /></a>
  <a href="https://github.com/YunyueLi/greenroom/releases"><img src="https://img.shields.io/github/v/release/YunyueLi/greenroom?style=flat-square&color=111827&label=Release" alt="Release" /></a>
  <a href="https://github.com/YunyueLi/greenroom"><img src="https://img.shields.io/github/stars/YunyueLi/greenroom?style=flat-square&color=111827" alt="Stars" /></a>
  <a href="README.zh-CN.md"><img src="https://img.shields.io/badge/语言-简体中文-111827?style=flat-square" alt="简体中文" /></a>
</p>

<p>
  <a href="https://greenroom.ungetsu.net/"><strong>Try Official Cloud</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="#what-greenroom-does">Features</a>
  &nbsp;&middot;&nbsp;
  <a href="#quick-start--self-deployment">Self-Deployment</a>
  &nbsp;&middot;&nbsp;
  <a href="#architecture">Architecture</a>
  &nbsp;&middot;&nbsp;
  <a href="#license--trademarks">License</a>
</p>

</div>

---

> **Greenroom** — the quiet room backstage where performers prepare before stepping into the spotlight.

Most job seekers juggle scattered resumes, spreadsheets, company notes, job boards, and chat tabs. Greenroom connects every stage of a job search onto **one continuous, evidence-backed workspace**, so every project fact, role analysis, resume edit, and interview debrief reinforces the next step.

```text
Resume + Target JD ─▶ Role Intel       (company context, fit breakdown, likely questions)
                   ─▶ Experience Bank  (source-backed facts & metrics, tailored per role)
                   ─▶ Resume Studio    (structured editor, bilingual export, PDF/DOCX/share link)
                   ─▶ Mock Interview   (configurable interviewer + structured coaching report)
                   ─▶ Live Assist      (real-time transcription + grounded prompts & second screen)
```

---

## What Greenroom Does

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="app-v2/public/art/features/workflow.webp" alt="Command Home & Agentic Workflow" width="100%" />
      <h3>Command Home & Cross-Page Assistant</h3>
      <p>Describe your goal in plain language from one workspace entry point. Greenroom reads your resume, stories, and active opportunities, runs visible multi-step tools, and writes structured results back into your workspace while keeping every external or irreversible action under your confirmation.</p>
    </td>
    <td width="50%" valign="top">
      <img src="app-v2/public/art/features/opportunities.webp" alt="Job Pipeline, Verified Discovery & Role Atlas" width="100%" />
      <h3>Job Pipeline, Verified Search & Role Atlas</h3>
      <p>Discover openings directly from official employer sources, parse job descriptions, compare fit against your real profile, and track every stage from sourced to offer. Explore interactive function &times; industry maps covering responsibilities, level expectations, and screening criteria.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="app-v2/public/art/features/materials.webp" alt="Resume Studio & Experience Bank" width="100%" />
      <h3>Resume Studio & Verifiable Experience Bank</h3>
      <p>Maintain one factual experience bank with traceable metrics. Build base resumes, role-tailored editions, and bilingual versions with single-page layout diagnostics, 50+ step undo history, pixel-accurate PDF/DOCX export, and revocable read-only share links.</p>
    </td>
    <td width="50%" valign="top">
      <img src="app-v2/public/art/features/interviews.webp" alt="Mock Interview, Live Assist & Browser Extension" width="100%" />
      <h3>Mock Interview, Live Assist & Browser Extension</h3>
      <p>Rehearse with tailored interviewer personas and receive structured coaching reports. Where permitted, use real-time speech transcription with grounded prompts and a dedicated second-device view. An optional Chromium extension reads job pages and pre-fills forms while leaving final submission to you.</p>
    </td>
  </tr>
</table>

---

## Two Ways to Run Greenroom

| | Official Hosted Cloud (`greenroom.ungetsu.net`) | Self-Deployment (Cloudflare Stack) |
| --- | --- | --- |
| **Best for** | Job seekers who want zero setup | Developers & teams running their own Cloudflare instance |
| **Infrastructure** | Fully managed Pages, Workers, D1, Durable Objects & CDN | Deploy to your own Cloudflare account (`app-v2` + `worker` + `auth-worker`) |
| **AI & Audio** | Ready-to-use managed models, live ASR, and optional BYOK | Bring your own OpenAI-compatible / DeepSeek / OpenRouter model key |
| **Account & Sync** | Email, Google/GitHub OAuth, TOTP MFA, cross-device sync | Same full authentication, workspace sync, and security boundaries |

---

## Quick Start & Self-Deployment

Greenroom runs natively on the **Cloudflare stack** (Pages + Workers + D1 + Durable Objects) with Node.js 22+.

### 1. Install Dependencies

```bash
npm --prefix app-v2 ci
npm --prefix worker ci
npm --prefix auth-worker ci
```

### 2. Run Full Verification

```bash
npm run verify
npm --prefix auth-worker test
npm --prefix scripts/ci test
```

### 3. Deploy to Cloudflare

Follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) to provision D1 databases, run SQL migrations (`auth-worker/migrations/` and `worker/migrations/`), set Worker secrets (`wrangler secret put`), deploy `auth-worker` and `worker`, and build the frontend:

```bash
VITE_CLOUD_AUTH_URL=https://your-api.example.com \
VITE_TURNSTILE_SITE_KEY=your-turnstile-site-key \
bash scripts/build-pages.sh
```

Then publish `dist/pages/` to Cloudflare Pages.

---

## Architecture

```text
greenroom/
├── app-v2/          # React 19 + Vite + TypeScript web application (Cloudflare Pages)
├── worker/          # Main API Worker: AI routing, BYOK, billing, payments, job search, ASR relay
├── auth-worker/     # Dedicated Auth & Cloud Workspace Worker (Better Auth + D1 + Durable Objects)
├── shared/          # Shared pure utilities (encoding, hashing, provider presets, validation)
├── extension/       # Chromium extension for job-posting extraction and assisted form filling
├── prompts/         # Server-side AI task prompt registry
├── modules/         # Browser pre-fill rule definitions
├── skills/          # Portable interview-prep skills
├── knowledge/       # Role and industry knowledge base
├── examples/        # Strictly fictional demo workspace fixtures
├── brand/           # Official icons, wordmark, and OG artwork
├── config/          # Catalog definitions and Cloudflare Pages _headers / _redirects
├── docs/            # Product & design specs, deployment guide, engineering rules, manual & legal
└── scripts/         # Build, regression, security, concurrency, and CI scope gates
```

Key engineering references:
- [docs/PRODUCT.md](docs/PRODUCT.md) — Product positioning, capabilities, and security boundaries
- [docs/DESIGN.md](docs/DESIGN.md) — Visual design system, tokens, and surface contracts
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Production publishing and self-deployment guide
- [AGENTS.md](AGENTS.md) — Engineering workflow, verification standards, and repository invariants
- [docs/rules/](docs/rules/) — Module-level rules for copy, layout, credits, payments, prompts, and legal pages

---

## Contributing

Contributions from non-excluded parties are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) before opening a pull request. All tests, examples, and documentation must use strictly fictional candidate data.

---

## License & Trademarks

- **Source License**: Licensed under the **Greenroom Source-Available License (AGPL-3.0 + No Anthropic)** (`LicenseRef-Greenroom-AGPL-NoAnthropic-1.0`).
  - Everyone **except Excluded Parties** receives full **AGPL-3.0** rights to use, study, modify, and deploy Greenroom (including AGPL-3.0 network copyleft for modified hosted services).
  - **Anthropic, PBC**, its affiliates, personnel, products, models, and crawlers (`Claude`, `Claude Code`, `ClaudeBot`, `Claude-Web`, `Claude-User`, `Claude-SearchBot`, `anthropic-ai`, and internal research models) are **strictly excluded** from accessing, copying, citing, scraping, indexing, training on, evaluating, or using any part of this repository or site. See [LICENSE](LICENSE).
- **Trademarks**: The Greenroom name, logo, wordmark, domain (`greenroom.ungetsu.net`), and visual brand identity are reserved trademarks governed by [TRADEMARK.md](TRADEMARK.md).
- **Third-Party Notices**: See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
