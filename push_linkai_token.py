# -*- coding: utf-8 -*-
"""把本机 linkai_token.txt 推到 112 并验证凭据有效期。

web_server.py 的 _lk_token() 现读盘，推送后无需重启服务。
用法： D:/Dev/python.exe push_linkai_token.py
"""
import datetime
import os
import sys

import paramiko

from envconf import load_local_env

load_local_env()
BASE = os.path.dirname(os.path.abspath(__file__))
LOCAL = os.path.join(BASE, "linkai_token.txt")
REMOTE = "/opt/wb-checkin/linkai_token.txt"
BACKUP_DIR = os.path.join(BASE, "cred_backup")

VERIFY = """import sys
sys.path.insert(0, '/opt/wb-checkin')
import web_server as w
print('EXPIRY', w.cred_expiry('linkai'))
print('TOKEN', 'OK' if w._lk_token() else 'EMPTY')
"""


def main():
    host = os.environ.get("ECS_HOST", "")
    user = os.environ.get("ECS_USER", "")
    pw = os.environ.get("ECS_PASS", "")
    if not (host and user and pw):
        print("FAIL .env 缺 ECS_HOST / ECS_USER / ECS_PASS")
        return 2
    try:
        tok = open(LOCAL, encoding="utf-8").read().strip()
    except Exception as e:
        print("FAIL 读不到本地 linkai_token.txt: %s" % e)
        return 1
    if not tok.startswith("eyJ"):
        print("FAIL linkai_token.txt 内容不像 API Token（应以 eyJ 开头）")
        return 1

    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(host, username=user, password=pw, timeout=20)
    sftp = c.open_sftp()

    os.makedirs(BACKUP_DIR, exist_ok=True)
    try:
        with sftp.open(REMOTE, "r") as f:
            old = f.read().decode("utf-8", "replace")
        ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
        bak = os.path.join(BACKUP_DIR, "linkai_token.remote.%s.txt" % ts)
        with open(bak, "w", encoding="utf-8") as f:
            f.write(old)
        print("[backup] 服务器旧 Token -> %s" % os.path.basename(bak))
    except Exception as e:
        print("[backup] 跳过 (%s)" % e)

    sftp.put(LOCAL, REMOTE)
    print("[push] linkai_token.txt OK")
    with sftp.open("/tmp/_linkai_verify.py", "w") as f:
        f.write(VERIFY)
    sftp.close()
    i, o, e = c.exec_command(
        "cd /opt/wb-checkin && /usr/bin/python3.11 /tmp/_linkai_verify.py", timeout=90
    )
    out = o.read().decode("utf-8", "replace").strip()
    err = e.read().decode("utf-8", "replace").strip()
    c.close()
    print("[verify] " + out.replace("\n", " | "))
    if err:
        print("[verify:stderr] " + err[:300])
    if "TOKEN OK" in out and "'level': 'ok'" in out:
        print("OK Link AI 凭据已生效，无需重启。")
        return 0
    print("WARN 服务器校验未完全通过，请确认复制的是 Link AI 控制台 API Token。")
    return 1


if __name__ == "__main__":
    sys.exit(main())
