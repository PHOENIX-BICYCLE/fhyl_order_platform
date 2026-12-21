import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser, requireRole } from '@/lib/auth';
import { writeAuditLog } from '@/lib/audit';

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const keyword = searchParams.get('keyword') || '';
  const factory = searchParams.get('factory') || '';
  const enabledOnly = searchParams.get('enabledOnly') === 'true';

  const where: Record<string, unknown> = {};
  if (factory) where.factoryName = factory;
  if (enabledOnly) where.enabled = true;
  if (keyword) {
    where.OR = [
      { skuCode: { contains: keyword, mode: 'insensitive' } },
      { factoryModel: { contains: keyword, mode: 'insensitive' } },
      { factoryName: { contains: keyword, mode: 'insensitive' } },
    ];
  }

  const skus = await prisma.skuMaster.findMany({
    where,
    orderBy: [{ factoryName: 'asc' }, { skuCode: 'asc' }],
    take: 1000,
  });

  return NextResponse.json({ skus });
}

export async function POST(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN', 'SPECIALIST']);
  if (error || !user) return NextResponse.json({ error }, { status });

  const body = await req.json();
  const skuCode = String(body.skuCode || '').trim();
  const factoryModel = String(body.factoryModel || '').trim();
  const factoryName = String(body.factoryName || '').trim();
  const defaultColor = body.defaultColor ? String(body.defaultColor).trim() : null;

  if (!skuCode || !factoryModel || !factoryName) {
    return NextResponse.json({ error: 'SKU编码、工厂型号、归属工厂均为必填项' }, { status: 400 });
  }

  const exists = await prisma.skuMaster.findUnique({ where: { skuCode } });
  if (exists) {
    return NextResponse.json({ error: `SKU「${skuCode}」已存在` }, { status: 400 });
  }

  // 自动确保工厂字典中存在该工厂
  await prisma.factory.upsert({
    where: { name: factoryName },
    update: {},
    create: { name: factoryName, enabled: true },
  });

  const sku = await prisma.skuMaster.create({
    data: { skuCode, factoryModel, factoryName, defaultColor, enabled: true },
  });

  await writeAuditLog({
    action: '主数据变更',
    user,
    factory: factoryName,
    detail: { type: '新增SKU', skuCode, factoryModel, factoryName },
  });

  return NextResponse.json({ sku });
}

export async function PATCH(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN', 'SPECIALIST']);
  if (error || !user) return NextResponse.json({ error }, { status });

  const body = await req.json();
  const id = Number(body.id);
  if (!id) return NextResponse.json({ error: '缺少 SKU ID' }, { status: 400 });

  const existing = await prisma.skuMaster.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: 'SKU 不存在' }, { status: 404 });

  const factoryName =
    body.factoryName !== undefined ? String(body.factoryName).trim() : existing.factoryName;
  if (factoryName) {
    await prisma.factory.upsert({
      where: { name: factoryName },
      update: {},
      create: { name: factoryName, enabled: true },
    });
  }

  const sku = await prisma.skuMaster.update({
    where: { id },
    data: {
      factoryModel:
        body.factoryModel !== undefined ? String(body.factoryModel).trim() : existing.factoryModel,
      factoryName,
      defaultColor:
        body.defaultColor !== undefined
          ? String(body.defaultColor).trim() || null
          : existing.defaultColor,
      enabled: body.enabled !== undefined ? Boolean(body.enabled) : existing.enabled,
    },
  });

  await writeAuditLog({
    action: '主数据变更',
    user,
    factory: sku.factoryName,
    detail: { type: '更新SKU', before: existing, after: sku },
  });

  return NextResponse.json({ sku });
}
