// coze_capture.js —— 扣子 Cookie 一键采集（登录一次，自动写盘并推送服务器）
//
// 背景：扣子签到依赖 coze.cn 网页登录态（sessionid，约 60 天一轮）。过去只能 F12
// 复制整串 Cookie；本脚本用 Playwright 驱动本机系统 Edge（独立 profile），
// 让你在弹出的窗口里登录一次，自动导出 coze.cn 域下 Cookie 写 coze_cookie.txt。
//
// 用法：
//   网页「一键更新」带 --once：拿到【实测可用】的 Cookie → 写盘 → 推服务器 → 自动退出
//   手动执行不带参数：常驻守护，每 5 秒检查一次（推服务器只做一次）
//
// 判据（防止旧会话误判）：必须同时满足
//   1) Cookie 里有 sessionid（登录态核心）；
//   2) 用这串 Cookie 裸调积分明细接口返回 code=0（真的能用，不只是"有 cookie"）。
// 只有验证通过才写盘；profile 里残留的过期会话不会污染现有凭据。

const { chromium } = require('./runtime_env').loadPlaywright();
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PROFILE = path.join(__dirname, 'profiles', 'coze_profile');
const COOKIE_TXT = path.join(__dirname, 'coze_cookie.txt');
const COOKIE_JSON = path.join(__dirname, 'coze_cookie.json');
const PUSH_SCRIPT = path.join(__dirname, 'push_coze_cookie.py');
const LOCAL_PY = 'D:/Dev/python.exe'; // 本机装有 paramiko；exe 分发环境可能没有，推送会跳过不报错
const PY = process.env.PYTHON_PATH ||
  (fs.existsSync(LOCAL_PY) ? LOCAL_PY : require('./runtime_env').resolvePython());
const TARGET = 'https://www.coze.cn/';
const CHECK_URL = 'https://www.coze.cn/api/marketplace/trade/credit/balance/detail' +
  '?account_type=2&page_size=100&display_status=5&page_num=1&credit_balance_type=6';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ONCE = process.argv.includes('--once');
const MAX_MS = 6 * 60 * 1000;
let pushed = false;

function isCozeDomain(domain) {
  return (domain || '').replace(/^\./, '').toLowerCase().endsWith('coze.cn');
}

async function buildHeader(ctx) {
  const all = await ctx.cookies();
  const map = new Map();
  for (const c of all) {
    if (!isCozeDomain(c.domain) || !c.name || !c.value) continue;
    map.set(c.name, c.value); // 同名 cookie 后者覆盖，避免重复键
  }
  if (!map.get('sessionid')) {
    console.log('[cookie] 尚未登录（无 sessionid），等待登录…');
    return null;
  }
  const list = [...map].map(([k, v]) => ({ name: k, value: v }));
  return { header: list.map((x) => x.name + '=' + x.value).join('; '), list };
}

// 裸调真实接口验证，比只看 sessionid 可靠（登录态失效时接口返回 700012006）
async function valid(header) {
  try {
    const r = await fetch(CHECK_URL, {
      headers: {
        Cookie: header, 'User-Agent': UA, Referer: TARGET,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15000),
    });
    const t = await r.text();
    let d = null;
    try { d = JSON.parse(t); } catch (e) {}
    if (r.status === 200 && d && d.code === 0) return true;
    console.log('[check] 未通过：HTTP ' + r.status + ' code=' + ((d || {}).code) +
      ' msg=' + ((d || {}).msg || (d || {}).message || t.slice(0, 80)));
    return false;
  } catch (e) {
    console.log('[check] 网络错误：' + e.message);
    return false;
  }
}

function pushServer(ctx) {
  if (pushed) return;
  pushed = true;
  if (!fs.existsSync(PUSH_SCRIPT)) {
    console.log('[push] 未找到 push_coze_cookie.py，跳过服务器推送（本地已写好）');
    if (ONCE) finish(ctx, 0);
    return;
  }
  console.log('[push] Cookie 验证通过，正在推送服务器…');
  execFile(PY, ['push_coze_cookie.py'], { cwd: __dirname }, (err, stdout, stderr) => {
    if (stdout) console.log(stdout.trimEnd());
    if (stderr) console.log('[push:stderr] ' + stderr.trimEnd().slice(0, 400));
    // 推送失败不阻断本地采集成功（exe 分发环境通常没有 ECS .env）
    console.log(err ? '[push] 跳过/失败：' + err.message + '（本地凭据已写好）' : '[push] 完成');
    if (ONCE) finish(ctx, 0);
  });
}

function finish(ctx, code) {
  try { ctx.close(); } catch (e) {}
  setTimeout(() => process.exit(code), 1000);
}

async function tick(ctx) {
  try {
    const got = await buildHeader(ctx);
    if (got && await valid(got.header)) {
      fs.writeFileSync(COOKIE_JSON, JSON.stringify(got.list, null, 2));
      fs.writeFileSync(COOKIE_TXT, got.header + '\n');
      console.log('[cookie] ✅ 已写入 coze_cookie.txt（' + got.list.length +
        ' 项 Cookie，头串长度 ' + got.header.length + '）');
      if (ONCE) {
        pushServer(ctx);
        return true;
      }
      pushServer(ctx); // 常驻模式也只推一次（pushed 去重）
      return true;
    }
  } catch (e) {
    console.log('[tick] ' + e.message);
  }
  return false;
}

(async () => {
  const ctx = await chromium.launchPersistentContext(PROFILE, {
    channel: 'msedge',
    headless: false,
    viewport: { width: 1280, height: 900 },
    args: ['--no-first-run', '--no-default-browser-check', '--disable-blink-features=AutomationControlled'],
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  try {
    await page.goto(TARGET, { waitUntil: 'domcontentloaded', timeout: 60000 });
    console.log('NAVIGATED ' + TARGET);
  } catch (e) {
    console.log('GOTO_NOTE ' + e.message);
  }
  console.log('READY: 已打开 Edge，请登录 coze.cn（网页版）。');
  console.log('       登录成功后自动验证并写入 coze_cookie.txt，随后推送服务器。');

  if (ONCE) {
    const deadline = Date.now() + MAX_MS;
    for (;;) {
      if (await tick(ctx)) return;
      if (Date.now() > deadline) {
        console.log('[once] 6 分钟内未拿到有效 Cookie，退出。');
        finish(ctx, 2);
        return;
      }
      await new Promise((r) => setTimeout(r, 5000));
    }
  }

  // 常驻模式：保持窗口，便于反复检查（推送仍只做一次）
  const timer = setInterval(() => tick(ctx), 5000);
  process.on('SIGINT', async () => { clearInterval(timer); finish(ctx, 0); });
  process.on('SIGTERM', async () => { clearInterval(timer); finish(ctx, 0); });
  await new Promise(() => {});
})().catch((e) => { console.log('FATAL', e); process.exit(1); });
