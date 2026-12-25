# -*- coding: utf-8 -*-
"""把本机 trae_cookie.txt / trae_cookie.json 推到 112 并验证凭据有效期。

web_server.py 对 Trae 是「现读盘」(_trae_cookie / _cred_trae_expiry)，
推送后无需重启服务，页顶预警条下一次刷新即恢复。
用法： D:/Dev/python.exe push_trae_cookie.py
"""
import datetime
import os
import sys

import paramiko

from envconf import load_local_env

load_local_env()
BASE = os.path.dirname(os.path.abspath(__file__))
FILES = ("trae_cookie.txt", "trae_cookie.json")
REMOTE_DIR = "/opt/wb-checkin"
BACKUP_DIR = os.path.join(BASE, "cred_backup")

VERIFY = """import sys
sys.path.insert(0, '/opt/wb-checkin')
import web_server as w
print('EXPIRY', w.cred_expiry('trae'))
print('TOKEN', 'OK' if w._trae_get_token() else 'FAIL: ' + str(w._TRAE_TOKEN_ERROR))
"""


def main():
    host = os.environ.get("ECS_HOST", "")
    user = os.environ.get("ECS_USER", "")
    pw = os.environ.get("ECS_PASS", "")
    if not (host and user and pw):
        print("FAIL .env 缺 ECS_HOST / ECS_USER / ECS_PASS")
        return 2

    for fn in FILES:
        p = os.path.join(BASE, fn)
        if not os.path.isfile(p) or not open(p, encoding="utf-8", errors="replace").read().strip():
            print("FAIL 本地 %s 不存在或为空" % fn)
            return 1
    if "sessionid=" not in open(os.path.join(BASE, "trae_cookie.txt"), encoding="utf-8").read():
        print("FAIL trae_cookie.txt 里没有 sessionid，说明还没登录成功")
        return 1

    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(host, username=user, password=pw, timeout=20)
    sftp = c.open_sftp()

    os.makedirs(BACKUP_DIR, exist_ok=True)
    ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    for fn in FILES:
        remote = REMOTE_DIR + "/" + fn
        try:
            with sftp.open(remote, "r") as f:
                old = f.read().decode("utf-8", "replace")
            bak = os.path.join(BACKUP_DIR, "trae.%s.remote.%s.%s" % (fn, ts, "json" if fn.endswith(".json") else "txt"))
            with open(bak, "w", encoding="utf-8") as f:
                f.write(old)
            print("[backup] %s -> %s" % (remote, os.path.basename(bak)))
        except Exception as e:
            print("[backup] %s 跳过 (%s)" % (fn, e))
        sftp.put(os.path.join(BASE, fn), remote)
        print("[push] %s OK" % fn)

    with sftp.open("/tmp/_trae_verify.py", "w") as f:
        f.write(VERIFY)
    sftp.close()
    i, o, e = c.exec_command(
        "cd /opt/wb-checkin && /usr/bin/python3.11 /tmp/_trae_verify.py", timeout=90
    )
    out = o.read().decode("utf-8", "replace").strip()
    err = e.read().decode("utf-8", "replace").strip()
    c.close()
    print("[verify] " + out.replace("\n", " | "))
    if err:
        print("[verify:stderr] " + err[:300])
    if "TOKEN OK" in out and ("'level': 'ok'" in out or "'level': 'soon'" in out):
        print("OK Trae 凭据已生效，无需重启。")
        return 0
    print("WARN 服务器校验未完全通过，请检查 Trae 是否仍在登录态。")
    return 1


if __name__ == "__main__":
    sys.exit(main())
