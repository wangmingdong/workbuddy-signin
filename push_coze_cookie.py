# -*- coding: utf-8 -*-
"""把本机 coze_cookie.txt 推到 112 并实测服务器侧接口是否恢复。

只动一个凭据文件；web_server.py 已改为「现读盘」，推送后无需重启服务。
用法： python push_coze_cookie.py
"""
import datetime
import os
import sys

try:
    import paramiko
except ImportError:
    print("SKIP 未安装 paramiko，跳过服务器推送（本地凭据已写好）")
    sys.exit(0)

from envconf import load_local_env

BASE = os.path.dirname(os.path.abspath(__file__))
# exe 版在 dist/签到中心/ 下运行：优先本目录 .env，其次回退到仓库根的 .env（本机自用）
if not load_local_env():
    load_local_env(os.path.join(os.path.dirname(os.path.dirname(BASE)), ".env"))
LOCAL = os.path.join(BASE, "coze_cookie.txt")
REMOTE = "/opt/wb-checkin/coze_cookie.txt"
BACKUP_DIR = os.path.join(BASE, "cred_backup")

VERIFY = """import sys
sys.path.insert(0, '/opt/wb-checkin')
import web_server as w
try:
    d = w._coze_api('/api/marketplace/trade/credit/balance/detail?account_type=2&page_size=100&display_status=5&page_num=1&credit_balance_type=6')
    print('OK items=' + str(len(d.get('items') or [])))
except Exception as e:
    print('ERR ' + str(e)[:200])
"""


def main():
    try:
        with open(LOCAL, "r", encoding="utf-8") as f:
            cookie = f.read().strip()
    except Exception as e:
        print("FAIL 读不到本地 coze_cookie.txt: %s" % e)
        return 1
    if not cookie or "sessionid=" not in cookie:
        print("FAIL coze_cookie.txt 里没有 sessionid，说明还没登录扣子")
        return 1

    host = os.environ.get("ECS_HOST", "")
    user = os.environ.get("ECS_USER", "")
    pw = os.environ.get("ECS_PASS", "")
    if not (host and user and pw):
        print("SKIP .env 缺 ECS_HOST / ECS_USER / ECS_PASS，跳过服务器推送（本地已写好）")
        return 0

    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(host, username=user, password=pw, timeout=20)
    sftp = c.open_sftp()

    try:
        os.makedirs(BACKUP_DIR, exist_ok=True)
        with sftp.open(REMOTE, "r") as f:
            old = f.read().decode("utf-8", "replace")
        ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
        bak = os.path.join(BACKUP_DIR, "coze_cookie.remote.%s.txt" % ts)
        with open(bak, "w", encoding="utf-8") as f:
            f.write(old)
        print("[backup] 服务器旧 Cookie -> %s" % bak)
    except Exception as e:
        print("[backup] 跳过（%s）" % e)

    sftp.put(LOCAL, REMOTE)
    with sftp.open("/tmp/_coze_verify.py", "w") as f:
        f.write(VERIFY)
    sftp.close()
    _, o, e = c.exec_command(
        "cd /opt/wb-checkin && /usr/bin/python3.11 /tmp/_coze_verify.py", timeout=60
    )
    out = o.read().decode("utf-8", "replace").strip()
    err = e.read().decode("utf-8", "replace").strip()
    c.exec_command("rm -f /tmp/_coze_verify.py", timeout=15)
    c.close()
    print("[verify] " + (out or "(空)"))
    if err:
        print("[verify:stderr] " + err[:300])
    if out.startswith("OK "):
        print("OK 服务器 Cookie 已生效，无需重启；明天自动签到会用它。")
        return 0
    print("WARN 服务器仍不可用（%s）。本地已写好，可稍后手动重推。" % (out or "无输出"))
    return 1


if __name__ == "__main__":
    sys.exit(main())
