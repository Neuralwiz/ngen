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
    <button class="nav-item" id="activity-nav"><span class="nav-icon">⌁</span> Live activity <span class="nav-count" id="activity-count">0</span></button>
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
        <button class="icon-button" id="activity-toggle" title="Toggle live activity" aria-label="Toggle live activity">⌁</button>
      </div>
    </header>

    <section class="conversation" id="conversation">
      <div class="welcome" id="welcome">
        <div class="welcome-mark"><span class="welcome-orbit"></span><span class="welcome-core">N</span></div>
        <div class="eyebrow">THE EVIDENCE-FIRST WORKSPACE</div>
        <h1>What are we<br><em>working on?</em></h1>
        <p>One conversation. A real runtime. Every important action visible, every result backed by evidence.</p>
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
          <div class="composer-actions"><button class="attach-button" id="clear-button" title="Clear conversation">↺</button><button class="work-button" id="run-work-button" title="Prepare the synthetic BOLA benchmark">Run Work</button><button class="send-button" id="send-button" aria-label="Send message">↑</button></div>
        </div>
      </div>
      <div class="composer-disclaimer">NGEN explains its work as it happens. Execution claims require runtime receipts and independent verification.</div>
    </footer>
  </main>

  <aside class="activity-panel" id="activity-panel">
    <div class="activity-header"><div><div class="panel-eyebrow">OBSERVABILITY</div><h2>Live activity</h2></div><span class="live-badge"><i></i> LIVE</span></div>
    <div class="work-card"><div class="work-card-top"><span class="work-symbol">◈</span><span class="work-state" id="work-state">IDLE</span></div><b id="work-title">No active work</b><p id="work-description">Approved Work appears here with live journal events and proof status.</p></div>
    <div class="timeline-heading"><span>REQUEST TRACE</span><span id="event-total">0 events</span></div>
    <div class="timeline" id="timeline"><div class="timeline-empty">Waiting for your first message.</div></div>
    <div class="proof-card"><div class="proof-card-head"><span>PROOF STATUS</span><span class="proof-neutral" id="proof-state">NOT STARTED</span></div><div class="proof-row"><span>Model response</span><b id="proof-model">—</b></div><div class="proof-row"><span>Runtime execution</span><b class="muted" id="proof-runtime">Not connected</b></div><div class="proof-row"><span>Independent verifier</span><b class="muted" id="proof-verifier">Not started</b></div><div class="proof-row"><span>Evidence receipt</span><b class="muted" id="proof-receipt">None</b></div></div>
    <div class="panel-foot"><span class="shield">⛨</span><span>Claims are not proof.<br><b>Receipts decide what is real.</b></span></div>
  </aside>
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
.composer-wrap{flex-shrink:0;padding:13px 25px 17px;background:linear-gradient(180deg,transparent,#090c12 20%)}.composer-shell{width:min(790px,100%);margin:0 auto;border:1px solid #2a3a50;border-radius:13px;background:linear-gradient(145deg,#121b28,#0d141e);box-shadow:0 10px 36px #0005;transition:border-color .15s}.composer-shell:focus-within{border-color:#52739c}.composer-shell textarea{display:block;width:100%;resize:none;max-height:160px;min-height:53px;padding:15px 16px 8px;border:0;outline:0;background:transparent;color:#e6edf7;font-size:13px;line-height:1.5}.composer-shell textarea::placeholder{color:#697a90}.composer-tools{height:39px;padding:0 9px 8px 14px;display:flex;align-items:center;justify-content:space-between}.composer-hint{font:9px 'DM Mono',monospace;color:#718197}.hint-dot{display:inline-block;width:5px;height:5px;border-radius:50%;background:#86cba9;margin-right:6px}.hint-separator{padding:0 5px;color:#46566b}.composer-actions{display:flex;gap:7px}.attach-button,.send-button{width:28px;height:28px;border-radius:8px;display:grid;place-items:center}.attach-button{border:1px solid #28374a;background:#111b27;color:#8296b0;font-size:15px}.work-button{height:28px;padding:0 11px;border:1px solid #496487;border-radius:8px;background:#152338;color:#b9d5fa;font:10px 'DM Mono',monospace;letter-spacing:.02em;transition:background .15s,border-color .15s}.work-button:hover{background:#1b304a;border-color:#789dce}.work-button:disabled{opacity:.45;cursor:not-allowed}.send-button{border:1px solid #8db9f8;background:linear-gradient(145deg,#c1d9ff,#80a9e7);color:#0a1422;font-size:19px;font-weight:700;box-shadow:0 2px 15px #8db9f833}.send-button:disabled{opacity:.4;cursor:not-allowed}.composer-disclaimer{text-align:center;font-size:9px;color:#536277;margin-top:9px}
.work-approval-card{margin-top:12px;padding:13px;border:1px solid #456184;border-radius:10px;background:linear-gradient(145deg,#152235,#101824);white-space:normal}.work-approval-card h3{margin:0 0 7px;font:600 12px Manrope;color:#e4edf9}.work-approval-card p{margin:5px 0;color:#9eafc5;font-size:10px;line-height:1.55}.work-approval-card code{font:9px 'DM Mono',monospace;color:#c4d9f6;overflow-wrap:anywhere}.work-approval-card button{margin-top:10px;padding:8px 12px;border:1px solid #91b9ef;border-radius:7px;background:#c1d9ff;color:#0b1522;font-size:10px;font-weight:700}.work-approval-card button:disabled{opacity:.5;cursor:not-allowed}.work-approval-card .scope-row{margin-top:8px;padding-top:8px;border-top:1px solid #2a3a50}.work-event-note{color:#a7bad1;font-size:10px;line-height:1.55}
.activity-panel{background:rgba(11,15,22,.96);border-left:1px solid var(--line);padding:24px 17px 15px;display:flex;flex-direction:column;min-width:0;overflow-y:auto}.activity-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:21px}.activity-header h2{font:600 16px Manrope;letter-spacing:-.03em;margin:5px 0 0}.live-badge{font:9px 'DM Mono',monospace;color:#87c8a9;display:flex;align-items:center;gap:6px}.live-badge i{width:5px;height:5px;background:#87c8a9;border-radius:50%;box-shadow:0 0 9px #87c8a9}.work-card{border:1px solid #253448;border-radius:10px;padding:13px;background:linear-gradient(145deg,#121e2c,#0d141e)}.work-card-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}.work-symbol{color:#a6c8f6;font-size:16px}.work-state{font:9px 'DM Mono',monospace;color:#7f91a8}.work-card>b{font-size:11px;font-weight:600}.work-card p{font-size:10px;line-height:1.6;color:#78889d;margin:6px 0 0}.timeline-heading{display:flex;justify-content:space-between;margin:26px 0 15px;font:9px 'DM Mono',monospace;letter-spacing:.1em;color:#74849a}.timeline-heading span+span{letter-spacing:0;color:#586980}.timeline{display:flex;flex-direction:column;gap:0;min-height:110px}.timeline-empty{font-size:10px;color:#536278;padding:2px 0}.event{display:grid;grid-template-columns:13px 1fr;gap:9px;position:relative;padding:0 0 16px}.event:not(:last-child):before{content:'';position:absolute;left:5px;top:12px;bottom:0;width:1px;background:#263447}.event-dot{width:11px;height:11px;border:1px solid #536a85;border-radius:50%;background:#101a27;z-index:1}.event.done .event-dot{background:#8acfb0;border-color:#8acfb0;box-shadow:0 0 9px #8acfb044}.event.active .event-dot{border-color:#9bbff2;box-shadow:0 0 0 3px #8eb8ff18}.event b{display:block;font-size:10px;font-weight:600;color:#c8d4e4}.event small{display:block;color:#718197;font-size:9px;line-height:1.5;margin-top:3px}.event time{display:block;color:#53647b;font:8px 'DM Mono',monospace;margin-top:4px}.proof-card{margin-top:auto;border:1px solid #233247;border-radius:10px;padding:12px;background:#0e151f}.proof-card-head{display:flex;justify-content:space-between;align-items:center;font:9px 'DM Mono',monospace;color:#8495aa;margin-bottom:12px}.proof-neutral{font-size:8px;color:#c5a873;border:1px solid #4b3c28;border-radius:4px;padding:3px 5px}.proof-row{display:flex;justify-content:space-between;gap:8px;padding:7px 0;border-top:1px solid #1c2837;font-size:9px;color:#8695a8}.proof-row b{font-size:9px;color:#a5c9f4;font-weight:500;text-align:right}.proof-row b.muted{color:#596a80}.panel-foot{display:flex;gap:9px;align-items:center;margin-top:14px;color:#728198;font-size:9px;line-height:1.6}.panel-foot b{color:#aab8ca;font-weight:500}.shield{font-size:18px;color:#91b5e7}
.auth-overlay{position:fixed;inset:0;z-index:10;background:#05080dcc;backdrop-filter:blur(14px);display:grid;place-items:center;padding:20px}.auth-overlay[hidden]{display:none}.auth-card{width:min(410px,100%);border:1px solid #2a3b52;border-radius:17px;padding:29px;background:linear-gradient(145deg,#151f2d,#0c121b);box-shadow:0 25px 90px #0009}.auth-mark{width:38px;height:38px;border-radius:12px;background:linear-gradient(145deg,#b3d2ff,#678fd4);color:#07101e;display:grid;place-items:center;font:800 19px Manrope;margin-bottom:22px}.auth-card h2{font:700 24px Manrope;letter-spacing:-.04em;margin:10px 0}.auth-card p{font-size:12px;line-height:1.7;color:#91a0b4}.auth-card label{display:block;font:10px 'DM Mono',monospace;color:#93a3b8;margin:21px 0 7px}.auth-card input{width:100%;height:42px;border:1px solid #2b3e55;border-radius:8px;background:#0a111b;color:#eaf1fa;padding:0 11px;outline:0;font-size:12px}.auth-card input:focus{border-color:#8db9f8}.auth-submit{width:100%;height:41px;border:0;border-radius:8px;background:linear-gradient(110deg,#b7d2fa,#80a9e7);color:#0a1524;font-weight:700;font-size:11px;margin-top:12px}.auth-submit span{float:right;font-size:16px}.auth-card>small{display:block;margin-top:16px;color:#66768b;font-size:9px;line-height:1.5}.auth-error{color:#e2a2a2;font-size:10px;min-height:15px;margin-top:8px}
@keyframes rise{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}@keyframes pulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}
@media(max-width:1120px){.app{grid-template-columns:190px minmax(0,1fr)}.activity-panel{display:none}.activity-panel.open{display:flex;position:absolute;right:0;top:62px;bottom:0;width:286px;z-index:4;box-shadow:-20px 0 50px #0008}.topbar{padding:0 18px}.composer-wrap{padding-left:18px;padding-right:18px}}
@media(max-width:720px){.app{grid-template-columns:minmax(0,1fr);min-height:100dvh;height:100dvh}.sidebar{display:none}.topbar{height:54px;padding:0 13px}.breadcrumb{font-size:10px}.top-actions{gap:9px}.connection{font-size:8px}.model-chip{font-size:9px}.conversation{padding:24px 14px 12px}.welcome{margin:8vh auto 15px}.welcome h1{font-size:39px}.welcome>p{font-size:12px}.prompt-grid{grid-template-columns:1fr;margin-top:25px;gap:7px}.prompt-card{min-height:67px;padding:10px 12px 10px 40px}.prompt-icon{position:absolute;left:12px;top:12px}.prompt-card b{font-size:10px}.prompt-card small{font-size:9px}.composer-wrap{padding:10px 12px 12px}.composer-disclaimer{font-size:8px}.activity-panel.open{top:54px;width:min(310px,88vw)}.message-content{font-size:12px}.messages{gap:17px}}
`;
export const CHAT_JS = `
const $ = (id) => document.getElementById(id);
const messages = [];
let busy = false;
let controller = null;
let workBusy = false;
let activeWorkId = null;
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
  $('run-work-button').disabled=value || workBusy;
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
    $('proof-runtime').textContent=status.runtime?.workKernelConnected
      ? 'Work runtime configured'
      : status.runtime?.workRuntimeBindingConfigured
        ? 'Work runtime awaiting secrets / image'
        : status.runtime?.executionProviderConfigured
          ? 'Provider ready · Work bridge missing'
          : 'Not connected';
    if (!status.operatorConfigured) {
      $('connection-label').textContent='Operator auth missing';
      $('runtime-label').textContent='Setup required';
    }
  } catch {
    $('connection-label').textContent='Status unavailable';
    $('runtime-label').textContent='Offline?';
  }
}
function appendApprovalLine(card, label, values) {
  const row = document.createElement("p");
  row.className = "scope-row";
  row.textContent = label + ": " + (Array.isArray(values) ? values.join(", ") : String(values ?? "—"));
  card.append(row);
}
function formatWorkEvent(event) {
  const p = event.payload || {};
  switch (event.type) {
    case "work.accepted":
      return {
        title: "Work scope locked",
        detail: "Writable: " + (p.allowedPaths || []).join(", ") + " · Read-only: " + (p.readOnlyPaths || []).join(", "),
        message: "The Work has been accepted. Its writable and read-only scopes, command grants, budgets and provider identities are now recorded in the journal.",
        state: "done",
      };
    case "observation.recorded":
      return {
        title: "Source observed",
        detail: (p.observedFiles || []).length + " files read and hashed for this attempt.",
        message: "NGEN inspected " + (p.observedFiles || []).length + " scoped files. Their hashes and artifact references were recorded before a decision.",
        state: "done",
      };
    case "work.transition":
      return {
        title: "Work state",
        detail: p.state || "State transition recorded.",
        message: "The Work runtime moved into " + (p.state || "a new state") + ". This is a journaled state transition.",
        state: "active",
      };
    case "plan.updated":
      return {
        title: "NGEN explanation",
        detail: p.summary || "Plan updated.",
        message: "NGEN's current explanation: " + (p.summary || "The plan was updated."),
        state: "active",
      };
    case "operation.started":
      return {
        title: "Allowlisted operation started",
        detail: (p.capability || "operation") + " · " + (p.commandId || "no command ID"),
        message: "The Gate is running the approved operation " + (p.commandId || "") + " through its isolated provider. This is an execution event, not yet a proof verdict.",
        state: "active",
      };
    case "operation.settled":
      return {
        title: "Execution receipt",
        detail: (p.commandId || p.capability || "operation") + " · " + (p.outcome || "unknown") + " · exit " + (p.exitCode ?? "unknown"),
        message: "The execution provider returned outcome " + (p.outcome || "unknown") + " with exit code " + (p.exitCode ?? "unknown") + ". This receipt is journaled; independent verification is still separate.",
        state: p.outcome === "completed" ? "done" : "active",
      };
    case "operation.evidence_stored":
      return {
        title: "Execution evidence stored",
        detail: "Provider output was stored as an artifact reference.",
        message: "The operation's output evidence was stored separately from the model's explanation.",
        state: "done",
      };
    case "verification.completed":
      $("proof-verifier").textContent = p.verdict || "INCONCLUSIVE";
      return {
        title: "Independent verifier",
        detail: "Verdict: " + (p.verdict || "INCONCLUSIVE") + " · target " + String(p.targetDigest || "unknown").slice(0, 12),
        message: "The separate verification provider returned " + (p.verdict || "INCONCLUSIVE") + ". The candidate is not considered complete until the kernel also re-observes the target.",
        state: p.verdict === "PASS" ? "done" : "active",
      };
    case "target.observed":
      return {
        title: "Target re-observed",
        detail: (p.path || "target") + " · SHA-256 " + String(p.sha256 || "").slice(0, 16),
        message: "After verification, NGEN re-read the exact target and compared its digest with the verified candidate.",
        state: "done",
      };
    case "work.completed":
      $("proof-state").textContent = p.status === "verified" ? "PASS" : "COMPLETED";
      $("proof-receipt").textContent = String(p.targetDigest || "Recorded").slice(0, 16);
      $("proof-verifier").textContent = "PASS";
      return {
        title: "Verified Work completed",
        detail: "Target digest " + String(p.targetDigest || "unknown").slice(0, 16) + " · " + ((p.evidenceRefs || []).length) + " evidence refs",
        message: "The kernel recorded a verified completion after independent verification and a final target re-observation. This is the proof receipt; the model's text alone was not used as evidence.",
        state: "done",
      };
    case "work.waiting_owner":
      return {
        title: "Waiting for operator",
        detail: p.reason || "Owner input is required.",
        message: "NGEN stopped before continuing and is waiting for an explicit operator decision: " + (p.reason || "Owner input required."),
        state: "active",
      };
    case "work.stopped":
      return {
        title: "Work stopped",
        detail: (p.status || "STOPPED") + " · " + (p.reason || "Bounded stop."),
        message: "The Work stopped with status " + (p.status || "STOPPED") + ". No PASS is implied.",
        state: "active",
      };
    case "work.inconclusive":
      return {
        title: "Outcome inconclusive",
        detail: p.reason || "The proof requirements were not satisfied.",
        message: "NGEN could not establish a complete proof. The result remains INCONCLUSIVE; it is not reported as success.",
        state: "active",
      };
    case "work.escalated":
      return {
        title: "Strategy escalated",
        detail: p.reason || "The current strategy needs review.",
        message: "The system detected repeated equivalent failures and escalated instead of continuing blindly.",
        state: "active",
      };
    case "operation.rolled_back":
      return {
        title: "Patch rolled back",
        detail: p.reason || "The candidate was reverted after verification did not pass.",
        message: "The candidate change was rolled back because verification did not establish PASS.",
        state: "done",
      };
    default:
      return {
        title: event.type || "Work event",
        detail: p.reason || p.summary || p.commandId || "A journaled Work event was recorded.",
        message: "NGEN recorded " + (event.type || "a Work event") + ".",
        state: "done",
      };
  }
}
function renderWorkEvent(event) {
  const view = formatWorkEvent(event);
  addEvent(view.title, view.detail, view.state);
  addMessage("assistant", view.message);
  if (event.type === "work.completed") {
    $("work-state").textContent = "VERIFIED";
    $("work-title").textContent = "Work completed with proof";
    $("work-description").textContent = "Independent verification passed and the target digest was re-observed.";
  }
  scrollBottom();
}
function updateWorkStatus(status) {
  const value = status.status || "UNKNOWN";
  const verdict = status.verdict || "INCONCLUSIVE";
  $("work-state").textContent = value.replaceAll("_", " ");
  $("proof-state").textContent = verdict;
  if (value === "COMPLETED" && verdict === "PASS") {
    $("work-title").textContent = "Verified result";
    $("work-description").textContent = "NGEN completed the synthetic BOLA Work with an independently verified PASS.";
    $("proof-verifier").textContent = "PASS";
    addEvent("Proof status: PASS", "The terminal status came from the Work Runtime after checking the hash-chained journal.", "done");
  } else if (value === "WAITING_OWNER") {
    $("work-title").textContent = "Waiting for your decision";
    $("work-description").textContent = "NGEN paused safely. No successful completion is claimed.";
    $("proof-state").textContent = "WAITING OWNER";
    addEvent("Operator input required", "The Work stopped at an owner boundary.", "active");
  } else if (value === "INCONCLUSIVE" || value === "OUTCOME_UNKNOWN" || value === "START_FAILED" || value === "FAILED") {
    $("work-title").textContent = "No verified completion";
    $("work-description").textContent = "Status: " + value + ". NGEN will not convert an unknown or failed outcome into PASS.";
    $("proof-state").textContent = value;
    addEvent("No PASS", "The Work ended without a verified completion receipt.", "active");
  }
}
async function streamWork(workId) {
  const response = await fetch("/api/work/" + encodeURIComponent(workId) + "/stream", {
    headers: { authorization: "Bearer " + authToken },
    cache: "no-store",
  });
  if (!response.ok || !response.body) {
    const problem = await response.json().catch(() => ({}));
    throw new Error(problem.error || "Work event stream unavailable (" + response.status + ").");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() || "";
    for (const block of blocks) {
      let eventName = "message";
      const data = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).trim());
      }
      if (!data.length) continue;
      let payload;
      try { payload = JSON.parse(data.join("\n")); } catch { continue; }
      if (eventName === "work") renderWorkEvent(payload);
      else if (eventName === "status") updateWorkStatus(payload);
      else if (eventName === "error") {
        addEvent("Journal stream error", payload.error || "The journal could not be read.", "active");
        $("work-state").textContent = "STREAM ERROR";
        $("work-description").textContent = payload.error || "Journal stream error.";
      }
    }
  }
}
async function approveWork(approval, card, button) {
  if (workBusy) return;
  workBusy = true;
  activeWorkId = approval.workId;
  $("run-work-button").disabled = true;
  button.disabled = true;
  button.textContent = "Starting…";
  try {
    const response = await fetch("/api/work/" + encodeURIComponent(approval.workId) + "/approve", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + authToken },
      body: JSON.stringify({ approvalId: approval.approvalId, specHash: approval.specHash }),
    });
    if (response.status === 401) throw new Error("Operator token was rejected.");
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Approval failed (" + response.status + ").");
    button.textContent = "Approved";
    card.querySelector(".approval-status").textContent = "Approved. Starting isolated runtime…";
    $("work-state").textContent = "APPROVED / STARTING";
    $("work-title").textContent = "NGEN is starting the Work";
    $("work-description").textContent = "The explicit approval is recorded. Waiting for the Container and live journal.";
    $("proof-state").textContent = "IN PROGRESS";
    addEvent("Operator approved Work", "Approval is bound to the displayed spec hash. Container startup is now requested.", "done");
    await streamWork(approval.workId);
  } catch (error) {
    button.disabled = false;
    button.textContent = "Retry approval";
    card.querySelector(".approval-status").textContent = error.message;
    addEvent("Work approval or stream failed", error.message, "active");
  } finally {
    workBusy = false;
    activeWorkId = null;
    $("run-work-button").disabled = busy;
  }
}
async function prepareWork(value) {
  const goal = value.trim();
  if (!goal || workBusy || busy) return;
  if (!authToken) { showAuth(); return; }
  workBusy = true;
  $("run-work-button").disabled = true;
  messages.push({ role: "user", content: goal });
  addMessage("user", goal);
  $("composer").value = "";
  $("composer").style.height = "auto";
  const responseNode = addMessage("assistant", "Preparing a bounded synthetic Work. Nothing has executed yet.");
  $("work-state").textContent = "PREPARING";
  $("work-title").textContent = "Synthetic BOLA / IDOR Work";
  $("work-description").textContent = "Preparing the fixed fixture, read/write scope, command allowlists and budget.";
  $("proof-state").textContent = "AWAITING APPROVAL";
  $("proof-verifier").textContent = "Not started";
  $("proof-receipt").textContent = "None";
  const prepEvent = addEvent("Preparing Work", "Locking the synthetic target and exact permission scope. No execution yet.", "active");
  try {
    const response = await fetch("/api/work/prepare", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + authToken },
      body: JSON.stringify({ goal, fixtureId: "bola-api" }),
    });
    if (response.status === 401) throw new Error("Operator token was rejected.");
    const approval = await response.json().catch(() => ({}));
    if (!response.ok) {
      const missing = Array.isArray(approval.missing) ? " Missing: " + approval.missing.join(", ") + "." : "";
      throw new Error((approval.error || "Unable to prepare Work (" + response.status + ").") + missing);
    }
    activeWorkId = approval.workId;
    setActiveEvent(prepEvent, "done", "Exact Work scope locked. Waiting for your approval.");
    responseNode.textContent = "Review the complete scope below. NGEN will not start until you approve it.";
    const card = document.createElement("section");
    card.className = "work-approval-card";
    const heading = document.createElement("h3");
    heading.textContent = approval.fixture?.label || "Synthetic security Work";
    card.append(heading);
    const status = document.createElement("p");
    status.className = "approval-status";
    status.textContent = "Awaiting your explicit approval. No Container has started.";
    card.append(status);
    const goalLine = document.createElement("p");
    goalLine.textContent = "Goal: " + approval.goal;
    card.append(goalLine);
    appendApprovalLine(card, "Writable", approval.scope?.writablePaths || []);
    appendApprovalLine(card, "Read-only", approval.scope?.readOnlyPaths || []);
    appendApprovalLine(card, "Observed", approval.scope?.observedPaths || []);
    appendApprovalLine(card, "Red probe", approval.scope?.executionCommands || []);
    appendApprovalLine(card, "Independent verifier", approval.scope?.verificationCommands || []);
    appendApprovalLine(card, "Budget", (approval.scope?.budget?.maxOperations || 0) + " operations · " + (approval.scope?.budget?.maxDurationMs || 0) + " ms");
    appendApprovalLine(card, "Network", "Internet disabled · synthetic fixture only · no external targets");
    const hash = document.createElement("p");
    hash.innerHTML = "Approval spec: <code>" + safe(String(approval.specHash || "").slice(0, 24)) + "…</code>";
    card.append(hash);
    const button = document.createElement("button");
    button.textContent = "Approve & Run";
    button.addEventListener("click", () => approveWork(approval, card, button));
    card.append(button);
    responseNode.append(card);
    $("work-state").textContent = "AWAITING APPROVAL";
    $("work-title").textContent = "Review the Work scope";
    $("work-description").textContent = "Nothing has executed. The next step requires your explicit approval.";
    addEvent("Approval required", "Work " + approval.workId + " is waiting for an operator click.", "active");
    workBusy = false;
    $("run-work-button").disabled = busy;
  } catch (error) {
    responseNode.textContent = "Work was not started: " + error.message;
    $("work-state").textContent = "NOT STARTED";
    $("work-title").textContent = "Work preparation blocked";
    $("work-description").textContent = error.message;
    $("proof-state").textContent = "NOT STARTED";
    addEvent("Work preparation blocked", error.message, "active");
    workBusy = false;
    activeWorkId = null;
    $("run-work-button").disabled = busy;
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
      const parts=buffer.split('\n\n'); buffer=parts.pop() || '';
      for(const part of parts) {
        for(const line of part.split('\n')) {
          if(!line.startsWith('data:')) continue;
          const data=line.slice(5).trim(); if(!data || data==='[DONE]') continue;
          let packet; try{packet=JSON.parse(data)}catch{continue}
          if(packet.type==='ngen.activity') {
            addEvent(packet.title || 'Runtime activity',packet.detail || 'Worker activity event.',packet.state || 'done');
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
      responseNode.textContent += responseNode.textContent ? '\n\n[Response stopped.]' : 'Response stopped.';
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
$('send-button').addEventListener('click',()=>busy?controller?.abort():sendMessage($('composer').value));
$('run-work-button').addEventListener('click',()=>prepareWork($('composer').value));
$('composer').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();sendMessage($('composer').value)}});
$('composer').addEventListener('input',()=>{const el=$('composer');el.style.height='auto';el.style.height=Math.min(el.scrollHeight,160)+'px'});
$('clear-button').addEventListener('click',()=>{if(busy)controller?.abort();messages.length=0;$('messages').replaceChildren();$('welcome').hidden=false;$('timeline').innerHTML='<div class="timeline-empty">Waiting for your first message.</div>';eventCount=0;$('event-total').textContent='0 events';$('activity-count').textContent='0';$('work-state').textContent='IDLE';$('work-title').textContent='No active work';$('work-description').textContent='Start a conversation to see the model and runtime activity here.';$('proof-state').textContent='NOT STARTED';$('proof-verifier').textContent='Not started';$('proof-receipt').textContent='None'});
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
