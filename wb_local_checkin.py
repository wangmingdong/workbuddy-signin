# -*- coding: utf-8 -*-
"""WorkBuddy 本机执行器：签到 + 旅行巡检，并把结果快照上报 112。

为什么改成本机执行（2026-12-31）：
    官方风控把「服务器机房 IP 拿 token.info 调接口」判为风险行为 → 直接吊销会话，
    并把用户电脑上的 WorkBuddy 客户端踢回登录页（「该账号存在风险行为，请重新登录」）。
    服务器侧已切 WB_LOCAL_MODE=1（不再用令牌调任何 WorkBuddy 接口），
    改由本机（与客户端同机同 IP）执行：
      1) 前置对话「你好」→ /daily-checkin → 状态接口复核（复用 web_server 里的逻辑）
      2) 派猫猫旅行巡检一轮（wb_travel.run_poll）
      3) 结果写 wb_local_status.json 并 POST 到 https://.../api/wb/upload-status?k=<ACCESS_KEY>
    实测（2026-12-31 09:08）：即便在本机同 IP 用脚本调接口，官方风控仍判定为风险行为并
    强制登出客户端；因此本脚本已停用、未接入任何自动调度，仅留档备查，请勿运行。

用法：python wb_local_checkin.py      # 退出码 0=今日已签成功，1=失败
"""

import datetime
import json
import os
import sys
import time
import urllib.parse
import urllib.request

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)

SNAPSHOT_LOCAL = os.path.join(BASE, "wb_local_status.json")
ENV_FILE = os.path.join(BASE, ".env")


def _env(key, default=""):
    """从环境变量或本地 .env 读配置（只读，不落盘、不打印值）。"""
    v = os.environ.get(key)
    if v:
        return v.strip()
    try:
        with open(ENV_FILE, "r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, val = line.split("=", 1)
                if k.strip() == key:
                    return val.strip().strip('"').strip("'")
    except Exception:
        pass
    return default


def _now():
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def main():
    os.chdir(BASE)
    today = datetime.date.today().isoformat()
    ok = False
    msg = ""
    status = {}
    try:
        import web_server as w
        w.WB_LOCAL_MODE = False  # 本机就是要真调接口；防止本地 .env 误配 WB_LOCAL_MODE 时被自锁
        try:
            status = w.get_status()
        except Exception as e:
            print("[local] 读状态失败: %s" % e, flush=True)
            status = {}
        if status.get("checked"):
            ok = True
            msg = "今天已经签到过了，无需重复操作"
            print("[local] 今日已签，跳过签到", flush=True)
        else:
            try:
                r = w.do_checkin()
                msg = str(r.get("message") or "签到成功")
                ok = True
                print("[local] %s" % msg, flush=True)
            except Exception as e:
                ok = False
                msg = "签到失败: %s" % e
                print("[local] 签到失败: %s" % e, flush=True)
            try:
                status = w.get_status()
                ok = bool(status.get("checked"))
            except Exception as e:
                print("[local] 复核状态失败: %s" % e, flush=True)
        # 旅行巡检（与签到同一令牌，同样不能从服务器调）
        travel = None
        try:
            w.run_travel_background()
            time.sleep(1)
            travel = w.get_travel_card()
        except Exception as e:
            travel = {"name": "travel", "title": "派猫猫旅行", "checked": False,
                      "rows": [], "error": "旅行巡检失败: %s" % e}
            print("[local] 旅行巡检失败: %s" % e, flush=True)
    except Exception as e:
        msg = "本机执行器异常: %s: %s" % (type(e).__name__, e)
        print("[local] %s" % msg, flush=True)

    snap = {
        "date": today,
        "ts": _now(),
        "source": "local",
        "ok": bool(ok),
        "message": msg,
        "status": status if isinstance(status, dict) else {},
        "travel": travel if isinstance(travel, dict) else None,
    }
    # 不允许把令牌类字段写进快照（只保留白名单以外的字段也会被服务器忽略，这里做双保险）
    snap["status"].pop("access_token", None)
    try:
        tmp = SNAPSHOT_LOCAL + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(snap, f, ensure_ascii=False, indent=1)
        os.replace(tmp, SNAPSHOT_LOCAL)
    except Exception as e:
        print("[local] 写本地快照失败: %s" % e, flush=True)

    # 上报 112（优先 WB_REMOTE_HTTP，缺省用线上域名）
    base_url = (_env("WB_REMOTE_HTTP") or "https://bjzjsf.asia/checkin").rstrip("/")
    key = _env("ACCESS_KEY")
    if not key:
        print("[local] 缺少 ACCESS_KEY（.env），跳过上报", flush=True)
        return ok, msg
    url = base_url + "/api/wb/upload-status?k=" + urllib.parse.quote(key)
    try:
        data = json.dumps(snap, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(url, data=data, method="POST",
                                     headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=25) as r:
            body = r.read().decode("utf-8", "replace")
        print("[local] 上报 %s -> %s" % (url.split("?")[0], body[:160]), flush=True)
        try:
            if not json.loads(body).get("ok"):
                print("[local] 服务端未接受快照", flush=True)
        except Exception:
            pass
    except Exception as e:
        print("[local] 上报失败（快照已存本地，下次可重试）: %s" % e, flush=True)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
