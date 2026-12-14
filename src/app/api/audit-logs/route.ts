import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';

export async function GET(req: NextRequest) {
  const { error, status } = await requireRole(['ADMIN', 'SPECIALIST']);
  if (error) return NextResponse.json({ error }, { status });

  const { searchParams } = new URL(req.url);
  const action = searchParams.get('action') || '';
  const keyword = searchParams.get('keyword') || '';

  const where: Record<string, unknown> = {};
  if (action) where.action = action;
  if (keyword) {
    where.OR = [
      { orderNo: { contains: keyword } },
      { relatedOrderNo: { contains: keyword } },
      { batchNo: { contains: keyword } },
      { operator: { contains: keyword } },
      { factory: { contains: keyword } },
      { customer: { contains: keyword } },
    ];
  }

  const logs = await prisma.auditLog.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 300,
  });

  return NextResponse.json({ logs });
}
