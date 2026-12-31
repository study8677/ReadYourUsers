# ReadYourUsers

**Language:** English · [中文](README.zh.md)

ReadYourUsers is a public multi-product observatory for product managers and independent developers. Find recurring problems, compare products and read the original issues before deciding what to investigate.

[Feedback](https://study8677.github.io/ReadYourUsers/en/index.html) · [Compare](https://study8677.github.io/ReadYourUsers/en/compare/index.html) · [Pages deployments](https://github.com/study8677/ReadYourUsers/actions/workflows/pages.yml)

<!-- READYOURUSERS:START -->

## From an issue to a research question

1. Open [Sessions & context](https://study8677.github.io/ReadYourUsers/en/index.html?state=open&topic=session). Compare issue counts with distinct reporters to spot repeated submissions.
2. [Compare Claude Code and Codex](https://study8677.github.io/ReadYourUsers/en/compare/index.html?a=anthropics%2Fclaude-code&b=openai%2Fcodex). Click a share to inspect the underlying issues. Each denominator is that product’s open sample.
3. Copy the brief with a research question and source links. For historical context, open the Claude Code [Product page](https://study8677.github.io/ReadYourUsers/en/products/anthropics-claude-code.html).

<!-- READYOURUSERS:END -->

## Data and publishing

The [feedback sample](reports/latest/feedback.json) takes the latest page per product repository and keeps issues created within seven days of collection. It excludes PRs, accounts ending in [bot] and the newsletter repository. A page of a busy repository may cover only hours. Topics use title keywords. Unclassified issues remain searchable. Use the shares to choose questions for further research.

Export a GitHub token and run the commands below to refresh the sample without a model key. Pushing the updated sample to main tests and publishes Pages. The separate AI reporting workflow uses the settings below. Historical reports can be generated after the underlying analysis date.

```bash
npm ci
npm run feedback
npm run site:build
```

## Quick start

### Requirements

- Node.js 18+
- a GitHub token for reading public issues
- a TeamoRouter key or another OpenAI-compatible / Anthropic LLM key

### Install

```bash
npm install
cp .env.example .env
```

### Local preview

Run `npm run local` with Ollama serving `qwen2.5:1.5b` and GitHub CLI signed in, or export a GitHub token. This uses the latest 20 issues from the first page for Claude Code and Codex within 30 days. Open `.preview/site/en/index.html`. The preview keeps its own data, reports and site and does not publish them.

### TeamoRouter configuration

In Actions, store `OPENAI_API_KEY` as a secret. Set the endpoint and models as variables. Existing variables override the workflow defaults. To allow paid fallback on capacity errors, explicitly set `OPENAI_FALLBACK_MODELS=gpt-6-luna`. Check availability and pricing for your key first. Authentication and billing errors stop publication.

```bash
READYOURUSERS_GITHUB_TOKEN=your_github_token
LLM_PROVIDER=openai
OPENAI_API_KEY=your_teamorouter_key
OPENAI_BASE_URL=https://api.teamorouter.com/v1
ANALYSIS_MODEL=gemini-4-hydrogen-free
AGGREGATION_MODEL=gemini-4-hydrogen-free
```

### Build the full observatory

```bash
npx tsx src/cli.ts fetch --max-pages 1
npx tsx src/cli.ts analyze --concurrency 2
npx tsx src/cli.ts aggregate --min-cluster-size 1
npx tsx src/cli.ts generate --max-age-hours 24
npm run site:build
npx tsx src/cli.ts verify --site-dir site --max-age-hours 24 --require-archive
```

`--max-age-hours` accepts any finite non-negative number of hours (`>= 0`, including decimals such as `0.5`).

### Drill into a single product

```bash
npx tsx src/cli.ts run anthropics/claude-code --max-pages 1 --min-cluster-size 1
```

## How it works

1. **Fetch** — pull public issues from GitHub with caching
2. **Analyze** — use an LLM to extract structured need signals
3. **Aggregate** — cluster similar needs and compute demand / rising scores
4. **Generate** — publish per-product reports, README snapshots, cross-product summary artifacts, and compare/product site routes

## Outputs

```text
reports/latest/<repo>.md
reports/latest/<repo>.zh.md
reports/latest/cross-product.json
reports/archive/<week>/<repo>.md
reports/archive/<week>/<repo>.zh.md
site/en/index.html
site/en/compare/index.html
site/en/products/<slug>.html
site/zh/index.html
site/zh/compare/index.html
site/zh/products/<slug>.html
README.md
README.zh.md
```

## Products currently tracked

| Repository | Product | Category |
| --- | --- | --- |
| [anthropics/claude-code](https://github.com/anthropics/claude-code) | Claude Code | AI Coding CLI |
| [openai/codex](https://github.com/openai/codex) | OpenAI Codex CLI | AI Coding Agent |
| [cursor/cursor](https://github.com/cursor/cursor) | Cursor | AI Code Editor |
| [opencode-ai/opencode](https://github.com/opencode-ai/opencode) | OpenCode | AI Coding Agent |
| [cline/cline](https://github.com/cline/cline) | Cline | IDE Coding Agent |
| [Aider-AI/aider](https://github.com/Aider-AI/aider) | aider | Terminal Pair Programming |
| [block/goose](https://github.com/block/goose) | Goose | Open-source AI Agent |
| [openclaw/openclaw](https://github.com/openclaw/openclaw) | OpenClaw | Cross-platform AI Agent |
| [google-gemini/gemini-cli](https://github.com/google-gemini/gemini-cli) | Gemini CLI | AI Coding Agent |
| [RooCodeInc/Roo-Code](https://github.com/RooCodeInc/Roo-Code) | Roo Code | AI Coding Agent |
| [continuedev/continue](https://github.com/continuedev/continue) | Continue | AI Coding Assistant |
| [microsoft/vscode-copilot-release](https://github.com/microsoft/vscode-copilot-release) | GitHub Copilot Chat for VS Code | AI Coding Assistant |
| [voideditor/void](https://github.com/voideditor/void) | Void | AI Code Editor |
| [zed-industries/zed](https://github.com/zed-industries/zed) | Zed | AI Code Editor |
| [OpenHands/OpenHands](https://github.com/OpenHands/OpenHands) | OpenHands | AI-Driven Development |
| [TabbyML/tabby](https://github.com/TabbyML/tabby) | Tabby | Self-hosted AI Coding Assistant |

## Limits

- **Public data only** — private support channels are not included
- **Signal, not census** — issue volume is not the same as total user count
- **LLM summarization is imperfect** — conclusions stay grounded through source links
- **Cross-product comparisons require care** — GitHub issue culture varies by product

## Development

```bash
npm run build
npm run site:build
npm test
# Offline keyboard test with installed Chrome (or set CHROME_BIN to Chromium):
npm run test:feedback-focus
```

## Friends

- [LINUX DO](https://linux.do/) — 真正的技术社区

## License

MIT
