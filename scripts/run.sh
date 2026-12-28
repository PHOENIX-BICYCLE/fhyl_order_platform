#!/bin/bash
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

# 1) 解析数据库连接：环境变量 > scripts/db_url.txt > PGDATABASE_URL
if [ -z "${DATABASE_URL:-}" ] && [ -f "$PROJECT_DIR/scripts/db_url.txt" ]; then
  DATABASE_URL="$(tr -d '\r\n' < "$PROJECT_DIR/scripts/db_url.txt")"
  export DATABASE_URL
fi
if [ -z "${DATABASE_URL:-}" ] && [ -n "${PGDATABASE_URL:-}" ]; then
  export DATABASE_URL="$PGDATABASE_URL"
fi
if [ -z "${DATABASE_URL:-}" ]; then
  echo "[run] ERROR: DATABASE_URL is not set"
  exit 1
fi

# 2) 运行时文件系统只读，仅校验 schema 已为 postgresql（build 阶段已完成替换）
if ! grep -q 'provider = "postgresql"' prisma/schema.prisma; then
  echo "[run] ERROR: prisma schema provider is not postgresql"
  exit 1
fi

echo "[run] DB dialect: $(echo "$DATABASE_URL" | cut -d: -f1)"

# 3) 同步表结构（幂等）
echo "[run] Syncing schema with prisma db push ..."
npx prisma db push --skip-generate

# 4) 仅空库时灌入种子数据（seed 本身 upsert 幂等）
NEED_SEED="$(node -e "
const {PrismaClient} = require('@prisma/client');
const p = new PrismaClient();
p.user.count().then(c => { console.log(c === 0 ? 'yes' : 'no'); process.exit(0); }).catch(e => { console.error(e.message); process.exit(1); });
" 2>/dev/null || echo "yes")"
if [ "$NEED_SEED" = "yes" ]; then
  echo "[run] Empty database detected, seeding ..."
  npx tsx prisma/seed.ts
else
  echo "[run] Database already has data, skip seed."
fi

# 4.5) 幂等同步最新标准工厂字典并订正存量状态
echo "[run] Running startup dictionary & data sync ..."
npx tsx prisma/sync-startup.ts

# 5) 启动 Next.js
PORT="${DEPLOY_RUN_PORT:-5000}"
echo "[run] Starting Next.js on port ${PORT} ..."
exec npx next start -H 0.0.0.0 -p "$PORT"
