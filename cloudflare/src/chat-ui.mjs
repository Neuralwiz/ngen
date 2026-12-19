export const CHAT_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<title>NGEN — Work with proof</title>
<link rel="stylesheet" href="/assets/app.css">
<script type="module" src="/assets/app.js"></script>
</head>
<body>
<div class="app">
  <aside class="sidebar">
    <a class="brand" href="/" aria-label="NGEN home"><span class="brand-mark">N</span><span>NGEN</span><span class="brand-version">0.1</span></a>
    <button class="new-work" id="new-work"><span>＋</span> New work</button>
    <div class="side-label">WORKSPACE</div>
    <button class="nav-item active"><span class="nav-icon">◈</span> Chat <kbd>⌘ 1</kbd></button>
    <button class="nav-item" id="activity-nav"><span class="nav-icon">⌁</span> Request trace <span class="nav-count" id="activity-count">0</span></button>
    <div class="side-label recent-label">RECENT WORK</div>
    <div class="recent-empty" id="recent-empty">No Work created yet.</div>
    <div class="sidebar-bottom">
      <div class="runtime-pill"><span class="pulse" id="runtime-pulse"></span><span id="runtime-label">Checking runtime</span></div>
      <button class="profile-button" id="settings-button"><span class="avatar">N</span><span><b>Operator</b><small>Local session</small></span><span class="more">···</span></button>
    </div>
  </aside>

  <main class="main">
    <header class="topbar">
      <div class="breadcrumb"><span>Workspace</span><i>/</i><b>New conversation</b></div>
      <div class="top-actions">
        <span class="model-chip"><span class="model-spark">✳</span><span id="model-label">Grok · xAI</span><span class="model-chevron">⌄</span></span>
        <span class="connection"><span class="connection-dot" id="connection-dot"></span><span id="connection-label">Connecting</span></span>
        <button class="icon-button" id="activity-toggle" title="Toggle request trace" aria-label="Toggle request trace">⌁</button>
      </div>
    </header>

    <section class="conversation" id="conversation">
      <div class="welcome" id="welcome">
        <div class="welcome-mark"><span class="welcome-orbit"></span><span class="welcome-core">N</span></div>
        <div class="eyebrow">THE EVIDENCE-FIRST WORKSPACE</div>
        <h1>What are we<br><em>working on?</em></h1>
        <p>One conversation. A clear view of model responses, runtime state and evidence when connected.</p>
        <div class="prompt-grid">
          <button class="prompt-card" data-prompt="Map the current NGEN architecture and identify the most important missing connections."><span class="prompt-icon">⌘</span><b>Understand the system</b><small>Map architecture, gaps and dependencies</small><span class="prompt-arrow">↗</span></button>
          <button class="prompt-card" data-prompt="Design a rigorous, safe BOLA/IDOR security research workflow using the synthetic benchmark."><span class="prompt-icon">⛨</span><b>Research a vulnerability</b><small>Probe, reproduce and prove safely</small><span class="prompt-arrow">↗</span></button>
          <button class="prompt-card" data-prompt="Create a proof-driven implementation plan for the next NGEN milestone."><span class="prompt-icon">⌁</span><b>Build the next milestone</b><small>Plan work with acceptance evidence</small><span class="prompt-arrow">↗</span></button>
        </div>
      </div>
      <div class="messages" id="messages" aria-live="polite"></div>
      <div class="streaming-indicator" id="streaming-indicator" hidden><span class="typing-dots"><i></i><i></i><i></i></span><span id="streaming-label">NGEN is responding</span></div>
    </section>

    <footer class="composer-wrap">
      <div class="composer-shell">
        <textarea id="composer" rows="1" maxlength="16000" placeholder="Ask NGEN to investigate, design, build or verify…"></textarea>
        <div class="composer-tools">
          <div class="composer-hint"><span class="hint-dot"></span> Chat session <span class="hint-separator">·</span> <span id="composer-status">Ready when you are</span></div>
          <div class="composer-actions"><button class="inspect-button" id="inspect-github" type="button">Inspect GitHub</button><button class="fixture-button" id="run-fixture" type="button">Run isolated benchmark</button><button class="attach-button" id="clear-button" title="Clear conversation">↺</button><button class="send-button" id="send-button" aria-label="Send message">↑</button></div>
        </div>
      </div>
      <div class="composer-disclaimer">NGEN explains its work as it happens. Execution claims require runtime receipts and independent verification.</div>
    </footer>
  </main>

  <aside class="activity-panel" id="activity-panel">
    <div class="activity-header"><div><div class="panel-eyebrow">OBSERVABILITY</div><h2>Request trace</h2></div><span class="live-badge">REQUEST TRACE</span></div>
    <div class="work-card"><div class="work-card-top"><span class="work-symbol">◈</span><span class="work-state" id="work-state">IDLE</span></div><b id="work-title">No active work</b><p id="work-description">Use Inspect GitHub to create a commit-pinned, read-only repository review with an explicit approval before source access.</p></div>
    <div class="timeline-heading"><span>CHAT TRACE</span><span id="event-total">0 events</span></div>
    <div class="timeline" id="timeline"><div class="timeline-empty">Waiting for your first message.</div></div>
    <div class="proof-card"><div class="proof-card-head"><span>PROOF STATUS</span><span class="proof-neutral" id="proof-state">NOT STARTED</span></div><div class="proof-row"><span>Model response</span><b id="proof-model">—</b></div><div class="proof-row"><span>Runtime execution</span><b class="muted" id="proof-runtime">Not connected</b></div><div class="proof-row"><span>Independent verifier</span><b class="muted">Not started</b></div><div class="proof-row"><span>Evidence receipt</span><b class="muted">None</b></div></div>
    <div class="panel-foot"><span class="shield">⛨</span><span>Claims are not proof.<br><b>Receipts decide what is real.</b></span></div>
  </aside>
</div>

<div class="repo-modal" id="repo-modal" hidden>
  <form class="repo-card" id="repo-form">
    <div class="repo-card-head"><div><div class="eyebrow">READ-ONLY SOURCE INTAKE</div><h2>Inspect a GitHub repository</h2></div><button class="repo-close" id="repo-close" type="button" aria-label="Close">×</button></div>
    <p>NGEN resolves the selected branch to an exact commit, shows you the pinned source and scope, and waits for your approval before reading it.</p>
    <div class="repo-fields">
      <label>GitHub owner<input id="repo-owner" autocomplete="off" placeholder="owner" required maxlength="100"></label>
      <label>Repository<input id="repo-name" autocomplete="off" placeholder="repository" required maxlength="100"></label>
      <label>Branch<input id="repo-branch" autocomplete="off" value="main" required maxlength="256"></label>
      <label class="wide">Objective<input id="repo-goal" value="Map the project architecture, entrypoints, dependencies and tests. Identify areas that need deeper investigation." required maxlength="2000"></label>
      <label class="wide">Potential repair paths<input id="repo-write-paths" value="src" required maxlength="512"></label>
      <label class="wide">Read-only paths<input id="repo-read-paths" value="README.md, docs, test, tests, spec, specs, package.json, package-lock.json, pnpm-lock.yaml, yarn.lock, tsconfig.json, .github, config, wrangler.jsonc" maxlength="1024"></label>
    </div>
    <div class="repo-note">No code is executed in this phase. Sensitive files are excluded. The initial approval only authorizes pinned source materialization and static inspection.</div>
    <div class="repo-actions"><button class="repo-cancel" id="repo-cancel" type="button">Cancel</button><button class="repo-submit" id="repo-submit" type="submit">Prepare source review <span>→</span></button></div>
    <div class="repo-error" id="repo-error" role="alert"></div>
  </form>
</div>
<div class="auth-overlay" id="auth-overlay" hidden>
  <form class="auth-card" id="auth-form">
    <div class="auth-mark">N</div><div class="eyebrow">PRIVATE OPERATOR SESSION</div>
    <h2>Welcome to NGEN.</h2><p>Enter your operator access token to open this private workspace. The token stays in this browser session.</p>
    <label for="operator-token">Operator token</label><input id="operator-token" type="password" autocomplete="current-password" placeholder="Paste your NGEN operator token" required>
    <div class="auth-error" id="auth-error"></div><button class="auth-submit" type="submit">Open workspace <span>→</span></button>
    <small>Access is checked by the NGEN Worker. Your xAI key is never sent to the browser.</small>
  </form>
</div>
</body>
</html>`;

export const CHAT_CSS = `
/* System font stack: no third-party font or script requests. */
:root{color-scheme:dark;--bg:#090b10;--panel:#0d1119;--panel2:#101722;--line:#1b2533;--line2:#263346;--text:#edf2f8;--muted:#8290a3;--dim:#566477;--blue:#8eb8ff;--cyan:#83d9d3;--green:#8bd9b0;--amber:#e8c58a;font-family:'DM Sans',Inter,system-ui,sans-serif;background:var(--bg);color:var(--text);font-synthesis:none}
*{box-sizing:border-box}body{margin:0;min-width:320px;min-height:100vh;background:radial-gradient(ellipse at 52% -20%,#17283d 0,transparent 42%),var(--bg)}button,textarea,input{font:inherit}button{color:inherit;cursor:pointer}
.app{height:100vh;min-height:620px;display:grid;grid-template-columns:224px minmax(0,1fr) 286px;overflow:hidden}
.sidebar{background:rgba(10,14,21,.94);border-right:1px solid var(--line);padding:22px 14px 14px;display:flex;flex-direction:column;min-width:0}
.brand{height:36px;display:flex;align-items:center;gap:10px;padding:0 9px;color:var(--text);font-family:Manrope,sans-serif;font-weight:800;letter-spacing:.13em;text-decoration:none;font-size:13px}.brand-mark{width:26px;height:26px;border-radius:8px;display:grid;place-items:center;background:linear-gradient(145deg,#b3d2ff,#678fd4);color:#07101e;font-size:15px;box-shadow:0 0 22px #83aee933}.brand-version{margin-left:auto;color:#536176;font:10px 'DM Mono',monospace;letter-spacing:0}
.new-work{margin:29px 0 27px;width:100%;height:39px;border:1px solid #2a3a50;border-radius:9px;background:linear-gradient(110deg,#17263a,#111b29);text-align:left;padding:0 12px;font-size:12px;font-weight:600;color:#d9e7fa}.new-work span{font-size:17px;margin-right:8px;color:var(--blue)}
.side-label,.panel-eyebrow,.eyebrow{font:10px 'DM Mono',monospace;letter-spacing:.15em;color:#65758a}.side-label{padding:0 10px 10px}.nav-item{height:38px;border:0;border-radius:7px;background:transparent;text-align:left;padding:0 10px;color:#8f9caf;font-size:12px;display:flex;align-items:center;gap:10px}.nav-item.active{background:#151e2a;color:#e5edf8}.nav-icon{font-size:16px;color:#8db6ef;width:15px}.nav-item kbd{margin-left:auto;font:9px 'DM Mono',monospace;color:#56677e}.nav-count{margin-left:auto;font:10px 'DM Mono',monospace;color:#73859d}.recent-label{margin-top:30px}.recent-empty{padding:8px 10px;font-size:11px;color:#536175;line-height:1.6}.sidebar-bottom{margin-top:auto}.runtime-pill{height:31px;border:1px solid #1d2b37;border-radius:7px;display:flex;align-items:center;gap:8px;padding:0 10px;color:#8ea0b5;font:10px 'DM Mono',monospace;margin-bottom:12px}.pulse,.connection-dot{width:6px;height:6px;border-radius:50%;background:#68798d}.pulse.ready,.connection-dot.ready{background:var(--green);box-shadow:0 0 10px #8bd9b066}.profile-button{width:100%;border:0;border-top:1px solid var(--line);padding:14px 5px 2px;background:none;display:flex;align-items:center;gap:9px;text-align:left}.avatar{width:28px;height:28px;border-radius:9px;background:#1a293a;color:#9fc4ff;display:grid;place-items:center;font:700 12px Manrope}.profile-button b,.profile-button small{display:block}.profile-button b{font-size:11px}.profile-button small{font-size:10px;color:#67768a;margin-top:3px}.more{margin-left:auto;color:#74839a;font-size:20px}
.main{min-width:0;display:flex;flex-direction:column;position:relative;background:radial-gradient(ellipse at 50% 8%,#111d2b66,transparent 52%)}.topbar{height:62px;flex-shrink:0;border-bottom:1px solid #182230;display:flex;align-items:center;justify-content:space-between;padding:0 25px}.breadcrumb{display:flex;gap:10px;align-items:center;font-size:11px;color:#66758a}.breadcrumb i{font-style:normal;color:#3b4a5e}.breadcrumb b{font-weight:500;color:#bdc9d9}.top-actions{display:flex;align-items:center;gap:15px}.model-chip{height:28px;border:1px solid #27374c;border-radius:7px;padding:0 9px;display:flex;align-items:center;gap:7px;color:#c6d8ef;font-size:10px}.model-spark{color:#a4c9ff;font-size:14px}.model-chevron{color:#70839a}.connection{display:flex;align-items:center;gap:7px;font:9px 'DM Mono',monospace;color:#7c8ba0}.icon-button{width:29px;height:29px;border:1px solid #263449;border-radius:7px;background:#111a26;color:#9dbbe2;font-size:16px}
.conversation{flex:1;min-height:0;overflow-y:auto;padding:36px 26px 20px;scrollbar-width:thin;scrollbar-color:#263346 transparent}.welcome{width:min(720px,100%);margin:7vh auto 20px;text-align:center}.welcome-mark{width:56px;height:56px;border:1px solid #34465d;border-radius:18px;margin:0 auto 24px;display:grid;place-items:center;position:relative;background:linear-gradient(145deg,#17283c,#0c131e);box-shadow:0 0 60px #7eacff12}.welcome-orbit{position:absolute;inset:-8px;border:1px solid #8eb8ff22;border-radius:22px;transform:rotate(25deg)}.welcome-core{font:800 26px Manrope;color:#b5d1f6;text-shadow:0 0 22px #8eb8ff88}.eyebrow{font-size:9px}.welcome h1{font:600 clamp(36px,5vw,52px)/1.07 Manrope;letter-spacing:-.055em;margin:15px 0 13px}.welcome h1 em{font-style:normal;color:#94baff}.welcome>p{max-width:480px;margin:0 auto;color:#8796aa;font-size:13px;line-height:1.7}.prompt-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:37px auto 0;text-align:left}.prompt-card{min-height:112px;position:relative;border:1px solid #263447;border-radius:11px;background:linear-gradient(145deg,#111a27,#0c121c);padding:13px;text-align:left;transition:border-color .15s,transform .15s}.prompt-card:hover{border-color:#58749b;transform:translateY(-2px)}.prompt-icon{display:block;color:#9dc1f5;font-size:17px;margin-bottom:11px}.prompt-card b,.prompt-card small{display:block}.prompt-card b{font-size:11px;font-weight:600}.prompt-card small{font-size:10px;color:#78879b;line-height:1.45;margin-top:5px}.prompt-arrow{position:absolute;right:12px;top:12px;color:#647994}
.messages{width:min(790px,100%);margin:0 auto;display:flex;flex-direction:column;gap:20px}.message{display:flex;gap:11px;align-items:flex-start;animation:rise .2s ease-out}.message.user{flex-direction:row-reverse}.message-avatar{flex:0 0 27px;width:27px;height:27px;border-radius:9px;display:grid;place-items:center;font:700 11px Manrope;background:#17283b;color:#9fc4ff;border:1px solid #2a405b}.message.user .message-avatar{background:#1b2931;color:#9bd9c4;border-color:#29443e}.message-body{max-width:min(680px,calc(100% - 40px));min-width:0}.message.user .message-body{text-align:right}.message-meta{font:9px 'DM Mono',monospace;color:#687a91;margin:2px 0 7px}.message-content{display:inline-block;text-align:left;color:#dce5f1;font-size:13px;line-height:1.75;white-space:pre-wrap;overflow-wrap:anywhere}.message.user .message-content{background:#162233;border:1px solid #2b3d54;border-radius:13px 3px 13px 13px;padding:11px 14px;color:#e5edf8}.message.assistant .message-content{padding:0 0 3px}.message.assistant .message-content p{margin:0 0 11px}.message.assistant .message-content p:last-child{margin-bottom:0}.message.assistant .message-content code{font:11px 'DM Mono',monospace;color:#a8c9f6;background:#141e2b;border:1px solid #243448;border-radius:4px;padding:2px 5px}.message.assistant .message-content pre{white-space:pre-wrap;background:#0b1119;border:1px solid #233247;border-radius:9px;padding:12px;font:11px/1.6 'DM Mono',monospace;color:#c4d5e9;overflow:auto}.message-status{font:9px 'DM Mono',monospace;color:#6d8098;margin-top:7px}.streaming-indicator{width:min(790px,100%);margin:18px auto 0;display:flex;gap:10px;align-items:center;color:#8395ab;font-size:10px}.typing-dots{display:flex;gap:3px}.typing-dots i{width:4px;height:4px;background:#9bbdf0;border-radius:50%;animation:pulse 1s infinite}.typing-dots i:nth-child(2){animation-delay:.15s}.typing-dots i:nth-child(3){animation-delay:.3s}
.composer-wrap{flex-shrink:0;padding:13px 25px 17px;background:linear-gradient(180deg,transparent,#090c12 20%)}.composer-shell{width:min(790px,100%);margin:0 auto;border:1px solid #2a3a50;border-radius:13px;background:linear-gradient(145deg,#121b28,#0d141e);box-shadow:0 10px 36px #0005;transition:border-color .15s}.composer-shell:focus-within{border-color:#52739c}.composer-shell textarea{display:block;width:100%;resize:none;max-height:160px;min-height:53px;padding:15px 16px 8px;border:0;outline:0;background:transparent;color:#e6edf7;font-size:13px;line-height:1.5}.composer-shell textarea::placeholder{color:#697a90}.composer-tools{height:39px;padding:0 9px 8px 14px;display:flex;align-items:center;justify-content:space-between}.composer-hint{font:9px 'DM Mono',monospace;color:#718197}.hint-dot{display:inline-block;width:5px;height:5px;border-radius:50%;background:#86cba9;margin-right:6px}.hint-separator{padding:0 5px;color:#46566b}.composer-actions{display:flex;gap:7px}.attach-button,.send-button{width:28px;height:28px;border-radius:8px;display:grid;place-items:center}.attach-button{border:1px solid #28374a;background:#111b27;color:#8296b0;font-size:15px}.send-button{border:1px solid #8db9f8;background:linear-gradient(145deg,#c1d9ff,#80a9e7);color:#0a1422;font-size:19px;font-weight:700;box-shadow:0 2px 15px #8db9f833}.send-button:disabled{opacity:.4;cursor:not-allowed}.composer-disclaimer{text-align:center;font-size:9px;color:#536277;margin-top:9px}
.activity-panel{background:rgba(11,15,22,.96);border-left:1px solid var(--line);padding:24px 17px 15px;display:flex;flex-direction:column;min-width:0;overflow-y:auto}.activity-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:21px}.activity-header h2{font:600 16px Manrope;letter-spacing:-.03em;margin:5px 0 0}.live-badge{font:9px 'DM Mono',monospace;color:#87c8a9;display:flex;align-items:center;gap:6px}.live-badge i{width:5px;height:5px;background:#87c8a9;border-radius:50%;box-shadow:0 0 9px #87c8a9}.work-card{border:1px solid #253448;border-radius:10px;padding:13px;background:linear-gradient(145deg,#121e2c,#0d141e)}.work-card-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}.work-symbol{color:#a6c8f6;font-size:16px}.work-state{font:9px 'DM Mono',monospace;color:#7f91a8}.work-card>b{font-size:11px;font-weight:600}.work-card p{font-size:10px;line-height:1.6;color:#78889d;margin:6px 0 0}.timeline-heading{display:flex;justify-content:space-between;margin:26px 0 15px;font:9px 'DM Mono',monospace;letter-spacing:.1em;color:#74849a}.timeline-heading span+span{letter-spacing:0;color:#586980}.timeline{display:flex;flex-direction:column;gap:0;min-height:110px}.timeline-empty{font-size:10px;color:#536278;padding:2px 0}.event{display:grid;grid-template-columns:13px 1fr;gap:9px;position:relative;padding:0 0 16px}.event:not(:last-child):before{content:'';position:absolute;left:5px;top:12px;bottom:0;width:1px;background:#263447}.event-dot{width:11px;height:11px;border:1px solid #536a85;border-radius:50%;background:#101a27;z-index:1}.event.done .event-dot{background:#8acfb0;border-color:#8acfb0;box-shadow:0 0 9px #8acfb044}.event.active .event-dot{border-color:#9bbff2;box-shadow:0 0 0 3px #8eb8ff18}.event b{display:block;font-size:10px;font-weight:600;color:#c8d4e4}.event small{display:block;color:#718197;font-size:9px;line-height:1.5;margin-top:3px}.event time{display:block;color:#53647b;font:8px 'DM Mono',monospace;margin-top:4px}.proof-card{margin-top:auto;border:1px solid #233247;border-radius:10px;padding:12px;background:#0e151f}.proof-card-head{display:flex;justify-content:space-between;align-items:center;font:9px 'DM Mono',monospace;color:#8495aa;margin-bottom:12px}.proof-neutral{font-size:8px;color:#c5a873;border:1px solid #4b3c28;border-radius:4px;padding:3px 5px}.proof-row{display:flex;justify-content:space-between;gap:8px;padding:7px 0;border-top:1px solid #1c2837;font-size:9px;color:#8695a8}.proof-row b{font-size:9px;color:#a5c9f4;font-weight:500;text-align:right}.proof-row b.muted{color:#596a80}.panel-foot{display:flex;gap:9px;align-items:center;margin-top:14px;color:#728198;font-size:9px;line-height:1.6}.panel-foot b{color:#aab8ca;font-weight:500}.shield{font-size:18px;color:#91b5e7}
.auth-overlay{position:fixed;inset:0;z-index:10;background:#05080dcc;backdrop-filter:blur(14px);display:grid;place-items:center;padding:20px}.auth-overlay[hidden]{display:none}.auth-card{width:min(410px,100%);border:1px solid #2a3b52;border-radius:17px;padding:29px;background:linear-gradient(145deg,#151f2d,#0c121b);box-shadow:0 25px 90px #0009}.auth-mark{width:38px;height:38px;border-radius:12px;background:linear-gradient(145deg,#b3d2ff,#678fd4);color:#07101e;display:grid;place-items:center;font:800 19px Manrope;margin-bottom:22px}.auth-card h2{font:700 24px Manrope;letter-spacing:-.04em;margin:10px 0}.auth-card p{font-size:12px;line-height:1.7;color:#91a0b4}.auth-card label{display:block;font:10px 'DM Mono',monospace;color:#93a3b8;margin:21px 0 7px}.auth-card input{width:100%;height:42px;border:1px solid #2b3e55;border-radius:8px;background:#0a111b;color:#eaf1fa;padding:0 11px;outline:0;font-size:12px}.auth-card input:focus{border-color:#8db9f8}.auth-submit{width:100%;height:41px;border:0;border-radius:8px;background:linear-gradient(110deg,#b7d2fa,#80a9e7);color:#0a1524;font-weight:700;font-size:11px;margin-top:12px}.auth-submit span{float:right;font-size:16px}.auth-card>small{display:block;margin-top:16px;color:#66768b;font-size:9px;line-height:1.5}.auth-error{color:#e2a2a2;font-size:10px;min-height:15px;margin-top:8px}
.inspect-button{height:30px;padding:0 10px;border:1px solid #2c4562;border-radius:7px;background:#122033;color:#b9d5fa;font-size:10px;font-weight:600}.repo-modal{position:fixed;inset:0;z-index:20;background:#05080dcc;backdrop-filter:blur(12px);display:grid;place-items:center;padding:18px}.repo-modal[hidden]{display:none}.repo-card{width:min(620px,100%);max-height:min(90dvh,780px);overflow:auto;border:1px solid #2a3b52;border-radius:16px;background:linear-gradient(145deg,#121c2a,#0b111b);box-shadow:0 28px 90px #000b;padding:22px}.repo-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.repo-card h2{font-size:20px;letter-spacing:-.04em;margin:8px 0}.repo-card>p,.repo-note{font-size:11px;line-height:1.6;color:#92a2b7}.repo-close{border:1px solid #26364a;background:#111b29;border-radius:7px;width:30px;height:30px;color:#9eafc5;font-size:20px}.repo-fields{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:18px 0}.repo-fields label{display:flex;flex-direction:column;gap:6px;color:#aab8ca;font-size:10px}.repo-fields label.wide{grid-column:1/-1}.repo-fields input{width:100%;height:36px;border:1px solid #29394e;border-radius:7px;background:#090f18;color:#e5edf8;padding:0 10px;font:11px 'DM Mono',monospace;outline:none}.repo-fields input:focus{border-color:#729bd0}.repo-note{border-left:2px solid #7098c8;padding:8px 10px;background:#111c2a66}.repo-actions{display:flex;justify-content:flex-end;gap:9px;margin-top:18px}.repo-cancel,.repo-submit{height:36px;padding:0 13px;border-radius:7px;font-size:11px}.repo-cancel{border:1px solid #29384b;background:#101722;color:#9baabd}.repo-submit{border:1px solid #6c94c8;background:#9fc4f6;color:#08111e;font-weight:700}.repo-error{min-height:16px;margin-top:9px;color:#e7a5a5;font-size:10px}
.work-approval{margin:10px 0 18px 42px;border:1px solid #314763;border-radius:10px;background:#101b29;padding:13px;max-width:680px}.work-approval b{font-size:12px;color:#d9e8fb}.work-approval p{font-size:10px;line-height:1.6;color:#9eafc4;overflow-wrap:anywhere}.work-approval-actions{display:flex;gap:8px;flex-wrap:wrap}.work-approval-actions button{height:31px;border:1px solid #5476a0;border-radius:7px;background:#1a2c43;color:#cfe2fc;padding:0 11px;font-size:10px}.work-approval-actions button:disabled{opacity:.5;cursor:wait}.repo-result{margin:10px 0 18px 42px;border:1px solid #28453f;border-radius:10px;background:#0d191a;padding:13px;max-width:680px}.repo-result b{font-size:12px;color:#cce9dc}.repo-result p,.repo-result li{font-size:10px;line-height:1.6;color:#a6b8b2;overflow-wrap:anywhere}.repo-result code{font:10px 'DM Mono',monospace;color:#c5d9d2;word-break:break-all}
@media(max-width:720px){.repo-card{padding:16px}.repo-fields{grid-template-columns:1fr}.repo-fields label.wide{grid-column:auto}.repo-actions{position:sticky;bottom:0;background:#0b111b;padding-top:10px}.composer-tools{gap:8px;flex-wrap:wrap}.composer-actions{gap:4px;flex-wrap:wrap;justify-content:flex-end}.inspect-button,.fixture-button{font-size:8px;padding:0 7px}}
@keyframes rise{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}@keyframes pulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}
@media(max-width:1120px){.app{grid-template-columns:190px minmax(0,1fr)}.activity-panel{display:none}.activity-panel.open{display:flex;position:absolute;right:0;top:62px;bottom:0;width:286px;z-index:4;box-shadow:-20px 0 50px #0008}.topbar{padding:0 18px}.composer-wrap{padding-left:18px;padding-right:18px}}
@media(max-width:720px){.app{grid-template-columns:minmax(0,1fr);min-height:100dvh;height:100dvh}.sidebar{display:none}.topbar{height:54px;padding:0 13px}.breadcrumb{font-size:10px}.top-actions{gap:9px}.connection{font-size:8px}.model-chip{font-size:9px}.conversation{padding:24px 14px 12px}.welcome{margin:8vh auto 15px}.welcome h1{font-size:39px}.welcome>p{font-size:12px}.prompt-grid{grid-template-columns:1fr;margin-top:25px;gap:7px}.prompt-card{min-height:67px;padding:10px 12px 10px 40px}.prompt-icon{position:absolute;left:12px;top:12px}.prompt-card b{font-size:10px}.prompt-card small{font-size:9px}.composer-wrap{padding:10px 12px 12px}.composer-disclaimer{font-size:8px}.activity-panel.open{top:54px;width:min(310px,88vw)}.message-content{font-size:12px}.messages{gap:17px}}
`;
export const CHAT_JS = `
const $ = (id) => document.getElementById(id);
const messages = [];
let busy = false;
let controller = null;
let eventCount = 0;
let authToken = sessionStorage.getItem('ngen.operator.token') || '';
const safe = (value) => String(value ?? '').replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
const time = () => new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
function addEvent(title, detail, state='done') {
  eventCount++;
  $('event-total').textContent = eventCount + (eventCount === 1 ? ' event' : ' events');
  $('activity-count').textContent = eventCount;
  const empty = $('timeline').querySelector('.timeline-empty');
  if (empty) empty.remove();
  const node = document.createElement('div');
  node.className = 'event ' + state;
  node.innerHTML = '<span class="event-dot"></span><div><b>' + safe(title) + '</b><small>' + safe(detail) + '</small><time>' + time() + '</time></div>';
  $('timeline').append(node);
  $('timeline').scrollTop = $('timeline').scrollHeight;
  return node;
}
function setActiveEvent(node, state, detail) {
  node.classList.remove('active','done');
  node.classList.add(state);
  if (detail) node.querySelector('small').textContent = detail;
}
function scrollBottom() { $('conversation').scrollTop = $('conversation').scrollHeight; }
function addMessage(role, content='') {
  $('welcome').hidden = true;
  const row = document.createElement('article');
  row.className = 'message ' + role;
  const avatar = document.createElement('div'); avatar.className='message-avatar'; avatar.textContent=role==='user'?'Y':'N';
  const body = document.createElement('div'); body.className='message-body';
  const meta = document.createElement('div'); meta.className='message-meta'; meta.textContent=(role==='user'?'YOU':'NGEN')+' · '+time();
  const text = document.createElement('div'); text.className='message-content'; text.textContent=content;
  body.append(meta,text); row.append(avatar,body); $('messages').append(row); scrollBottom();
  return text;
}
function setBusy(value) {
  busy=value; $('send-button').textContent=value?'■':'↑'; $('send-button').setAttribute('aria-label',value?'Stop response':'Send message');
  $('composer').disabled=value; $('composer-status').textContent=value?'Streaming response…':'Ready when you are';
  $('streaming-indicator').hidden=!value; $('streaming-label').textContent=value?'Grok is streaming':'NGEN is responding';
}
function showAuth() { $('auth-overlay').hidden=false; $('operator-token').focus(); }
async function checkStatus() {
  try {
    const response=await fetch('/api/chat/status',{cache:'no-store'});
    const status=await response.json();
    $('model-label').textContent=status.modelLabel || 'Grok · xAI';
    $('connection-label').textContent=status.xaiConfigured?'Model ready':'Model not configured';
    $('connection-dot').classList.toggle('ready',!!status.xaiConfigured);
    $('runtime-label').textContent='Edge online';
    $('runtime-pulse').classList.add('ready');
    $('proof-model').textContent=status.xaiConfigured?'Connected':'Not configured';
    $('proof-runtime').textContent=status.runtime?.workGatewayConfigured
      ? 'Work gateway configured · execution not proven'
      : status.runtime?.executionProviderConfigured
        ? 'Provider configured · Work gateway incomplete'
        : 'Not configured';
    if (!status.operatorConfigured) {
      $('connection-label').textContent='Operator auth missing';
      $('runtime-label').textContent='Setup required';
    }
  } catch {
    $('connection-label').textContent='Status unavailable';
    $('runtime-label').textContent='Offline?';
  }
}
async function sendMessage(value) {
  const content=value.trim(); if (!content || busy) return;
  messages.push({role:'user',content});
  addMessage('user',content);
  $('composer').value=''; $('composer').style.height='auto';
  const responseNode=addMessage('assistant','');
  responseNode.textContent='';
  addEvent('Request accepted','The Worker accepted this authenticated chat request.','done');
  const upstream=addEvent('Connecting to xAI','Waiting for upstream response headers.','active');
  $('work-state').textContent='CHAT';
  $('work-title').textContent='Model conversation';
  $('work-description').textContent='Chat response in progress. No NGEN Work has been accepted or executed.';
  setBusy(true); controller=new AbortController();
  try {
    const response=await fetch('/api/chat',{method:'POST',headers:{'content-type':'application/json','authorization':'Bearer '+authToken},body:JSON.stringify({messages:messages.slice(-24)}),signal:controller.signal});
    if (response.status===401) { sessionStorage.removeItem('ngen.operator.token'); authToken=''; showAuth(); throw new Error('Operator token was rejected. Enter a valid NGEN operator token.'); }
    if (!response.ok) {
      const problem=await response.json().catch(()=>({}));
      throw new Error(problem.error==='model_not_configured'?'The NGEN Worker needs the XAI_API_KEY secret.':problem.error==='operator_auth_not_configured'?'The NGEN Worker needs the NGEN_OPERATOR_TOKEN secret.':problem.error||'The model request failed ('+response.status+').');
    }
    setActiveEvent(upstream,'done','xAI stream connected. Receiving response chunks.');
    const streamEvent=addEvent('Receiving model output','Tokens are arriving and being rendered in this conversation.','active');
    const reader=response.body.getReader(); const decoder=new TextDecoder(); let buffer=''; let full='';
    while(true) {
      const {done,value}=await reader.read(); if(done) break;
      buffer+=decoder.decode(value,{stream:true});
      const parts=buffer.split('\\n\\n'); buffer=parts.pop() || '';
      for(const part of parts) {
        for(const line of part.split('\\n')) {
          if(!line.startsWith('data:')) continue;
          const data=line.slice(5).trim(); if(!data || data==='[DONE]') continue;
          let packet; try{packet=JSON.parse(data)}catch{continue}
          if(packet.type==='ngen.activity') {
            addEvent(packet.title || 'Model activity',packet.detail || 'Chat response event.',packet.state || 'done');
            continue;
          }
          const delta=packet.choices?.[0]?.delta?.content;
          if(typeof delta==='string' && delta) { full+=delta; responseNode.textContent=full; scrollBottom(); }
        }
      }
    }
    if (!full) full='The model stream ended without a text response. No execution was performed.';
    responseNode.textContent=full;
    messages.push({role:'assistant',content:full});
    setActiveEvent(streamEvent,'done','Response stream completed.');
    addEvent('Response complete','The model answered. No runtime execution or independent verification was triggered.','done');
    $('proof-state').textContent='MODEL ONLY';
    $('work-state').textContent='CHAT DONE';
    $('work-title').textContent='Chat response complete';
    $('work-description').textContent='The model responded. No Work object, execution or independent verification was created.';
  } catch(error) {
    if(error.name==='AbortError') {
      responseNode.textContent += responseNode.textContent ? '\\n\\n[Response stopped.]' : 'Response stopped.';
      addEvent('Response stopped','The active browser request was cancelled.','done');
    } else {
      responseNode.textContent=responseNode.textContent || 'I could not complete the request: '+error.message;
      addEvent('Request failed',error.message,'done');
      $('work-state').textContent='CHAT FAILED';
      $('work-title').textContent='Chat request failed';
      $('work-description').textContent=error.message;
    }
  } finally {
    setBusy(false); controller=null; $('composer').disabled=false; $('composer').focus(); scrollBottom();
  }
}
$('auth-form').addEventListener('submit',async event=>{
  event.preventDefault(); const value=$('operator-token').value.trim(); if(!value)return;
  authToken=value; sessionStorage.setItem('ngen.operator.token',value); $('auth-error').textContent='';
  try {
    const response=await fetch('/api/chat/status',{headers:{authorization:'Bearer '+authToken},cache:'no-store'});
    if(response.status===401) throw new Error('This token is not accepted.');
    if(!response.ok) {
      const problem=await response.json().catch(()=>({}));
      throw new Error(problem.error==='operator_auth_not_configured'?'NGEN_OPERATOR_TOKEN is not configured on the Worker.':'Unable to authenticate this session.');
    }
    $('auth-overlay').hidden=true; $('operator-token').value='';
  } catch(error) { $('auth-error').textContent=error.message; authToken=''; sessionStorage.removeItem('ngen.operator.token'); }
});
async function startFixtureWork() {
  const button=$('run-fixture');
  if (busy || button.disabled) return;
  button.disabled=true;
  $('work-state').textContent='PREPARING';
  $('work-title').textContent='Synthetic BOLA / IDOR benchmark';
  $('work-description').textContent='Preparing a bounded in-memory security fixture. No external target or repository is accessed.';
  $('proof-state').textContent='AWAITING PREPARATION';
  addEvent('Work preparation requested','Fixed fixture: synthetic BOLA / IDOR. No repository or external target.','active');
  try {
    const response=await fetch('/api/work/prepare',{method:'POST',headers:{'content-type':'application/json','authorization':'Bearer '+authToken},body:JSON.stringify({goal:'Run the bounded synthetic BOLA/IDOR security benchmark and independently verify the result.',fixtureId:'bola-api'})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(result.error==='runtime_not_configured'?'Work runtime is not ready: '+(result.missing||[]).join(', '):result.error||'work_prepare_failed');
    if(result.status!=='AWAITING_APPROVAL'||!result.approvalRequired||!result.approvalId||!result.specHash) throw new Error('Work returned an incomplete approval preview. No execution was started.');
    $('work-state').textContent='AWAITING APPROVAL';
    $('proof-state').textContent='NOT STARTED';
    $('work-description').textContent='Review the exact fixture, scope and limits below. Nothing runs until you press Approve.';
    addEvent('Work prepared','Approval preview received from the canonical Work runtime. Execution has not started.','done');
    const card=document.createElement('section');
    card.className='work-approval';
    const heading=document.createElement('b'); heading.textContent='Approval required · synthetic fixture only';
    const detail=document.createElement('p'); detail.textContent='Target: '+(result.fixture?.label||'Synthetic BOLA / IDOR API')+' · '+(result.fixture?.target||'in-memory test fixture only')+'. Writable: '+(result.scope?.writablePaths||[]).join(', ')+'. Read-only: '+(result.scope?.readOnlyPaths||[]).join(', ')+'. Budget: '+(result.scope?.budget?.maxOperations??'?')+' operations / '+(result.scope?.budget?.maxDurationMs??'?')+' ms. External targets: disabled.';
    const approve=document.createElement('button'); approve.type='button'; approve.textContent='Approve this exact run';
    const cancel=document.createElement('button'); cancel.type='button'; cancel.textContent='Decline';
    const actions=document.createElement('div'); actions.className='work-approval-actions'; actions.append(approve,cancel);
    card.append(heading,detail,actions); $('messages').append(card); scrollBottom();
    cancel.addEventListener('click',()=>{card.remove();button.disabled=false;$('work-state').textContent='DECLINED';$('work-title').textContent='Run declined';$('work-description').textContent='No execution was started.';addEvent('Approval declined','The benchmark was not executed.','done')},{once:true});
    approve.addEventListener('click',async()=>{
      approve.disabled=true; cancel.disabled=true; approve.textContent='Starting…';
      let acceptedByRuntime=false;
      try {
        const accepted=await fetch('/api/work/'+encodeURIComponent(result.workId)+'/approve',{method:'POST',headers:{'content-type':'application/json','authorization':'Bearer '+authToken},body:JSON.stringify({approvalId:result.approvalId,specHash:result.specHash})});
        const receipt=await accepted.json().catch(()=>({}));
        if(!accepted.ok||receipt.accepted!==true) throw new Error(receipt.error||'work_approval_failed');
        acceptedByRuntime=true;
        card.remove(); $('work-state').textContent='RUNNING'; $('work-title').textContent='Synthetic BOLA / IDOR benchmark'; $('work-description').textContent='Approved. Receiving journal events from the canonical Work runtime.'; $('proof-state').textContent='VERIFYING';
        addEvent('Approval accepted','Runtime accepted the exact approval ID and specification hash.','done');
        await followWorkStream(result.workId);
      } catch(error) {
        if(acceptedByRuntime) {
          $('work-state').textContent='STREAM INTERRUPTED';
          $('proof-state').textContent='INCONCLUSIVE';
          $('work-description').textContent='The runtime accepted the approval, but the live event stream was interrupted. Check Work status before drawing a conclusion.';
          addEvent('Event stream interrupted',error.message,'done');
        } else {
          approve.disabled=false; cancel.disabled=false; approve.textContent='Retry approval';
          addEvent('Work approval failed',error.message,'done');
          $('work-state').textContent='APPROVAL FAILED'; $('work-description').textContent=error.message;
        }
      } finally { button.disabled=false; }
    });
  } catch(error) {
    button.disabled=false; $('work-state').textContent='NOT STARTED'; $('work-title').textContent='Work preparation unavailable'; $('work-description').textContent=error.message; $('proof-state').textContent='NOT STARTED'; addEvent('Work not prepared',error.message,'done');
  }
}
async function followWorkStream(workId) {
  const response=await fetch('/api/work/'+encodeURIComponent(workId)+'/stream',{headers:{authorization:'Bearer '+authToken},cache:'no-store'});
  if(!response.ok||!response.body) throw new Error('work_event_stream_unavailable');
  const reader=response.body.getReader(), decoder=new TextDecoder(); let buffer='';
  while(true) {
    const {done,value}=await reader.read(); if(done) break;
    buffer+=decoder.decode(value,{stream:true});
    const frames=buffer.split('\\n\\n'); buffer=frames.pop()||'';
    for(const frame of frames) {
      let kind='message', data='';
      for(const line of frame.split('\\n')) { if(line.startsWith('event:')) kind=line.slice(6).trim(); else if(line.startsWith('data:')) data+=line.slice(5).trim(); }
      if(!data) continue;
      let payload; try{payload=JSON.parse(data)}catch{continue}
      if(kind==='work') {
        addEvent('Journal · '+(payload.type||'event'),'Sequence '+payload.sequence+' · '+(payload.eventId||'event received'),'done');
        $('work-state').textContent='RUNNING';
      } else if(kind==='status') {
        $('work-state').textContent=payload.status||'UNKNOWN';
        if(payload.errorCode) $('work-description').textContent='Runtime stopped without a verified terminal receipt: '+payload.errorCode;
      }
    }
  }
  const statusResponse=await fetch('/api/work/'+encodeURIComponent(workId)+'/status',{headers:{authorization:'Bearer '+authToken},cache:'no-store'});
  const status=await statusResponse.json().catch(()=>({}));
  const verified=statusResponse.ok&&status.integrity?.valid===true&&status.status==='COMPLETED'&&status.verdict==='PASS';
  $('proof-state').textContent=verified?'PASS · JOURNAL INTEGRITY VALID':status.verdict==='FAIL'?'FAIL':'INCONCLUSIVE';
  $('work-state').textContent=status.status||'UNKNOWN';
  $('work-title').textContent='Synthetic BOLA / IDOR benchmark';
  $('work-description').textContent=verified?'Canonical journal integrity is valid and the independent verifier recorded PASS.':('No verified PASS. Runtime status: '+(status.status||'unknown')+'; verdict: '+(status.verdict||'unknown')+'.');
  addEvent(verified?'Independent verification passed':'Work ended without verified PASS',verified?'Runtime status and journal integrity agree on PASS.':'The result remains non-PASS until independently evidenced.','done');
}
function parsePathList(value) {
  return [...new Set(String(value || '').split(',').map(part => part.trim()).filter(Boolean))];
}
function openGitHubModal() {
  $('repo-error').textContent='';
  $('repo-modal').hidden=false;
  $('repo-owner').focus();
}
function closeGitHubModal() { $('repo-modal').hidden=true; }
function addGitHubApprovalCard(result, paths) {
  const card=document.createElement('section');
  card.className='work-approval';
  const heading=document.createElement('b'); heading.textContent='Approval required · pinned GitHub source';
  const detail=document.createElement('p');
  detail.textContent='Repository: '+result.source.owner+'/'+result.source.repo+' · Branch: '+result.source.branch+' · Commit: '+result.source.commitSha+' · Files: '+result.source.fileCount+' · Bytes: '+result.source.totalBytes+'. Potential repair paths: '+paths.allowed.join(', ')+'. Read-only: '+paths.readOnly.join(', ')+'. No repository code will run in this phase.';
  const actions=document.createElement('div'); actions.className='work-approval-actions';
  const approve=document.createElement('button'); approve.type='button'; approve.textContent='Approve read-only inspection';
  const close=document.createElement('button'); close.type='button'; close.textContent='Close';
  actions.append(approve,close); card.append(heading,detail,actions); $('messages').append(card); scrollBottom();
  close.addEventListener('click',()=>card.remove(),{once:true});
  approve.addEventListener('click',async()=>{
    approve.disabled=true; close.disabled=true; approve.textContent='Starting inspection…';
    let accepted=false;
    try {
      const response=await fetch('/api/work/'+encodeURIComponent(result.workId)+'/approve',{
        method:'POST',headers:{'content-type':'application/json','authorization':'Bearer '+authToken},
        body:JSON.stringify({approvalId:result.approvalId,specHash:result.specHash})
      });
      const receipt=await response.json().catch(()=>({}));
      if(!response.ok||receipt.accepted!==true) throw new Error(receipt.error||'github_source_approval_failed');
      accepted=true; card.remove();
      $('work-state').textContent='SOURCE MATERIALIZING'; $('work-title').textContent=result.source.owner+'/'+result.source.repo;
      $('work-description').textContent='The exact approved commit is being materialized and inspected read-only. Waiting for R2 read-back and the canonical journal receipt.';
      $('proof-state').textContent='SOURCE REVIEW';
      addEvent('GitHub source approved','Approval bound to commit '+result.source.commitSha+'. Repository code execution remains disabled.','done');
      await followGitHubInspection(result.workId,result.source,paths);
    } catch(error) {
      approve.disabled=false; close.disabled=false; approve.textContent='Retry read-only approval';
      $('work-state').textContent=accepted?'INSPECTION INTERRUPTED':'APPROVAL FAILED';
      $('work-description').textContent=error.message;
      addEvent('GitHub inspection not verified',error.message,'done');
    }
  });
}
async function followGitHubInspection(workId, source, paths) {
  let lastStatus='';
  for(let attempt=0;attempt<120;attempt++) {
    const response=await fetch('/api/work/'+encodeURIComponent(workId)+'/status',{headers:{authorization:'Bearer '+authToken},cache:'no-store'});
    const status=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(status.error||status.journal||'github_work_status_unavailable');
    if(status.status!==lastStatus) {
      lastStatus=status.status;
      addEvent('Work · '+status.status,'Pinned commit '+source.commitSha.slice(0,12)+' · journal events '+(status.eventCount??0),'active');
      $('work-state').textContent=status.status;
    }
    if(status.status==='SOURCE_INSPECTION_FAILED'||status.status==='START_FAILED') throw new Error(status.errorCode||status.status);
    if(status.status==='SOURCE_INSPECTED') {
      if(status.integrity?.valid!==true||status.source?.inspection?.verificationStatus!=='PASS'||status.source?.inspection?.evidenceReadBackVerified!==true) {
        throw new Error('source_inspection_receipt_incomplete');
      }
      const evidenceResponse=await fetch('/api/work/'+encodeURIComponent(workId)+'/evidence',{headers:{authorization:'Bearer '+authToken},cache:'no-store'});
      const evidence=await evidenceResponse.json().catch(()=>({}));
      if(!evidenceResponse.ok||evidence.verification?.status!=='PASS'||evidence.reportDigest!==status.source.inspection.reportDigest) {
        throw new Error(evidence.error||'source_evidence_readback_failed');
      }
      const report=evidence.report, summary=report.summary||{}, analysis=report.analysis||{};
      const packageInfo=(summary.packageManifests||[]).map(item=>item.name||item.path).join(', ')||'No package manifest detected';
      const entrypoints=(analysis.entrypointCandidates||[]).map(item=>item.path).slice(0,12).join(', ')||'No conventional entrypoint candidate';
      const card=document.createElement('section'); card.className='repo-result';
      const heading=document.createElement('b'); heading.textContent='Read-only repository map · evidence verified';
      const detail=document.createElement('p');
      detail.textContent='Commit '+source.commitSha+' · '+summary.fileCount+' files · '+summary.totalBytes+' bytes. Languages: '+Object.entries(summary.languageCounts||{}).map(([name,count])=>name+' '+count).join(', ')+'. Packages: '+packageInfo+'. Import observations: '+(analysis.importEdges||[]).length+'. Analysis classification: '+(analysis.status||'unknown')+'.';
      const entry=document.createElement('p'); entry.textContent='Entrypoint candidates: '+entrypoints;
      const receipt=document.createElement('p'); receipt.innerHTML='R2 SHA-256: <code>'+safe(evidence.reportDigest)+'</code><br>Journal hash: <code>'+safe(status.source.inspection.journalHash)+'</code>';
      card.append(heading,detail,entry,receipt); $('messages').append(card); scrollBottom();
      $('work-state').textContent='SOURCE INSPECTED'; $('work-title').textContent=source.owner+'/'+source.repo;
      $('work-description').textContent='Pinned source inventory verified against the approved manifest. Static import map is heuristic only; no bug or security finding has been proven.';
      $('proof-state').textContent='SOURCE VERIFIED';
      $('proof-runtime').textContent='Read-only inspection · journal valid';
      addEvent('R2 evidence read-back verified','Report '+evidence.reportDigest+' is present in R2 and bound to journal sequence '+status.source.inspection.journalSequence+'.','done');
      addEvent('Repository map ready','Entrypoints, dependencies, tests and heuristic import edges are available for the next analysis phase.','done');
      addGitHubExecutionOffer(workId,source,paths,report);
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,1500));
  }
  throw new Error('github_source_inspection_timeout');
}
function withinUiScope(filePath, scope) { return filePath===scope || filePath.startsWith(scope+'/'); }
function addGitHubExecutionOffer(workId, source, paths, report) {
  const tests=report.summary?.testFiles||[];
  const actualAllowed=paths.allowed.filter(scope=>(report.files||[]).some(file=>withinUiScope(file.path,scope)));
  const actualReadOnly=paths.readOnly.filter(scope=>(report.files||[]).some(file=>withinUiScope(file.path,scope)));
  const sourceFiles=(report.files||[]).filter(file=>file.category==='source'&&actualAllowed.some(scope=>withinUiScope(file.path,scope)));
  const testsReadOnly=tests.length>0&&tests.every(file=>actualReadOnly.some(scope=>withinUiScope(file,scope)));
  const packageReadOnly=!(report.files||[]).some(file=>file.path==='package.json')||actualReadOnly.some(scope=>withinUiScope('package.json',scope));
  const card=document.createElement('section'); card.className='repo-result';
  const heading=document.createElement('b'); heading.textContent='Next controlled step · isolated tests';
  const detail=document.createElement('p');
  if(!tests.length||!testsReadOnly||!sourceFiles.length||!packageReadOnly) {
    detail.textContent='No test run is offered. NGEN requires pinned test files and package metadata to remain read-only, plus at least one pinned source file in the approved potential-repair scope. No code was executed.';
    card.append(heading,detail); $('messages').append(card); scrollBottom(); return;
  }
  detail.textContent='Found '+tests.length+' pinned test file(s) and '+sourceFiles.length+' source file(s) in the approved scope. The only available command is node --test. Dependencies will not be installed; network and credentials remain disabled. A separate approval is required.';
  const actions=document.createElement('div'); actions.className='work-approval-actions';
  const prepare=document.createElement('button'); prepare.type='button'; prepare.textContent='Prepare isolated test run';
  actions.append(prepare); card.append(heading,detail,actions); $('messages').append(card); scrollBottom();
  prepare.addEventListener('click',async()=>{
    prepare.disabled=true; prepare.textContent='Preparing exact test plan…';
    try {
      const observe=[...new Set([...tests,...sourceFiles.map(file=>file.path),...(report.files||[]).filter(file=>file.path==='package.json').map(file=>file.path)])].slice(0,64);
      const response=await fetch('/api/work/'+encodeURIComponent(workId)+'/prepare-execution',{
        method:'POST',headers:{'content-type':'application/json','authorization':'Bearer '+authToken},
        body:JSON.stringify({
          allowedPaths:actualAllowed,readOnlyPaths:actualReadOnly,observePaths:observe,
          budget:{maxOperations:8,maxDurationMs:30000},
          executionCommandIds:['ngen.github.node-tests'],verificationCommandIds:['ngen.github.node-tests']
        })
      });
      const plan=await response.json().catch(()=>({}));
      if(!response.ok||plan.status!=='AWAITING_EXECUTION_APPROVAL'||!plan.approvalRequired||!plan.approvalId||!plan.specHash) {
        throw new Error(plan.error||'execution_approval_preview_incomplete');
      }
      prepare.remove();
      const preview=document.createElement('section'); preview.className='work-approval';
      const previewTitle=document.createElement('b'); previewTitle.textContent='Second approval required · exact isolated test command';
      const previewDetail=document.createElement('p');
      previewDetail.textContent='Repository: '+source.owner+'/'+source.repo+' · Commit: '+source.commitSha+'. Command: node --test. Writable scope: '+plan.scope.allowedPaths.join(', ')+'. Read-only: '+plan.scope.readOnlyPaths.join(', ')+'. Budget: '+plan.scope.budget.maxOperations+' operations / '+plan.scope.budget.maxDurationMs+' ms. Network: disabled. Credentials: disabled. Dependency install: disabled. GitHub writes: disabled. Execution command digest: '+plan.scope.commandContracts.execution.digest+'. Verification command digest: '+plan.scope.commandContracts.verification.digest+'. Separate verifier provider: '+plan.scope.verificationProviderDistinct+'.';
      const previewActions=document.createElement('div'); previewActions.className='work-approval-actions';
      const approve=document.createElement('button'); approve.type='button'; approve.textContent='Approve this exact test run';
      const close=document.createElement('button'); close.type='button'; close.textContent='Close';
      previewActions.append(approve,close); preview.append(previewTitle,previewDetail,previewActions); $('messages').append(preview); scrollBottom();
      close.addEventListener('click',()=>preview.remove(),{once:true});
      approve.addEventListener('click',async()=>{
        approve.disabled=true; close.disabled=true; approve.textContent='Recording approval…';
        let accepted=false;
        try {
          const approvalResponse=await fetch('/api/work/'+encodeURIComponent(workId)+'/approve-execution',{
            method:'POST',headers:{'content-type':'application/json','authorization':'Bearer '+authToken},
            body:JSON.stringify({approvalId:plan.approvalId,specHash:plan.specHash})
          });
          const receipt=await approvalResponse.json().catch(()=>({}));
          if(!approvalResponse.ok||receipt.accepted!==true) throw new Error(receipt.error||'execution_approval_failed');
          accepted=true; preview.remove();
          $('work-state').textContent='EXECUTION APPROVED'; $('work-title').textContent=source.owner+'/'+source.repo;
          $('work-description').textContent='The exact node --test command was approved and journaled. Waiting for isolated execution and separate verification.';
          $('proof-state').textContent='TESTS RUNNING';
          addEvent('Second approval accepted','Execution spec hash and provider command contracts were approved and journaled.','done');
          await followGitHubExecution(workId,source);
        } catch(error) {
          $('work-state').textContent=accepted?'EXECUTION STATUS UNKNOWN':'EXECUTION APPROVAL FAILED';
          $('work-description').textContent=error.message;
          addEvent('Test run not verified',error.message,'done');
          if(accepted) {
            const recovery=document.createElement('section'); recovery.className='repo-result';
            const recoveryTitle=document.createElement('b'); recoveryTitle.textContent='Execution accepted · status needs refresh';
            const recoveryDetail=document.createElement('p'); recoveryDetail.textContent='The runtime accepted the approval, but this browser did not receive a verified terminal result. Check the durable Work status before drawing a conclusion.';
            const retry=document.createElement('button'); retry.type='button'; retry.textContent='Refresh Work status';
            retry.addEventListener('click',async()=>{retry.disabled=true;retry.textContent='Checking…';try{await followGitHubExecution(workId,source)}catch(nextError){retry.disabled=false;retry.textContent='Retry status check';recoveryDetail.textContent=nextError.message}});
            recovery.append(recoveryTitle,recoveryDetail,retry); $('messages').append(recovery); scrollBottom();
          } else {
            approve.disabled=false; close.disabled=false; approve.textContent='Retry exact test approval';
          }
        }
      });
    } catch(error) {
      prepare.disabled=false; prepare.textContent='Retry test plan';
      detail.textContent='Could not prepare the bounded test plan: '+error.message;
      addEvent('Test plan rejected',error.message,'done');
    }
  });
}
async function followGitHubExecution(workId, source) {
  let lastStatus='';
  for(let attempt=0;attempt<180;attempt++) {
    const response=await fetch('/api/work/'+encodeURIComponent(workId)+'/status',{headers:{authorization:'Bearer '+authToken},cache:'no-store'});
    const status=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(status.error||status.journal||'execution_status_unavailable');
    if(status.status!==lastStatus) {
      lastStatus=status.status;
      addEvent('Execution · '+status.status,'Canonical journal events '+(status.eventCount??0),'active');
      $('work-state').textContent=status.status;
    }
    if(['COMPLETED','FAILED','INCONCLUSIVE','OUTCOME_UNKNOWN','START_FAILED'].includes(status.status)) {
      const providers=status.execution?.providerStatus?.identities;
      const providersVerified=status.execution?.providerStatus?.ready===true&&providers?.execution?.id!==providers?.verification?.id&&/^[a-f0-9]{64}$/.test(providers?.execution?.runtimeDigest||'')&&/^[a-f0-9]{64}$/.test(providers?.verification?.runtimeDigest||'');
      const verified=status.status==='COMPLETED'&&status.verdict==='PASS'&&status.integrity?.valid===true&&providersVerified;
      $('proof-state').textContent=verified?'PASS · INDEPENDENT TESTS':status.verdict==='FAIL'?'FAIL':'INCONCLUSIVE';
      $('work-title').textContent=source.owner+'/'+source.repo;
      $('work-description').textContent=verified?'The isolated test run and separate verification completed PASS with valid journal integrity. No repository changes were published.':'No verified PASS. Status: '+status.status+' · verdict: '+(status.verdict||'unknown')+'. No result is promoted to PASS without terminal journal evidence.';
      const card=document.createElement('section'); card.className='repo-result';
      const heading=document.createElement('b'); heading.textContent=verified?'Independent test verification passed':'Test run ended without verified PASS';
      const detail=document.createElement('p'); detail.textContent='Commit '+source.commitSha+' · status '+status.status+' · verdict '+(status.verdict||'unknown')+'. Execution and verification provider identities are recorded in Work status. Repository writes and PR publication remain disabled.';
      const receipt=document.createElement('p'); receipt.textContent='Journal integrity: '+(status.integrity?.valid===true?'valid':'not verified')+'. Approval journal hash: '+(status.execution?.approvalJournalHash||'not available')+'.';
      card.append(heading,detail,receipt); $('messages').append(card); scrollBottom();
      addEvent(verified?'Independent verification passed':'Execution did not produce verified PASS',detail.textContent,'done');
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,1500));
  }
  throw new Error('github_execution_status_timeout');
}
async function startGitHubInspection(event) {
  event?.preventDefault();
  if(busy||!authToken) { if(!authToken) showAuth(); return; }
  const owner=$('repo-owner').value.trim(), repo=$('repo-name').value.trim(), branch=$('repo-branch').value.trim();
  const goal=$('repo-goal').value.trim(), allowed=parsePathList($('repo-write-paths').value), readOnly=parsePathList($('repo-read-paths').value);
  if(!/^[A-Za-z0-9_.-]{1,100}$/.test(owner)||!/^[A-Za-z0-9_.-]{1,100}$/.test(repo)||!branch||!goal||!allowed.length||!readOnly.length) {
    $('repo-error').textContent='Enter a valid owner, repository, branch, objective and at least one path in each scope.';
    return;
  }
  $('repo-submit').disabled=true; $('repo-submit').textContent='Resolving branch…'; $('repo-error').textContent='';
  $('work-state').textContent='PREPARING SOURCE'; $('work-title').textContent=owner+'/'+repo;
  $('work-description').textContent='Resolving the selected branch to an exact commit and building an approval preview. No source has been read yet.';
  addEvent('GitHub inspection requested','Preparing a commit-pinned, read-only source review for '+owner+'/'+repo+'.','active');
  try {
    const response=await fetch('/api/work/prepare-github',{
      method:'POST',headers:{'content-type':'application/json','authorization':'Bearer '+authToken},
      body:JSON.stringify({
        goal,owner,repo,branch,allowedPaths:allowed,readOnlyPaths:readOnly,
        observePaths:[...new Set([...allowed,...readOnly])],
        budget:{maxOperations:8,maxDurationMs:30000}
      })
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(result.error||'github_source_prepare_failed');
    if(result.status!=='AWAITING_APPROVAL'||!result.approvalRequired||!result.approvalId||!result.specHash||!result.source?.commitSha) {
      throw new Error('github_source_approval_preview_incomplete');
    }
    closeGitHubModal();
    $('work-state').textContent='AWAITING APPROVAL'; $('proof-state').textContent='NOT STARTED';
    $('work-description').textContent='Review the exact repository, commit and read/write scopes before approving.';
    addEvent('Pinned source ready','Branch resolved to '+result.source.commitSha+'. Approval is required before materialization.','done');
    addGitHubApprovalCard(result,{allowed,readOnly});
  } catch(error) {
    $('work-state').textContent='NOT STARTED'; $('work-description').textContent=error.message;
    $('repo-error').textContent=error.message; addEvent('GitHub source not prepared',error.message,'done');
  } finally { $('repo-submit').disabled=false; $('repo-submit').innerHTML='Prepare source review <span>→</span>'; }
}
$('run-fixture').addEventListener('click',startFixtureWork);\n$('inspect-github').addEventListener('click',openGitHubModal);\n$('repo-cancel').addEventListener('click',closeGitHubModal);\n$('repo-close').addEventListener('click',closeGitHubModal);\n$('repo-form').addEventListener('submit',startGitHubInspection);
$('send-button').addEventListener('click',()=>busy?controller?.abort():sendMessage($('composer').value));
$('composer').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();sendMessage($('composer').value)}});
$('composer').addEventListener('input',()=>{const el=$('composer');el.style.height='auto';el.style.height=Math.min(el.scrollHeight,160)+'px'});
$('clear-button').addEventListener('click',()=>{if(busy)controller?.abort();messages.length=0;$('messages').replaceChildren();$('welcome').hidden=false;$('timeline').innerHTML='<div class="timeline-empty">Waiting for your first message.</div>';eventCount=0;$('event-total').textContent='0 events';$('activity-count').textContent='0';$('work-state').textContent='IDLE';$('work-title').textContent='No active work';$('work-description').textContent='Chat messages and Work actions are distinct. Use Inspect GitHub for a pinned source review or the isolated benchmark for a synthetic security run.';$('proof-state').textContent='NOT STARTED'});
$('new-work').addEventListener('click',()=>$('clear-button').click());
$('activity-toggle').addEventListener('click',()=>$('activity-panel').classList.toggle('open'));
$('activity-nav').addEventListener('click',()=>$('activity-panel').classList.toggle('open'));
$('settings-button').addEventListener('click',()=>{sessionStorage.removeItem('ngen.operator.token');authToken='';showAuth()});
document.querySelectorAll('[data-prompt]').forEach(button=>button.addEventListener('click',()=>sendMessage(button.dataset.prompt)));
checkStatus();
if(!authToken) showAuth();
else {
  fetch('/api/chat/status',{headers:{authorization:'Bearer '+authToken}}).then(r=>{if(r.status===401){authToken='';sessionStorage.removeItem('ngen.operator.token');showAuth()}}).catch(()=>{});
}
`;
