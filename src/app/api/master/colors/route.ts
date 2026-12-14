import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser, requireRole } from '@/lib/auth';
import { writeAuditLog } from '@/lib/audit';

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: '请先登录' }, { status: 401 });

  const colors = await prisma.colorDict.findMany({
    orderBy: { name: 'asc' },
  });
  return NextResponse.json({ colors });
}

export async function POST(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN', 'SPECIALIST']);
  if (error || !user) return NextResponse.json({ error }, { status });

  const body = await req.json();
  const name = String(body.name || '').trim();
  if (!name) return NextResponse.json({ error: '颜色名称不能为空' }, { status: 400 });

  const exists = await prisma.colorDict.findUnique({ where: { name } });
  if (exists) return NextResponse.json({ error: `颜色「${name}」已存在` }, { status: 400 });

  const color = await prisma.colorDict.create({
    data: { name, enabled: true },
  });

  await writeAuditLog({
    action: '主数据变更',
    user,
    detail: { type: '新增颜色字典', name },
  });

  return NextResponse.json({ color });
}

export async function PATCH(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN', 'SPECIALIST']);
  if (error || !user) return NextResponse.json({ error }, { status });

  const body = await req.json();
  const id = Number(body.id);
  if (!id) return NextResponse.json({ error: '缺少颜色 ID' }, { status: 400 });

  const color = await prisma.colorDict.update({
    where: { id },
    data: {
      enabled: Boolean(body.enabled),
    },
  });

  await writeAuditLog({
    action: '主数据变更',
    user,
    detail: { type: '启停颜色字典', color },
  });

  return NextResponse.json({ color });
}
