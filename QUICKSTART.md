# QUICKSTART · 从零到「开机自动签到」（本地版，不需要服务器）

> 这份文档写给两种人：**想自己动手的你**，和**你想让 AI 帮你装时直接整份喂给 AI 的提示词**。
> 项目本体是一个纯标准库 Python 单文件服务（`web_server.py`）——没有数据库、没有 npm、没有 Docker，
> 装好 Python 就能跑。每日定时签到由服务内置的调度线程完成，与部署位置无关。

---

## 第 0 步 · 了解它是什么（30 秒）

**输入**：各 AI 平台的登录凭据（token / cookie，共 10 个平台，逐个可选）
**处理**：本地常驻一个小服务，每天到点自动调各平台签到接口
**输出**：① 手机/电脑打开一个网页看全部卡片状态；② 每天签到完可推送微信通知；③ 凭据快到期时卡片上会预警

| 平台 | 每日奖励 | 凭据文件（根目录） | 采集方式 |
|---|---|---|---|
| WorkBuddy | 100 积分 | `token.info` | 打开 WorkBuddy 客户端自动续期，无需配置 |
| 百度千帆 | — | `qf_token.txt` | 千帆控制台取 token 粘贴 |
| MiniMax Code | 400 智点 | `mm_web_token.json` | 登录 platform.minimax.io 复制 token 粘贴 |
| Qoder | 100 Credits | `qoder_token.txt` | 网页一键登录采集（`qoder_login.js`，token+cookie 一起写盘）；本机守护可选 |
| Link AI | 随机积分 | `linkai_token.txt` | 控制台 token 粘贴（验证码自动破解） |
| WPS 灵犀 | 100 智点 | `lx_cookie.txt` | `lx_capture.js` 弹窗采集；卡内「🎁 邀请好友」可分享邀请码 |
| Trae Work | 150+50 积分 | `trae_cookie.txt` | `trae_capture.js` 弹窗采集（约 14 天续一次） |
| Coze 扣子 | 60 积分/天 | `coze_cookie.txt` | `coze_capture.js` 弹窗采集（实测有效才写盘+推 112，约 60 天续一次） |
| 华为码道 | 活动积分 | `hw_cookie.txt` | 网页一键登录采集（`huawei_login.js` 弹 Edge，登录完成自动写回） |
| 豆包 | 签到+任务 | `doubao_cookie.json` | `doubao_capture.js` 弹窗采集（需本机 Edge） |

> 全部可选：只配你用的平台，其它开关关掉即可（设置页 → 平台开关）。

---

## 第 1 步 · 装环境（三选一）

| 方式 | 要装什么 | 适合谁 |
|---|---|---|
| **A. Windows exe**（最省事） | 什么都不装，双击 exe | 纯小白、Windows 电脑常开 |
| **B. Python 源码** | Python 3.11 +（可选）Node.js 18+ | 想自定义、看代码 |
| **C. Docker** | Docker（Desktop / Engine） | Mac/Linux/NAS、不想装 Python |

- **A**：直接跳第 3 步。exe 自带 Node 运行时和采集脚本，不用装 Python / Node。
- **B**：Python 装时勾选 **Add Python to PATH**；Node.js 只为「弹窗采集 Cookie」的几个平台，不装也能改用「粘贴」；Edge/Chrome 用于弹窗采集。
- **C**：`docker compose up -d` 即可，镜像自带 Python 3.11 + 依赖 + 北京时间，详见 [README 的 Docker 章节](docs/README.md#-docker-模式跨平台不想装-python-就用这个)。容器版是服务器模式（网页禁写凭据），凭据放宿主机项目目录。

## 第 2 步 · 拿到项目

```bash
git clone https://github.com/wangmingdong/workbuddy-signin.git
cd workbuddy-signin
```
（或 GitHub 页面 Code → Download ZIP 解压）

## 第 3 步 · 一键安装并启动

**Windows**：双击根目录 `install.bat`。它会：
1. 检测 Python（没有会提示装）；
2. 写入开机自启（启动文件夹 VBS，静默后台运行，注销重启不用管）；
3. 启动服务并自动打开浏览器 `http://localhost:8765`。

**Mac/Linux**：
```bash
python3 web_server.py        # 终端前台跑；开机自启用 cron @reboot 或 systemd --user 自行配置
```

**Docker（跨平台）**：
```bash
WB_ACCESS_KEY=你的口令 docker compose up -d     # 公网务必设口令；容器版是服务器模式，网页禁写凭据
```

> 端口默认 `8765`（`WB_PORT` 可改）。**访问口令默认是空的 = 不校验**（代码不设默认口令）；想要口令就在设置页「🔑 中心访问口令」填，或 Docker 用 `WB_ACCESS_KEY` 环境变量。**公网部署一定要设**。

## 第 4 步 · 配凭据（设置页 → 「🗝️ 凭据向导」）

- 页面右上 ⚙️ 进设置，找到「凭据向导」：每个平台一行，🟢=已配置 / 🔴=缺失。
- 有「弹窗采集」按钮的平台（Trae/灵犀/豆包/华为/Qoder/Coze 扣子）：点一下会弹出浏览器窗口，登录后 cookie 自动写盘，**无需手动复制**。
  - 注意：登录完成的标志是**浏览器窗口自动关闭**——在那之前请安心登录，不要提前关窗。
  - 华为/Qoder 若窗口闪退或卡片报错，看项目根目录 `capture_logs/<平台>.log` 排障。
- 没有一键按钮的平台（千帆/MiniMax/Link AI）：点「更新凭据」展开「手动粘贴」，弹窗里写了逐步引导（打开哪个网址 → 按 F12 → 点哪个标签 → 复制什么），照做即可。
- 其余平台：点「粘贴」，把 token/cookie 贴进去保存即可（每种要贴什么，输入框上方有说明）。
- 配完在首页点对应卡的「签到」按钮试一次，卡片变「✅ 今日已领」即通。

## 第 5 步 · 设定时与通知（设置页）

1. **定时签到**：填每日时间（如 08:35），可开随机浮动。
2. **平台开关**：关掉没配置的平台，避免每日报错。
3. **完成通知**（可选）：粘贴一个 Webhook 即可每天收到结果：
   - PushPlus：`https://www.pushplus.plus/send/你的token`
   - Server酱：`https://sctapi.ftqq.com/你的SendKey.send`
   - 企业微信群机器人：`https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxx`

---

## 维护（很少，但要心理预期）

| 事项 | 频率 | 动作 |
|---|---|---|
| 凭据过期 | 各平台不同（14~60 天） | 卡片会显示「还剩 N 天」预警；到时在凭据向导重新采集一次 |
| 换电脑迁移 | 偶尔 | 把根目录的凭据文件（`*.txt`/`*.json` 中与凭据相关的）拷到新机同位置 |
| 平台改版 | 偶尔 | 卡片报错时把报错信息喂给 AI 排查 |

> ⚠️ **安全**：凭据文件 = 你的登录态，等同密码。不要提交到公开仓库（本项目已 gitignore）、不要发给别人。

---

## 交给 AI 装（提示词模板）

把下面整段 + 本文档一起发给你的 AI 编码助手（WorkBuddy / Claude / Cursor 等）：

```
我项目路径在 <你的路径>，请按项目里的 QUICKSTART.md 帮我在本机部署多平台签到中心：
1. 检查 Python/Node 环境，缺什么装什么；
2. 启动 web_server.py 并确认 http://localhost:8765 可访问；
3. 打开设置页带我逐平台配凭据（我能提供的平台才配）；
4. 配置定时 + 开机自启；
5. 每步给我截图或可验证的结果，不要跳步。
遇到报错直接读日志排查，不要重装系统级别的依赖。
```
