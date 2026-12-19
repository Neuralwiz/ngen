/**
 * Isolated WebAgent human-takeover UI. Uses the existing journaled AgentCollective
 * APIs; operator reports remain unverified until independent verification.
 */
export function canTakeOverTask(task, now = Date.now()) {
  return !!task && (task.state === "queued" ||
    (task.state === "leased" && Number.isFinite(task.leaseExpiresAt) && task.leaseExpiresAt <= now));
}
export function createOperatorHandoffPacket({ workId, task, report = "", createdAt = new Date().toISOString() } = {}) {
  if (typeof workId !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(workId)) throw new TypeError("Invalid handoff work ID");
  if (!task || typeof task.taskId !== "string" || typeof task.title !== "string") throw new TypeError("A task identity and title are required");
  if (typeof report !== "string" || report.length > 8000) throw new TypeError("Invalid handoff report");
  return Object.freeze({
    protocol: "ngen.operator-handoff.v1", workId,
    task: Object.freeze({ taskId: task.taskId, title: task.title, state: task.state,
      requiredCapabilities: Array.isArray(task.requiredCapabilities) ? task.requiredCapabilities.slice(0,32) : [],
      dependencies: Array.isArray(task.dependencies) ? task.dependencies.slice(0,32) : [] }),
    report, trust: "operator-authored-unverified", verification: "required", createdAt,
  });
}
export function projectWorkStatus(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || typeof snapshot.status !== "string") return { state: "unknown", label: "Status unknown" };
  const status=snapshot.status;
  if(snapshot.source?.kind==="connection"&&snapshot.source?.provider==="github"){
    if(status==="COMPLETED"&&snapshot.connection?.provider==="github")return {state:"verified",label:"GitHub connected"};
    if(status==="AWAITING_CONNECTION")return {state:"waiting",label:"Waiting for GitHub approval"};
    return {state:"unknown",label:"GitHub connection needs review"};
  }
  if(status==="SOURCE_INSPECTED"){
    const verified=snapshot.integrity?.valid===true&&snapshot.source?.inspection?.verificationStatus==="PASS"&&snapshot.source?.inspection?.evidenceReadBackVerified===true;
    return verified?{state:"verified",label:"Inspection verified"}:{state:"unknown",label:"Inspection reported · proof incomplete"};
  }
  if(status==="COMPLETED"&&snapshot.verdict==="PASS"&&snapshot.integrity?.valid===true)return {state:"verified",label:"Verified complete"};
  if(status==="COMPLETED")return {state:"reported",label:"Completed · verification not confirmed"};
  if(["WAITING_OWNER","AWAITING_APPROVAL","AWAITING_EXECUTION_APPROVAL"].includes(status))return {state:"waiting",label:"Waiting on you"};
  if(["RUNNING","APPROVED_STARTING","EXECUTION_APPROVED_STARTING"].includes(status))return {state:"running",label:"In progress"};
  if(["OUTCOME_UNKNOWN","INCONCLUSIVE","STREAM_TIMEOUT"].includes(status))return {state:"unknown",label:"Needs review"};
  if(["FAILED","START_FAILED","SOURCE_INSPECTION_FAILED"].includes(status))return {state:"failed",label:"Failed"};
  if(["CANCELLED","CANCELLED_BY_OWNER"].includes(status))return {state:"cancelled",label:"Cancelled"};
  return {state:"unknown",label:"Unrecognized state"};
}
export function projectWorkEvents(events) {
  const labels={"browser.session.started":"Browser session started","browser.handoff.requested":"Human browser takeover requested","browser.handoff.returned":"Browser control returned","browser.handoff.blocked":"Human step needs review","browser.session.closed":"Browser session closed","browser.session.failed":"Browser session failed","browser.page.observed":"Browser page observed","work.created":"Work created","work.approval_requested":"Approval requested","work.approved":"Approval accepted","work.started":"Execution started","work.completed":"Work completed","work.inconclusive":"Work ended inconclusively","work.waiting_owner":"Waiting for owner","work.failed":"Work failed","work.cancelled":"Work cancelled","source.inspection.started":"Source inspection started","source.inspection.completed":"Source inspection completed","source.inspection.failed":"Source inspection failed","execution.approval_requested":"Execution approval requested","execution.approved":"Execution approval accepted","agent.registered":"Operator or agent registered","agent.task.created":"Delegated task created","agent.task.leased":"Task lease acquired","agent.task.settled":"Task report submitted","agent.message.sent":"Handoff message sent"};
  labels["connection.required"]="GitHub connection required";labels["connection.started"]="GitHub connection started";labels["connection.completed"]="GitHub connected";
  const seen=new Set();
  return (Array.isArray(events)?events:[]).filter(e=>e&&Number.isSafeInteger(e.sequence)&&typeof e.type==="string"&&labels[e.type]&&!seen.has(e.sequence)&&seen.add(e.sequence)).slice(-8).map(e=>({sequence:e.sequence,label:labels[e.type],at:typeof e.at==="string"?e.at:null}));
}
export const WEBAGENT_CONTROL_HTML = `<section class="handoff-module" id="handoff-module" aria-labelledby="handoff-title">
  <div class="handoff-heading"><div><div class="handoff-eyebrow">HUMAN + AGENT CONTROL</div><h3 id="handoff-title">Takeover &amp; handoff</h3></div><button class="handoff-refresh" id="handoff-refresh" type="button" aria-label="Refresh delegated tasks">↻</button></div>
  <div class="handoff-summary" id="handoff-summary" role="status">Waiting for an active Work session.</div>
  <section class="browser-session" id="browser-session" aria-labelledby="browser-session-title">
    <div class="browser-session-heading"><div><div class="handoff-eyebrow">CLOUDFLARE BROWSER RUN</div><h4 id="browser-session-title">Live browser handoff</h4></div><span class="browser-session-provider">SAME SESSION</span></div>
    <div id="browser-manual-controls">
      <label class="browser-session-label" for="browser-url">Website URL</label>
      <input id="browser-url" type="url" inputmode="url" autocomplete="url" placeholder="https://example.com" maxlength="2048">
      <label class="browser-session-label" for="browser-allowed-domains">Additional allowed hostnames (optional)</label>
      <input id="browser-allowed-domains" type="text" maxlength="2048" placeholder="login.example.com, *.example.net">
      <label class="browser-session-label" for="browser-instructions">What needs your attention?</label>
      <input id="browser-instructions" type="text" maxlength="500" placeholder="Sign in, complete MFA, or inspect a page…">
      <div class="browser-session-actions"><button id="browser-start" type="button" class="browser-primary">Start browser</button></div>
    </div>
    <div class="browser-session-actions">
      <button id="browser-takeover" type="button" class="browser-secondary" hidden>Take over live browser</button>
      <a id="browser-live-link" href="#" target="_blank" rel="noopener noreferrer" hidden>Open live browser ↗</a>
      <button id="browser-return" type="button" class="browser-primary" hidden>I’m done — return to NGEN</button>
      <button id="browser-blocked" type="button" class="browser-secondary" hidden>Couldn’t complete</button>
      <button id="browser-close" type="button" class="browser-secondary" hidden>Close browser</button>
      <button id="browser-inspect" type="button" class="browser-secondary" hidden>Inspect current page</button>
    </div>
    <div class="browser-session-status" id="browser-session-status" role="status">Start a Work session to attach a real browser.</div>
    <pre class="browser-inspection" id="browser-inspection" hidden></pre>
    <p class="browser-session-note" id="browser-session-note">This starts an isolated browser for this Work; it does not run agent steps by itself. Only explicitly allowed HTTPS hostnames are reachable. Choose Done or Failed in Live View first, then confirm the same outcome here. Your return is not proof.</p>
  </section>
  <div class="handoff-work-state" id="handoff-work-state"><div class="handoff-work-state-top"><span>WORK STATUS</span><b id="handoff-work-label">No active work</b></div><p id="handoff-work-detail">A task is not marked complete until runtime status and evidence support that conclusion.</p><div class="handoff-work-events" id="handoff-work-events"></div></div>
  <div class="handoff-task-list" id="handoff-task-list"><div class="handoff-empty">Delegated tasks appear here when the runtime creates them.</div></div>
  <div class="handoff-active" id="handoff-active" hidden>
    <div class="handoff-active-top"><span class="handoff-live-dot"></span><b id="handoff-active-title">Human takeover active</b><span id="handoff-lease-clock"></span></div>
    <p id="handoff-active-copy">You hold the current task lease. Add a concise report before handing the result back.</p>
    <label class="handoff-report-label" for="handoff-report">What did you do / discover?</label>
    <textarea id="handoff-report" maxlength="8000" rows="4" placeholder="Summarize changes, findings, files touched, blockers and next steps…"></textarea>
    <div class="handoff-active-actions"><button id="handoff-copy" type="button" class="handoff-secondary">Copy handoff brief</button><button id="handoff-complete" type="button" class="handoff-primary">Submit as complete</button><button id="handoff-inconclusive" type="button" class="handoff-secondary">Needs more work</button></div>
    <div class="handoff-trust-note">Submission is journaled as an operator report — not independent verification or proof of completion.</div>
  </div>
  <div class="handoff-footnote">Takeovers use fenced runtime leases. Active leases are never silently stolen; expired leases can be reclaimed.</div>
</section>`;
export const WEBAGENT_CONTROL_CSS = `
.handoff-module{margin:0 0 16px;padding:15px;border:1px solid #3b4637;border-radius:13px;background:linear-gradient(145deg,#1b211a,#151a14);color:#e6ecdf}
.handoff-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}.handoff-eyebrow{font-size:8px;letter-spacing:.16em;color:#a6b69b;font-weight:700}
.handoff-heading h3{margin:5px 0 0;font-size:15px;font-weight:570;letter-spacing:-.025em}.handoff-refresh{width:29px;height:29px;border:1px solid #46513f;border-radius:8px;background:#ffffff06;color:#dce5d4;font-size:17px}
.handoff-summary{margin:12px 0 10px;color:#a9b5a1;font-size:10px;line-height:1.55}.handoff-task-list{display:grid;gap:7px}
.browser-session{margin:12px 0;padding:12px;border:1px solid #39483a;border-radius:10px;background:linear-gradient(145deg,#131a13,#101510)}
.browser-session-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}.browser-session-heading h4{margin:4px 0 0;font-size:12px;font-weight:600;letter-spacing:-.02em}
.browser-session-provider{padding:4px 6px;border:1px solid #40513d;border-radius:5px;color:#aab99f;font-size:7px;letter-spacing:.1em}
.browser-session-label{display:block;margin:9px 0 5px;color:#c5d0bd;font-size:9px;font-weight:600}
#browser-url,#browser-instructions,#browser-allowed-domains{display:block;width:100%;min-height:34px;padding:8px 9px;border:1px solid #3c4938;border-radius:7px;background:#0d120d;color:#e8eee2;font:10px/1.5 system-ui,sans-serif;outline:none}
#browser-url:focus,#browser-instructions:focus,#browser-allowed-domains:focus{border-color:#9bb28b;box-shadow:0 0 0 2px #9bb28b22}
.browser-session-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.browser-session-actions button{min-height:31px;padding:0 10px;border:1px solid #63775a;border-radius:7px;background:#d7e2ce;color:#172016;font-size:9px;font-weight:650}
.browser-session-actions .browser-secondary{background:transparent;color:#d2ddca}.browser-session-actions button:disabled{opacity:.45}
.browser-session-actions a{align-self:center;color:#c7d9bb;font-size:9px;text-decoration:underline}
.browser-session-status{margin-top:9px;color:#b1bea8;font-size:9px;line-height:1.5}.browser-session-status[data-state="error"]{color:#e2a39b}.browser-session-status[data-state="verified"]{color:#b7d4a6}
.browser-session-note{margin:8px 0 0;color:#84917f;font-size:8px;line-height:1.55}.browser-inspection{max-height:220px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;margin:9px 0 0;padding:9px;border:1px solid #39483a;border-radius:7px;background:#0b100b;color:#cbd6c4;font:8px/1.5 ui-monospace,monospace}

.handoff-work-state{margin:10px 0;padding:10px;border:1px solid #394333;border-radius:9px;background:#11160f}.handoff-work-state-top{display:flex;align-items:center;justify-content:space-between;gap:8px}.handoff-work-state-top span{font-size:8px;letter-spacing:.1em;color:#9eae94}.handoff-work-state-top b{font-size:9px;color:#dce7d4}.handoff-work-state p{margin:7px 0 0;color:#9ca995;font-size:9px;line-height:1.55}.handoff-work-events{display:grid;gap:4px;margin-top:8px}.handoff-work-event{display:flex;justify-content:space-between;gap:8px;color:#9ba795;font-size:8px;line-height:1.45}.handoff-work-event span:last-child{flex:none;color:#71806a;font-variant-numeric:tabular-nums}.handoff-work-state[data-state="verified"]{border-color:#647a55}.handoff-work-state[data-state="failed"]{border-color:#79534c}.handoff-task{padding:10px;border:1px solid #394333;border-radius:9px;background:#11160f}.handoff-task-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
.handoff-task-title{font-size:11px;font-weight:600;line-height:1.4;overflow-wrap:anywhere}.handoff-task-state{flex:none;color:#a8b79c;font-size:8px;letter-spacing:.08em;text-transform:uppercase}
.handoff-task-meta{margin-top:5px;color:#899684;font-size:9px;line-height:1.5}.handoff-task-actions{display:flex;gap:6px;margin-top:8px}
.handoff-task-actions button,.handoff-active-actions button{min-height:30px;padding:0 9px;border:1px solid #66765b;border-radius:7px;background:#d7e2ce;color:#172016;font-size:9px;font-weight:650}
.handoff-task-actions button:disabled,.handoff-active-actions button:disabled{opacity:.45}
.handoff-empty{padding:12px;border:1px dashed #3c4738;border-radius:9px;color:#879381;font-size:10px;line-height:1.6}
.handoff-active{margin-top:12px;padding:12px;border:1px solid #697d5d;border-radius:10px;background:#20291d}.handoff-active-top{display:flex;align-items:center;gap:7px;flex-wrap:wrap;font-size:10px}
.handoff-live-dot{width:7px;height:7px;border-radius:50%;background:#a6d18d;box-shadow:0 0 0 3px #a6d18d20}
#handoff-lease-clock{margin-left:auto;color:#b8c5ae;font-variant-numeric:tabular-nums}.handoff-active p{margin:8px 0 12px;color:#aebaa5;font-size:10px;line-height:1.55}
.handoff-report-label{display:block;margin-bottom:6px;color:#cbd6c3;font-size:9px;font-weight:600}
#handoff-report{display:block;width:100%;min-height:82px;resize:vertical;padding:9px;border:1px solid #4b5a43;border-radius:8px;background:#11170f;color:#e8eee2;font:10px/1.6 system-ui,sans-serif;outline:none}
#handoff-report:focus{border-color:#a6bd94;box-shadow:0 0 0 2px #a6bd9422}.handoff-active-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}
.handoff-active-actions .handoff-secondary{background:transparent;color:#d2ddca}.handoff-trust-note{margin-top:9px;color:#9da991;font-size:8px;line-height:1.55}
.handoff-footnote{margin-top:11px;color:#879381;font-size:8px;line-height:1.55}
.ngen-connection-mode #handoff-refresh,.ngen-connection-mode #browser-manual-controls,.ngen-connection-mode #browser-live-link,.ngen-connection-mode #browser-blocked,.ngen-connection-mode #browser-inspect,.ngen-connection-mode #handoff-task-list,.ngen-connection-mode #handoff-active,.ngen-connection-mode .handoff-footnote{display:none!important}.ngen-connection-mode #handoff-title{font-size:14px}.ngen-connection-mode .browser-session{margin-top:10px}
@media(max-width:760px){.handoff-module{padding:13px}.handoff-active-actions button{flex:1}}
`;
export const WEBAGENT_CONTROL_JS = `
(() => {
  const panel = document.getElementById('activity-panel');
  if (!panel) return;
  let moduleNode = document.getElementById('handoff-module');
  if (!moduleNode) {
    const holder = document.createElement('div'); holder.innerHTML = ${JSON.stringify(WEBAGENT_CONTROL_HTML)};
    moduleNode = holder.firstElementChild;
    const proof = panel.querySelector('.proof-card');
    if (proof) panel.insertBefore(moduleNode, proof); else panel.append(moduleNode);
  }
  const $ = (id) => document.getElementById(id);
  const taskList = $('handoff-task-list'), summary = $('handoff-summary'), active = $('handoff-active');
  let workId = sessionStorage.getItem('ngen.activeWorkId') || '', tasks = [], activeLease = null, busy = false, connectionMode = false;
  const operatorId = sessionStorage.getItem('ngen.operatorAgentId') || ('operator-' + crypto.randomUUID());
  sessionStorage.setItem('ngen.operatorAgentId', operatorId);
  const endpoint = (suffix) => '/api/work/' + encodeURIComponent(workId) + '/agents' + (suffix ? '/' + suffix : '');
  const leaseKey = (taskId) => 'ngen.operatorLease.' + workId + '.' + taskId;
  function switchWorkId(next) {
    if (typeof next !== 'string' || !next) return;
    if (workId && workId !== next) { activeLease = null; active.hidden = true; tasks = []; taskList.replaceChildren(); browserLiveViewUrl = ''; browserLiveViewExpiresAt = 0; $('browser-inspection').hidden = true; $('browser-inspection').textContent = ''; }
    if (!String(next).startsWith('connection-github-')) { connectionMode = false; document.body.classList.remove('ngen-connection-mode'); }
    workId = next; sessionStorage.setItem('ngen.activeWorkId', workId);
  }
  function message(value, error) { summary.textContent = value; summary.style.color = error ? '#e2a39b' : ''; }
  async function api(url, options = {}) {
    const response = await window.fetch(url, { cache: 'no-store', credentials: 'same-origin', ...options,
      headers: { ...(options.headers || {}), ...(options.body ? { 'content-type': 'application/json' } : {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || data.reason || 'runtime_request_failed_' + response.status);
    return data;
  }
  const browserEndpoint = (action) => '/api/work/' + encodeURIComponent(workId) + '/browser/' + action;
  let browserLiveViewUrl = '', browserLiveViewExpiresAt = 0;
  function browserMessage(value, state) {
    const node = $('browser-session-status');
    node.textContent = value;
    node.dataset.state = state || 'normal';
  }
  function renderBrowserState(data) {
    const state = data.state || 'UNKNOWN';
    const activeSession = !['IDLE', 'CLOSED', 'EXPIRED', 'FAILED'].includes(state);
    $('browser-start').hidden = activeSession;
    $('browser-url').disabled = activeSession;
    $('browser-instructions').disabled = activeSession;
    $('browser-takeover').hidden = !['RUNNING', 'OPERATOR_RETURNED'].includes(state);
    $('browser-return').hidden = state !== 'WAITING_FOR_HUMAN';
    $('browser-blocked').hidden = connectionMode || state !== 'WAITING_FOR_HUMAN';
    $('browser-close').hidden = !activeSession;
    $('browser-inspect').hidden = connectionMode || !activeSession;
    $('browser-live-link').hidden = connectionMode || !browserLiveViewUrl || !['RUNNING', 'WAITING_FOR_HUMAN'].includes(state);
    $('browser-live-link').href = browserLiveViewUrl || '#';
    const labels = {
      IDLE: 'No browser session is attached to this Work.',
      RUNNING: 'Browser ready · ' + (data.hostname || 'allowlisted host') + ' · take over when you need to intervene.',
      WAITING_FOR_HUMAN: 'Cloudflare handoff active · finish in Live View, then return here.',
      OPERATOR_RETURNED: 'You returned control · same browser session preserved · independent verification pending.',
      NEEDS_REVIEW: 'Human step was not completed · browser session preserved for review.',
      CLOSING: 'Closing browser session · waiting for Cloudflare to confirm shutdown.',
      CLOSED: 'Browser session closed and closure verified.',
      EXPIRED: 'Browser session expired. Start a new session if needed.',
      FAILED: 'Browser session failed to start. No active session is claimed.'
    };
    browserMessage(labels[state] || 'Browser state unavailable. No success is assumed.', state === 'OPERATOR_RETURNED' ? 'verified' : (state === 'FAILED' ? 'error' : 'normal'));
    if (data.targetTitle) $('browser-session-status').textContent += ' Page: ' + data.targetTitle;
  }
  async function refreshBrowser() {
    if (!workId) { browserMessage('Start a Work session to attach a real browser.'); return; }
    try {
      const data = await api(browserEndpoint('status'));
      if (['IDLE', 'CLOSED', 'EXPIRED', 'FAILED'].includes(data.state)) {
        browserLiveViewUrl = ''; browserLiveViewExpiresAt = 0;
      } else if (!browserLiveViewUrl || Date.now() >= browserLiveViewExpiresAt) {
        const view = await api(browserEndpoint('view'));
        browserLiveViewUrl = view.liveViewUrl || '';
        browserLiveViewExpiresAt = Date.now() + 240000;
      }
      renderBrowserState(data);
    } catch (error) {
      browserMessage('Browser status unavailable: ' + error.message, 'error');
    }
  }
  async function startBrowser() {
    if (!workId) { browserMessage('Start a Work session before opening Browser Run.', 'error'); return; }
    let url;
    try {
      url = new URL($('browser-url').value.trim());
      if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) throw new Error('Use a public HTTPS URL without credentials or a port.');
    } catch (error) { browserMessage(error.message || 'Enter a valid HTTPS URL.', 'error'); return; }
    const instructions = $('browser-instructions').value.trim();
    if (!instructions) { browserMessage('Describe what needs your attention before starting.', 'error'); $('browser-instructions').focus(); return; }
    $('browser-start').disabled = true;
    try {
      const data = await api(browserEndpoint('start'), { method: 'POST', body: JSON.stringify({
        url: url.toString(), allowedDomains: [...new Set([url.hostname.toLowerCase(), ...$('browser-allowed-domains').value.split(',').map(value => value.trim().toLowerCase()).filter(Boolean)])], instructions
      }) });
      browserLiveViewUrl = data.liveViewUrl || ''; browserLiveViewExpiresAt = Date.now() + 240000;
      renderBrowserState(data);
      browserMessage('Browser started · ' + url.hostname + ' is the only permitted host. Choose Take over when you need to interact.', 'normal');
    } catch (error) { browserMessage('Could not start browser: ' + error.message, 'error'); }
    finally { $('browser-start').disabled = false; }
  }
  async function takeOverBrowser() {
    const popup = window.open('about:blank', '_blank');
    if (popup) popup.opener = null;
    $('browser-takeover').disabled = true;
    try {
      const instructions = $('browser-instructions').value.trim() || 'Complete the requested human step, then return to NGEN.';
      const data = await api(browserEndpoint('handoff'), { method: 'POST', body: JSON.stringify({ instructions }) });
      browserLiveViewUrl = data.liveViewUrl || ''; browserLiveViewExpiresAt = Date.now() + 240000;
      renderBrowserState(data);
      if (popup && browserLiveViewUrl) popup.location.href = browserLiveViewUrl;
      else browserMessage('Live View is ready. Use Open live browser to continue.', 'normal');
    } catch (error) {
      if (popup) popup.close();
      browserMessage('Could not create a handoff: ' + error.message, 'error');
    } finally { $('browser-takeover').disabled = false; }
  }
  async function returnFromBrowser(outcome) {
    $('browser-return').disabled = true; $('browser-blocked').disabled = true;
    try {
      const data = await api(browserEndpoint('resume'), { method: 'POST', body: JSON.stringify({ outcome }) });
      renderBrowserState(data);
      browserMessage(data.message || 'Operator return recorded. Independent verification is still required.', outcome === 'done' ? 'verified' : 'normal');
      await refresh();
      window.dispatchEvent(new CustomEvent('ngen:browser-session-returned'));
    } catch (error) { browserMessage('Could not return browser control: ' + error.message, 'error'); }
    finally { $('browser-return').disabled = false; $('browser-blocked').disabled = false; }
  }
  async function closeBrowser() {
    $('browser-close').disabled = true;
    try {
      const data = await api(browserEndpoint('close'), { method: 'POST' });
      browserLiveViewUrl = ''; browserLiveViewExpiresAt = 0;
      renderBrowserState(data);
      if (!data.closureVerified) browserMessage('Close requested, but remote closure is not yet verified. The session remains reserved.', 'error');
      else window.dispatchEvent(new CustomEvent('ngen:browser-session-returned'));
    } catch (error) { browserMessage('Browser closure could not be verified: ' + error.message, 'error'); }
    finally { $('browser-close').disabled = false; }
  }
  async function inspectBrowser() {
    $('browser-inspect').disabled = true;
    try {
      const data = await api(browserEndpoint('inspect'), { method: 'POST', body: JSON.stringify({}) });
      const observation = data.observation;
      const view = {
        title: observation.title,
        url: observation.url,
        textSha256: observation.textSha256,
        trust: observation.trust,
        independentVerification: observation.independentVerification,
        pageText: observation.text,
        controls: observation.controls,
      };
      $('browser-inspection').textContent = JSON.stringify(view, null, 2);
      $('browser-inspection').hidden = false;
      browserMessage('Read-only page observation captured and journaled. Page content remains untrusted until independently checked.', 'normal');
      await refresh();
    } catch (error) { browserMessage('Page inspection failed: ' + error.message, 'error'); }
    finally { $('browser-inspect').disabled = false; }
  }
  function button(label, fn) { const b=document.createElement('button'); b.type='button'; b.textContent=label; b.addEventListener('click',fn); return b; }
  function render() {
    taskList.replaceChildren();
    if (!tasks.length) { const e=document.createElement('div'); e.className='handoff-empty'; e.textContent=workId?'No delegated tasks yet. They appear here when NGEN creates mission work.':'Start a Work session to connect human takeover.'; taskList.append(e); return; }
    for (const task of tasks) {
      const card=document.createElement('article'); card.className='handoff-task';
      const top=document.createElement('div'); top.className='handoff-task-top';
      const title=document.createElement('div'); title.className='handoff-task-title'; title.textContent=task.title || task.taskId;
      const state=document.createElement('span'); state.className='handoff-task-state';
      state.textContent=({queued:'READY',leased:'IN PROGRESS',completed:'REPORTED DONE',failed:'FAILED',inconclusive:'NEEDS REVIEW'})[task.state] || 'UNKNOWN';
      top.append(title,state); card.append(top);
      const meta=document.createElement('div'); meta.className='handoff-task-meta';
      meta.textContent=task.taskId + (task.leasedTo?' · held by '+task.leasedTo:'') + (task.leaseExpiresAt?' · lease '+(task.leaseExpiresAt<=Date.now()?'expired':'active'):'');
      card.append(meta);
      if (task.state==='completed') { const note=document.createElement('div'); note.className='handoff-task-meta'; note.textContent='Agent-reported complete. Independent verification remains separate.'; card.append(note); }
      const expired=task.state==='leased' && Number.isFinite(task.leaseExpiresAt) && task.leaseExpiresAt<=Date.now();
      if (task.state==='queued' || expired) { const actions=document.createElement('div'); actions.className='handoff-task-actions'; actions.append(button(expired?'Take over expired lease':'Take over task',()=>takeOver(task))); card.append(actions); }
      taskList.append(card);
    }
  }
  async function refresh() {
    if (!workId || busy) return;
    busy=true;
    try {
      const [agentResult,statusResult,eventResult]=await Promise.allSettled([
        api(endpoint(''),{}),
        api('/api/work/'+encodeURIComponent(workId)+'/status',{}),
        api('/api/work/'+encodeURIComponent(workId)+'/events',{})
      ]);
      if(agentResult.status==='fulfilled'){
        const snap=agentResult.value;tasks=Array.isArray(snap.tasks)?snap.tasks:[];
        if(!activeLease){for(const task of tasks){const saved=sessionStorage.getItem(leaseKey(task.taskId));if(saved){try{const lease=JSON.parse(saved);if(lease.expiresAt>Date.now()){activeLease=lease;$('handoff-active-title').textContent='You have taken over: '+task.title;$('handoff-active-copy').textContent='Your fenced lease is active. Submit a report to return the task to the runtime journal.';$('handoff-report').value='';active.hidden=false;}else sessionStorage.removeItem(leaseKey(task.taskId));}catch{sessionStorage.removeItem(leaseKey(task.taskId));}}}}
        message(tasks.length+' delegated task(s) · '+(snap.agents?.length||0)+' registered agent(s)');render();
      }else message('Task control unavailable: '+agentResult.reason.message,true);
      const stateNode=$('handoff-work-state');
      if(statusResult.status==='fulfilled'){
        const status=statusResult.value;const label=status.status;let state='unknown',title='Status unknown',detail='No trustworthy runtime status is available.';
        if(status.source?.kind==='connection'&&status.source?.provider==='github'){
          if(label==='COMPLETED'&&status.connection?.provider==='github'){state='verified';title='GitHub connected';detail='Connected to '+(status.connection.accountLogin||'GitHub')+' · repository selection: '+(status.connection.repositorySelection||'unknown')+'.'}
          else if(label==='AWAITING_CONNECTION'){state='waiting';title=status.connection?.provider==='github'?'GitHub connected · task needs attention':'Waiting for GitHub approval';detail=status.connection?.provider==='github'?'GitHub access is saved, but source inspection has not resumed. Check that the selected installation includes the target repository.':(status.source?.pending?('Connect GitHub to resume '+status.source.owner+'/'+status.source.repo+'. '):'Complete the GitHub App installation. ')+' NGEN never receives your password or cookies.';}
          else {state='unknown';title='GitHub connection needs review';detail='The authorization checkpoint is not in a confirmed connected state.';}
        }else if(label==='SOURCE_INSPECTED'){
          const verified=status.integrity?.valid===true&&status.source?.inspection?.verificationStatus==='PASS'&&status.source?.inspection?.evidenceReadBackVerified===true;
          state=verified?'verified':'unknown';title=verified?'Inspection verified':'Inspection reported · proof incomplete';detail=verified?'Pinned source inspection passed and evidence read-back was verified.':'Integrity and evidence read-back are not both confirmed.';
        }else if(label==='COMPLETED'&&status.verdict==='PASS'&&status.integrity?.valid===true){state='verified';title='Verified complete';detail='Runtime verdict is PASS and journal integrity is valid.';}
        else if(label==='COMPLETED'){state='reported';title='Completed · verification not confirmed';detail='The run ended, but a verified PASS is not available.';}
        else if(['WAITING_OWNER','AWAITING_APPROVAL','AWAITING_EXECUTION_APPROVAL'].includes(label)){state='waiting';title='Waiting on you';detail='An owner decision or approval is required before this work can continue.';}
        else if(['RUNNING','APPROVED_STARTING','EXECUTION_APPROVED_STARTING'].includes(label)){state='running';title='In progress';detail='The runtime accepted the work. Completion has not been established.';}
        else if(['OUTCOME_UNKNOWN','INCONCLUSIVE','STREAM_TIMEOUT'].includes(label)){state='unknown';title='Needs review';detail='The outcome is uncertain or inconclusive. Do not treat this as complete.';}
        else if(['FAILED','START_FAILED','SOURCE_INSPECTION_FAILED'].includes(label)){state='failed';title='Failed';detail='The runtime recorded a failure. Review the journal before retrying.';}
        else if(['CANCELLED','CANCELLED_BY_OWNER'].includes(label)){state='cancelled';title='Cancelled';detail='The work was cancelled. No completion claim is made.';}
        stateNode.dataset.state=state;$('handoff-work-label').textContent=title;$('handoff-work-detail').textContent=detail;
      }else{$('handoff-work-label').textContent='Status unavailable';$('handoff-work-detail').textContent='Runtime status could not be read. No completion claim is made.';stateNode.dataset.state='unknown';}
      const eventNode=$('handoff-work-events');eventNode.replaceChildren();
      if(eventResult.status==='fulfilled'){
        const labels={"work.created":"Work created","work.approval_requested":"Approval requested","work.approved":"Approval accepted","work.started":"Execution started","work.completed":"Work completed","work.inconclusive":"Work ended inconclusively","work.waiting_owner":"Waiting for owner","work.failed":"Work failed","work.cancelled":"Work cancelled","source.inspection.started":"Source inspection started","source.inspection.completed":"Source inspection completed","source.inspection.failed":"Source inspection failed","execution.approval_requested":"Execution approval requested","execution.approved":"Execution approval accepted","agent.registered":"Operator or agent registered","agent.task.created":"Delegated task created","agent.task.leased":"Task lease acquired","agent.task.settled":"Task report submitted","agent.message.sent":"Handoff message sent","connection.started":"GitHub connection started","connection.completed":"GitHub connected"};
        const seen=new Set();const rows=(Array.isArray(eventResult.value.events)?eventResult.value.events:[]).filter(e=>e&&Number.isSafeInteger(e.sequence)&&labels[e.type]&&!seen.has(e.sequence)&&seen.add(e.sequence)).slice(-6);
        for(const event of rows){const row=document.createElement('div');row.className='handoff-work-event';const name=document.createElement('span');name.textContent=labels[event.type];const time=document.createElement('span');time.textContent=event.at?new Date(event.at).toLocaleTimeString():'—';row.append(name,time);eventNode.append(row);}
      }
    } catch(e) { message('Work status could not be refreshed: '+e.message,true); }
    finally { busy=false; }
  }
  async function takeOver(task) {
    try {
      await api(endpoint('register'),{method:'POST',body:JSON.stringify({agentId:operatorId,role:'operator',capabilities:Array.isArray(task.requiredCapabilities)?task.requiredCapabilities:[],trustDomain:'human'})});
      const lease=await api(endpoint('lease'),{method:'POST',body:JSON.stringify({taskId:task.taskId,agentId:operatorId,leaseMs:900000})});
      activeLease={...lease,task}; sessionStorage.setItem(leaseKey(task.taskId),JSON.stringify(activeLease));
      $('handoff-active-title').textContent='You have taken over: '+task.title;
      $('handoff-active-copy').textContent='Your 15-minute fenced lease is active. Submit a report to return the task to the runtime journal.';
      $('handoff-report').value=''; active.hidden=false; message('Human takeover active · task lease acquired and journaled.'); await refresh();
    } catch(e) { message('Could not take over this task: '+e.message,true); await refresh(); }
  }
  function packet() {
    if (!activeLease) return '';
    return JSON.stringify({protocol:'ngen.operator-handoff.v1',workId,task:{taskId:activeLease.task.taskId,title:activeLease.task.title,state:'leased',requiredCapabilities:activeLease.task.requiredCapabilities||[],dependencies:activeLease.task.dependencies||[]},handoff:{mode:'context-only',leaseCredentials:'not-exported'},report:$('handoff-report').value.trim(),trust:'operator-authored-unverified',verification:'required'},null,2);
  }
  async function settle(status) {
    if (!activeLease) return;
    const report=$('handoff-report').value.trim();
    if (!report) { message('Add a short report before submitting the handoff.',true); $('handoff-report').focus(); return; }
    const buttons=[$('handoff-complete'),$('handoff-inconclusive'),$('handoff-copy')]; buttons.forEach(b=>b.disabled=true);
    try {
      await api(endpoint('settle'),{method:'POST',body:JSON.stringify({taskId:activeLease.task.taskId,agentId:operatorId,leaseId:activeLease.leaseId,fence:activeLease.fence,status,report,artifactRefs:[]})});
      sessionStorage.removeItem(leaseKey(activeLease.task.taskId)); activeLease=null; active.hidden=true;
      message(status==='completed'?'Submitted as complete · journaled operator report · independent verification still required.':'Submitted as inconclusive · returned for further work.');
      await refresh();
    } catch(e) { message('Handoff was not accepted: '+e.message+'. Refresh task state before retrying.',true); }
    finally { buttons.forEach(b=>b.disabled=false); }
  }
  window.addEventListener('ngen:open-browser-session', async (event) => {
    const detail = event.detail || {};
    if (!detail.workId) return;
    connectionMode = detail.connectionMode === true && detail.provider === 'github';
    switchWorkId(detail.workId);
    if (connectionMode) {
      document.body.classList.add('ngen-connection-mode');
      $('handoff-title').textContent = 'GitHub authorization';
      $('handoff-summary').textContent = 'Sign in to GitHub and approve the NGEN Agent installation. NGEN never receives your password or browser cookies.';
      $('browser-session-title').textContent = 'Connect GitHub';
      document.querySelector('.browser-session-provider').textContent = 'GITHUB';
      $('browser-session-note').textContent = 'Your password, recovery codes and browser cookies stay inside GitHub. NGEN receives only the app installation authorization. Review the requested permissions and repository selection before approving.';
      $('browser-instructions').value = 'Sign in to GitHub, review the NGEN Agent permissions and selected repositories, then complete installation.';
    }
    $('activity-panel')?.classList.add('open');
    await refresh();
    await refreshBrowser();
    if (connectionMode) message('GitHub connection · sign in and approve in the secure browser.');
  });
  $('handoff-refresh').addEventListener('click',refresh);
  $('browser-start').addEventListener('click',startBrowser);
  $('browser-takeover').addEventListener('click',takeOverBrowser);
  $('browser-return').addEventListener('click',()=>returnFromBrowser('done'));
  $('browser-blocked').addEventListener('click',()=>returnFromBrowser('blocked'));
  $('browser-close').addEventListener('click',closeBrowser);
  $('browser-inspect').addEventListener('click',inspectBrowser);
  $('handoff-complete').addEventListener('click',()=>settle('completed'));
  $('handoff-inconclusive').addEventListener('click',()=>settle('inconclusive'));
  $('handoff-copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(packet());message('Handoff packet copied · explicitly marked unverified.');}catch{message('Clipboard unavailable in this browser session.',true);}});
  const originalFetch=window.fetch.bind(window);
  window.fetch=async(...args)=>{
    const response=await originalFetch(...args);
    try {
      const url=typeof args[0]==='string'?args[0]:args[0]?.url;
      if(typeof url==='string') {
        if(url.includes('/api/work/prepare')) {
          response.clone().json().then(data=>{if(data.workId){switchWorkId(data.workId);refresh();refreshBrowser();}}).catch(()=>{});
        } else {
          const rest=url.split('/api/work/')[1];
          const parts=rest?rest.split('/'): [];
          if(parts.length>=2) {
            switchWorkId(decodeURIComponent(parts[0])||workId);
            if(['approve','approve-execution','status'].includes(parts[1])) refresh();
          }
        }
      }
    } catch {}
    return response;
  };
  if(workId) { refresh(); refreshBrowser(); }
  window.setInterval(()=>{if(workId&&!document.hidden){refresh();refreshBrowser();}if(activeLease){const left=Math.max(0,activeLease.expiresAt-Date.now());$('handoff-lease-clock').textContent=left?'LEASE · '+Math.ceil(left/60000)+'m left':'LEASE EXPIRED';}},8000);
})();`;
