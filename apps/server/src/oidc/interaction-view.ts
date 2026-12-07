import type {ServerResponse} from 'node:http'

// A lightweight server-rendered authentication surface. No frontend bundle,
// remote assets or script permissions are needed for a credential submission.
const styles=`
*{box-sizing:border-box}
:root{color-scheme:light;--background:#fcfcfd;--surface:#fff;--muted:#f4f4f5;--foreground:#18181b;--secondary:#62626c;--border:#e7e7eb;--input:#dedee3;--ring:#71717a;--primary:#18181b;--danger:#b91c1c;--success:#166534;font-family:'Geist Variable','Noto Sans SC Variable',-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif}
body{margin:0;background:var(--background);color:var(--foreground);font-size:14px;line-height:1.5;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:32px 16px}
main{width:100%;max-width:420px;padding:28px;border:1px solid var(--border);border-radius:14px;background:var(--surface);box-shadow:0 1px 3px #18181b0a;overflow-wrap:anywhere;animation:appear 160ms ease-out both}
h1{font-size:24px;font-weight:600;line-height:32px;letter-spacing:-.5px;margin:0 0 24px;text-align:center}
h2{font-size:16px;line-height:24px;margin:0;font-weight:600}
p{line-height:1.6;margin:12px 0;overflow-wrap:anywhere}
form{display:flex;flex-direction:column;gap:14px;margin:0}
label{display:block;font-size:14px;font-weight:500;line-height:20px}
input:not([type=hidden]):not([type=radio]),select{display:block;width:100%;min-width:0;min-height:36px;margin-top:7px;padding:8px 12px;border:1px solid var(--input);border-radius:8px;font:inherit;font-weight:400;background:var(--surface);color:inherit;box-shadow:0 1px 2px #18181b08;transition:border-color 150ms,box-shadow 150ms}
button{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:36px;padding:8px 14px;border:1px solid transparent;border-radius:8px;background:var(--primary);color:#fff;font:inherit;font-weight:500;cursor:pointer;transition:background-color 150ms,transform 150ms}
button:hover{background:#3f3f46}button:active{transform:scale(.98)}
button:focus-visible,summary:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
input:not([type=hidden]):focus,select:focus{border-color:var(--ring)}
.help{font-size:12px;color:var(--secondary);line-height:1.6}
main>.help:last-child{margin:14px 0 0}
.auth-brand{text-align:center;color:var(--secondary);font-size:12px;margin:0 0 6px}
.auth-divider{display:flex;align-items:center;gap:12px;margin:20px 0 14px;font-size:12px;color:var(--secondary);white-space:nowrap}
.auth-divider:before,.auth-divider:after{content:"";height:1px;background:var(--border);flex:1}
.external-actions{display:grid;gap:8px}
.external-actions button,.entry-card button[data-secondary]{background:var(--surface);color:var(--foreground);border-color:var(--input);box-shadow:0 1px 2px #18181b08}
.external-actions button:hover,.entry-card button[data-secondary]:hover{background:var(--muted)}
hr{border:0;border-top:1px solid var(--border);margin:18px 0}
.verified{color:var(--success);font-weight:500;padding:10px 12px;border-radius:8px;background:var(--muted)}
.entry-options{display:grid;gap:12px;margin:16px 0}
.entry-card{border:1px solid var(--border);border-radius:10px;padding:14px 16px;overflow-wrap:anywhere}
.entry-card summary{cursor:pointer;line-height:1.5;font-size:14px;color:var(--foreground)}
.entry-card summary strong,.entry-card h2{font-size:16px;font-weight:600}
.entry-card summary span{display:block;color:var(--secondary);font-size:12px;margin:5px 0 0 16px}
.entry-card[open] summary{padding-bottom:12px;border-bottom:1px solid var(--border);margin-bottom:14px}
.unavailable{background:var(--muted);color:var(--secondary)}.unavailable p{font-size:12px}
.notice{border-left:2px solid #92400e;padding:8px 12px;background:#fff8ed}
[role=alert]{font-size:13px;color:var(--danger);font-weight:500;border:1px solid #fecaca;border-radius:8px;background:#fef2f2;padding:10px 12px}
.auth-tabs{position:relative;display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;margin-bottom:18px;background:var(--muted);border-radius:10px}
.auth-tabs input{position:absolute;width:1px;height:1px;overflow:hidden;opacity:0}
.auth-tabs label{padding:7px 12px;border-radius:7px;text-align:center;cursor:pointer;color:var(--secondary);transition:background-color 150ms,color 150ms}
#auth-login:checked+label,#auth-register:checked+label{color:var(--foreground);background:var(--surface);box-shadow:0 1px 3px #18181b12}
.auth-tabs input:focus-visible+label{outline:2px solid var(--ring);outline-offset:-2px}
.auth-tabs:has(#auth-login:checked)~.auth-register-panel,.auth-tabs:has(#auth-register:checked)~.auth-login-panel{display:none}
.auth-aux{margin-top:16px}.auth-aux summary{color:var(--secondary);font-size:12px}
.auth-aux form{margin-top:10px}
@keyframes appear{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:translateY(0)}}
@media(max-width:480px){body{padding:20px 16px}main{padding:24px}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`
export function response(res:ServerResponse,status:number,html:string,formOrigins:string[]=[]){
 res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' "+formOrigins.join(" ")+"; frame-ancestors 'none'; base-uri 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'})
 res.end('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>统一认证中心</title><style>'+styles+'</style></head><body><main>'+html+'</main></body></html>')
}
export function loginOptions(login:string,registration:string,registerSelected=false){
 if(!registration)return login
 if(!login)return registration
 return '<div class="auth-tabs" role="group" aria-label="登录或注册"><input type="radio" name="auth-view" id="auth-login"'+(!registerSelected?' checked':'')+'><label for="auth-login">登录</label><input type="radio" name="auth-view" id="auth-register"'+(registerSelected?' checked':'')+'><label for="auth-register">注册</label></div><section class="auth-login-panel">'+login+'</section><section class="auth-register-panel">'+registration+'</section>'
}
export function externalOptions(buttons:string){
 return buttons?'<div class="auth-divider">其他登录方式</div><div class="external-actions">'+buttons+'</div>':''
}
