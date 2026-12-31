// loomy_capture.js —— Loomy 每日积分签到 · 登录 Cookie 一键导出工具
//
// 背景：Loomy 官网（loomy.xunfei.cn）每日签到领 5000 每日积分，接口在
//       https://loomy.xunfei.cn/api/workspace/points/daily-check-in，
//       鉴权靠网页登录 Cookie（loomy_web_session，HttpOnly）。
//       桌面端打开的登录态存在 Electron 的 persist:loomy-auth 分区里，
//       服务端拿不到，所以这里用独立 Profile 的 Edge 登录一次网页版，
//       把 loomy.xunfei.cn 域下的 cookie 导出为 loomy_cookie.txt 给服务器用。
//
// 用法：
//   1) 在本目录执行：  node loomy_capture.js
//   2) 自动弹出 Edge 窗口，输入手机号收验证码登录（登录后会自动跳到积分页）；
//      登录成功后脚本每 8 秒自动把 cookie 写盘（loomy_cookie.txt / .json）。
//   3) 想立刻部署到服务器：在本目录再开一个终端执行
//         python deploy_ui.py
//   4) 用完 Ctrl+C 退出即可。
//   --once：网页「弹窗采集」用，采到有效 cookie 就写盘并自动退出。
//
// 注意：这是独立 Profile，跟日常 Edge 登录态不共享，所以第一次要登录一次。

const { chromium } = require('./runtime_env').loadPlaywright();
const fs = require('fs');
const path = require('path');
const https = require('https');

const PROFILE     = path.join(__dirname, 'profiles', 'loomy_profile');
const COOKIE_TXT  = path.join(__dirname, 'loomy_cookie.txt');
const COOKIE_JSON = path.join(__dirname, 'loomy_cookie.json');
const TARGET      = 'https://loomy.xunfei.cn/points';
const API_BASE    = 'https://loomy.xunfei.cn/api/workspace';
const ONCE        = process.argv.includes('--once');
// 短信安全验证（滑块）辅助：弹窗出现时把 iframe 的 DOM/截图落盘；
// 同时轮询 loomy_cmd.txt 接受人工/助手下发的操作指令（一行一条）：
//   drag <x1> <y1> <x2> <y2>   —— 页面坐标（CSS 像素）拖拽
//   dragframe <dx>             —— 在 iframe 内把滑块向右拖 dx
//   dump                        —— 重新落盘 iframe DOM/截图
//   clickframe <x> <y>          —— iframe 内点击
const CMD_FILE    = path.join(__dirname, 'loomy_cmd.txt');
const LOG_DIR     = path.join(__dirname, 'capture_logs');

const isLoomy = (d) => (d || '').endsWith('xunfei.cn') || (d || '').includes('.xunfei.cn');

// 用 cookie 探一次积分摘要，确认登录态真的可用（避免把空会话误当登录成功）。
function probeSummary(cookieHeader) {
  return new Promise((resolve) => {
    const req = https.request(
      `${API_BASE}/auth/points-summary`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Cookie: cookieHeader,
          'X-Loomy-Client': `loomy-desktop/2.0.2`,
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
        timeout: 15000,
      },
      (res) => {
        let buf = '';
        res.on('data', (c) => (buf += c));
        res.on('end', () => {
          try {
            const j = JSON.parse(buf);
            resolve({ ok: res.statusCode === 200 && j.success === true, status: res.statusCode, data: j.data });
          } catch (e) { resolve({ ok: false, status: res.statusCode }); }
        });
      },
    );
    req.on('error', (e) => resolve({ ok: false, error: e.message }));
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'timeout' }); });
    req.end();
  });
}

let lastOk = false;
async function exportCookies(ctx) {
  try {
    const all = await ctx.cookies();
    const lx = all.filter((c) => isLoomy(c.domain));
    const names = lx.map((c) => c.name);
    // 没拿到登录会话 cookie 就绝不写盘
    if (!names.includes('loomy_web_session')) {
      if (!lastOk) console.log('[cookies] 尚未登录（无 loomy_web_session），等待登录…');
      return 0;
    }
    const header = lx.map((c) => `${c.name}=${c.value}`).join('; ');
    const pr = await probeSummary(header);
    if (!pr.ok) {
      console.log('[cookies] 有 cookie 但接口未通过（status=' + pr.status + '），暂不写盘');
      return 0;
    }
    fs.writeFileSync(COOKIE_JSON, JSON.stringify(lx, null, 2));
    fs.writeFileSync(COOKIE_TXT, header);
    lastOk = true;
    const sum = pr.data || {};
    console.log(`[cookies] ✅ Loomy 登录态有效：cookie 数=${lx.length}，可用积分=${sum.available}，` +
      `今日签到=${(sum.dailyCheckIn || {}).status || '未知'}`);
    return lx.length;
  } catch (e) {
    console.log('[cookies] 导出出错:', e.message);
    return 0;
  }
}

function findCaptchaFrame(page) {
  for (const f of page.frames()) {
    if (f === page.mainFrame()) continue;
    const u = f.url() || '';
    if (u && u !== 'about:blank') return f;
  }
  return null;
}

let dumpedUrl = '';
async function dumpCaptcha(page, frame) {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const html = await frame.content();
    fs.writeFileSync(path.join(LOG_DIR, 'loomy_captcha.html'), html);
    await page.screenshot({ path: path.join(LOG_DIR, 'loomy_captcha_page.png') });
    try {
      const el = await frame.frameElement();
      await el.screenshot({ path: path.join(LOG_DIR, 'loomy_captcha_frame.png') });
    } catch (e) { console.log('[dump] frameElement screenshot err', e.message); }
    dumpedUrl = frame.url();
    console.log('[dump] captcha frame url =', frame.url());
    console.log('[dump] iframe html len =', html.length);
    // 把可点的元素信息也打出来（id/class/role/testid）
    try {
      const infos = await frame.evaluate(() => {
        const out = [];
        for (const el of document.querySelectorAll('*')) {
          const tag = el.tagName.toLowerCase();
          if (['img','canvas','button','input','div','span'].includes(tag) || el.getAttribute('role')) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) {
              out.push({ tag, id: el.id || '', cls: (el.className && el.className.toString ? el.className.toString() : '').slice(0, 120),
                role: el.getAttribute('role') || '', text: (el.textContent || '').trim().slice(0, 30),
                x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) });
            }
          }
        }
        return out.slice(0, 200);
      });
      fs.writeFileSync(path.join(LOG_DIR, 'loomy_captcha_els.json'), JSON.stringify(infos, null, 1));
    } catch (e) { console.log('[dump] els err', e.message); }
  } catch (e) { console.log('[dump] err', e.message); }
}

async function dragAbs(page, x1, y1, x2, y2) {
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  const steps = 25;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x1 + (x2 - x1) * i / steps + (i < steps ? (Math.random() * 2 - 1) : 0),
                          y1 + (y2 - y1) * i / steps, { steps: 1 });
    await page.waitForTimeout(15 + Math.random() * 20);
  }
  await page.mouse.up();
}

async function processCmd(page) {
  if (!fs.existsSync(CMD_FILE)) return;
  let txt = '';
  try { txt = fs.readFileSync(CMD_FILE, 'utf-8'); } catch (e) { return; }
  try { fs.rmSync(CMD_FILE, { force: true }); } catch (e) {}
  const frame = findCaptchaFrame(page);
  for (const line of txt.split(/\r?\n/)) {
    const cmd = line.trim();
    if (!cmd) continue;
    const [op, ...args] = cmd.split(/\s+/);
    console.log('[cmd]', cmd);
    try {
      if (op === 'dump') {
        if (frame) await dumpCaptcha(page, frame);
        else console.log('[cmd] no captcha frame');
      } else if (op === 'drag') {
        await dragAbs(page, +args[0], +args[1], +args[2], +args[3]);
        console.log('[cmd] dragged');
      } else if (op === 'dragframe' && frame) {
        const el = await frame.frameElement();
        const bb = await el.boundingBox();
        // iframe 内滑块按钮坐标由外部指定或由 els 推断；这里简单：x=30 y=高度-20 居中拖
        const info = await frame.evaluate(() => {
          const b = document.body.getBoundingClientRect();
          return { w: b.width, h: b.height };
        });
        const y = bb.y + info.h - 28;
        const x1 = bb.x + 30;
        await dragAbs(page, x1, y, x1 + Number(args[0]), y);
        console.log('[cmd] dragframe done dx=' + args[0]);
      } else if (op === 'clickframe' && frame) {
        await frame.click('body', { position: { x: +args[0], y: +args[1] } });
        console.log('[cmd] clicked');
      }
    } catch (e) { console.log('[cmd] err', e.message); }
  }
}

(async () => {
  const ctx = await chromium.launchPersistentContext(PROFILE, {
    channel: 'msedge',
    headless: false,
    viewport: { width: 1280, height: 900 },
    args: ['--no-first-run', '--no-default-browser-check', '--disable-blink-features=AutomationControlled'],
  });
  const page = ctx.pages()[0] || await ctx.newPage();

  const first = await exportCookies(ctx);
  if (ONCE && first > 0) {
    try { await ctx.close(); } catch (e) {}
    setTimeout(() => process.exit(0), 800);
    return;
  }

  setInterval(async () => {
    const n = await exportCookies(ctx);
    if (ONCE && n > 0) {
      try { await ctx.close(); } catch (e) {}
      setTimeout(() => process.exit(0), 800);
    }
  }, 8000);

  setInterval(async () => {
    try {
      if (!ctx || ctx.closed) return;
      const pages = ctx.pages();
      const page0 = pages[pages.length - 1];
      if (!page0) return;
      const fr = findCaptchaFrame(page0);
      if (fr && fr.url() !== dumpedUrl) {
        await dumpCaptcha(page0, fr);
      }
      await processCmd(page0);
    } catch (e) { console.log('[watch] err', e.message); }
  }, 1500);

  process.on('SIGINT', async () => { await exportCookies(ctx); process.exit(0); });
  process.on('SIGTERM', async () => { await exportCookies(ctx); process.exit(0); });

  console.log('READY: 已打开 Edge 窗口，请登录 Loomy（手机号 + 验证码）。');
  console.log('       登录成功后 cookie 会自动写入 loomy_cookie.txt / loomy_cookie.json。');
  try {
    await page.goto(TARGET, { waitUntil: 'domcontentloaded', timeout: 60000 });
    console.log('NAVIGATED', TARGET, '->', page.url());
  } catch (e) {
    console.log('GOTO_NOTE', e.message);
  }

  await new Promise(() => {});
})().catch((e) => { console.log('FATAL', e); process.exit(1); });