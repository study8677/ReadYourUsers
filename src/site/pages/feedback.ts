import { topics, type Feedback } from "../../pipeline/feedback.js";
import type { UiLang } from "../i18n.js";
import { pageTemplate } from "../html.js";

export function feedbackPage(lang: UiLang, data: Feedback, compare = false) {
  const zh = lang === "zh";
  const label = (cn: string, en: string) => zh ? cn : en;
  const path = compare ? "compare/index.html" : "index.html";
  const title = compare ? label("竞品反馈对比", "Compare product feedback")
    : label("哪些问题值得优先跟进？", "Which problems need a closer look?");
  const description = label(
    `采样覆盖 ${data.products.length} 个产品，共 ${data.issues.length} 条公开反馈。`,
    `Explore ${data.issues.length} public issues across ${data.products.length} products.`);
  const open = data.issues.filter(i => i.open).length;
  const closed = data.issues.length - open;
  const authors = new Set(data.issues.map(i => i.author).filter(Boolean)).size;
  const assets = compare ? "../../assets" : "../assets";
  const labels = topics.map(([id,,cn,en,qcn,qen]) => ({ id, title: label(cn,en), alias: label(en,cn), question: label(qcn,qen) }));
  const method = label(
    `检查了 ${data.sampled} 个产品仓库。每个仓库取最新一页（含 PR 共 100 项），只保留采样前 7 天内新建的 Issue，剔除 PR 和标记为 [bot] 的账号。活跃仓库可能只覆盖几小时。每条标题按关键词归入首个匹配主题，未匹配的条目单列。提报账号按 GitHub 账号去重，未关闭仅表示采样时的状态。验证问题是调研建议。点击原帖核对实际需求。`,
    `Checked ${data.sampled} repositories. We take the newest page per repository (100 entries including PRs), keep issues opened within seven days, and exclude PRs and [bot] accounts. Busy repositories may cover only hours. Each title goes to its first keyword match or stays unclassified. Reporters are distinct GitHub accounts. Status reflects collection time. Research questions are suggestions. Check the source before drawing conclusions.`);
  const dashboard = `<section class="radar-head">
    <div><div class="period">${label("7 天样本","7-DAY SAMPLE")} &nbsp; / &nbsp; ${data.from.slice(0,10)} — ${data.to.slice(0,10)} UTC</div>
      <h1>${title}</h1><p>${description}</p>
      <div class="sample-info">${label(`${authors} 个提报账号`,`${authors} reporters`)} <span>·</span>
        <button id="method">${label("查看采样方法","Sampling method")} ↗</button></div>
    </div>
    <div class="waffle" aria-label="${label('采样时的状态','Status at collection')}">
      <div class="dots" aria-hidden="true" style="--cols:${Math.ceil(Math.sqrt(data.issues.length * 4.5))}">${data.issues.map((_,i)=>i<open?'<i></i>':'<i class="done"></i>').join("")}</div>
      <div class="key"><span><b>${open}</b> ${label("未关闭","open")}</span><span><b>${closed}</b> ${label("已关闭","closed")}</span></div>
    </div></section>`;
  const body = `<div class="radar">
    ${dashboard}
    <dialog id="sampling"><form method="dialog"><button aria-label="${label('关闭','Close')}">×</button></form>
    <h2>${label("这些数据怎么读？","How to read this sample")}</h2><p>${method}</p>
    <a href="${assets}/feedback.json" download>${label("下载原始样本（JSON）","Download sample (JSON)")} ↓</a></dialog>
    <div id="filters"></div>
    <div id="results"></div>
    <noscript>${label("启用 JavaScript 查看主题与原帖。","Enable JavaScript to browse topics and issues.")}</noscript>
    <script id="dataset" type="application/json">${JSON.stringify({lang,compare,labels}).replaceAll("<","\\u003c")}</script>
    <script src="${assets}/feedback-data.js"></script>
    <script src="${assets}/feedback.js"></script>
  </div>`;
  return pageTemplate({uiLang:lang, title: title+" · ReadYourUsers", description, body, depth:compare?2:1,
    routePath:lang+"/"+path, alternateRoutePath:(zh?"en/":"zh/")+path});
}
