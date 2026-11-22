const $ = id => document.getElementById(id);
const {ui,setUI,uiMessage}=UI;
// Only a layout preference is stored; API credentials never enter browser storage.
function setSidebarCollapsed(collapsed, remember = true) {
  document.body.classList.toggle('sidebar-collapsed', collapsed);
  $('sidebar').inert = collapsed;
  $('sidebar').setAttribute('aria-hidden', String(collapsed));
  $('sidebar-open').hidden = !collapsed;
  $('sidebar-close').setAttribute('aria-expanded', String(!collapsed));
  if (remember) {
    try { localStorage.setItem('workspace-sidebar-collapsed', String(collapsed)); } catch { /* Layout works when storage is blocked. */ }
    (collapsed ? $('sidebar-open') : $('sidebar-close')).focus({preventScroll:true});
  }
}
$('sidebar-close').onclick = () => setSidebarCollapsed(true);
$('sidebar-open').onclick = () => setSidebarCollapsed(false);
try { setSidebarCollapsed(localStorage.getItem('workspace-sidebar-collapsed') === 'true', false); } catch { setSidebarCollapsed(false, false); }
const token = document.querySelector('meta[name="workspace-token"]').content;
const defaultNames = {coordinator:'协调者', researcher:'研究员', builder:'构建者', reviewer:'审查员'};
const descriptions = {coordinator:'目标拆解与任务规划', researcher:'问题分析与资料整理', builder:'方案编写与交付', reviewer:'质量检查与验收'};
const states = {running:'执行中', paused:'等待人类答复', completed:'已完成', failed:'失败', queued:'待执行', cancelled:'已取消', awaiting_human:'等待人类答复', needs_review:'待审查'};
let agent = 'coordinator', busy = false, selectedRun = null, polling = false, histories = {}, roles = [], savedTeams = [], catalog = [], chatRoles = [], globalEnabled = [];
const pendingUploads = {chat:[], team:[]};
const uploadBusy = {chat:false,team:false};
const chatExecutions = new Map();
const historyKey = () => `${$('chat-team').value || 'direct-chat'}:${agent}`;
const chatName = () => chatRoles.find(r=>r.agent_id===agent)?.role || defaultNames[agent];
let selectedChatRun=null,chatHistoryPolling=false,chatDetailSignature='';
let downloadText = '', downloadName = 'final.md', detailSignature = '', dialogGeneration = 0;
const feedbackDrafts = new Map();
function node(tag, text, cls) { const e = document.createElement(tag); if (text !== undefined) setUI(e,'textContent',text); if (cls) e.className = cls; return e; }
async function api(path, data) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), path === '/api/chat' ? 240000 : 195000);
  try {
    const r = await fetch(path, {method:data ? 'POST' : 'GET', headers:{'x-workspace-token':token, ...(data ? {'content-type':'application/json'} : {})}, ...(data ? {body:JSON.stringify(data)} : {}), signal:controller.signal});
    const result = await r.json(); if (!r.ok) throw Error(result.error || '请求失败'); return result;
  } catch (error) {
    if (controller.signal.aborted) throw Error('请求等待超时，请刷新页面，并在历史记录中确认任务状态后重试。');
    throw error;
  } finally { clearTimeout(timeout); }
}
function notice(error) { setUI($('notice'),'textContent',uiMessage(error.message || error)); $('notice').hidden = false; }
function markdown(content) {
  const container = node('div', undefined, 'markdown');
  const display = content.replace(/\[\[\/?ASK_HUMAN\]\]/gi, '');
  container.innerHTML = DOMPurify.sanitize(marked.parse(display, {gfm:true, breaks:false, async:false}), {
    ALLOWED_TAGS:['p','br','h1','h2','h3','h4','h5','h6','strong','b','em','i','del','s','ul','ol','li','blockquote','pre','code','hr','table','thead','tbody','tr','th','td','a'],
    ALLOWED_ATTR:['href','title','start','align'],
  });
  for (const link of container.querySelectorAll('a')) {
    if (!/^(https?:\/\/|mailto:|#)/i.test(link.getAttribute('href') || '')) link.removeAttribute('href');
    link.rel = 'noopener noreferrer';
  }
  return container;
}
function download(content, filename) {
  const url = URL.createObjectURL(new Blob([content], {type:/\.md$/i.test(filename)?'text/markdown;charset=utf-8':'text/plain;charset=utf-8'}));
  const a = node('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function bubble(parent, who, content, kind = '', allowDownload = true) {
  const e = node('article', undefined, 'bubble ' + kind); e.append(node('strong', who));
  if (kind === 'user' || kind === 'error') e.append(node('div', content));
  else {
    // UI labels are translation objects; only model text is Markdown.
    e.append(content && typeof content === 'object' && 'uiKey' in content
      ? node('div', content) : markdown(content));
    if (allowDownload) {
      const actions = node('div', undefined, 'message-actions');
      const preview = node('button', ui("查看源码 / 预览"), 'secondary'); preview.onclick = () => showText(ui('{0}的回复', [who]), content, 'response.md');
      const save = node('button', ui("下载 .md"), 'secondary'); save.onclick = () => download(content, 'response.md');
      actions.append(preview, save); e.append(actions);
    }
  }
  parent.append(e); return e;
}
function renderChat() {
  const box = $('chat-messages'); box.replaceChildren(); const history = histories[historyKey()] || [];
  if (!history.length) {
    const empty = node('div', undefined, 'empty'); empty.append(node('span', '◌'), node('h2', ui("你好，我是{0}",[chatName()])), node('p', ui("发送消息开始对话。Markdown 回复可预览并下载。"))); box.append(empty);
  }
  for (const m of history) bubble(box, m.role === 'user' ? ui('你') : chatName(), m.content, m.role === 'user' ? 'user' : '');
  box.scrollTop = box.scrollHeight;
  renderChatActivity();
}
function controls() {
  for (const b of document.querySelectorAll('.role')) { b.classList.toggle('selected', b.dataset.agent === agent); b.disabled = busy; }
  $('chat-team').disabled=busy;
  $('send').disabled = busy || uploadBusy.chat || chatExecutions.get(historyKey())?.state === 'paused'; $('clear').disabled = busy || chatExecutions.get(historyKey())?.state === 'paused'; setUI($('send'),"textContent",busy ? ui("模型正在回复…") : ui("发送消息 ↗"));
}
$('clear').onclick = () => { histories[historyKey()] = []; chatExecutions.delete(historyKey()); renderChat(); controls(); };
$('chat-form').onsubmit = async e => {
  e.preventDefault(); if (uploadBusy.chat || busy || chatExecutions.get(historyKey())?.state === 'paused') return; const text = $('message').value.trim(); if (!text) return;
  busy = true; controls(); $('notice').hidden = true;
  const history = histories[historyKey()] || []; const pending = [...history, {role:'user', content:text}];
  renderChat(); if (!history.length) $('chat-messages').replaceChildren();
  bubble($('chat-messages'), ui('你'), text, 'user');
  let wait;
  try {
    wait = bubble($('chat-messages'), chatName(), ui('正在等待模型回复…'), '', false);
    const reply = await api('/api/chat', {agent, team:$('chat-team').value, messages:pending, uploads:pendingUploads.chat.map(f=>f.id)});
    chatExecutions.set(historyKey(),reply); pendingUploads.chat=[]; renderUploads('chat');
    if(reply.state==='paused'){histories[historyKey()]=pending;$('message').value='';renderChat();return;}
    if(reply.state==='failed'){renderChatActivity();throw Error(reply.error || '聊天执行失败');}
    histories[historyKey()] = [...pending, {role:'assistant', content:reply.content}]; $('message').value = ''; renderChat();
    if (reply.truncated) notice('本次回复达到长度上限，可要求模型继续。');
  } catch (error) { wait?.remove(); bubble($('chat-messages'), ui('连接提示'), uiMessage(error.message), 'error'); }
  finally { busy = false; controls(); loadChatRuns().catch(notice); }
};
$('message').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('chat-form').requestSubmit(); } };
for (const b of document.querySelectorAll('.nav')) b.onclick = () => {
  for (const n of document.querySelectorAll('.nav')) n.classList.toggle('active', n === b);
  $('chat-view').hidden = b.dataset.view !== 'chat'; $('team-view').hidden = b.dataset.view !== 'team'; $('settings-view').hidden = b.dataset.view !== 'settings'; $('profiles-view').hidden = b.dataset.view !== 'profiles'; $('tools-view').hidden = b.dataset.view !== 'tools';
  setUI($('page-title'),"textContent",uiMessage({chat:'与智能体开始对话', team:'人类与 Agent 一起完成任务', profiles:'单独设置团队角色', tools:'全局工具与执行状态', settings:'配置模型连接'}[b.dataset.view]));
  if (b.dataset.view === 'chat') loadChatRuns().catch(notice);
  if (b.dataset.view === 'tools') refreshTools().catch(notice);
  if (b.dataset.view === 'team') { loadRuns().catch(notice); loadTeams().catch(notice); }
};
function buildAgentEditors() {
  $('agent-editors').replaceChildren();
  for (const [i, role] of roles.entries()) {
    const box = node('div', undefined, 'agent-editor');
    box.append(node('div', ui("Agent {0} · {1}",[i + 1,ui(descriptions[role.agent_id])]), 'slot'));
    const nameLabel = node('label', ui("名字")); nameLabel.htmlFor = 'name-' + role.agent_id;
    const name = node('input'); name.id = nameLabel.htmlFor; name.value = defaultNames[role.agent_id]; name.required = true; name.maxLength = 60;
    const promptLabel = node('label', ui("系统提示词")); promptLabel.htmlFor = 'prompt-' + role.agent_id;
    const prompt = node('textarea'); prompt.id = promptLabel.htmlFor; prompt.value = role.prompt; prompt.rows = 4; prompt.required = true; prompt.maxLength = 12000;
    box.append(nameLabel, name, promptLabel, prompt); $('agent-editors').append(box);
  }
}
function openProfiles() { document.querySelector('[data-view="profiles"]').click(); }
function fillProfile(profile) {
  $('profile-team-id').value = profile?.team_id || 'demo-team';
  for (const role of roles) {
    const saved = profile?.roles.find(r => r.agent_id === role.agent_id);
    $('name-' + role.agent_id).value = saved?.role || defaultNames[role.agent_id];
    $('prompt-' + role.agent_id).value = saved?.prompt || role.prompt;
  }
}
function teamSummary() {
  const profile = savedTeams.find(t => t.team_id === $('team-id').value);
  setUI($('team-summary'),"textContent",profile ? profile.roles.map(r => r.role).join(' · ') : ui("请先在团队设置中保存四位 Agent。"));
  $('start').disabled = !profile || uploadBusy.team;
}
async function loadTeams(preferred) {
  const selected = preferred || $('team-id').value;
  const editing = $('profile-picker').value;
  savedTeams = await api('/api/teams'); $('team-id').replaceChildren(); $('profile-picker').replaceChildren();
  const fresh = node('option', ui("新建团队")); fresh.value = ''; $('profile-picker').append(fresh);
  if (!savedTeams.length) { const empty = node('option', ui("先在团队设置中保存角色")); empty.value = ''; $('team-id').append(empty); }
  for (const profile of savedTeams) {
    for (const target of [$('team-id'), $('profile-picker')]) { const option = node('option', profile.team_id); option.value = profile.team_id; target.append(option); }
  }
  if (savedTeams.some(t => t.team_id === selected)) $('team-id').value = selected;
  if (savedTeams.some(t => t.team_id === editing)) $('profile-picker').value = editing;
  teamSummary();
  populateChatTeams();
}
$('team-id').onchange = teamSummary;
$('edit-team').onclick = () => {
  const profile = savedTeams.find(t => t.team_id === $('team-id').value);
  if (profile) { $('profile-picker').value = profile.team_id; fillProfile(profile); }
  openProfiles();
};
$('profile-picker').onchange = () => { fillProfile(savedTeams.find(t => t.team_id === $('profile-picker').value)); $('profile-result').textContent = ''; };
$('profile-form').onsubmit = async e => {
  e.preventDefault(); $('save-profile').disabled = true;
  try {
    const agents = roles.map(r => ({name:$('name-' + r.agent_id).value.trim(), prompt:$('prompt-' + r.agent_id).value.trim()}));
    const profile = await api('/api/teams', {team:$('profile-team-id').value.trim(), agents});
    await loadTeams(profile.team_id); $('profile-picker').value = profile.team_id;
    setUI($('profile-result'),"textContent",ui("团队设置已保存。现在可前往团队任务，选择此团队启动。"));
  } catch (error) { setUI($('profile-result'),'textContent',uiMessage(error.message)); }
  finally { $('save-profile').disabled = false; }
};
async function loadRuns() {
  const runs = await api('/api/runs?kind=team'); $('runs').replaceChildren();
  if (!runs.length) $('runs').append(node('p', ui("还没有运行记录。")));
  for (const r of runs) {
    const b = node('button', r.objective.slice(0, 55), 'run-item');
    b.append(node('small', ui("{0} · {1}",[ui(states[r.state] || r.state),()=>new Date(r.created_at).toLocaleString(UI.locale)])));
    b.onclick = () => { selectedRun = r.run_id; detailSignature = ''; loadDetail(true).catch(notice); }; $('runs').append(b);
  }
}
function applyChatSnapshot(runId,result) {
  let visible=false;
  for(const [key,previous] of chatExecutions){
    if(previous.run_id!==runId)continue;
    const state=result.state||result.run?.state||previous.state;
    chatExecutions.set(key,{...previous,...result,state});
    const roleId=key.split(':').at(-1);
    const reply=result.messages?.filter(m=>m.sender_id===roleId&&m.recipient_id==='human').at(-1)?.content;
    const history=histories[key]||[];
    if(reply&&(history.at(-1)?.role!=='assistant'||history.at(-1)?.content!==reply))histories[key]=[...history,{role:'assistant',content:reply}];
    if(key===historyKey())visible=true;
  }
  if(visible){renderChat();controls();}
}
async function loadChatRuns() {
  const runs=await api('/api/runs?kind=chat');const box=$('chat-runs');box.replaceChildren();
  if(!runs.length)box.append(node('p',ui("还没有单聊运行记录。")));
  for(const run of runs){const b=node('button',run.objective.slice(0,55),'run-item');b.append(node('small',ui("{0} · {1} · {2} · {3}",[run.agent_name||'Agent',run.team_id,ui(states[run.state]||run.state),()=>new Date(run.created_at).toLocaleString(UI.locale)])));b.onclick=()=>{selectedChatRun=run.run_id;chatDetailSignature='';loadChatRunDetail(true).catch(notice);};box.append(b);}
}
$('refresh-chat-runs').onclick=()=>loadChatRuns().catch(notice);
async function loadChatRunDetail(force=false) {
  if(!selectedChatRun||chatHistoryPolling)return;chatHistoryPolling=true;const id=selectedChatRun;
  try {
    const d=await api('/api/runs/'+id);if(id!==selectedChatRun)return;
    if(d.run.scenario_id!=='web-direct')throw Error('该记录属于团队任务，请在团队任务页查看。');
    const signature=JSON.stringify(d);if(!force&&signature===chatDetailSignature)return;chatDetailSignature=signature;
    applyChatSnapshot(id,d);
    const box=$('chat-run-detail');box.replaceChildren();const names=Object.fromEntries(d.run.roles.map(r=>[r.agent_id,r.role]));
    const top=node('div',undefined,'row');top.append(node('h2',ui("单聊对话记录")),node('span',ui(states[d.run.state]||d.run.state),'badge'));box.append(top,node('p',ui("{0} · {1}",[d.run.team_id,()=>new Date(d.run.created_at).toLocaleString(UI.locale)])));
    for(const role of d.run.roles){const memory=node('button',ui("{0} · 查看记忆",[role.role]),'secondary');memory.onclick=()=>showMemory(id,role);box.append(memory);}
    box.append(modelProgressPanel(d.activity,d.interrupted?'interrupted':d.run.state));
    const context=Array.isArray(d.chat_context)?d.chat_context:[];
    if(context.length)for(const message of context)bubble(box,message.role==='user'?ui('你'):d.run.roles[0].role,message.content,message.role==='user'?'user':'');
    for(const message of d.messages){if(context.length&&message.sender_id==='human')continue;bubble(box,names[message.sender_id]||(message.sender_id==='human'?ui('你'):message.sender_id),message.content,message.sender_id==='human'?'user':'');}
    if(d.run.state==='failed'){
      const reason=d.events.filter(e=>e.event_type==='run_failed').at(-1)?.reason;box.append(node('p',uiMessage(reason||'本次聊天执行失败。'),'memory-note'));
      if(d.tasks.some(t=>t.state==='failed')){const retry=node('button',ui("从失败阶段重试"),'secondary');retry.onclick=async()=>{retry.disabled=true;try{await api(`/api/runs/${id}/retry`,{});chatDetailSignature='';await loadChatRunDetail(true);await loadChatRuns();}catch(error){notice(error);}finally{retry.disabled=false;}};box.append(retry);}
    }
    for(const approval of d.approvals.filter(a=>a.state==='pending'&&['file_delete','git_commit','git_push'].includes(a.action)))box.append(toolApprovalPanel(id,approval,d.tools||[],async result=>{applyChatSnapshot(id,result);chatDetailSignature='';await loadChatRunDetail(true);await loadChatRuns();}));
    for(const approval of d.approvals.filter(a=>a.state==='pending'&&a.action==='human_feedback'))box.append(feedbackPanel(id,approval));
    const report=node('button',ui("查看性能报告"),'secondary');report.onclick=async()=>{try{const result=await api(`/api/runs/${id}/report`);showText(ui("单聊性能报告"),result.content,'chat-report.md');}catch(error){notice(error);}};box.append(report);
    const events=node('details');events.append(node('summary',ui("事件日志（最近 30 条）")));for(const event of d.events.slice(-30))events.append(node('div',ui("{0} {1} {2}",[()=>new Date(event.occurred_at).toLocaleTimeString(UI.locale),names[event.actor_id]||event.actor_id,event.event_type]),'event'));const records=node('section',undefined,'execution-records');records.append(generatedFilesPanel(id),events,toolTraceView(d.tools||[]));box.append(records);
  }finally{chatHistoryPolling=false;}
}
$('refresh').onclick = () => {loadRuns().catch(notice);};
$('team-form').onsubmit = async e => {
  e.preventDefault(); if(uploadBusy.team)return; $('start').disabled = true; $('notice').hidden = true;
  try {
    const r = await api('/api/runs', {team:$('team-id').value, objective:$('objective').value.trim(), uploads:pendingUploads.team.map(f=>f.id)});
    pendingUploads.team=[];renderUploads('team');
    selectedRun = r.run_id; detailSignature = ''; await loadRuns(); await loadDetail(true);
  } catch (error) { notice(error); } finally { teamSummary(); }
};
function showText(title, content, name) {
  ++dialogGeneration; setUI($('dialog-title'),'textContent',title); $('dialog-content').textContent = content;
  $('dialog-preview').replaceChildren(markdown(content)); downloadText = content; downloadName = name;
  $('dialog-preview').hidden = false; $('dialog-content').hidden = true; $('download').hidden = false;
  $('preview-tab').hidden = false; $('source-tab').hidden = false; $('text-dialog').showModal();
}
$('preview-tab').onclick = () => { $('dialog-preview').hidden = false; $('dialog-content').hidden = true; };
$('source-tab').onclick = () => { $('dialog-preview').hidden = true; $('dialog-content').hidden = false; };
$('close-dialog').onclick = () => { ++dialogGeneration; $('text-dialog').close(); };
$('download').onclick = () => download(downloadText, downloadName);
async function showMemory(runId, role, team) {
  const generation = ++dialogGeneration;
  setUI($('dialog-title'),"textContent",ui("{0} · 只读记忆",[role.role]));
  $('dialog-preview').replaceChildren(node('p', ui("正在读取…"))); $('dialog-preview').hidden = false; $('dialog-content').hidden = true;
  $('download').hidden = true; $('preview-tab').hidden = true; $('source-tab').hidden = true; $('text-dialog').showModal();
  try {
    const data = await api(runId?`/api/runs/${runId}/memory?agent=${encodeURIComponent(role.agent_id)}`:`/api/memory?team=${encodeURIComponent(team)}&agent=${encodeURIComponent(role.agent_id)}`);
    if (generation !== dialogGeneration || !$('text-dialog').open) return;
    const box = $('dialog-preview'); box.replaceChildren();
    box.append(node('p', ui("团队 {0} · 只读；只有已审核经验参与检索。",[data.team]), 'memory-note'));
    const profile = node('details'); profile.append(node('summary', ui("查看本次运行的系统提示词")), node('pre', data.agent.prompt)); box.append(profile);
    box.append(node('h3', ui("长期记忆（{0}）",[data.experiences.length])));
    if (!data.experiences.length) box.append(node('p', ui("该 agent 暂无已审核的长期记忆。")));
    for (const item of data.experiences) {
      const card = node('article', undefined, 'memory-entry'); card.append(node('h3', item.task_type), node('pre', JSON.stringify(item, null, 2))); box.append(card);
    }
    box.append(node('h3', ui("记忆更新记录（{0}）",[data.proposals.length])));
    if (!data.proposals.length) box.append(node('p', ui("暂无记忆更新记录。")));
    for (const item of data.proposals) { const card = node('article', undefined, 'memory-entry'); card.append(node('h3', ui("{0} · {1}",[item.experience.task_type,ui(item.state)])), node('pre', JSON.stringify(item, null, 2))); box.append(card); }
  } catch (error) { if (generation === dialogGeneration) $('dialog-preview').replaceChildren(node('p', uiMessage(error.message))); }
}
function feedbackPanel(runId, approval) {
  const final = approval.action === 'accept_output';
  const panel = node('section', undefined, 'approval feedback-panel');
  panel.append(node('h2', final ? ui("最终版本等待验收") : ui("轮到你了：请回答并提供反馈")), markdown(approval.reason));
  if (!final) panel.append(node('p', ui("团队已暂停。你提交答复之前，后续 Agent 不会执行。")));
  const form = node('form'); form.className = 'human-feedback';
  const label = node('label', final ? ui("修改意见") : ui("你的反馈 / 需求答复")); label.htmlFor = 'answer-' + approval.approval_id;
  const answer = node('textarea'); answer.id = label.htmlFor; answer.rows = 4; answer.maxLength = 20000; answer.required = true;
  setUI(answer,"placeholder",final ? ui("需要修改时，填写具体意见…") : ui("请回答上述问题，或明确同意按计划执行…")); answer.value = feedbackDrafts.get(approval.approval_id) || '';
  answer.oninput = () => feedbackDrafts.set(approval.approval_id, answer.value);
  const submit = node('button', final ? ui("提交修改意见") : ui("提交反馈并继续执行")); submit.type = 'submit';
  form.append(label, answer, submit);
  form.onsubmit = async e => {
    e.preventDefault(); submit.disabled = true;
    try {
      await api(`/api/runs/${runId}/feedback`, {id:approval.approval_id, answer:answer.value});
      feedbackDrafts.delete(approval.approval_id); detailSignature = ''; answer.blur();
      if([...chatExecutions.values()].some(run=>run.run_id===runId)||selectedChatRun===runId){selectedChatRun=runId;chatDetailSignature='';await loadChatRunDetail(true);await loadChatRuns();}else{await loadRuns();await loadDetail(true);}
    } catch (error) { notice(error); } finally { submit.disabled = false; }
  };
  panel.append(form);
  if (final) {
    const actions = node('div', undefined, 'message-actions');
    for (const [decision, title] of [['approved','接受最终版本'], ['rejected','拒绝并结束任务']]) {
      const b = node('button', ui(title), decision === 'rejected' ? 'secondary' : '');
      b.onclick = async () => {
        b.disabled = true;
        try { await api(`/api/runs/${runId}/approve`, {id:approval.approval_id, decision}); detailSignature = ''; await loadRuns(); await loadDetail(true); }
        catch (error) { notice(error); } finally { b.disabled = false; }
      };
      actions.append(b);
    }
    panel.append(actions);
  }
  return panel;
}
async function artifact(runId, a) {
  const result = await api(`/api/runs/${runId}/artifact?id=${encodeURIComponent(a.artifact_id)}`);
  if (result.status !== 'ok' || typeof result.output?.content !== 'string') throw Error('无法读取产物'); return result.output.content;
}
async function loadDetail(force = false) {
  if (!selectedRun || polling) return;
  if (!force && document.activeElement?.closest('.human-feedback')) return;
  polling = true; const id = selectedRun;
  try {
    const d = await api('/api/runs/' + id); if (id !== selectedRun) return;
    const signature = JSON.stringify(d); if (!force && signature === detailSignature) return; detailSignature = signature;
    const box = $('run-detail'); box.replaceChildren();
    const names = Object.fromEntries(d.run.roles.map(r => [r.agent_id, r.role]));
    const top = node('div', undefined, 'row'); top.append(node('h2', ui("团队执行记录")), node('span', ui(states[d.run.state] || d.run.state), 'badge'));
    box.append(top, node('p', d.run.objective));
    const reuse = node('button', ui("将本次成员载入团队设置"), 'secondary');
    reuse.onclick = () => { fillProfile({team_id:d.run.team_id, roles:d.run.roles}); $('profile-picker').value = ''; setUI($('profile-result'),"textContent",ui("已载入本次运行的成员，点击保存后可用于新任务。")); openProfiles(); };
    box.append(reuse);
    let failurePanel;
    if (d.run.state === 'failed') {
      const failures = d.events.filter(e => e.event_type === 'run_failed');
      const panel = node('section', undefined, 'approval failure-panel');
      panel.append(node('h2', ui("本次运行失败")), node('p', uiMessage(failures[failures.length - 1]?.reason || '旧运行未记录具体原因。可检查模型连接后重试。')));
      if (d.tasks.some(t => t.state === 'failed')) {
        const retry = node('button', ui("从失败阶段重试"));
        retry.onclick = async () => { retry.disabled = true; try { await api(`/api/runs/${id}/retry`, {}); detailSignature = ''; await loadRuns(); await loadDetail(true); } catch (error) { notice(error); } finally { retry.disabled = false; } };
        panel.append(node('p', ui("保留已完成的计划和人类答复，仅重试失败阶段及其后续步骤。")), retry);
      }
      failurePanel = panel;
    }
    if (d.interrupted) box.append(node('p', ui("服务重启后此运行已中断，请创建新任务。")));
    const members = node('div', undefined, 'team-members');
    for (const role of d.run.roles) { const b = node('button', ui("{0} · 查看记忆",[role.role]), 'secondary'); b.onclick = () => showMemory(id, role); members.append(b); } box.append(members);
    const steps = node('div', undefined, 'steps');
    steps.classList.add('task-graph');
    const taskNames=Object.fromEntries(d.tasks.map(t=>[t.task_id,t.title]));
    for (const t of d.tasks) {
      const card=node('div',undefined,`step task-${t.state}`);
      card.append(node('b',ui(t.title)),node('div',names[t.owner_id]||t.owner_id),node('span',ui(states[t.state]||t.state),'badge'));
      if(t.parent_task_id)card.append(node('small',ui('委派来源：{0}',[taskNames[t.parent_task_id]||t.parent_task_id])));
      if(t.dependencies.length)card.append(node('small',ui('依赖：{0}',[t.dependencies.map(id=>taskNames[id]||id).join(' → ')])));
      if(t.acceptance_criteria){const criteria=node('details');criteria.append(node('summary',ui('验收条件')),node('p',t.acceptance_criteria));card.append(criteria);}
      const judged=d.evaluation?.criteria?.find(c=>c.id===t.task_id);
      if(judged)card.append(node('small',ui(judged.passed?'独立评估：通过':'独立评估：未通过')),node('p',judged.reason));
      steps.append(card);
    }
    const pending = d.approvals.filter(a => a.state === 'pending');
    const question = pending.find(a => ['plan_feedback','human_feedback'].includes(a.action));
    for(const approval of pending.filter(a=>['file_delete','git_commit','git_push'].includes(a.action)))box.append(toolApprovalPanel(id,approval,d.tools||[],async()=>{detailSignature='';await loadDetail(true);await loadRuns();}));
    if(d.attachments?.length)box.append(node('p',uiMessage('输入文件：'+d.attachments.map(f=>f.path).join(' · '))));
    box.append(node('div', ui("团队讨论"), 'section-label'));
    for (const m of d.messages) bubble(box, ui('{0}{1}',[(names[m.sender_id] || (m.sender_id === 'human' ? ui('你 · Human') : m.sender_id))+(m.recipient_id?' → '+(names[m.recipient_id]||m.recipient_id):''),m.metadata?.partial ? ui(' · 未完成的部分输出') : '']), m.content, m.sender_id === 'human' ? 'user' : '');
    if (question) box.append(feedbackPanel(id, question));
    const acceptance = pending.find(a => a.action === 'accept_output'); if (acceptance) box.append(feedbackPanel(id, acceptance));
    const finals = d.artifacts.filter(a => a.agent_id === 'reviewer' && a.filename === 'final.md'); const latest = finals[finals.length - 1];
    const finalReady=d.tasks.every(t=>!t.required||t.state==='completed') && (d.tasks.at(-1)?.kind==='review'||(!d.tasks.some(t=>t.kind)&&d.tasks.at(-1)?.owner_id==='reviewer'));
    if (latest && finalReady) {
      const card = node('section', undefined, 'final-version'); card.append(node('h2', d.run.state === 'completed' ? ui("已接受的最终版本") : ui("最终版本")), node('p', ui("保留完整 Markdown 原文，可预览或下载。")));
      const b = node('button', ui("预览 / 下载最终 Markdown"));
      b.onclick = async () => { try { showText(ui("最终版本"), await artifact(id, latest), 'final.md'); } catch (error) { notice(error); } };
      card.append(b); box.append(card);
    }
    box.append(modelProgressPanel(d.activity,d.interrupted?'interrupted':d.run.state));
    if(failurePanel)box.append(failurePanel);
    box.append(node('div',ui('任务图与实际分工'),'section-label'),node('p',ui('按实际委派动态更新；流程完成与结果验收分别记录。'),'memory-note'),steps);
    box.append(node('div', ui("交付物与报告"), 'section-label'));
    for (const a of d.artifacts) {
      const b = node('button', ui("{0} · 预览 / 下载",[a.filename]), 'secondary');
      b.onclick = async () => { try { showText(a.filename, await artifact(id, a), a.filename); } catch (error) { notice(error); } };
      box.append(b, document.createTextNode(' '));
    }
    const report = node('button', ui("查看性能报告"), 'secondary');
    report.onclick = async () => { try { const r = await api(`/api/runs/${id}/report`); showText(ui("性能报告"), r.content, 'report.md'); } catch (error) { notice(error); } }; box.append(report);
    const executionRecords = node('section', undefined, 'execution-records');
    const events = node('details'); events.append(node('summary', ui("事件日志（最近 30 条）")));
    for (const e of d.events.slice(-30)) events.append(node('div', ui("{0}  {1}  {2}",[()=>new Date(e.occurred_at).toLocaleTimeString(UI.locale),names[e.actor_id] || e.actor_id,e.event_type]), 'event'));
    executionRecords.append(generatedFilesPanel(id), events, toolTraceView(d.tools||[]));
    box.append(executionRecords);
  } finally { polling = false; }
}
setInterval(() => { if (selectedRun && !$('team-view').hidden) loadDetail().catch(notice);if(selectedChatRun&&!$('chat-view').hidden)loadChatRunDetail().catch(notice); }, 3000);
const toolNames = {file_append:'追加文档片段',code_append:'追加代码片段',web_search:'互联网搜索',web_fetch:'读取网页',file_read:'读取文件',file_write:'生成文档',file_update:'更新文档',file_delete:'删除文件',code_write:'编写代码',code_test:'运行测试',code_execute:'执行代码',git_init:'初始化 Git',git_add:'暂存文件',git_status:'Git 状态',git_diff:'Git 差异',git_commit:'提交 commit',git_push:'推送 GitHub'};
function checkedTools(box) {return [...box.querySelectorAll('input:checked')].map(e=>e.value);}
function renderToolChoices(box, selected) {
  if(!box)return;box.replaceChildren();
  for(const tool of catalog) {
    const label=node('label',undefined,'tool-option');const check=node('input');check.type='checkbox';check.value=tool.name;check.checked=selected.includes(tool.name);check.disabled=!tool.available&&!check.checked;
    label.append(check,node('span',ui("{0} ({1}){2}{3}",[ui(toolNames[tool.name]||tool.name),tool.name,tool.requiresApproval?ui(' · 逐次审批'):'',tool.available?'':ui(' · 环境未就绪')])));setUI(label,'title',uiMessage(tool.requirement || ''));box.append(label);
  }
}
async function refreshTools() {
  const [tools,settings]=await Promise.all([api('/api/tools'),api('/api/tools/settings')]);catalog=tools;globalEnabled=settings.enabled;$('tool-catalog').replaceChildren();
  for(const tool of catalog){const card=node('article',undefined,'tool-card');card.append(node('h3',ui("{0} · {1}",[ui(toolNames[tool.name]),tool.name])),node('span',tool.available ? ui("环境可用") : ui("暂不可用"),'badge'),node('p',uiMessage(tool.requirement || (tool.requiresApproval?'真实调用时需要人类批准。':'模型可在勾选后按需调用。'))));$('tool-catalog').append(card);}
  renderToolChoices($('global-tool-choices'),globalEnabled);
  $('tool-call-limit').value=settings.limits?.max_calls || 32; $('tool-round-limit').value=settings.limits?.max_rounds || 12;
}
$('refresh-tools').onclick=()=>refreshTools().catch(notice);
$('chat-global-tools').onclick=()=>document.querySelector('[data-view="tools"]').click();
$('global-tools-form').onsubmit=async e=>{
  e.preventDefault();$('save-global-tools').disabled=true;
  try{const settings=await api('/api/tools/settings',{enabled:checkedTools($('global-tool-choices')),limits:{max_calls:Number($('tool-call-limit').value),max_rounds:Number($('tool-round-limit').value)}});globalEnabled=settings.enabled;setUI($('global-tools-result'),"textContent",ui("全局工具设置已保存，统一应用于所有单聊与团队任务。"));}
  catch(error){setUI($('global-tools-result'),'textContent',uiMessage(error.message));}
  finally{$('save-global-tools').disabled=false;}
};
$('sync-memory').onclick=async()=>{const b=$('sync-memory');b.disabled=true;try{const result=await api('/api/memory/sync',{});setUI($('sync-memory-result'),"textContent",ui("已保存 {0} 条已通过模型审核和人类验收的历史经验；未调用模型。",[result.count]));}catch(error){notice(error);}finally{b.disabled=false;}};
function populateChatTeams() {
  const selected=$('chat-team').value;$('chat-team').replaceChildren();const standalone=node('option',ui("独立聊天（默认角色）"));standalone.value='direct-chat';$('chat-team').append(standalone);
  for(const profile of savedTeams){const option=node('option',profile.team_id);option.value=profile.team_id;$('chat-team').append(option);}
  if(savedTeams.some(p=>p.team_id===selected))$('chat-team').value=selected;
  renderChatRoles();
}
function renderChatRoles() {
  chatRoles=savedTeams.find(p=>p.team_id===$('chat-team').value)?.roles || roles;
  if(!chatRoles.some(r=>r.agent_id===agent))agent=chatRoles[0]?.agent_id || 'coordinator';
  $('roles').replaceChildren();
  for(const role of chatRoles){const b=node('button',undefined,'role');b.dataset.agent=role.agent_id;b.append(node('strong',role.role),node('small',ui(descriptions[role.agent_id])));b.onclick=()=>{agent=role.agent_id;renderChat();controls();};$('roles').append(b);}
  renderChat();controls();
}
$('chat-team').onchange=renderChatRoles;
$('chat-memory').onclick=()=>{const role=chatRoles.find(r=>r.agent_id===agent);if(role)showMemory(null,role,$('chat-team').value);};
function renderUploads(scope){const box=$(scope+'-uploads');box.replaceChildren();for(const file of pendingUploads[scope]){const chip=node('span',undefined,'upload-chip');const remove=node('button','×','secondary');remove.type='button';setUI(remove,'aria-label',uiMessage('移除 '+file.name));remove.onclick=()=>{pendingUploads[scope]=pendingUploads[scope].filter(f=>f.id!==file.id);renderUploads(scope);};chip.append(node('span',ui("{0} ({1} bytes)",[file.name,file.bytes])),remove);box.append(chip);}}
for(const scope of ['chat','team'])$(scope+'-upload').onchange=async e=>{
  const input=e.target;input.disabled=true;uploadBusy[scope]=true;controls();teamSummary();
  try{for(const file of input.files){if(pendingUploads[scope].length>=5)throw Error('每次最多上传 5 个文件。');if(file.size>1048576)throw Error('单个文件不能超过 1 MiB。');const saved=await api('/api/upload',{name:file.name,content:await file.text()});pendingUploads[scope].push(saved);renderUploads(scope);}
  }catch(error){notice(error);}finally{input.value='';input.disabled=false;uploadBusy[scope]=false;controls();teamSummary();}
};
function toolTraceView(traces) {
  const panel=node('details',undefined,'tool-traces');panel.open=Boolean(traces.length);panel.append(node('summary',ui("模型工具调用记录（{0}）",[traces.length])));
  if(!traces.length)panel.append(node('p',ui("尚无模型工具调用记录。勾选工具不会强制模型调用。")));
  for(const trace of traces){const entry=node('details',undefined,'tool-trace');entry.append(node('summary',ui("{0} · {1} · {2}",[trace.name,ui(trace.status),()=>new Date(trace.at).toLocaleTimeString(UI.locale)])),node('pre',JSON.stringify({input:trace.input,status:trace.status,output:trace.output,error:trace.error},null,2)));panel.append(entry);}
  return panel;
}
function toolApprovalPanel(runId,approval,traces,onUpdated) {
  const panel=node('section',undefined,'approval');const trace=traces.find(t=>t.approvalId===approval.approval_id);
  panel.append(node('h2',ui("工具执行待批准：{0}",[approval.action])),node('p',ui("此操作尚未执行。批准仅授权下面这一次操作，拒绝会停止当前任务。")),node('pre',JSON.stringify(trace?.input || {},null,2)));
  for(const [decision,title] of [['approved','批准这次操作'],['rejected','拒绝并停止']]){const b=node('button',ui(title),decision==='rejected'?'secondary':'');b.type='button';b.onclick=async()=>{b.disabled=true;try{const result=await api(`/api/runs/${runId}/tool-approval`,{id:approval.approval_id,decision});await onUpdated(result);}catch(error){notice(error);}finally{b.disabled=false;}};panel.append(b);}
  return panel;
}
function renderChatActivity(){
  const box=$('chat-activity');box.replaceChildren();$('chat-tool-records').replaceChildren();const key=historyKey(), currentAgent=agent;const run=chatExecutions.get(key);if(!run)return;
  const records=node('section',undefined,'execution-records');
  const events=node('details');events.append(node('summary',ui('事件日志（最近 30 条）')));
  events.addEventListener('toggle',async()=>{
    if(!events.open)return;
    for(const child of [...events.children].slice(1))child.remove();
    try{
      const detail=await api(`/api/runs/${run.run_id}`);
      const names=Object.fromEntries(detail.run.roles.map(role=>[role.agent_id,role.role]));
      for(const event of detail.events.slice(-30))events.append(node('div',ui('{0} {1} {2}',[()=>new Date(event.occurred_at).toLocaleTimeString(UI.locale),names[event.actor_id]||event.actor_id,event.event_type]),'event'));
    }catch(error){events.append(node('p',error.message));}
  });
  records.append(generatedFilesPanel(run.run_id),events,toolTraceView(run.tools||[]));
  $('chat-tool-records').append(records);
  for(const approval of (run.approvals||[]).filter(a=>a.state==='pending'&&a.action==='human_feedback'))box.append(feedbackPanel(run.run_id,approval));
  for(const approval of (run.approvals||[]).filter(a=>a.state==='pending'&&['file_delete','git_commit','git_push'].includes(a.action)))box.append(toolApprovalPanel(run.run_id,approval,run.tools||[],async result=>{
    const updated={...run,...result};chatExecutions.set(key,updated);
    const reply=result.messages?.filter(m=>m.sender_id===currentAgent&&m.recipient_id==='human').at(-1)?.content;
    if(reply)histories[key]=[...(histories[key]||[]),{role:'assistant',content:reply}];
    if(updated.state==='failed')notice('工具操作被拒绝或执行失败，未记录为成功。');renderChat();controls();
  }));
}
let settingsProvider = 'hkgai';
const presets = {
  hkust: {endpoint:'https://hkust.azure-api.net/hkust-genai/v1', model:'deepseek/deepseek-v4-pro', auth:'api-key'},
  hkgai: {endpoint:'https://api1.hkgai.net/v1', model:'', auth:'authorization'},
  deepseek: {endpoint:'https://api.deepseek.com', model:'deepseek-chat', auth:'authorization'},
  custom: {endpoint:'', model:'', auth:'authorization'},
};
function updateConnection(c) {
  $('model').textContent = `${c.model} · ${c.endpoint}`;
  settingsProvider = c.provider === 'deepseek' ? 'deepseek' : 'hkgai';
  const preset = c.endpoint === 'hkust.azure-api.net' ? 'hkust' : c.provider === 'deepseek' ? 'deepseek' : c.endpoint === 'api1.hkgai.net' ? 'hkgai' : c.provider === 'fake' ? 'hkust' : 'custom';
  $('connection-preset').value = preset;
  $('connection-endpoint').value = c.endpointUrl || presets[preset].endpoint;
  $('connection-model').value = c.provider === 'fake' ? presets[preset].model : c.model;
  $('connection-auth').value = c.provider === 'fake' ? presets[preset].auth : c.auth;
  $('connection-key').value = '';
  setUI($('connection-key'),"placeholder",c.hasKey ? ui("已配置，留空保留当前密钥") : ui("请输入 API Key"));
  setUI($('key-state'),"textContent",c.hasKey ? ui("密钥已配置，不会回传到浏览器。更换地址或认证方式时需重新输入。") : ui("尚未配置密钥。"));
}
$('connection-preset').onchange = () => {
  const id = $('connection-preset').value, p = presets[id];
  settingsProvider = id === 'deepseek' ? 'deepseek' : 'hkgai';
  $('connection-endpoint').value = p.endpoint; $('connection-model').value = p.model; $('connection-auth').value = p.auth;
  $('connection-key').value = ''; setUI($('connection-key'),"placeholder",ui("请为此服务输入 API Key"));
  $('connection-result').textContent = ''; setUI($('key-state'),"textContent",ui("切换服务时请重新输入密钥。"));
};
function connectionInput() {
  return {provider:settingsProvider, endpoint:$('connection-endpoint').value.trim(), model:$('connection-model').value.trim(), auth:$('connection-auth').value, apiKey:$('connection-key').value};
}
function settingsBusy(value) {
  for (const element of $('connection-form').elements) element.disabled = value;
}
async function submitConnection(test) {
  if (!$('connection-form').reportValidity()) return;
  const input = connectionInput(); settingsBusy(true); setUI($('connection-result'),"textContent",test ? ui("正在测试连接…") : ui("正在保存…"));
  try {
    const result = await api(test ? '/api/config/test' : '/api/config', input);
    if (test) setUI($('connection-result'),'textContent',uiMessage(result.message));
    else {
      updateConnection(result); histories = {}; renderChat(); $('notice').hidden = true;
      setUI($('connection-result'),"textContent",ui("连接已保存，聊天和后续团队执行将使用此配置。"));
    }
  } catch (error) { setUI($('connection-result'),'textContent',uiMessage(error.message)); }
  finally { settingsBusy(false); }
}
$('connection-form').onsubmit = e => { e.preventDefault(); submitConnection(false); };
$('test-connection').onclick = () => submitConnection(true);
$('clear-connection').onclick = async () => {
  settingsBusy(true);
  try {
    const result = await api('/api/config/clear', {}); updateConnection(result); histories = {}; renderChat();
    setUI($('connection-result'),"textContent",ui("已清除当前连接，切回 fake 离线演示。")); notice('当前为 fake 模型，仅演示流程。可在模型连接页配置真实模型。');
  } catch (error) { setUI($('connection-result'),'textContent',uiMessage(error.message)); }
  finally { settingsBusy(false); }
};
(async () => {
  try {
    const c = await api('/api/config'); roles = c.roles; updateConnection(c);
    await refreshTools();
    renderChatRoles();
    buildAgentEditors(); await loadTeams(); await loadChatRuns(); if (c.provider === 'fake') notice('当前为 fake 模型，仅演示流程。请在“模型连接”中配置真实模型。'); controls(); renderChat();
  } catch (error) { notice(error); setUI($('model'),"textContent",ui("连接失败")); }
})();

function generatedFilesPanel(runId) {
  const panel=node('details');panel.append(node('summary',ui('生成的文件 · 下载 .md / .txt')));
  panel.addEventListener('toggle',async()=>{
    if(!panel.open)return;
    for(const child of [...panel.children].slice(1))child.remove();
    try {
      const files=await api(`/api/runs/${runId}/files`);
      if(!panel.open)return;
      if(!files.length)panel.append(node('p',ui('暂无生成的文本文件。')));
      for(const file of files){
        const button=node('button',`${file.agent} / ${file.path} · 下载`,'secondary');
        button.onclick=async()=>{try{const result=await api(`/api/runs/${runId}/files?agent=${encodeURIComponent(file.agent)}&path=${encodeURIComponent(file.path)}`);download(result.content,result.filename);}catch(error){notice(error);}};
        panel.append(button);
      }
    }catch(error){panel.append(node('p',error.message));}
  });
  return panel;
}

function modelProgressPanel(activity, state='running') {
  const panel=node('p',undefined,'model-progress');
  if(!activity){panel.hidden=true;return panel;}
  const active=activity.status==='running'&&state==='running';
  const labels={waiting:'正在等待模型回复',retrying:'模型请求重试中',continuing:'正在续写未完成的正文',summarizing:'正在生成简短收尾',tool:'正在执行工具'};
  panel.append(node('span',active?ui(labels[activity.phase]||'正在等待模型回复'):ui('最近一次请求')));
  if(activity.tool_name)panel.append(node('span',` · ${activity.tool_name}`));
  if(activity.attempt)panel.append(node('span',ui(' · 第 {0} 次重试',[activity.attempt])));
  const elapsed=node('span');elapsed.dataset.elapsedStart=activity.started_at;elapsed.dataset.elapsedEnd=active?'':activity.finished_at||activity.started_at;
  panel.append(elapsed);updateModelElapsed(panel);return panel;
}
function updateModelElapsed(parent=document){
  for(const element of parent.querySelectorAll('[data-elapsed-start]')){
    const end=element.dataset.elapsedEnd?Date.parse(element.dataset.elapsedEnd):Date.now();
    const seconds=Math.max(0,Math.floor((end-Date.parse(element.dataset.elapsedStart))/1000));
    setUI(element,'textContent',ui(' · 已用时 {0} 秒',[seconds]));
  }
}
let activityPolling=false;
setInterval(()=>{
  updateModelElapsed();
  if(!busy||activityPolling)return;
  activityPolling=true;
  const key=historyKey();
  api(`/api/chat/activity?team=${encodeURIComponent($('chat-team').value||'direct-chat')}&agent=${encodeURIComponent(agent)}`).then(result=>{
    if(!busy||key!==historyKey()||!result?.activity)return;
    const box=$('chat-activity');box.querySelector('.model-progress')?.remove();box.prepend(modelProgressPanel(result.activity));
  }).catch(()=>{}).finally(()=>{activityPolling=false;});
},1000);
