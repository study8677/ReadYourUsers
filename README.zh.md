# ReadYourUsers

**语言切换：** [English](README.md) · 中文

ReadYourUsers 是面向产品经理和独立开发者的多产品观测站。选一个主题，看有多少不同账号提过、哪些产品也遇到了这个问题，再打开原帖核对场景。

[需求观察](https://study8677.github.io/ReadYourUsers/zh/index.html) · [对比页](https://study8677.github.io/ReadYourUsers/zh/compare/index.html) · [网站部署](https://github.com/study8677/ReadYourUsers/actions/workflows/pages.yml)

<!-- READYOURUSERS:START -->

## 从反馈到调研问题

1. 打开[会话管理与上下文](https://study8677.github.io/ReadYourUsers/zh/index.html?state=open&topic=session)，对照反馈数与提报账号数，避免把单个账号的重复报告当成普遍需求。
2. [比较 Claude Code 和 Codex](https://study8677.github.io/ReadYourUsers/zh/compare/index.html?a=anthropics%2Fclaude-code&b=openai%2Fcodex)，点击比例查看原帖。各产品分母是本次样本中的未关闭 Issue 数。
3. 复制调研提纲，带上验证问题和原帖链接。需要历史背景时再查看 Claude Code [产品页](https://study8677.github.io/ReadYourUsers/zh/products/anthropics-claude-code.html)。

<!-- READYOURUSERS:END -->

## 数据范围与更新

[反馈样本](reports/latest/feedback.json)取每个产品仓库最新一页，在采集时点向前看 7 天，排除 PR、标记为机器人且账号以 [bot] 结尾的提报和非产品周刊。高活跃仓库的一页可能只覆盖几小时。标题按关键词匹配，未归类的反馈仍可检索。跨产品占比仅用于发现待验证的问题。

导出 GitHub token 后运行以下命令即可刷新样本并构建网站。无需模型密钥。提交更新的样本到 main 后，Pages 工作流会测试并发布。独立的 AI 周报使用下方配置，历史报告的文件日期可能晚于底层分析日期。

```bash
npm ci
npm run feedback
npm run site:build
```

## 快速开始

### 环境要求

- Node.js 18+
- 用于读取公开 issue 的 GitHub token
- TeamoRouter 或其他 OpenAI 兼容 / Anthropic LLM key

### 安装

```bash
npm install
cp .env.example .env
```

### 本地预览

启动 Ollama 并准备好 `qwen2.5:1.5b`。登录 GitHub CLI 或导出 GitHub token，运行 `npm run local`。程序从 Claude Code 和 Codex 首页各取最近 30 天内最新的 20 条 Issue，生成独立预览 `.preview/site/zh/index.html`，不会覆盖正式报告或发布到线上。

### TeamoRouter 配置

在 GitHub Actions 的 Secrets 中保存 `OPENAI_API_KEY`，在 Variables 中设置接口和模型。已有变量会覆盖工作流默认值。如需在主模型额度用完时使用付费备用模型，确认路由和价格后再设置 `OPENAI_FALLBACK_MODELS=gpt-6-luna`。鉴权或计费失败会阻止发布。

```bash
READYOURUSERS_GITHUB_TOKEN=your_github_token
LLM_PROVIDER=openai
OPENAI_API_KEY=your_teamorouter_key
OPENAI_BASE_URL=https://api.teamorouter.com/v1
ANALYSIS_MODEL=gemini-4-hydrogen-free
AGGREGATION_MODEL=gemini-4-hydrogen-free
```

### 生成完整观测站

```bash
npx tsx src/cli.ts fetch --max-pages 1
npx tsx src/cli.ts analyze --concurrency 2
npx tsx src/cli.ts aggregate --min-cluster-size 1
npx tsx src/cli.ts generate --max-age-hours 24
npm run site:build
npx tsx src/cli.ts verify --site-dir site --max-age-hours 24 --require-archive
```

### 钻取单个产品

```bash
npx tsx src/cli.ts run anthropics/claude-code --max-pages 1 --min-cluster-size 1
```

## 工作原理

1. **抓取** — 从 GitHub 拉取公开 issue，并做缓存
2. **分析** — 用 LLM 提取结构化需求信号
3. **聚合** — 聚类相似需求，计算 demand / rising score
4. **生成** — 发布单产品报告、README 快照、跨产品 summary，以及对比页 / 产品页站点路由

## 产物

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

## 当前追踪的产品

| 仓库 | 产品 | 分类 |
| --- | --- | --- |
| [anthropics/claude-code](https://github.com/anthropics/claude-code) | Claude Code | AI 编程 CLI |
| [openai/codex](https://github.com/openai/codex) | OpenAI Codex CLI | AI 编程 Agent |
| [cursor/cursor](https://github.com/cursor/cursor) | Cursor | AI 代码编辑器 |
| [opencode-ai/opencode](https://github.com/opencode-ai/opencode) | OpenCode | AI 编程 Agent |
| [cline/cline](https://github.com/cline/cline) | Cline | IDE 编程 Agent |
| [Aider-AI/aider](https://github.com/Aider-AI/aider) | aider | 终端结对编程助手 |
| [block/goose](https://github.com/block/goose) | Goose | 开源 AI Agent |
| [openclaw/openclaw](https://github.com/openclaw/openclaw) | OpenClaw | 跨平台 AI Agent |
| [google-gemini/gemini-cli](https://github.com/google-gemini/gemini-cli) | Gemini CLI | AI 编程 Agent |
| [RooCodeInc/Roo-Code](https://github.com/RooCodeInc/Roo-Code) | Roo Code | AI 编程 Agent |
| [continuedev/continue](https://github.com/continuedev/continue) | Continue | AI 编程助手 |
| [microsoft/vscode-copilot-release](https://github.com/microsoft/vscode-copilot-release) | GitHub Copilot Chat for VS Code | AI 编程助手 |
| [voideditor/void](https://github.com/voideditor/void) | Void | AI 代码编辑器 |
| [zed-industries/zed](https://github.com/zed-industries/zed) | Zed | AI 代码编辑器 |
| [OpenHands/OpenHands](https://github.com/OpenHands/OpenHands) | OpenHands | AI 驱动开发平台 |
| [TabbyML/tabby](https://github.com/TabbyML/tabby) | Tabby | 自托管 AI 编程助手 |

## 局限

- **只看公开数据** — 私有支持渠道不包含在内
- **信号不是普查** — issue 数量不等于真实总用户数
- **LLM 总结不是完美的** — 所以必须保留可追溯链接
- **跨产品比较要谨慎** — 不同产品的 GitHub issue 文化并不相同

## Development

```bash
npm run build
npm run site:build
npm test
# 使用已安装的 Chrome 离线测试键盘操作（也可将 CHROME_BIN 设为 Chromium 的路径）：
npm run test:feedback-focus
```

## 友链

- [LINUX DO](https://linux.do/) — 真正的技术社区

## License

MIT
