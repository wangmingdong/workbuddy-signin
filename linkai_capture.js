// linkai_capture.js —— Link AI API Token 一键采集并推送服务器
//
// 用法：双击 refresh_linkai.bat（或 node linkai_capture.js）
//       在弹出的 Edge 里登录 link-ai.tech/console/account，脚本会自动从
//       页面/localStorage 找到新的 API Token，写 linkai_token.txt 并推 112。
// 原理：只挑 exp 未过期、且 sub 与当前 Token 一致的 JWT，避免抓错令牌。
const { chromium } = require('./runtime_env').loadPlaywright();
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PROFILE = path.join(__dirname, 'profiles', 'linkai_profile');
const TOKEN_FILE = path.join(__dirname, 'linkai_token.txt');
const TARGET = 'https://link-ai.tech/console/account';
const LOCAL_PY = 'D:/Dev/python.exe';
const PY = process.env.PYTHON_PATH ||
  (fs.existsSync(LOCAL_PY) ? LOCAL_PY : require('./runtime_env').resolvePython());
const MAX_MS = 6 * 60 * 1000;
let pushed = false;

function jwtPayload(tok) {
  try {
    const seg = tok.split('.')[1];
    return JSON.parse(Buffer.from(seg.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch (e) { return null; }
}

function currentSub() {
  try {
    const t = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
    return (jwtPayload(t) || {}).sub || '';
  } catch (e) { return ''; }
}

function findToken(text, sub) {
  const re = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
  const out = [];
  let m;
  while ((m = re.exec(text || '')) !== null) {
    const p = jwtPayload(m[0]);
    if (!p || !p.exp || p.exp <= Date.now() / 1000) continue;
    if (sub && p.sub && String(p.sub) !== String(sub)) continue;
    out.push({ tok: m[0], exp: p.exp });
  }
  out.sort((a, b) => b.exp - a.exp);
  return out.length ? out[0].tok : null;
}

function push(tok, ctx) {
  if (pushed) return;
  pushed = true;
  fs.writeFileSync(TOKEN_FILE, tok + '\n');
  const p = jwtPayload(tok) || {};
  console.log('[token] 已写入 linkai_token.txt，exp=' + new Date(p.exp * 1000).toISOString());
  console.log('[push] 推送到 112 ...');
  execFile(PY, ['push_linkai_token.py'], { cwd: __dirname }, (err, stdout, stderr) => {
    if (stdout) console.log(stdout);
    if (stderr) console.log(stderr);
    if (err) console.log('[push] FAILED: ' + err.message + '（可手动执行 D:/Dev/python.exe push_linkai_token.py）');
    else console.log('[push] OK，无需重启服务。');
    try { ctx.close(); } catch (e) {}
    setTimeout(() => process.exit(err ? 1 : 0), 1200);
  });
}

(async () => {
  const ctx = await chromium.launchPersistentContext(PROFILE, {
    channel: 'msedge',
    headless: false,
    viewport: { width: 1280, height: 900 },
    args: ['--no-first-run', '--no-default-browser-check', '--disable-blink-features=AutomationControlled'],
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  const sub = currentSub();
  console.log('READY: Edge 已打开，请登录 link-ai.tech/console/account。');
  console.log('       登录成功后脚本会自动抓取 API Token 并推送服务器（最多等 6 分钟）。');
  try {
    await page.goto(TARGET, { waitUntil: 'domcontentloaded', timeout: 60000 });
  } catch (e) { console.log('[nav] ' + e.message); }

  const deadline = Date.now() + MAX_MS;
  const tick = async () => {
    try {
      const text = await page.evaluate(() => {
        const parts = [document.cookie || '', document.body ? document.body.innerText : ''];
        try { for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i); parts.push(k + '=' + localStorage.getItem(k));
        } } catch (e) {}
        try { for (let i = 0; i < sessionStorage.length; i++) {
          const k = sessionStorage.key(i); parts.push(k + '=' + sessionStorage.getItem(k));
        } } catch (e) {}
        return parts.join('\n');
      });
      const tok = findToken(text, sub);
      const old = fs.existsSync(TOKEN_FILE) ? fs.readFileSync(TOKEN_FILE, 'utf8').trim() : '';
      if (tok && tok !== old) { push(tok, ctx); return; }
    } catch (e) { /* 页面跳转中，忽略 */ }
    if (Date.now() > deadline) {
      console.log('TIMEOUT: 6 分钟内未抓到新 Token；请到控制台手动复制 API Token 写进 linkai_token.txt。');
      try { await ctx.close(); } catch (e) {}
      setTimeout(() => process.exit(2), 1000);
    }
  };
  const timer = setInterval(tick, 5000);
  await tick();
})().catch((e) => { console.log('FATAL', e); process.exit(1); });
