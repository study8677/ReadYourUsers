import { isoDate } from "../utils/dates.js";
import type { RawIssue } from "../models/issue.js";

export interface Sample {
  repo: string;
  name: string;
  issues: RawIssue[];
}
export interface Feedback {
  from: string;
  to: string;
  sampled: number;
  products: { repo: string; name: string }[];
  issues: {
    repo: string; number: number; title: string; date: string;
    open: boolean; comments: number; author: number | null; topic: string;
  }[];
}

// Lowercase "windows" after an application-window qualifier is a generic window noun ("two editor windows").
// Capitalized or all-caps "Windows" is always the OS ("Open Windows Terminal", "WINDOWS 10").
const caseInsensitive = (word: string) => word.replace(/[a-z]/gi, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`);
const windowQualifiers = ["two", "multiple", "several", "both", "editor", "application", "app", "browser", "separate", "floating", "new", "open", "other"]
  .map(caseInsensitive).join("|");
const windowsOsPattern = new RegExp(
  `\\b(?:${caseInsensitive("win32")}|${caseInsensitive("wsl")}2?|${caseInsensitive("powershell")})\\b` +
  `|\\b(?:(?<!\\b(?:${windowQualifiers})\\s+)windows|(?!windows\\b)${caseInsensitive("windows")})\\b`);

export const topics: [string, RegExp, string, string, string, string][] = [
  ["auth", /\b(oauth\w*|sso|auth(?:entication|orization)?|log[ -]?in|sign[ -]?in|401|credentials?|api keys?)\b|登录|鉴权/i,
    "登录与身份认证", "Sign-in & authentication", "凭据过期后，用户能否重新登录并继续刚才的任务？", "Can users renew expired credentials without restarting their task?"],
  ["limits", /\b(quota|capacity|billing|credits?|rate[- ]?limit\w*|429|subscription|usage limits?|usage reset|banked (?:full )?reset|allowance|overcharg\w*)\b|额度|扣费/i,
    "用量限制与计费", "Usage limits & billing", "用户在任务开始前能否判断剩余额度，达到上限后能否保留进度？", "Can people check remaining usage and save their work when they hit a limit?"],
  ["access", /\b(permissions?|approvals?|sandbox\w*|access denied|read.only|0x80070005|EACCES|403)\b|权限|审批/i,
    "权限与操作确认", "Permissions & approvals", "被拦截时，用户能否看懂需要什么权限，并只授权这一次操作？", "Can users see what permission is missing and grant it for one action?"],
  ["mcp", /\bmcp\w*\b|model context protocol/i,
    "MCP 工具接入", "MCP integration", "从连接服务到第一次成功调用，用户在哪一步需要查日志？", "Where between setup and the first successful call do users need logs?"],
  ["memory", /out.of.memory|\b(oom|vram|ram usage|memory (leak\w*|usage|growth|grows|consumption|pressure))\b|内存|显存/i,
    "内存与显存占用", "Memory usage", "连续运行相同任务，结束后的内存占用能否回到初始水平？", "Does memory return to baseline after successive runs of the same task?"],
  ["session", /\b(sessions?|resume|compaction|context (window|limit|length|loss|compaction)|chat history|conversation history|lost context)\b|会话|上下文/i,
    "会话管理与上下文", "Sessions & context", "重开应用或压缩上下文后，哪些任务信息需要用户重新输入？", "What has to be entered again after a restart or context compaction?"],
  ["tool", /\b(tool[s -]+(call\w*|use|invocations?|results?|parsers?|names?)|function call\w*|tool_use|tool_calls?)\b|工具调用/i,
    "工具调用与结果返回", "Tool calls & results", "调用失败或结果不完整时，用户能否看见原因并单独重试？", "Can people spot a failed or incomplete call and retry just that step?"],
  ["stream", /\b(streaming|streams?|sse|websocket\w*|disconnect\w*|reconnect\w*)\b|流式|断连/i,
    "流式输出与断线重连", "Streaming & reconnects", "模拟一次断线，检查已完成的输出能否保留、续传或取消。", "Drop the connection mid-response. Can users keep, resume or cancel the output?"],
  ["crash", /\b(crash\w*|hangs?|freez\w*|frozen|stuck|unresponsive|segfault\w*|sigabrt|deadlock\w*|panics?)\b|崩溃|卡死/i,
    "崩溃与卡死", "Crashes & freezes", "复现卡死后，用户能否恢复最后一次未保存的工作？", "After a freeze, can users recover their last unsaved change?"],
  ["speed", /\b(slow\w*|latency|timeouts?|timed? out|delays?|laggy|lags?)\b|超时|延迟/i,
    "响应慢与超时", "Latency & timeouts", "区分排队、首个响应和执行耗时，哪一段等待最难判断进度？", "Compare queueing, first response and execution. Where is progress hardest to judge?"],
  ["git", /\b(git|worktrees?|commits?|diffs?|pull requests?|branches|merge conflict\w*)\b|代码提交/i,
    "代码变更与版本控制", "Changes & version control", "提交前能否看清改动范围，并只撤销其中一个文件？", "Can users inspect a change and undo just one file before committing?"],
  ["setup", /\b(install\w*|updaters?|auto.update\w*|upgrad\w*|start.up|startup|launch\w*|won.t start|fails? to start|failed to start)\b|启动|安装|升级/i,
    "安装、启动与升级", "Setup, launch & upgrades", "对比全新安装与原地升级，哪些已有配置会导致首次启动失败？", "Compare clean installs with upgrades. Which existing settings prevent the first launch?"],
  ["files", /\b(upload\w*|attachments?|drag.and.drop|clipboard|paste|pasting|copy.paste|file picker)\b|粘贴|上传|附件/i,
    "附件与粘贴", "Attachments & paste", "用户提交前能否确认哪些内容已成功添加、哪些被截断？", "Can users verify what was attached or truncated before they submit?"],
  ["input", /\b(keyboard|shortcuts?|hotkeys?|keybind\w*|ime|cursor position|composer|input box|text input)\b|输入法|快捷键/i,
    "输入与键盘操作", "Text input & shortcuts", "切换输入法和焦点后，能否用键盘完成编辑并避免误发送？", "After focus or input method changes, can users edit without sending by mistake?"],
  ["structured", /\b(json schema|structured output\w*|json mode|json pars\w*|json output|response_format|invalid json)\b|结构化输出/i,
    "结构化输出与解析", "Structured output", "同一份输入在哪些模型上会返回无法解析的结果？", "Which models return invalid data for the same input and schema?"],
  ["retrieval", /\b(embeddings?|retriev\w*|rag|vector\w*|qdrant|text.splitters?|indexing|chunking)\b|检索|向量/i,
    "索引与知识检索", "Indexing & retrieval", "用一段已知答案的文本，能否从分块追踪到最终引用？", "Can a known passage be traced from chunking to its final citation?"],
  ["gpu", /\b(gpu\w*|cuda\w*|vulkan|rocm|metal|mlx|quantization|quantized|gguf|nvidia)\b|量化/i,
    "推理与硬件兼容", "Inference & hardware", "在哪个硬件、驱动和模型的组合下可以稳定复现？", "Which hardware, driver and model combinations reproduce the issue?"],
  ["vision", /\b(images?|screenshots?|video|multimodal|vision|pixels?|png|jpeg)\b|图像|视频/i,
    "图像与视频处理", "Image & video handling", "使用同一份素材，格式、分辨率和批量大小是否影响结果？", "How do format, resolution and batch size affect the same media input?"],
  ["automation", /\b(webhooks?|schedules?|scheduled|automation|workflows?|cron|triggers?)\b|工作流|定时/i,
    "自动化与工作流", "Automation & workflows", "触发失败后，用户能否定位到具体步骤并从那里继续？", "After a failed trigger, can users locate and restart the failed step?"],
  ["integration", /\b(telegram|slack|discord|whatsapp|teams|feishu|lark)\b|飞书|钉钉/i,
    "消息平台接入", "Messaging integrations", "丢失消息时，用户能否判断问题在发送、转发还是接收端？", "When a message goes missing, can users tell which handoff failed?"],
  ["windows", windowsOsPattern,
    "Windows 环境兼容", "Windows compatibility", "区分原生 Windows、WSL 与 PowerShell，确认故障发生在哪种环境。", "Reproduce separately on Windows, WSL and PowerShell to isolate the environment."],
];
export function collectFeedback(samples: Sample[], to: string): Feedback {
  if (!isoDate.safeParse(to).success) throw new Error("Invalid feedback end date");
  const end = Date.parse(to);
  const start = end - 7 * 86400000;
  const from = new Date(start).toISOString();
  const byRepo = new Map<string, Set<number>>();
  const authors = new Map<number, number>();
  const issues: Feedback["issues"] = [];
  const products = [];
  for (const { repo, name, issues: rows } of samples) {
    const seen = byRepo.get(repo) ?? new Set<number>();
    byRepo.set(repo, seen);
    const first = seen.size === 0;
    for (const item of rows) {
      if (!isoDate.safeParse(item.created_at).success) continue;
      const created = Date.parse(item.created_at);
      if (created < start || created > end || seen.has(item.number) || /\[bot\]$/i.test(item.user.login)) continue;
      const date = new Date(created).toISOString();
      seen.add(item.number);
      if (item.user.id && !authors.has(item.user.id)) authors.set(item.user.id, authors.size + 1);
      const title = item.title.replace(/\s+/g, " ").trim().replace(/\S+@\S+\.\S+|(?:sk-|ghp_|github_pat_)[\w-]{18,}/gi, "[redacted]");
      issues.push({ repo, number: item.number, date, title, comments: item.comments,
        author: authors.get(item.user.id) ?? null, open: item.state === "open",
        topic: topics.find(([, pattern]) => pattern.test(title))?.[0] ?? "other" });
    }
    if (first && seen.size) products.push({ repo, name });
  }
  return { from, to: new Date(end).toISOString(), sampled: byRepo.size, products, issues };
}
