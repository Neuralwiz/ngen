export const CHAT_POLISH_CSS = `
/* Premium interaction, responsive and accessibility layer. Keep the existing visual language; refine its behavior. */
:root{
  --focus-ring:0 0 0 3px #8eb8ff30;
  --surface-hover:#172334;
  --surface-active:#1b2b40;
  --text-strong:#f4f7fc;
}
html{min-height:100%;background:var(--bg);scroll-behavior:smooth}
body{min-height:100dvh;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
::selection{background:#83aee955;color:#fff}
button,a,input,textarea{-webkit-tap-highlight-color:transparent}
button{transition:background-color .16s ease,border-color .16s ease,color .16s ease,box-shadow .16s ease,transform .16s ease}
button:focus-visible,a:focus-visible,input:focus-visible,textarea:focus-visible{outline:0;box-shadow:var(--focus-ring);border-color:#8eb8ff!important}
button:disabled{cursor:not-allowed;opacity:.48}
.live-badge{color:#91a0b4}
.live-badge i{background:#8eb8ff;box-shadow:none}
.nav-item:hover,.icon-button:hover,.attach-button:hover{background:var(--surface-hover);border-color:#3a506c;color:var(--text-strong)}
.new-work:hover{border-color:#668bb9;background:linear-gradient(110deg,#1b2e46,#142235)}
.prompt-card:focus-visible{outline:0;border-color:#8eb8ff;box-shadow:var(--focus-ring)}
.message-content{overflow-wrap:anywhere;word-break:normal}
.message.assistant .message-content{max-width:100%;text-wrap:pretty}
.message.assistant .message-content pre{max-width:100%;white-space:pre;tab-size:2}
.composer-shell{backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)}
.composer-shell:focus-within{box-shadow:0 0 0 3px #8eb8ff12,0 12px 40px #0006}
.send-button:hover:not(:disabled){transform:translateY(-1px);filter:brightness(1.06)}
.send-button:active:not(:disabled){transform:translateY(0) scale(.97)}
.activity-panel{overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#2a3b50 transparent}
.conversation,.timeline{overscroll-behavior:contain}
.conversation::-webkit-scrollbar,.activity-panel::-webkit-scrollbar,.timeline::-webkit-scrollbar{width:7px}
.conversation::-webkit-scrollbar-thumb,.activity-panel::-webkit-scrollbar-thumb,.timeline::-webkit-scrollbar-thumb{background:#26364b;border:2px solid transparent;border-radius:20px;background-clip:padding-box}
.proof-card,.work-card,.composer-shell,.prompt-card{box-shadow:0 8px 28px #00000012}
@media(min-width:1121px){
  .app{grid-template-columns:232px minmax(420px,1fr) 300px}
  .sidebar{padding-left:16px;padding-right:16px}
  .activity-panel{padding-left:19px;padding-right:19px}
  .conversation{padding-top:42px}
}
@media(max-width:1120px) and (min-width:721px){
  .app{grid-template-columns:204px minmax(0,1fr)}
  .activity-panel.open{width:320px;max-width:min(42vw,360px);border-left:1px solid #2a3b50;background:rgba(10,15,23,.985);backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px)}
}
@media(max-width:720px){
  html,body{height:100%;height:100dvh;overflow:hidden}
  .app{height:100%;height:100dvh;min-height:0;grid-template-rows:minmax(0,1fr)}
  .main{min-height:0}
  .topbar{padding-left:max(13px,env(safe-area-inset-left));padding-right:max(13px,env(safe-area-inset-right))}
  .breadcrumb span,.breadcrumb i{display:none}
  .top-actions{gap:8px}
  .model-chip{max-width:116px;overflow:hidden;white-space:nowrap}
  .conversation{padding-left:14px;padding-right:14px;padding-bottom:18px;scroll-padding-bottom:24px}
  .welcome{margin:clamp(28px,7vh,64px) auto 18px}
  .welcome-mark{margin-bottom:20px}
  .welcome h1{font-size:clamp(35px,10vw,43px)}
  .prompt-grid{grid-template-columns:1fr;max-width:430px}
  .prompt-card{min-height:64px}
  .composer-wrap{padding-left:max(12px,env(safe-area-inset-left));padding-right:max(12px,env(safe-area-inset-right));padding-bottom:calc(10px + env(safe-area-inset-bottom))}
  .composer-shell textarea{font-size:16px;min-height:52px;max-height:34dvh}
  .composer-tools{height:43px;padding-bottom:5px}
  .attach-button,.send-button{width:36px;height:36px;border-radius:10px}
  .composer-disclaimer{line-height:1.45;margin-top:7px}
  .message{gap:8px}
  .message-avatar{flex-basis:25px;width:25px;height:25px}
  .message-body{max-width:calc(100% - 33px)}
  .message-content{font-size:13px}
  .activity-panel.open{position:fixed;top:54px;right:0;bottom:0;width:min(340px,88vw);max-width:100%;padding:20px 16px calc(18px + env(safe-area-inset-bottom));z-index:8;background:rgba(10,15,23,.985);border-left:1px solid #2a3b50;box-shadow:-24px 0 70px #0009;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px)}
}
@media(hover:none){
  .prompt-card:hover,.send-button:hover:not(:disabled){transform:none}
}
@media(prefers-reduced-motion:reduce){
  *,*::before,*::after{scroll-behavior:auto!important;animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}
}

.work-approval{width:min(790px,100%);margin:18px auto;padding:16px;border:1px solid #536a88;border-radius:14px;background:#111d2c;color:#e5edf8}
.work-approval p{color:#aabbd0;font-size:12px;line-height:1.65;overflow-wrap:anywhere}
.work-approval-actions{display:flex;gap:9px;flex-wrap:wrap}
.work-approval-actions button,.fixture-button{min-height:40px;padding:9px 13px;border:1px solid #405675;border-radius:10px;background:#1a2c43;color:#e5edf8;font:600 11px system-ui,sans-serif;cursor:pointer}
.work-approval-actions button:first-child{background:#dce9ff;color:#14243a;border-color:#dce9ff}
.work-approval button:disabled,.fixture-button:disabled{opacity:.5;cursor:wait}
@media(max-width:720px){.fixture-button{max-width:145px;font-size:10px;padding:8px}.work-approval-actions button{flex:1}}

`;