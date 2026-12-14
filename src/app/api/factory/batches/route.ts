import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';
import { ORDER_STATUS } from '@/lib/constants';

export async function GET() {
  const { error, status, user } = await requireRole(['FACTORY']);
  if (error || !user || !user.factoryName) {
    return NextResponse.json({ error: error || '未绑定所属工厂' }, { status: status === 200 ? 403 : status });
  }

  const factory = user.factoryName;

  const [pendingOriginal, pendingRelated, receivedOriginal, receivedRelated, batches] =
    await Promise.all([
      prisma.order.count({
        where: {
          factory,
          status: ORDER_STATUS.PENDING,
          isRelated: false,
          isException: false,
          skipFactoryDispatch: false,
        },
      }),
      prisma.order.count({
        where: {
          factory,
          status: ORDER_STATUS.PENDING,
          isRelated: true,
          isException: false,
          skipFactoryDispatch: false,
        },
      }),
      prisma.order.count({
        where: {
          factory,
          status: ORDER_STATUS.RECEIVED,
          isRelated: false,
          isException: false,
          skipFactoryDispatch: false,
        },
      }),
      prisma.order.count({
        where: {
          factory,
          status: ORDER_STATUS.RECEIVED,
          isRelated: true,
          isException: false,
          skipFactoryDispatch: false,
        },
      }),
      prisma.downloadBatch.findMany({
        where: { factory },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          batchNo: true,
          factory: true,
          batchType: true,
          orderCount: true,
          operator: true,
          createdAt: true,
        },
      }),
    ]);

  return NextResponse.json({
    factory,
    summary: {
      pendingOriginal,
      pendingRelated,
      receivedOriginal,
      receivedRelated,
    },
    batches,
  });
}
