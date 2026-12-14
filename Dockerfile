# 签到中心 · Docker 镜像
# 主体是 Python 标准库单文件服务；Linux 容器自动进入「服务器模式」（网页禁写凭据）。
# 凭据不进镜像：用 docker-compose 的 volume 挂载，或用环境变量注入。
FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    TZ=Asia/Shanghai \
    PYTHONDONTWRITEBYTECODE=1

WORKDIR /app

# 系统依赖：tzdata 让定时签到按北京时间；curl 供健康检查
RUN apt-get update \
 && apt-get install -y --no-install-recommends tzdata curl \
 && rm -rf /var/lib/apt/lists/*

# Python 依赖（Link AI 滑块验证码：pycryptodome / Pillow / numpy）
COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt

# 核心代码 + 模块（凭据/状态文件已被 .dockerignore 排除）
COPY *.py /app/
COPY config.example.json /app/config.example.json

EXPOSE 8765

# WB_HOST=0.0.0.0 必须保留，否则容器内只监听回环，端口映射失效。
# WB_SERVER_MODE=1 显式锁定服务器模式（Linux 默认即是，显式更稳）。
ENV WB_HOST=0.0.0.0 \
    WB_PORT=8765 \
    WB_SERVER_MODE=1

HEALTHCHECK --interval=60s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8765/ >/dev/null || exit 1

CMD ["python", "web_server.py"]
