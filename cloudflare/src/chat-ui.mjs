export const CHAT_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#101110">
<title>NGEN — Think. Build. Verify.</title>
<link rel="stylesheet" href="/assets/app.css">
<script type="module" src="/assets/app.js"></script>
</head>
<body>
<div class="app">
  <main class="main">
    <header class="topbar">
      <a class="brand" href="/" aria-label="NGEN home"><span class="brand-mark">n</span><span class="brand-name">ngen</span></a>
      <div class="topbar-center"><span class="model-indicator"><i></i><span id="model-label">Grok · xAI</span></span></div>
      <div class="top-actions">
        <span id="runtime-pulse" hidden></span><span id="runtime-label" hidden></span><span id="connection-dot" hidden></span><span id="connection-label" hidden>Connecting</span>
        <span id="activity-count" hidden>0</span>
        <button class="menu-toggle" id="menu-toggle" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="app-menu">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
        </button>
      </div>
    </header>

    <section class="conversation" id="conversation">
      <div class="welcome" id="welcome">
        <div class="welcome-kicker"><span class="kicker-line"></span> YOUR INTELLIGENT WORKSPACE <span class="kicker-line"></span></div>
        <div class="welcome-mark" aria-hidden="true"><span>n</span><i></i></div>
        <h1>Make something<br><em>matter.</em></h1>
        <p class="welcome-copy">A thought, a question, a messy system. Bring it here.<br>NGEN helps you explore it, shape it, and get it done.</p>
        <div class="prompt-grid">
          <button class="prompt-card" data-prompt="Explore this idea with me. Ask the important questions, research the space and help me find the strongest direction."><span class="prompt-symbol">✳</span><span class="prompt-copy"><b>Explore an idea</b><small>Think it through, find a direction</small></span><span class="prompt-arrow">↗</span></button>
          <button class="prompt-card" data-prompt="Inspect this project deeply. Map its architecture, trace important flows and identify the highest-impact problems."><span class="prompt-symbol">⌘</span><span class="prompt-copy"><b>Understand a codebase</b><small>Map the system and find what matters</small></span><span class="prompt-arrow">↗</span></button>
          <button class="prompt-card" data-prompt="Help me turn this goal into a concrete plan with clear milestones, trade-offs and proof of completion."><span class="prompt-symbol">↗</span><span class="prompt-copy"><b>Plan something ambitious</b><small>Turn a goal into real progress</small></span><span class="prompt-arrow">↗</span></button>
        </div>
        <div class="welcome-foot"><span class="welcome-foot-dot"></span> Curious by default. Careful with reality.</div>
      </div>
      <div class="messages" id="messages" aria-live="polite"></div>
      <div class="streaming-indicator" id="streaming-indicator" hidden><span class="typing-dots"><i></i><i></i><i></i></span><span id="streaming-label">NGEN is thinking</span></div>
    </section>

    <footer class="composer-wrap">
      <div class="composer-shell">
        <textarea id="composer" rows="1" maxlength="16000" placeholder="Ask anything. Build something. Let's get into it…" aria-label="Message NGEN"></textarea>
        <div class="composer-bottom">
          <div class="composer-context"><span class="context-spark">✳</span><span id="composer-status">Ready when you are</span></div>
          <div class="composer-actions">
            <button class="send-button" id="send-button" type="button" aria-label="Send message"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg></button>
          </div>
        </div>
      </div>
      <div class="composer-note">NGEN can make mistakes. Important actions stay in your hands.</div>
    </footer>
  </main>

  <aside class="activity-panel" id="activity-panel" aria-label="Activity and evidence">
    <div class="activity-header"><div><div class="panel-eyebrow">LIVE WORKSPACE</div><h2>Activity</h2></div><button class="panel-close" id="activity-close" type="button" aria-label="Close activity">×</button></div>
    <div class="work-card"><div class="work-card-top"><span class="work-symbol">✳</span><span class="work-state" id="work-state">IDLE</span></div><b id="work-title">Nothing running</b><p id="work-description">Your work, decisions and verified results will show up here when they matter.</p></div>
    <div class="timeline-heading"><span>RECENT EVENTS</span><span id="event-total">0 events</span></div>
    <div class="timeline" id="timeline"><div class="timeline-empty">Your activity will appear here.</div></div>
    <div class="proof-card"><div class="proof-card-head"><span>VERIFICATION</span><span class="proof-neutral" id="proof-state">NOT STARTED</span></div><div class="proof-row"><span>Model</span><b id="proof-model">—</b></div><div class="proof-row"><span>Execution</span><b class="muted" id="proof-runtime">Not connected</b></div><div class="proof-row"><span>Independent check</span><b class="muted">Not started</b></div><div class="proof-row"><span>Evidence</span><b class="muted">None yet</b></div></div>
    <div class="panel-foot"><span>◈</span><span>Clear distinction between what was said, what ran, and what was proven.</span></div>
  </aside>
</div>

<div class="repo-modal" id="repo-modal" hidden>
  <form class="repo-card" id="repo-form">
    <div class="repo-card-head"><div><div class="eyebrow">CONNECT A SOURCE</div><h2>Bring in a repository</h2></div><button class="repo-close" id="repo-close" type="button" aria-label="Close">×</button></div>
    <p>Choose the exact source NGEN should inspect. It resolves the branch to a commit and waits for your approval before reading files.</p>
    <div class="repo-fields">
      <label>Owner<input id="repo-owner" autocomplete="off" placeholder="github owner" required maxlength="100"></label>
      <label>Repository<input id="repo-name" autocomplete="off" placeholder="repository name" required maxlength="100"></label>
      <label>Branch<input id="repo-branch" autocomplete="off" value="main" required maxlength="256"></label>
      <label class="wide">What should NGEN understand?<input id="repo-goal" value="Map the project architecture, entrypoints, dependencies and tests. Identify areas that need deeper investigation." required maxlength="2000"></label>
      <label class="wide">Potential repair paths<input id="repo-write-paths" value="src" required maxlength="512"></label>
      <label class="wide">Read-only paths<input id="repo-read-paths" value="README.md, docs, test, tests, spec, specs, package.json, package-lock.json, pnpm-lock.yaml, yarn.lock, tsconfig.json, .github, config, wrangler.jsonc" maxlength="1024"></label>
    </div>
    <div class="repo-note">This first step is read-only. No repository code is executed. You will review the exact commit and scope before source materialization.</div>
    <div class="repo-actions"><button class="repo-cancel" id="repo-cancel" type="button">Cancel</button><button class="repo-submit" id="repo-submit" type="submit">Prepare inspection <span>→</span></button></div>
    <div class="repo-error" id="repo-error" role="alert"></div>
  </form>
</div>

<div class="menu-layer" id="menu-layer" hidden>
  <button class="menu-scrim" id="menu-scrim" type="button" aria-label="Close menu"></button>
  <aside class="app-menu" id="app-menu" role="dialog" aria-modal="true" aria-label="NGEN menu">
    <div class="menu-header"><span class="menu-brand"><span class="brand-mark">n</span><span>ngen</span></span><button class="menu-close" id="menu-close" type="button" aria-label="Close menu">×</button></div>
    <nav class="menu-home" id="menu-home" aria-label="Main menu">
      <button class="menu-item" id="inspect-github" type="button"><span class="menu-item-icon">⌘</span><span><b>Repository</b><small>Inspect a codebase</small></span><span class="menu-chevron">›</span></button>
      <button class="menu-item" id="activity-toggle" type="button"><span class="menu-item-icon">◷</span><span><b>Activity</b><small>Work and verification</small></span><span class="menu-chevron">›</span></button>
      <button class="menu-item" data-menu-page="connections" type="button"><span class="menu-item-icon">⌁</span><span><b>API &amp; connections</b><small>Providers and account access</small></span><span class="menu-chevron">›</span></button>
      <button class="menu-item" data-menu-page="settings" type="button"><span class="menu-item-icon">⚙</span><span><b>Settings</b><small>Account and preferences</small></span><span class="menu-chevron">›</span></button>
      <div class="menu-separator"></div>
      <button class="menu-item menu-item-quiet" id="clear-button" type="button"><span class="menu-item-icon">＋</span><span><b>New conversation</b><small>Start fresh</small></span></button>
    </nav>
    <section class="menu-page" id="menu-connections" hidden>
      <button class="menu-back" type="button" data-menu-back>‹ Menu</button>
      <div class="menu-page-heading"><span class="menu-eyebrow">WORKSPACE</span><h2>API &amp; connections</h2><p>Provider status and secure account access.</p></div>
      <article class="connection-card"><div class="connection-card-head"><span class="connection-logo xai-logo">X</span><span class="connection-state" id="model-api-state">Checking</span></div><b>Model API · xAI</b><p>Reasoning and conversation provider.</p></article>
      <article class="connection-card"><div class="connection-card-head"><span class="connection-logo github-logo">GH</span><span class="connection-state" id="github-connection-state">Checking</span></div><b>GitHub</b><p>Repository access, isolated changes and pull requests.</p><div class="connection-card-actions"><small id="github-connection-detail">One-time secure app installation.</small><button class="connection-action" id="github-connect-button" type="button">Connect</button></div></article>
      <article class="connection-card"><div class="connection-card-head"><span class="connection-logo cloudflare-logo">CF</span><span class="connection-state" id="cloudflare-connection-state">Checking</span></div><b>Cloudflare Deploy</b><p>Automatic main → production deployment through Workers Builds.</p><div class="connection-card-actions"><small id="cloudflare-connection-detail">Checking deployment pipeline.</small></div></article>
      <p class="menu-footnote">GitHub uses a one-time app installation. Cloudflare deployment is already linked; no manual API key is needed.</p>
    </section>
    <section class="menu-page" id="menu-settings" hidden>
      <button class="menu-back" type="button" data-menu-back>‹ Menu</button>
      <div class="menu-page-heading"><span class="menu-eyebrow">PREFERENCES</span><h2>Settings</h2><p>Keep control simple. Sensitive actions remain yours.</p></div>
      <div class="settings-row"><span><b>Workspace</b><small>NGEN · Evidence-first work runtime</small></span><span class="settings-value">0.2</span></div>
      <button class="signout-button" id="settings-button" type="button">Sign out</button>
    </section>
  </aside>
</div>
</body>
</html>`;

export const CHAT_CSS = `
:root{color-scheme:dark;--bg:#101110;--surface:#151715;--surface-2:#1a1d1a;--line:#292d29;--line-soft:#222622;--ink:#f0f1eb;--muted:#a0a69e;--quiet:#707970;--accent:#c6d4c2;--accent-ink:#172018;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-synthesis:none;background:var(--bg);color:var(--ink)}
*{box-sizing:border-box}html,body{margin:0;min-width:320px;min-height:100%;background:var(--bg)}body{min-height:100vh}button,textarea,input{font:inherit}button{color:inherit;cursor:pointer}button:focus-visible,textarea:focus-visible,input:focus-visible{outline:2px solid #b9cbb5;outline-offset:3px}
.app{height:100dvh;min-height:540px;display:grid;grid-template-columns:minmax(0,1fr);overflow:hidden;background:radial-gradient(ellipse at 50% -38%,#333a31 0,transparent 58%),var(--bg)}
.main{min-width:0;min-height:0;display:flex;flex-direction:column;position:relative}
.topbar{height:66px;flex-shrink:0;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;padding:0 clamp(18px,4vw,58px);border-bottom:1px solid #ffffff0b;background:#101110d9;backdrop-filter:blur(22px);z-index:2}
.brand{display:inline-flex;align-items:center;gap:10px;width:max-content;text-decoration:none;color:var(--ink)}.brand-mark{width:28px;height:28px;display:grid;place-items:center;border:1px solid #687267;border-radius:9px;color:#e5e9df;font:600 19px/1 Georgia,serif}.brand-name{font-size:13px;font-weight:650;letter-spacing:.19em}
.topbar-center{justify-self:center}.model-indicator{display:flex;align-items:center;gap:9px;color:#b9c0b7;font-size:11px;letter-spacing:.015em}.model-indicator i{width:6px;height:6px;border-radius:50%;background:#b4c8ad;box-shadow:0 0 12px #b4c8ad66}
.top-actions{justify-self:end;display:flex;align-items:center;gap:17px}.connection{display:flex;align-items:center;gap:7px;color:#858d84;font-size:10px}.connection-dot{width:6px;height:6px;border-radius:50%;background:#777}.connection-dot.ready{background:#a9c7a6;box-shadow:0 0 9px #a9c7a655}
.icon-button,.avatar-button{width:32px;height:32px;display:grid;place-items:center;border:1px solid #ffffff17;border-radius:50%;background:#ffffff05;color:#b7c0b5}.icon-button svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round}.avatar-button{width:29px;height:29px;border-radius:10px;font-size:11px;font-weight:600}
.conversation{flex:1;min-height:0;overflow-y:auto;padding:clamp(28px,6vh,66px) 22px 18px;scrollbar-width:thin;scrollbar-color:#41483f transparent}
.welcome{width:min(780px,100%);margin:clamp(30px,7vh,76px) auto 32px;text-align:center;animation:arrive .65s cubic-bezier(.2,.7,.2,1) both}.welcome-kicker{display:flex;align-items:center;justify-content:center;gap:12px;color:#879086;font-size:9px;letter-spacing:.2em;font-weight:550}.kicker-line{width:24px;height:1px;background:#596255}
.welcome-mark{position:relative;width:52px;height:52px;margin:0 auto 29px;display:grid;place-items:center;border:1px solid #5b6659;border-radius:17px;background:linear-gradient(145deg,#272e26,#171b17);box-shadow:0 12px 45px #0005}.welcome-mark span{font:500 32px/1 Georgia,serif;color:#dce5d6}.welcome-mark i{position:absolute;inset:-6px;border:1px solid #b9c9ae22;border-radius:20px;transform:rotate(22deg)}
.welcome h1{margin:25px 0 17px;color:#f0f1eb;font:500 clamp(48px,7vw,76px)/.99 Inter,-apple-system,sans-serif;letter-spacing:-.075em}.welcome h1 em{font-style:normal;color:#aebda8}.welcome-copy{margin:0 auto;color:#a1a99f;font-size:14px;line-height:1.85;font-weight:400}
.prompt-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:52px auto 0;text-align:left}.prompt-card{min-width:0;min-height:88px;display:flex;align-items:center;gap:13px;padding:15px 15px;border:1px solid #ffffff14;border-radius:13px;background:linear-gradient(145deg,#1a1e19a8,#141714a8);text-align:left;transition:background .2s,border-color .2s,transform .2s}.prompt-card:hover{background:#222820;border-color:#78847366;transform:translateY(-2px)}.prompt-symbol{width:30px;height:30px;flex:0 0 30px;display:grid;place-items:center;border:1px solid #ffffff17;border-radius:9px;color:#c3d0bb;font-size:14px}.prompt-copy{min-width:0;display:block}.prompt-copy b,.prompt-copy small{display:block}.prompt-copy b{font-size:11px;font-weight:580;color:#e5e9e1}.prompt-copy small{margin-top:5px;color:#899287;font-size:10px;line-height:1.4}.prompt-arrow{margin-left:auto;color:#8f9a8b;font-size:13px;align-self:flex-start}
.welcome-foot{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:31px;color:#7e887d;font-size:10px;letter-spacing:.025em}.welcome-foot-dot{width:4px;height:4px;border-radius:50%;background:#a6b69e}
.messages{width:min(820px,100%);margin:0 auto;display:flex;flex-direction:column;gap:27px}.message{display:flex;gap:13px;align-items:flex-start;animation:arrive .25s ease both}.message.user{flex-direction:row-reverse}.message-avatar{width:29px;height:29px;flex:0 0 29px;display:grid;place-items:center;border:1px solid #ffffff18;border-radius:10px;background:#252b24;color:#d3dfcb;font:600 11px Inter}.message.user .message-avatar{background:#29312a;color:#d6e2d0}.message-body{max-width:min(700px,calc(100% - 42px));min-width:0}.message.user .message-body{text-align:right}.message-meta{margin:3px 0 8px;color:#879084;font-size:9px;letter-spacing:.12em;font-weight:550}.message-content{display:inline-block;text-align:left;color:#e2e6de;font-size:14px;line-height:1.8;white-space:pre-wrap;overflow-wrap:anywhere}.message.user .message-content{padding:11px 15px;border:1px solid #ffffff17;border-radius:14px 4px 14px 14px;background:#20251f;color:#e9ede5}.message.assistant .message-content{padding:0 0 3px}.message.assistant .message-content p{margin:0 0 12px}.message.assistant .message-content p:last-child{margin-bottom:0}.message.assistant .message-content code{font:11px ui-monospace,monospace;color:#d2dfc9;background:#20271f;border:1px solid #394336;border-radius:5px;padding:2px 5px}.message.assistant .message-content pre{white-space:pre-wrap;background:#151915;border:1px solid #333a31;border-radius:11px;padding:14px;font:11px/1.65 ui-monospace,monospace;color:#d3ddce;overflow:auto}.message-status{margin-top:8px;color:#818b7e;font-size:9px}
.streaming-indicator{width:min(820px,100%);margin:17px auto 0;display:flex;align-items:center;gap:10px;color:#a3ad9d;font-size:11px}.typing-dots{display:flex;gap:4px}.typing-dots i{width:4px;height:4px;border-radius:50%;background:#b9c9b0;animation:pulse 1s infinite}.typing-dots i:nth-child(2){animation-delay:.15s}.typing-dots i:nth-child(3){animation-delay:.3s}
.composer-wrap{flex-shrink:0;padding:14px 20px max(18px,env(safe-area-inset-bottom));background:linear-gradient(180deg,transparent 0%,#101110 28%);z-index:1}.composer-shell{width:min(820px,100%);margin:0 auto;border:1px solid #454d43;border-radius:18px;background:linear-gradient(145deg,#20251f,#181c18);box-shadow:0 18px 65px #0005;transition:border-color .2s,background .2s}.composer-shell:focus-within{border-color:#879680;background:#20261f}.composer-shell textarea{display:block;width:100%;min-height:59px;max-height:180px;resize:none;padding:17px 19px 8px;border:0;outline:0;background:transparent;color:#f0f2eb;font-size:14px;line-height:1.55}.composer-shell textarea::placeholder{color:#858e80}
.composer-bottom{min-height:43px;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0 10px 10px 18px}.composer-context{display:flex;align-items:center;gap:8px;color:#879183;font-size:10px}.context-spark{color:#c4d2ba;font-size:13px}.composer-actions{display:flex;align-items:center;gap:7px}.tool-button,.clear-button,.send-button{height:31px;display:flex;align-items:center;justify-content:center;gap:7px;border-radius:10px}.tool-button{padding:0 10px;border:1px solid #ffffff16;background:#ffffff06;color:#b7c0b2;font-size:10px}.tool-button span{color:#d2ddca;font-size:12px}.tool-button:hover,.clear-button:hover{background:#ffffff10;border-color:#ffffff30}.clear-button{width:31px;border:1px solid #ffffff16;background:transparent;color:#b5c0ae;font-size:18px}.send-button{width:34px;border:0;border-radius:11px;background:#d7e1d0;color:#151c14;box-shadow:0 3px 14px #b9c9b033}.send-button svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.send-button:disabled{opacity:.45;cursor:not-allowed}.composer-note{text-align:center;margin-top:10px;color:#687164;font-size:9px;letter-spacing:.015em}
.activity-panel{display:none;position:fixed;z-index:20;right:18px;top:78px;bottom:18px;width:min(370px,calc(100vw - 36px));padding:21px;border:1px solid #ffffff1b;border-radius:17px;background:#171b17f5;backdrop-filter:blur(28px);box-shadow:0 25px 90px #000b;overflow-y:auto;flex-direction:column}.activity-panel.open{display:flex}.activity-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:19px}.panel-eyebrow{font-size:9px;letter-spacing:.17em;color:#8a9585}.activity-header h2{margin:5px 0 0;font-size:20px;font-weight:550;letter-spacing:-.045em}.panel-close{width:28px;height:28px;border:1px solid #ffffff19;border-radius:50%;background:#ffffff07;color:#bdc5b8;font-size:18px}
.work-card,.proof-card{border:1px solid #ffffff17;border-radius:13px;background:#20251f;padding:15px}.work-card-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:13px}.work-symbol{color:#c7d5be}.work-state{font-size:9px;letter-spacing:.1em;color:#aab5a3}.work-card>b{font-size:12px;font-weight:600}.work-card p{margin:7px 0 0;color:#9aa494;font-size:11px;line-height:1.65}.timeline-heading{display:flex;justify-content:space-between;margin:26px 0 14px;color:#a3ad9c;font-size:9px;letter-spacing:.13em}.timeline-heading span+span{color:#778273;letter-spacing:0}.timeline{display:flex;flex-direction:column;gap:0;min-height:100px}.timeline-empty{color:#788274;font-size:11px;padding:2px 0}.event{display:grid;grid-template-columns:13px 1fr;gap:9px;position:relative;padding:0 0 16px}.event:not(:last-child):before{content:'';position:absolute;left:5px;top:12px;bottom:0;width:1px;background:#414a3e}.event-dot{width:11px;height:11px;border:1px solid #788572;border-radius:50%;background:#1b201a;z-index:1}.event.done .event-dot{background:#b4c9a9;border-color:#b4c9a9}.event.active .event-dot{border-color:#d0dfc7;box-shadow:0 0 0 3px #c5d5ba1a}.event b{display:block;color:#dce3d6;font-size:10px;font-weight:600}.event small{display:block;margin-top:4px;color:#939e8c;font-size:9px;line-height:1.5}.event time{display:block;margin-top:4px;color:#717d6d;font:8px ui-monospace,monospace}.proof-card{margin-top:auto;background:#1a1f19}.proof-card-head{display:flex;justify-content:space-between;margin-bottom:13px;color:#aab5a3;font-size:9px;letter-spacing:.1em}.proof-neutral{color:#a7b59d}.proof-row{display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-top:1px solid #ffffff0c;color:#939d8d;font-size:10px}.proof-row b{color:#d1dacb;font-size:10px;font-weight:500;text-align:right}.proof-row b.muted{color:#798474}.panel-foot{display:flex;align-items:flex-start;gap:9px;margin-top:17px;color:#859080;font-size:9px;line-height:1.6}.panel-foot span:first-child{color:#c2d0b8}
.repo-modal{position:fixed;inset:0;z-index:50;display:grid;place-items:center;padding:18px;background:#080a08d9;backdrop-filter:blur(16px)}.repo-modal[hidden]{display:none}.repo-card{width:min(610px,100%);max-height:calc(100dvh - 36px);overflow:auto;padding:27px;border:1px solid #4a5446;border-radius:19px;background:#1a1f19;box-shadow:0 30px 110px #000d}.repo-card-head{display:flex;justify-content:space-between;align-items:flex-start;gap:18px}.repo-card .eyebrow{color:#a4b39b;font-size:9px;letter-spacing:.16em}.repo-card h2{margin:9px 0 0;font-size:26px;font-weight:550;letter-spacing:-.055em}.repo-card>p{margin:15px 0 20px;color:#a5afa0;font-size:12px;line-height:1.7}.repo-close{width:30px;height:30px;border:1px solid #ffffff1b;border-radius:50%;background:#ffffff08;color:#d4dbce;font-size:20px}.repo-fields{display:grid;grid-template-columns:1fr 1fr;gap:13px}.repo-fields label{display:block;color:#c6d0bf;font-size:10px}.repo-fields input{display:block;width:100%;height:39px;margin-top:7px;padding:0 11px;border:1px solid #414a3c;border-radius:9px;background:#111510;color:#eef1e8;font-size:12px;outline:0}.repo-fields input:focus{border-color:#a2b395}.repo-fields .wide{grid-column:1/-1}.repo-note{margin-top:17px;padding:11px 13px;border-left:2px solid #a9bd9d;background:#232b20;color:#aebaa5;font-size:10px;line-height:1.6}.repo-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:20px}.repo-cancel,.repo-submit{height:36px;padding:0 14px;border-radius:9px;font-size:11px}.repo-cancel{border:1px solid #ffffff1c;background:#ffffff07;color:#c4cdbd}.repo-submit{border:1px solid #d5e0cb;background:#d5e0cb;color:#172016;font-weight:600}.repo-error{min-height:16px;margin-top:9px;color:#e1a39b;font-size:10px}
.work-approval,.repo-result{margin-left:42px;padding:15px;border:1px solid #485342;border-radius:13px;background:#1b211a;color:#e1e8da}.work-approval>b,.repo-result>b{font-size:12px}.work-approval p,.repo-result p{color:#aab5a2;font-size:11px;line-height:1.65}.work-approval-actions{display:flex;gap:8px}.work-approval-actions button{padding:8px 11px;border:1px solid #66745e;border-radius:8px;background:#d5e0cb;color:#172016;font-size:10px}.work-approval-actions button+button{background:transparent;color:#cbd5c3}
@keyframes arrive{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}@keyframes pulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}
@media(max-width:760px){.topbar{height:58px;padding:0 15px}.topbar-center{display:none}.top-actions{gap:11px}.conversation{padding:28px 15px 14px}.welcome{margin:7vh auto 25px}.welcome-kicker{font-size:8px}.welcome h1{font-size:clamp(47px,13vw,64px)}.welcome-copy{font-size:12px}.prompt-grid{grid-template-columns:1fr;gap:7px;margin-top:34px}.prompt-card{min-height:66px;padding:10px 13px}.prompt-symbol{width:28px;height:28px;flex-basis:28px}.prompt-copy b{font-size:11px}.prompt-copy small{font-size:10px}.welcome-foot{margin-top:23px}.composer-wrap{padding:9px 10px max(10px,env(safe-area-inset-bottom))}.composer-shell{border-radius:15px}.composer-shell textarea{min-height:55px;padding:15px 14px 7px;font-size:14px}.composer-bottom{padding:0 8px 8px 13px}.composer-context{font-size:9px}.tool-button{height:29px;padding:0 8px;font-size:9px}.quiet-tool{display:none}.clear-button{height:29px;width:29px}.send-button{height:31px;width:33px}.composer-note{font-size:8px}.message-content{font-size:13px}.activity-panel{top:66px;right:8px;bottom:8px;width:min(360px,calc(100vw - 16px));padding:17px}.repo-card{padding:20px}.repo-card h2{font-size:23px}}
@media(max-width:390px){.connection{display:none}.tool-button{gap:4px;padding:0 7px}.composer-context{max-width:38%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.prompt-copy small{font-size:9px}}
`;

export const CHAT_JS = `
const $ = (id) => document.getElementById(id);
const messages = [];
let busy = false;
let controller = null;
let eventCount = 0;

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
    const response=await fetch('/api/chat',{method:'POST',headers:{'content-type':'application/json',},body:JSON.stringify({messages:messages.slice(-24)}),signal:controller.signal});
    if (response.status===401 || response.status===403) throw new Error('Cloudflare Access session expired. Sign in again and retry.');
    if (!response.ok) {
      const problem=await response.json().catch(()=>({}));
      throw new Error(problem.error==='model_not_configured'?'The NGEN Worker model is not configured yet.':problem.error||'The model request failed ('+response.status+').');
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
    const response=await fetch('/api/work/prepare',{method:'POST',headers:{'content-type':'application/json',},body:JSON.stringify({goal:'Run the bounded synthetic BOLA/IDOR security benchmark and independently verify the result.',fixtureId:'bola-api'})});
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
        const accepted=await fetch('/api/work/'+encodeURIComponent(result.workId)+'/approve',{method:'POST',headers:{'content-type':'application/json',},body:JSON.stringify({approvalId:result.approvalId,specHash:result.specHash})});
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
  const response=await fetch('/api/work/'+encodeURIComponent(workId)+'/stream',{headers:{},cache:'no-store'});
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
  const statusResponse=await fetch('/api/work/'+encodeURIComponent(workId)+'/status',{headers:{},cache:'no-store'});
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
  if(Array.from(document.querySelectorAll('.work-approval')).some(existing=>existing.dataset.workId===result.workId)) return;
  const card=document.createElement('section');
  card.className='work-approval';
  card.dataset.workId=result.workId;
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
        method:'POST',headers:{'content-type':'application/json',},
        body:JSON.stringify({approvalId:result.approvalId,specHash:result.specHash})
      });
      const receipt=await response.json().catch(()=>({}));
      if(!response.ok||receipt.accepted!==true) throw new Error(receipt.error||'github_source_approval_failed');
      accepted=true; card.remove();
      $('work-state').textContent='SOURCE MATERIALIZING'; $('work-title').textContent=result.source.owner+'/'+result.source.repo;
      $('work-description').textContent='The exact approved commit is being materialized and inspected read-only. Waiting for R2 read-back and the canonical journal receipt.';
      $('proof-state').textContent='SOURCE REVIEW';
      addEvent('GitHub source approved','Approval bound to commit '+result.source.commitSha+'. Repository code execution remains disabled.','done');
      await followGitHubInspection(result.workId,result.source);
    } catch(error) {
      approve.disabled=false; close.disabled=false; approve.textContent='Retry read-only approval';
      $('work-state').textContent=accepted?'INSPECTION INTERRUPTED':'APPROVAL FAILED';
      $('work-description').textContent=error.message;
      addEvent('GitHub inspection not verified',error.message,'done');
    }
  });
}
async function showResumedGitHubApproval(workId) {
  try {
    const response=await fetch('/api/work/'+encodeURIComponent(workId)+'/status',{cache:'no-store'});
    const result=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(result.error||result.journal||'github_work_status_unavailable');
    if(result.status==='AWAITING_APPROVAL'&&result.approvalRequired===true&&result.approvalId&&result.specHash&&result.source?.commitSha) {
      $('work-state').textContent='AWAITING APPROVAL';
      $('work-title').textContent=result.source.owner+'/'+result.source.repo;
      $('work-description').textContent='GitHub is connected. Review the pinned commit and approve the read-only inspection.';
      $('proof-state').textContent='NOT STARTED';
      addGitHubApprovalCard(result,{
        allowed:result.scope?.writablePaths||[],
        readOnly:result.scope?.readOnlyPaths||[],
      });
      sessionStorage.removeItem('ngen.pendingGithubWorkId');
      addEvent('GitHub task resumed','The same repository task resumed on commit '+result.source.commitSha+' and is waiting for your approval.','done');
      return true;
    }
    if(result.status==='AWAITING_CONNECTION') {
      if(result.connection?.provider==='github') {
        addEvent('GitHub connected; task resume needs attention','Access is saved, but source inspection did not resume. Check that the selected GitHub installation includes '+(result.source?.owner&&result.source?.repo?result.source.owner+'/'+result.source.repo:'the target repository')+'.','done');
      } else {
        addEvent('GitHub task still waiting','The original task remains checkpointed and is waiting for GitHub authorization.','active');
      }
      return false;
    }
    addEvent('GitHub task resume needs review','NGEN connected GitHub, but the original task did not return an approval preview. Current state: '+result.status+'.','done');
  } catch(error) {
    addEvent('GitHub task resume unavailable',error.message,'done');
  }
  return false;
}
async function followGitHubInspection(workId, source) {
  let lastStatus='';
  for(let attempt=0;attempt<120;attempt++) {
    const response=await fetch('/api/work/'+encodeURIComponent(workId)+'/status',{headers:{},cache:'no-store'});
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
      const evidenceResponse=await fetch('/api/work/'+encodeURIComponent(workId)+'/evidence',{headers:{},cache:'no-store'});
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
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,1500));
  }
  throw new Error('github_source_inspection_timeout');
}
async function startGitHubInspection(event) {
  event?.preventDefault();
  if(busy) return;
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
      method:'POST',headers:{'content-type':'application/json',},
      body:JSON.stringify({
        goal,owner,repo,branch,allowedPaths:allowed,readOnlyPaths:readOnly,
        observePaths:[...new Set([...allowed,...readOnly])],
        budget:{maxOperations:8,maxDurationMs:30000}
      })
    });
    const result=await response.json().catch(()=>({}));
    if(response.status===202&&result.status==='AWAITING_CONNECTION'&&result.connectionRequired===true&&result.provider==='github'&&result.workId) {
      closeGitHubModal();
      sessionStorage.setItem('ngen.pendingGithubWorkId',result.workId);
      $('work-state').textContent='AWAITING GITHUB';
      $('work-title').textContent=owner+'/'+repo;
      $('work-description').textContent='Your repository request is safely checkpointed. Connect GitHub once; NGEN will resume this same task automatically.';
      addEvent('GitHub authorization required','The original task is saved. Opening the secure GitHub browser; no need to submit the repository request again.','active');
      await startGitHubConnection(result.workId);
      return;
    }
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
$('inspect-github').addEventListener('click',()=>{closeMenu();openGitHubModal()});\n$('repo-cancel').addEventListener('click',closeGitHubModal);\n$('repo-close').addEventListener('click',closeGitHubModal);\n$('repo-form').addEventListener('submit',startGitHubInspection);
$('send-button').addEventListener('click',()=>busy?controller?.abort():sendMessage($('composer').value));
$('composer').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();sendMessage($('composer').value)}});
$('composer').addEventListener('input',()=>{const el=$('composer');el.style.height='auto';el.style.height=Math.min(el.scrollHeight,160)+'px'});
$('clear-button').addEventListener('click',()=>{closeMenu();if(busy)controller?.abort();messages.length=0;$('messages').replaceChildren();$('welcome').hidden=false;$('timeline').innerHTML='<div class="timeline-empty">Your activity will appear here.</div>';eventCount=0;$('event-total').textContent='0 events';$('activity-count').textContent='0';$('work-state').textContent='IDLE';$('work-title').textContent='No active work';$('work-description').textContent='Your work, decisions and verified results will show up here when they matter.';$('proof-state').textContent='NOT STARTED'});
$('activity-toggle').addEventListener('click',()=>{closeMenu();$('activity-panel').classList.add('open')});
$('activity-close')?.addEventListener('click',()=>$('activity-panel').classList.remove('open'));
function closeMenu(){const layer=$('menu-layer');layer.hidden=true;$('menu-toggle').setAttribute('aria-expanded','false');$('menu-toggle').focus()}
function openMenu(){const layer=$('menu-layer');layer.hidden=false;$('menu-toggle').setAttribute('aria-expanded','true')}
function showMenuPage(name){$('menu-home').hidden=name!=='home';$('menu-connections').hidden=name!=='connections';$('menu-settings').hidden=name!=='settings';}
function refreshConnectionStatus(){fetch('/api/chat/status',{cache:'no-store'}).then(r=>r.json()).then(s=>{const gh=s.connections?.github;const cf=s.connections?.cloudflare;$('model-api-state').textContent=s.xaiConfigured?'Connected':'Setup required';$('github-connection-state').textContent=gh?.ready?'Connected':'Connect required';$('github-connect-button').hidden=!!gh?.ready;$('github-connection-detail').textContent=gh?.ready?('Connected to '+(gh.accountLogin||'GitHub')+' · '+(gh.repositorySelection||'selected')+' repositories'):'Approve NGEN Agent and choose repositories.';$('cloudflare-connection-state').textContent=cf?.deployReady?'Connected':'Not configured';$('cloudflare-connection-detail').textContent=cf?.deployReady?'main → production · automatic':'Deployment pipeline unavailable';}).catch(()=>{$('github-connection-state').textContent='Unavailable';$('cloudflare-connection-state').textContent='Unavailable'})}
async function startGitHubConnection(resumeWorkId=null){const targetWorkId=resumeWorkId||sessionStorage.getItem('ngen.pendingGithubWorkId')||null;const button=$('github-connect-button');if(button){button.disabled=true;button.textContent='Opening…';}$('github-connection-detail').textContent='Preparing secure browser…';try{const response=await fetch('/api/connections/github/start',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(targetWorkId?{workId:targetWorkId}:{})});const data=await response.json().catch(()=>({}));if(!response.ok||!data.workId)throw new Error(data.error||'Could not start GitHub authorization.');closeMenu();window.dispatchEvent(new CustomEvent('ngen:open-browser-session',{detail:{workId:data.workId,connectionMode:true,provider:'github',pendingWork:!!targetWorkId}}));$('github-connection-detail').textContent='Secure browser ready · sign in and approve on GitHub.';addEvent('GitHub authorization','Secure browser session started. Review app permissions and repository selection.','active');}catch(error){$('github-connection-detail').textContent='Could not connect: '+error.message;addEvent('GitHub connection could not start',error.message,'done');}finally{if(button){button.disabled=false;button.textContent='Connect';}}}
$('menu-toggle').addEventListener('click',()=>{if($('menu-layer').hidden){openMenu();showMenuPage('home');refreshConnectionStatus()}else closeMenu()});
$('menu-close').addEventListener('click',closeMenu);$('menu-scrim').addEventListener('click',closeMenu);
$('github-connect-button').addEventListener('click',startGitHubConnection);
window.addEventListener('ngen:browser-session-returned',async()=>{refreshConnectionStatus();const pendingWorkId=sessionStorage.getItem('ngen.pendingGithubWorkId');if(pendingWorkId)await showResumedGitHubApproval(pendingWorkId);});
document.querySelectorAll('[data-menu-page]').forEach(button=>button.addEventListener('click',()=>showMenuPage(button.dataset.menuPage)));
document.querySelectorAll('[data-menu-back]').forEach(button=>button.addEventListener('click',()=>showMenuPage('home')));
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('menu-layer').hidden)closeMenu()});

$('settings-button').addEventListener('click',()=>{location.href='/cdn-cgi/access/logout?returnTo='+encodeURIComponent(location.origin)});
document.querySelectorAll('[data-prompt]').forEach(button=>button.addEventListener('click',()=>sendMessage(button.dataset.prompt)));
checkStatus();
refreshConnectionStatus();
const pendingGithubWorkId=sessionStorage.getItem('ngen.pendingGithubWorkId');
if(pendingGithubWorkId) showResumedGitHubApproval(pendingGithubWorkId);
`;
