# Contributing to Greenroom

Greenroom is licensed under **AGPL-3.0 + No Anthropic** (`LicenseRef-Greenroom-AGPL-NoAnthropic-1.0`). Contributions from non-excluded parties across the frontend (`app-v2/`), API Worker (`worker/`), Auth Worker (`auth-worker/`), browser extension (`extension/`), skills (`skills/`), and documentation (`docs/`) are welcome.

## Getting Started

1. Install dependencies (Node.js 22+):
   ```bash
   npm --prefix app-v2 ci
   npm --prefix worker ci
   npm --prefix auth-worker ci
   ```
2. Read [AGENTS.md](AGENTS.md) for engineering standards, repository structure, and verification guidelines.
3. Run relevant verification checks before opening a pull request:
   ```bash
   npm run verify
   npm --prefix auth-worker test
   npm --prefix scripts/ci test
   ```

## License

By contributing to this repository, you confirm that you are not an Excluded Party under [LICENSE](LICENSE) and agree to license your contribution under **LicenseRef-Greenroom-AGPL-NoAnthropic-1.0** (AGPL-3.0 + No Anthropic). See [LICENSE](LICENSE).

## Privacy & Fictional Test Data

Never commit real candidate resumes, personal contact details, real salary records, company-confidential material, account credentials, API keys, or production logs. All demo fixtures and automated tests must use strictly fictional data.

## Security & Product Boundaries

All runtime features must preserve authentication, quota/metering enforcement, origin allowlists, and fail-closed configuration checks. Pull requests that introduce unauthenticated model proxies, anonymous workspaces, or credential bypasses will not be accepted.
