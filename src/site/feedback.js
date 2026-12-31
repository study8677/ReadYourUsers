(() => {
  const { lang, compare, labels } = JSON.parse(document.querySelector("#dataset").textContent);
  const { issues, products, from, to } = window.feedbackData;
  const t = (a,b) => lang === "zh" ? a : b;
  const $ = s => document.querySelector(s);
  const esc = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
  const names = new Map(products.map(p => [p.repo,p.name]));
  const url = i => "https://github.com/"+i.repo+"/issues/"+i.number;
  const params = new URLSearchParams(location.search);
  const counts = rows => ({
    people: new Set(rows.map(i => i.author).filter(Boolean)).size,
    reach: new Set(rows.map(i => i.repo)).size,
    total: rows.length,
    comments: rows.reduce((n,i) => n+i.comments,0),
  });
  const topics = [...labels,{id:"other",title:t("未归类","Unclassified"),alias:t("Unclassified","未归类"),question:t("先阅读原帖，找出可以用同一步骤复现的问题。","Check which reports share the same steps to reproduce.")}];
  const options = () => [...products].sort((a,b)=>a.name.localeCompare(b.name))
    .map(p=>'<option value="'+esc(p.repo)+'">'+esc(p.name)+'</option>').join("");
  const controls = $("#filters"), results = $("#results");
  function remember(values) {
    const query = new URLSearchParams(Object.entries(values).filter(([,v]) => v)).toString();
    $(".lang-switch").search = query;
    if (location.protocol !== "file:") history.replaceState(null,"","?"+query);
    return query;
  }
  $("#method").onclick = () => $("#sampling").showModal();
  const repoLabel = t("选择产品","Select product");
  const countLabel = (n, zh, one, many) => t(zh, n === 1 ? one : many);
  const copyLabel = t("复制调研提纲","Copy brief");
  const missing = repo => Boolean(repo) && !names.has(repo);
  const productOptions = requested => (missing(requested)
    ? '<option value="'+esc(requested)+'" disabled>'+esc(requested)+' ('+t("不在当前样本","Unavailable in this sample")+')</option>' : '') + options();
  if (compare) {
    const requestedA = params.get("a"), requestedB = params.get("b");
    const hasMissing = missing(requestedA) || missing(requestedB);
    if (names.size === 0 && !hasMissing) {
      results.innerHTML = '<p class="empty">'+t("当前样本没有产品，无法对比。","No products are available in this sample.")+'</p>';
      return;
    }
    if (names.size === 1 && !hasMissing) {
      const repo = products[0].repo;
      remember({a:repo,b:repo});
      results.innerHTML = '<p class="empty">'+t("这个样本只有一个产品，无法对比。","This sample has only one product, so there is nothing to compare.")+
        ' <a href="../index.html?repo='+encodeURIComponent(repo)+'&amp;state=all">'+t("查看该产品的反馈","Browse this product’s feedback")+'</a></p>';
      return;
    }
    controls.innerHTML = '<label>'+t("产品 A","Product A")+'<select id="a">'+productOptions(requestedA)+'</select></label><span>vs</span><label>'+t("产品 B","Product B")+'<select id="b">'+productOptions(requestedB)+'</select></label>';
    const a = $("#a"), b = $("#b");
    // An explicitly requested product is the identity of a shared comparison.
    a.value = requestedA || (names.has("anthropics/claude-code") ? "anthropics/claude-code" : products[0]?.repo || "");
    b.value = requestedB || (names.has("openai/codex") ? "openai/codex" : products.at(-1)?.repo || "");
    function renderComparison() {
      remember({a:a.value,b:b.value});
      const unavailable = [...new Set([a.value,b.value].filter(missing))];
      if (unavailable.length) {
        results.innerHTML = '<section class="empty"><h2>'+t("所选产品不在当前样本","Selected product unavailable in this sample")+'</h2><p>'+
          unavailable.map(esc).join(" · ")+'</p><p>'+
          t("请从上方选择其他产品，或保留原对比链接。","Choose a replacement above, or keep the original comparison link.")+'</p></section>';
        return;
      }
      if (a.value===b.value) {
        results.innerHTML = '<p class="empty">'+t("请选择两个不同的产品。","Select two different products.")+'</p>';
        return;
      }
      const columns = [a,b].map(el=>({repo:el.value, rows:issues.filter(i=>i.repo===el.value && i.open)}));
      const compared = topics.map(topic=>({topic, groups:columns.map(c=>c.rows.filter(i=>i.topic===topic.id))}))
        .filter(d=>d.groups.some(g=>g.length))
        .sort((a,b)=>Number(a.topic.id==="other")-Number(b.topic.id==="other") ||
          Math.min(...b.groups.map(g=>g.length))-Math.min(...a.groups.map(g=>g.length)) ||
          b.groups.flat().length-a.groups.flat().length);
      results.innerHTML = '<section class="matrix"><h2>'+t("两边都在提什么？","Where do reports overlap?")+'</h2><p>'+
        t("先看两边都有的主题。横条表示该主题占各自未关闭样本的比例，点击数字查看原帖。","Shared themes come first. Bars show each topic’s share of that product’s open sample. Click a count to inspect the issues.")+
        '</p><div class="pair pair-head"><span>'+t("主题","Topic")+'</span>'+columns.map(c=>'<strong>'+esc(names.get(c.repo))+'<small>'+c.rows.length+' '+countLabel(c.rows.length,"条未关闭","open issue","open issues")+'</small></strong>').join("")+'</div>'+
        compared.map(({topic,groups})=>'<div class="pair"><b>'+topic.title+'</b>'+groups.map((g,j)=>{
          if (!g.length) return '<span>—</span>';
          const pct = Math.round(g.length/columns[j].rows.length*100);
          return '<a href="../index.html?repo='+encodeURIComponent(columns[j].repo)+'&topic='+topic.id+'"><span>'+g.length+' · '+pct+'%</span><i style="width:'+pct+'%"></i></a>';
        }).join("")+'</div>').join("")+'</section>';
    }
    // Resolve a tie only on initial load. A deliberately equal pair is still valid input.
    if (!hasMissing && a.value === b.value) {
      const explicitA = Boolean(requestedA), explicitB = Boolean(requestedB);
      if (!explicitA && (explicitB || b.value === "openai/codex")) {
        a.value = products.find(p => p.repo !== b.value).repo;
      } else if (!explicitB) {
        b.value = products.findLast(p => p.repo !== a.value).repo;
      }
    }
    controls.onchange = renderComparison;
    renderComparison();
    return;
  }

  const requestedRepo = params.get("repo");
  controls.innerHTML = '<input type="search" id="search" aria-label="'+t("搜索反馈","Search issues")+'" placeholder="'+t("搜索主题、标题、产品或 #编号","Search topic, title, product or #number")+'"><select id="repo" aria-label="'+repoLabel+'"><option value="">'+t("全部产品","All products")+'</option>'+productOptions(requestedRepo)+'</select><select id="state" aria-label="'+t("状态","Status")+'"><option value="open">'+t("未关闭","Open")+'</option><option value="all">'+t("全部状态","All states")+'</option><option value="closed">'+t("已关闭","Closed")+'</option></select><button id="reset">'+t("重置","Reset")+'</button>';
  const search = $("#search"), repo = $("#repo"), state = $("#state");
  if (requestedRepo) repo.value = requestedRepo;
  if (["all","closed"].includes(params.get("state"))) state.value=params.get("state");
  search.value = params.get("q")||"";
  const sortNames = {people:t("提报账号","Reporters"),reach:t("产品数","Products"),total:t("反馈数","Issues"),comments:t("评论数","Comments")};
  const requestedOrder = params.get("order");
  let selected = topics.find(topic=>topic.id===params.get("topic"))?.id, order = Object.hasOwn(sortNames, requestedOrder) ? requestedOrder : "people", limit = 6;
  function render() {
    const q = search.value.toLowerCase().trim();
    const syncFilters = () => remember({repo:repo.value,state:state.value,q,topic:selected,order:order === "people" ? "" : order});
    if (missing(repo.value)) {
      syncFilters();
      results.innerHTML = '<section class="empty"><h2>'+esc(repo.value)+'</h2><p>'+
        t("该产品不在当前样本中。请选择其他产品或重置筛选。","Unavailable in this sample. Choose another product or reset filters.")+'</p></section>';
      return;
    }
    const matchedTopics = topics.filter(topic => [topic.title,topic.alias].join("\n").toLowerCase().includes(q)).map(topic => topic.id);
    const rows = issues.filter(i => (!repo.value || i.repo===repo.value) &&
      (state.value==="all" || i.open===(state.value==="open")) &&
      (!q || matchedTopics.includes(i.topic) || [i.title,names.get(i.repo),i.repo,"#"+i.number].join(" ").toLowerCase().includes(q)));
    const ranked = topics.map(topic=>{
      const group = rows.filter(i=>i.topic===topic.id);
      return {...topic, group, ...counts(group)};
    }).filter(g=>g.total).sort((a,b)=>Number(a.id==="other")-Number(b.id==="other") || b[order]-a[order] || b.reach-a.reach);
    const unknown = ranked.find(g=>g.id==="other")?.total || 0;
    const active = selected ? ranked.find(g=>g.id===selected) : ranked[0];
    if (active) selected = active.id;
    const filterQuery = syncFilters();
    if(!active) {
      const unavailable = topics.find(topic=>topic.id===selected);
      if (unavailable) {
        results.innerHTML = '<section class="empty"><h2>'+esc(unavailable.title)+'</h2><p>'+
          t("这个主题没有符合筛选条件的反馈。你可以重置筛选。","No issues match this topic with the current filters. You can reset the filters.")+'</p>'+
          (ranked.length ? '<label>'+t("查看其他主题","Explore another topic")+' <select id="available-topic"><option value="" disabled selected>'+
            t("选择主题","Select topic")+'</option>'+ranked.map(g=>'<option value="'+esc(g.id)+'">'+esc(g.title)+'</option>').join("")+'</select></label>' : "")+'</section>';
        if (ranked.length) $("#available-topic").onchange = e=>{
          pick(e.target.value);
          const mobile = $("#mobile-topic");
          const target = mobile.getClientRects().length ? mobile : $("[data-topic][aria-pressed=true]");
          target.focus();
        };
        return;
      }
      results.innerHTML = '<p class="empty">'+t("没有符合条件的反馈。请更换产品或重置筛选。","No matches. Try another product or reset filters.")+'</p>';
      return;
    }
    const sorted = [...active.group].sort((a,b)=>b.comments-a.comments || b.date.localeCompare(a.date));
    const facets = new Map();
    for (const i of sorted) facets.set(i.repo,(facets.get(i.repo)||0)+1);
    const items = sorted.slice(0,limit).map(i=>'<a class="evidence" target="_blank" rel="noopener noreferrer" href="'+esc(url(i))+'"><span><small><b>'+esc(names.get(i.repo))+'</b> #'+i.number+' · '+i.date.slice(5,10)+' · '+i.comments+' '+countLabel(i.comments,"条评论","comment","comments")+' · '+(i.open?t("未关闭","Open"):t("已关闭","Closed"))+'</small>'+esc(i.title)+'</span><strong>↗</strong></a>').join("");
    const metric = (n,label) => '<span><b>'+n+'</b> '+label+'</span>';
    const details = metric(active.people,countLabel(active.people,"个提报账号","reporter","reporters"))+metric(active.reach,countLabel(active.reach,"个产品","product","products"))+metric(active.total,countLabel(active.total,"条反馈","issue","issues"));
    results.innerHTML = '<div class="workspace"><section class="topic-list"><div class="list-head"><h2>'+t("反馈主题","Topics")+'</h2><select id="order" aria-label="'+t("排序","Rank by")+'">'+Object.entries(sortNames).map(([key,name])=>'<option value="'+key+'" '+(key===order?"selected":"")+'>'+name+' ↓</option>').join("")+'</select></div>'+
      '<div class="coverage">'+(rows.length-unknown)+' '+t('条已归类','matched')+' · '+(unknown?'<button id="unknown">'+unknown+' '+t('条未归类','unclassified')+' ↗</button>':t('全部已归类','all matched'))+'</div>'+
      '<select id="mobile-topic" aria-label="'+t("选择主题","Select topic")+'">'+ranked.map(g=>'<option value="'+g.id+'" '+(g.id===selected?"selected":"")+'>'+g.title+' · '+g[order]+'</option>').join("")+'</select>'+
      '<div class="topics">'+ranked.map((g,j)=>'<button data-topic="'+g.id+'" aria-pressed="'+(selected===g.id)+'"><em>'+(g.id==="other"?"··":String(j+1).padStart(2,"0"))+'</em><span>'+g.title+'</span><b>'+g[order]+'</b></button>').join("")+'</div></section>'+
      '<section class="detail"><div class="d-title"><h2>'+active.title+'</h2><button id="brief">'+copyLabel+'</button></div><div class="numbers">'+details+'</div>'+
      '<div class="question"><b>'+t("建议验证","Research question")+'</b>'+active.question+'</div>'+
      '<div class="facets">'+[...facets].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([key,n])=>'<button data-repo="'+esc(key)+'">'+esc(names.get(key))+' · '+n+'</button>').join("")+'</div>'+
      '<div class="source-head">'+t("原始反馈","Source issues")+'<small>'+t("按评论数排序","Most discussed first")+'</small></div>'+items+
      (sorted.length>limit?'<button id="more">'+t("加载更多","Load more")+' ('+(sorted.length-limit)+')</button>':"")+'</section></div>';
    if ($("#unknown")) $("#unknown").onclick=event=>{
      pick("other");
      if (event.detail === 0) $("#unknown")?.focus();
    };
    $("#order").onchange = e=>{order=e.target.value; pick(""); const orderEl = $("#order"); if (orderEl?.focus) orderEl.focus();};
    $("#mobile-topic").onchange = e=>{pick(e.target.value); const mobileEl = $("#mobile-topic"); if (mobileEl?.focus) mobileEl.focus();};
    for(const el of results.querySelectorAll("[data-topic]")) el.onclick=event=>{
      pick(el.dataset.topic);
      if (event.detail === 0) [...results.querySelectorAll("[data-topic]")].find(button=>button.dataset.topic===el.dataset.topic)?.focus();
    };
    for(const el of results.querySelectorAll("[data-repo]")) el.onclick=event=>{
      const product=el.dataset.repo;
      repo.value=repo.value===product?"":product;
      limit=6;
      render();
      if (event.detail === 0) {
        const button = [...results.querySelectorAll("[data-repo]")].find(button=>button.dataset.repo===product);
        (button || repo).focus();
      }
    };
    if ($("#more")) $("#more").onclick = event => {
      const firstNew = limit;
      limit += 10;
      render();
      if (event.detail === 0) results.querySelectorAll("a.evidence")[firstNew].focus();
    };
    $("#brief").onclick=async e=>{
      const btn=e.currentTarget;
      // Offline pages cannot rewrite their location; use the filters for these results.
      const briefUrl = new URL(location.href);
      briefUrl.search = filterQuery;
      const brief=[active.title,from.slice(0,10)+" — "+to.slice(0,10)+" UTC · "+state.selectedOptions[0].textContent, active.people+" "+countLabel(active.people,"个提报账号","reporter","reporters")+" · "+active.reach+" "+countLabel(active.reach,"个产品","product","products")+" · "+active.total+" "+countLabel(active.total,"条反馈","issue","issues"),
        active.question,...sorted.slice(0,5).map(i=>"- "+i.title+" "+url(i)),briefUrl.href].join("\n");
      try {await navigator.clipboard.writeText(brief); btn.textContent=t("已复制","Copied");}
      catch {btn.textContent=copyLabel; window.prompt(t("复制以下内容","Copy this brief"),brief)}
    };
  }
  function pick(id) {selected=id; limit=6; render()}
  search.oninput = repo.onchange = state.onchange = ()=>pick("");
  $("#reset").onclick=()=>{repo.value=search.value=""; state.value="open";order="people";pick("")};
  render();
})();
