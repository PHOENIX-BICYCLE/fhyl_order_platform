#!/bin/bash
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

# 确保 Prisma schema 使用 PostgreSQL（防止上游同步回退为 sqlite）
sed -i 's/provider = "sqlite"/provider = "postgresql"/' prisma/schema.prisma

echo "[build] Installing dependencies..."
npm install --no-audit --no-fund

echo "[build] Generating Prisma Client..."
npx prisma generate

echo "[build] Building Next.js..."
npm run build

echo "[build] Done."
