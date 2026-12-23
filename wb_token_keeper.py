"""WorkBuddy 会话令牌自动续传守护。

业务背景：WorkBuddy 客户端每隔十几分钟会轮转登录会话，服务端随即吊销旧 token。
签到中心服务器上的 token.info 是静态文件，一旦没跟上就会 401（卡片显示"需更新凭据"）。
本守护监听本机会话文件 mtime，变化即调用 wb_token_sync.py 解密并同步到 112；
另有 30 分钟兜底强制同步，保证服务器始终持有最新钥匙。
"""

import datetime
import json
import os
import subprocess
import sys
import time

try:
    import msvcrt
except ImportError:
    msvcrt = None

BASE = os.path.dirname(os.path.abspath(__file__))
LOCK_FILE = os.path.join(BASE, "wb_token_keeper.lock")
SYNC_PY = os.path.join(BASE, "wb_token_sync.py")
STATE_FILE = os.path.join(BASE, "token_sync_state.json")
LOG_FILE = os.path.join(BASE, "wb_token_keeper.log")

POLL_SEC = 45
FORCE_SEC = 30 * 60
SYNC_TIMEOUT = 180


def log(msg):
    line = "[%s] %s" % (datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"), msg)
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass
    try:
        print(line, flush=True)
    except Exception:
        pass


def session_candidates():
    """与 wb_token_dump.js 保持一致的候选顺序，按 mtime 选最新。"""
    cands = [
        os.path.join(os.path.expanduser("~"), ".workbuddy", "auth", "workbuddy-desktop.info"),
        os.path.join(os.path.expanduser("~"), ".workbuddy", "auth", "workbuddy-desktop-ai.info"),
    ]
    la = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Local")
    old = os.path.join(la, "CodeBuddyExtension", "Data", "Public", "auth")
    cands.extend([
        os.path.join(old, "workbuddy-desktop.info"),
        os.path.join(old, "workbuddy-desktop-ai.info"),
    ])
    found = []
    for p in cands:
        try:
            st = os.stat(p)
            found.append((st.st_mtime_ns, st.st_size, p))
        except OSError:
            continue
    found.sort(reverse=True)
    return found[0] if found else None


def load_state():
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def save_state(state):
    try:
        with open(STATE_FILE, "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False, indent=2)
    except Exception as e:
        log("[告警] 状态写入失败: %s" % e)


def do_sync(reason):
    log("[同步] 触发原因=%s" % reason)
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    # 守护自身常以 pythonw 运行；子同步脚本改用控制台 python.exe，
    # 便于稳定捕获输出与日志，避免 pythonw 无控制台导致的静默异常。
    py_exe = sys.executable
    if py_exe.lower().endswith("pythonw.exe"):
        cand = os.path.join(os.path.dirname(py_exe), "python.exe")
        if os.path.isfile(cand):
            py_exe = cand
    try:
        p = subprocess.run(
            [py_exe, SYNC_PY],
            cwd=BASE,
            timeout=SYNC_TIMEOUT,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=flags,
        )
        out = (p.stdout or "") + (p.stderr or "")
        for line in out.splitlines():
            if line.strip():
                log("  " + line.strip())
        if p.returncode == 0:
            log("[同步] 成功")
            return True
        log("[同步] 失败 exit=%s" % p.returncode)
    except Exception as e:
        log("[同步] 异常: %s: %s" % (type(e).__name__, e))
    return False


def acquire_lock():
    """Windows 上 socket SO_REUSEADDR 允许多进程同绑一端口，故改用文件独占锁。"""
    if msvcrt is None:
        return None
    try:
        f = open(LOCK_FILE, "a+b")
        f.seek(0)
        if not f.read(1):
            f.write(b"1")
            f.flush()
        f.seek(0)
        msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        return f
    except OSError:
        return None


def main():
    # 单实例锁：避免自启 + 手动重复拉起多个守护进程
    lock = acquire_lock()
    if lock is None:
        return
    log("=== WbTokenKeeper 启动 (poll=%ss, force=%ss) ===" % (POLL_SEC, FORCE_SEC))
    state = load_state()
    last_force = 0.0
    while True:
        try:
            cur = session_candidates()
            if not cur:
                log("[告警] 未找到 WorkBuddy 会话文件，等待下次轮询")
            else:
                mtime_ns, size, path = cur
                sig = "%s|%s|%s" % (path, mtime_ns, size)
                now = time.time()
                changed = sig != state.get("signature")
                force_due = now - last_force >= FORCE_SEC
                if changed or force_due:
                    reason = "会话文件变化" if changed else "30分钟兜底"
                    if do_sync(reason):
                        state = {"signature": sig, "path": path, "last_sync": now}
                        save_state(state)
                        last_force = now
                    else:
                        # 失败不落 signature，下轮继续重试；但兜底节流避免刷屏
                        if force_due:
                            last_force = now
        except Exception as e:
            log("[异常] %s: %s" % (type(e).__name__, e))
        time.sleep(POLL_SEC)


if __name__ == "__main__":
    main()
