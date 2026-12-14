import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser, requireRole } from '@/lib/auth';
import { writeAuditLog } from '@/lib/audit';

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: '请先登录' }, { status: 401 });

  const factories = await prisma.factory.findMany({
    orderBy: { name: 'asc' },
  });
  return NextResponse.json({ factories });
}

export async function POST(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN', 'SPECIALIST']);
  if (error || !user) return NextResponse.json({ error }, { status });

  const body = await req.json();
  const name = String(body.name || '').trim();
  const code = body.code ? String(body.code).trim() : null;
  const contact = body.contact ? String(body.contact).trim() : null;

  if (!name) return NextResponse.json({ error: '工厂名称不能为空' }, { status: 400 });

  const exists = await prisma.factory.findUnique({ where: { name } });
  if (exists) return NextResponse.json({ error: `工厂「${name}」已存在` }, { status: 400 });

  const factory = await prisma.factory.create({
    data: { name, code, contact, enabled: true },
  });

  await writeAuditLog({
    action: '主数据变更',
    user,
    factory: name,
    detail: { type: '新增工厂', name, code, contact },
  });

  return NextResponse.json({ factory });
}

export async function PATCH(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN', 'SPECIALIST']);
  if (error || !user) return NextResponse.json({ error }, { status });

  const body = await req.json();
  const id = Number(body.id);
  if (!id) return NextResponse.json({ error: '缺少工厂 ID' }, { status: 400 });

  const factory = await prisma.factory.update({
    where: { id },
    data: {
      ...(body.code !== undefined ? { code: String(body.code).trim() || null } : {}),
      ...(body.contact !== undefined ? { contact: String(body.contact).trim() || null } : {}),
      ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
    },
  });

  await writeAuditLog({
    action: '主数据变更',
    user,
    factory: factory.name,
    detail: { type: '更新工厂', factory },
  });

  return NextResponse.json({ factory });
}
