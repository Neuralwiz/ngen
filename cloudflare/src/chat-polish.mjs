export const CHAT_POLISH_CSS = `
:root{color-scheme:dark;--bg:#0b0d10;--surface:#11151a;--surface-2:#171c22;--line:#252c34;--ink:#f2f4f7;--muted:#a0a9b5;--quiet:#727d8a;--accent:#c5d5f2;--accent-ink:#111923;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
html,body{background:var(--bg);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
body{background:radial-gradient(ellipse at 50% -24%,rgba(89,112,148,.16),transparent 48%),#0b0d10}
.app{background:transparent}
button,a,input,textarea{-webkit-tap-highlight-color:transparent}
button{transition:background .16s ease,border-color .16s ease,color .16s ease,box-shadow .16s ease,transform .16s ease}
button:focus-visible,a:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid #b8cbed;outline-offset:3px}
.topbar{height:58px;padding-inline:clamp(16px,4vw,36px);border-bottom-color:#ffffff0b;background:rgba(11,13,16,.82);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px)}
.brand-mark{width:27px;height:27px;border-color:#536174;border-radius:9px;background:#151b23;color:#e4ebf6}
.brand-name{letter-spacing:.14em;font-size:12px}
.model-indicator{color:#8793a2;font-size:10px;letter-spacing:.04em}
.model-indicator i{background:#9db6dc;box-shadow:0 0 10px #9db6dc55}
.top-actions{gap:8px}
.menu-toggle{width:36px;height:36px;display:grid;place-items:center;border:1px solid #ffffff16;border-radius:11px;background:#ffffff05;color:#c5cfdd}
.menu-toggle:hover{background:#ffffff0d;border-color:#ffffff2a}
.menu-toggle svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.55;stroke-linecap:round}
.conversation{padding:clamp(28px,6vh,60px) 20px 14px;scrollbar-color:#303945 transparent}
.welcome{width:min(720px,100%);margin:clamp(38px,11vh,112px) auto 28px}
.welcome-kicker,.welcome-foot{display:none}
.welcome-mark{width:43px;height:43px;margin-bottom:24px;border:1px solid #354354;border-radius:14px;background:linear-gradient(145deg,#1c2633,#11161e);box-shadow:0 12px 40px #0005}
.welcome-mark span{font-size:27px;color:#dce7f7}
.welcome-mark i{border-color:#b9c9e51a}
.welcome h1{margin:0 0 13px;font-size:clamp(38px,6.2vw,58px);line-height:1.04;letter-spacing:-.065em;font-weight:560;color:#f1f4f8}
.welcome h1 em{font-style:normal;color:#a9bddb}
.welcome-copy{font-size:13px;line-height:1.7;color:#929eac}
.prompt-grid{gap:9px;margin-top:35px}
.prompt-card{min-height:72px;padding:12px 13px;border:1px solid #ffffff12;border-radius:13px;background:rgba(18,23,30,.76);box-shadow:none}
.prompt-card:hover{transform:translateY(-1px);border-color:#7188a855;background:#171e28}
.prompt-symbol{width:29px;height:29px;flex-basis:29px;border-color:#ffffff17;border-radius:9px;color:#c2d2e9}
.prompt-copy b{font-size:11px;color:#e1e7f0}
.prompt-copy small{color:#8793a2;font-size:9px}
.prompt-arrow{color:#8f9eb1}
.messages{gap:25px}
.message{gap:10px}
.message-avatar{width:27px;height:27px;flex-basis:27px;border-radius:9px;border-color:#ffffff14;background:#18202a;color:#c6d6ee}
.message.user .message-avatar{background:#1b2635;color:#d9e5f7}
.message-meta{color:#7f8b9b;font-size:8px;letter-spacing:.1em}
.message-content{font-size:14px;line-height:1.78;color:#e5e9ef}
.message.user .message-content{padding:10px 14px;border:1px solid #ffffff12;border-radius:15px 5px 15px 15px;background:#18212d;color:#e8edf5}
.message.assistant .message-content code{color:#d4e2f5;background:#141e2a;border-color:#29394d}
.message.assistant .message-content pre{background:#10151c;border-color:#29313d;color:#d7e0ec}
.streaming-indicator{color:#9eacc0}
.typing-dots i{background:#b8cbe8}
.composer-wrap{padding:10px 18px max(14px,env(safe-area-inset-bottom));background:linear-gradient(180deg,transparent,#0b0d10 28%)}
.composer-shell{width:min(820px,100%);border:1px solid #303a47;border-radius:17px;background:rgba(18,23,30,.96);box-shadow:0 16px 48px #0006;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)}
.composer-shell:focus-within{border-color:#7389a8;box-shadow:0 0 0 3px #a8c3e512,0 16px 48px #0006}
.composer-shell textarea{min-height:54px;padding:15px 16px 8px;font-size:14px;color:#f1f4f8}
.composer-shell textarea::placeholder{color:#7f8b9b}
.composer-context,.composer-note{display:none}
.composer-bottom{min-height:38px;justify-content:flex-end;padding:0 9px 9px}
.composer-actions{gap:0}
.send-button{width:34px;height:32px;border-radius:10px;background:#d7e3f5;color:#111a25;box-shadow:none}
.send-button:hover:not(:disabled){transform:translateY(-1px);background:#e5edfa}
.send-button:disabled{opacity:.42}
.activity-panel{z-index:30;border-color:#ffffff18;background:rgba(15,19,25,.98);box-shadow:0 24px 80px #000b}
.work-card,.proof-card{border-color:#ffffff13;background:#151b23}
.work-state,.proof-card-head,.timeline-heading{color:#9ba9bb}
.proof-row{border-top-color:#ffffff0d;color:#9aa6b5}
.proof-row b{color:#dbe4f1}
.event:not(:last-child):before{background:#394555}
.event-dot{border-color:#72829a;background:#151c25}
.event.done .event-dot{background:#b9cce9;border-color:#b9cce9}
.repo-modal{background:#05070ad9}
.repo-card{border-color:#303b49;background:#121820;box-shadow:0 30px 100px #000d}
.repo-card .eyebrow{color:#9db3d2}
.repo-card h2{color:#f0f3f8}
.repo-card>p{color:#9eabba}
.repo-fields label{color:#c4cfde}
.repo-fields input{border-color:#303d4d;background:#0b1016;color:#edf2f8}
.repo-fields input:focus{border-color:#8ba5c8}
.repo-note{border-left-color:#9db5d7;background:#192330;color:#b5c3d5}
.repo-cancel{border-color:#ffffff1a;background:#ffffff06;color:#c5cfdd}
.repo-submit{border-color:#d6e2f4;background:#d6e2f4;color:#121a25}
.work-approval,.repo-result{border-color:#344457;background:#141c27;color:#e4eaf3}
.work-approval p,.repo-result p{color:#aab8ca}
.work-approval-actions button{border-color:#526b8b;background:#d6e2f4;color:#121a25}
.work-approval-actions button+button{background:transparent;color:#d2dceb}
.menu-layer{position:fixed;inset:0;z-index:40}
.menu-layer[hidden],.menu-page[hidden]{display:none}
.menu-scrim{position:absolute;inset:0;width:100%;height:100%;border:0;background:rgba(0,0,0,.58);backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px)}
.app-menu{position:absolute;top:0;right:0;bottom:0;width:min(360px,calc(100vw - 22px));padding:20px 18px max(18px,env(safe-area-inset-bottom));border-left:1px solid #ffffff16;background:linear-gradient(180deg,#151b23,#0e1218);box-shadow:-24px 0 80px #0009;overflow-y:auto;overscroll-behavior:contain}
.menu-header{display:flex;align-items:center;justify-content:space-between;padding:1px 2px 20px;border-bottom:1px solid #ffffff10}
.menu-brand{display:flex;align-items:center;gap:10px;color:#edf2f8;font-size:12px;font-weight:650;letter-spacing:.14em}
.menu-brand .brand-mark{display:grid;place-items:center}
.menu-close{width:31px;height:31px;border:1px solid #ffffff18;border-radius:10px;background:#ffffff06;color:#bdc8d8;font-size:20px}
.menu-home{display:grid;gap:5px;padding-top:14px}
.menu-item{width:100%;min-height:60px;display:flex;align-items:center;gap:12px;padding:9px 10px;border:1px solid transparent;border-radius:12px;background:transparent;text-align:left;color:#e3eaf4}
.menu-item:hover{border-color:#ffffff12;background:#ffffff07}
.menu-item-icon{width:31px;height:31px;flex:0 0 31px;display:grid;place-items:center;border:1px solid #ffffff13;border-radius:10px;background:#1a222d;color:#c1d2e9;font-size:15px}
.menu-item>span:nth-child(2){min-width:0;display:grid;gap:4px}
.menu-item b{font-size:11px;font-weight:580}
.menu-item small{font-size:9px;color:#8996a7}
.menu-chevron{margin-left:auto;color:#7e8da1;font-size:20px}
.menu-item-quiet{min-height:48px;color:#aab6c6}
.menu-item-quiet .menu-item-icon{background:transparent;border-color:#ffffff0e}
.menu-separator{height:1px;margin:9px 4px;background:#ffffff10}
.menu-page{padding-top:13px}
.menu-back{padding:7px 2px;border:0;background:transparent;color:#a8bdd9;font-size:10px}
.menu-page-heading{padding:19px 2px 16px}
.menu-eyebrow{color:#8294ad;font-size:8px;letter-spacing:.16em}
.menu-page-heading h2{margin:6px 0 7px;color:#f1f4f8;font-size:24px;font-weight:550;letter-spacing:-.05em}
.menu-page-heading p{margin:0;color:#8f9cad;font-size:10px;line-height:1.6}
.connection-card{margin:0 0 10px;padding:14px;border:1px solid #ffffff13;border-radius:13px;background:#171e27}
.connection-card-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
.connection-logo{width:29px;height:29px;display:grid;place-items:center;border:1px solid #ffffff15;border-radius:9px;background:#202a38;color:#d9e4f4;font-size:9px;font-weight:700}
.cloudflare-logo{background:#282419;color:#e6d5aa}
.connection-state{color:#d1b987;font-size:9px}
.connection-card b{color:#e8edf5;font-size:11px;font-weight:600}
.connection-card p{margin:6px 0 10px;color:#98a5b6;font-size:10px;line-height:1.6}
.connection-card a{color:#b9cde9;font-size:9px;text-decoration:none}
.connection-card a:hover{text-decoration:underline}
.connection-card-actions{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:12px}.connection-card-actions small{min-width:0;color:#8f9cad;font-size:9px;line-height:1.45}.connection-action{flex:0 0 auto;min-height:30px;padding:0 12px;border:1px solid #87977d;border-radius:8px;background:#d5e0cb;color:#172016;font-size:10px;font-weight:650}.connection-action:disabled{opacity:.5;cursor:wait}.connection-action[hidden]{display:none}
.menu-footnote{margin:13px 2px;color:#7f8b9b;font-size:9px;line-height:1.65}
.settings-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 12px;border:1px solid #ffffff13;border-radius:12px;background:#171e27}
.settings-row span:first-child{display:grid;gap:5px}
.settings-row b{font-size:10px;color:#e3eaf4}
.settings-row small{font-size:9px;color:#8d9aac}
.settings-value{color:#98a9c1;font-size:10px}
.signout-button{width:100%;height:40px;margin-top:14px;border:1px solid #ffffff16;border-radius:11px;background:#ffffff06;color:#c4cfde;font-size:10px;text-align:left;padding:0 12px}
.signout-button:hover{background:#ffffff0d}
@media(max-width:720px){
 .topbar{height:54px;padding-inline:max(13px,env(safe-area-inset-left)) max(13px,env(safe-area-inset-right))}
 .topbar-center{display:none}
 .conversation{padding:22px 14px 10px}
 .welcome{margin:clamp(42px,12vh,90px) auto 20px}
 .welcome-mark{width:39px;height:39px;margin-bottom:20px}
 .welcome h1{font-size:clamp(36px,10vw,48px)}
 .welcome-copy{font-size:12px}
 .prompt-grid{grid-template-columns:1fr;gap:7px;margin-top:27px}
 .prompt-card{min-height:60px;padding:9px 11px}
 .prompt-copy small{font-size:9px}
 .composer-wrap{padding:8px 10px calc(9px + env(safe-area-inset-bottom))}
 .composer-shell{border-radius:15px}
 .composer-shell textarea{min-height:49px;max-height:30dvh;padding:13px 13px 7px;font-size:16px}
 .composer-bottom{min-height:34px;padding:0 8px 8px}
 .send-button{width:33px;height:31px}
 .message{gap:8px}
 .message-avatar{width:24px;height:24px;flex-basis:24px}
 .message-body{max-width:calc(100% - 32px)}
 .message-content{font-size:13px}
 .activity-panel{top:52px;right:8px;bottom:max(8px,env(safe-area-inset-bottom));width:min(350px,calc(100vw - 16px));padding:16px}
 .app-menu{top:max(8px,env(safe-area-inset-top));right:8px;bottom:max(8px,env(safe-area-inset-bottom));width:min(350px,calc(100vw - 16px));border:1px solid #ffffff1a;border-radius:20px}
 .repo-card{padding:19px}
 .repo-fields{grid-template-columns:1fr}
 .repo-fields .wide{grid-column:auto}
 .work-approval,.repo-result{margin-left:0}
}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}}
`;