import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser } from '@/lib/auth';
import { EXCEPTION_PROCESS_STATUS, EXCEPTION_SOURCE, ORDER_STATUS } from '@/lib/constants';

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 });
  }

  const orderScope =
    user.role === 'FACTORY'
      ? { factory: user.factoryName || '__NONE__', skipFactoryDispatch: false }
      : {};
  const exceptionScope =
    user.role === 'FACTORY'
      ? {
          factory: user.factoryName || '__NONE__',
          order: {
            skipFactoryDispatch: false,
            status: { not: ORDER_STATUS.CANCELLED_AFTER_SHIP },
          },
        }
      : {
          order: {
            status: { not: ORDER_STATUS.CANCELLED_AFTER_SHIP },
          },
        };
  const overdueThreshold = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const [
    pendingOriginalCount,
    pendingRelatedCount,
    noDispatchCount,
    receivedCount,
    shippedCount,
    shippedVehicleAgg,
    todayShippedVehicleAgg,
    cancelledPendingCount,
    cancelledAfterShipCount,
    exceptionPendingEvents,
    conflictPendingCount,
    overdueExceptionCount,
    skuCount,
    factoryCount,
  ] = await Promise.all([
    prisma.order.count({
      where: { ...orderScope, status: ORDER_STATUS.PENDING, isRelated: false, isException: false },
    }),
    prisma.order.count({
      where: { ...orderScope, status: ORDER_STATUS.PENDING, isRelated: true, isException: false },
    }),
    user.role === 'FACTORY'
      ? Promise.resolve(0)
      : prisma.order.count({
          where: {
            status: ORDER_STATUS.PENDING,
            isException: false,
            skipFactoryDispatch: true,
          },
        }),
    prisma.order.count({
      where: { ...orderScope, status: ORDER_STATUS.RECEIVED, isException: false },
    }),
    prisma.order.count({
      where: { ...orderScope, status: ORDER_STATUS.SHIPPED },
    }),
    prisma.order.aggregate({
      where: { ...orderScope, status: ORDER_STATUS.SHIPPED },
      _sum: { quantity: true },
    }),
    prisma.order.aggregate({
      where: {
        ...orderScope,
        status: ORDER_STATUS.SHIPPED,
        shippedAt: { gte: todayStart },
      },
      _sum: { quantity: true },
    }),
    prisma.order.count({
      where: { ...orderScope, status: ORDER_STATUS.PENDING_CANCELLED },
    }),
    prisma.order.count({
      where: { ...orderScope, status: ORDER_STATUS.CANCELLED_AFTER_SHIP },
    }),
    prisma.exceptionEvent.findMany({
      where: { ...exceptionScope, processStatus: EXCEPTION_PROCESS_STATUS.PENDING },
      select: { originalOrderNo: true },
      distinct: ['originalOrderNo'],
    }),
    prisma.exceptionEvent.count({
      where: {
        ...exceptionScope,
        source: EXCEPTION_SOURCE.CONFLICT,
        processStatus: EXCEPTION_PROCESS_STATUS.PENDING,
      },
    }),
    prisma.exceptionEvent.count({
      where: {
        ...exceptionScope,
        processStatus: EXCEPTION_PROCESS_STATUS.PENDING,
        createdAt: { lt: overdueThreshold },
      },
    }),
    prisma.skuMaster.count({ where: { enabled: true } }),
    prisma.factory.count({ where: { enabled: true } }),
  ]);

  return NextResponse.json({
    stats: {
      pendingTotal: pendingOriginalCount + pendingRelatedCount,
      pendingOriginalCount,
      pendingRelatedCount,
      noDispatchCount,
      receivedCount,
      shippedCount,
      shippedVehicleTotal: shippedVehicleAgg._sum.quantity ?? 0,
      todayShippedVehicleTotal: todayShippedVehicleAgg._sum.quantity ?? 0,
      cancelledPendingCount,
      cancelledAfterShipCount,
      exceptionPendingOrderCount: exceptionPendingEvents.length,
      conflictPendingCount,
      overdueExceptionCount,
      skuCount,
      factoryCount,
    },
  });
}
