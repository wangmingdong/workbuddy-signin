# 多平台签到中心 · 导航（先看这里）

一个纯标准库 Python 单文件服务（`web_server.py`）：把多个 AI 平台的每日签到 / 积分聚合成一个手机网页，后台定时自动签、手机随时看。
完整说明（架构 / 新增平台 / 排障 / 历史复盘）在 [docs/README.md](docs/README.md)。

---

## 🚀 在哪里启动？

| 场景 | 怎么做 | 地址 |
|---|---|---|
| **本机网页版**（本地看状态 / 调试） | 双击根目录 **`start_web.bat`**（黑窗留着别关，Ctrl+C 停） | http://127.0.0.1:8765 |
| **手机看线上版**（日常真正在跑的） | 不用启动，112 服务器 systemd `wb-checkin` 常驻 | https://bjzjsf.asia/checkin/ |
| **改完代码上线** | 本机跑 `python deploy_ui.py`（⚠️ 会覆盖服务器凭据，先回拉同步） | — |

> 线上是 112 服务器（`/opt/wb-checkin/`，端口 8790，nginx 反代 `/checkin/`），本机电脑关机也照常签到。
> 只有「豆包签名 / 华为会话 / 页面扫码采集」这几样靠本机开机自启的小助手（启动文件夹里的 `DoubaoSigner.vbs`、`QoderKeeper.vbs` 等）。

---

## 🗂 目录导览

| 位置 | 是什么 | 能不能动 |
|---|---|---|
| `web_server.py` | **核心**：HTTP 服务 + 手机单页（内联 HTML/JS）+ 各平台适配器 | 改完先本机 `start_web.bat` 看效果 |
| `wb_icon.py` `wb_travel.py` `wb_growth.py` | WorkBuddy 图标 / 派猫猫旅行 / 成长中心逻辑 | 被 `web_server.py` 直接 import |
| `workbuddy_checkin.py` `wb_token_dump.js` `wb_token_sync.py` | CLI 签到 / 会话解密 / 令牌同步 | WorkBuddy 暂停期间暂不参与自动跑 |
| `*_capture.js` `push_*.py` `refresh_*.bat` | 各平台登录态采集 & 一键刷新入口（见下表） | 入口在根目录，勿搬 |
| `huawei/` `qoder_keeper/` | 华为本机常驻工具链 / Qoder 本机守护 | 独立子目录，各自有 bat |
| `profiles/` | 浏览器持久化登录态（各 capture 脚本专用） | **删了需重新登录**，含 Cookie 已 gitignore |
| `docs/` | 完整手册 `README.md` + 复盘 | — |
| 根目录凭据 / 状态文件 | `*_cookie.txt`、`*_token.txt`、`mm_*.json`、`*_last_run.json`、`settings.json` 等 | **必须平铺根目录**（服务器按平铺路径读），全部 gitignore |
| `.env` | 本机运维密钥（ECS / 访问口令），模板 `.env.example` | 不入库 |

根目录的 `.py` / `.bat` / `.json` 看起来多，是因为**服务端按平铺路径读凭据与状态**（铁律，勿改子目录）。除此之外的杂物已清理，清理记录见下。

---

## 🔄 凭据过期了点哪个

| 平台 | 一键入口 |
|---|---|
| Trae Work | `refresh_trae.bat` |
| Link AI | `refresh_linkai.bat` |
| WPS 灵犀 | `refresh_lingxi.bat` |
| Qoder | `refresh_qoder_cookie.bat` |
| Coze / Loomy / 豆包 | 手机网页对应卡片里的「弹窗采集」 |
| 华为码道 | `huawei/relogin_huawei.bat` |
| WorkBuddy | ⛔ 已暂停自动（见下） |

---

## ⛔ WorkBuddy 自动签到已暂停（2026-12-31）

官方风控把「令牌被客户端以外的脚本/服务器调用」判为账号风险行为，会直接把电脑端客户端强制登出。
服务器已 `WB_LOCAL_MODE=1`、令牌已删除，WorkBuddy 改为**在电脑客户端里手动点签到**；其余平台照常自动。

---

## 🧹 2026-12-31 清理记录

- 删除：旧版 exe 构建、构建缓存、`__pycache__`、调试截图、运行日志、`*.bak` 备份、过期令牌与旧凭据备份（约 1.7 GB）。
- 挪出项目（放 `E:\workspace\_signin_attic_20261231\`，不需要可整夹删）：`gta6_leonida_ppt/`、`github-ai-trending-*.md`、旧 `dist/` 与 `build_pyinstaller/`、Loomy 技能缓存、`.codeartsdoer/`。
- 归拢：7 个浏览器 profile 目录 → `profiles/`（各 capture js 路径已同步，`.gitignore` 已补）。
