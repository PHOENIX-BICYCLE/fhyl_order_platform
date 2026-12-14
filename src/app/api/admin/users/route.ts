import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';
import { writeAuditLog } from '@/lib/audit';

export async function GET() {
  const { error, status } = await requireRole(['ADMIN']);
  if (error) return NextResponse.json({ error }, { status });

  const users = await prisma.user.findMany({
    orderBy: [{ role: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      username: true,
      displayName: true,
      role: true,
      factoryName: true,
      enabled: true,
      createdAt: true,
    },
  });
  return NextResponse.json({ users });
}

export async function POST(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN']);
  if (error || !user) return NextResponse.json({ error }, { status });

  const body = await req.json();
  const username = String(body.username || '').trim();
  const password = String(body.password || '').trim() || '123456';
  const displayName = String(body.displayName || '').trim();
  const role = String(body.role || '').trim();
  const factoryName = body.factoryName ? String(body.factoryName).trim() : null;

  if (!username || !displayName || !['ADMIN', 'SPECIALIST', 'FACTORY'].includes(role)) {
    return NextResponse.json({ error: '请填写完整的账号、姓名与有效角色' }, { status: 400 });
  }
  if (role === 'FACTORY' && !factoryName) {
    return NextResponse.json({ error: '工厂账号必须绑定所属工厂' }, { status: 400 });
  }

  const exists = await prisma.user.findUnique({ where: { username } });
  if (exists) {
    return NextResponse.json({ error: `用户名「${username}」已存在` }, { status: 400 });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const created = await prisma.user.create({
    data: {
      username,
      passwordHash,
      displayName,
      role,
      factoryName: role === 'FACTORY' ? factoryName : null,
      enabled: true,
    },
    select: {
      id: true,
      username: true,
      displayName: true,
      role: true,
      factoryName: true,
      enabled: true,
      createdAt: true,
    },
  });

  await writeAuditLog({
    action: '账号管理',
    user,
    factory: created.factoryName,
    detail: { type: '新建账号', username, displayName, role, factoryName },
  });

  return NextResponse.json({ user: created });
}

export async function PATCH(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN']);
  if (error || !user) return NextResponse.json({ error }, { status });

  const body = await req.json();
  const id = Number(body.id);
  if (!id) return NextResponse.json({ error: '缺少账号 ID' }, { status: 400 });

  const data: Record<string, unknown> = {};
  if (body.displayName !== undefined) data.displayName = String(body.displayName).trim();
  if (body.role !== undefined) data.role = String(body.role).trim();
  if (body.factoryName !== undefined) data.factoryName = String(body.factoryName).trim() || null;
  if (body.enabled !== undefined) data.enabled = Boolean(body.enabled);
  if (body.newPassword && String(body.newPassword).trim()) {
    data.passwordHash = await bcrypt.hash(String(body.newPassword).trim(), 10);
  }

  const updated = await prisma.user.update({
    where: { id },
    data,
    select: {
      id: true,
      username: true,
      displayName: true,
      role: true,
      factoryName: true,
      enabled: true,
      createdAt: true,
    },
  });

  await writeAuditLog({
    action: '账号管理',
    user,
    factory: updated.factoryName,
    detail: {
      type: '修改账号',
      targetUsername: updated.username,
      resetPassword: Boolean(body.newPassword),
      enabled: updated.enabled,
    },
  });

  return NextResponse.json({ user: updated });
}
