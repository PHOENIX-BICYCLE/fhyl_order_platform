import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';
import { EXCEPTION_PROCESS_STATUS, ORDER_STATUS } from '@/lib/constants';
import { writeAuditLog } from '@/lib/audit';

// 第十七节：已发货后取消（特事特办，不进异常池，保留快递公司+单号，不结算）
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { error, status, user } = await requireRole(['ADMIN', 'SPECIALIST']);
  if (error || !user) {
    return NextResponse.json({ error }, { status });
  }

  const { id } = await context.params;
  const orderId = Number(id);
  const existing = await prisma.order.findUnique({ where: { id: orderId } });
  if (!existing) {
    return NextResponse.json({ error: '订单不存在' }, { status: 404 });
  }

  if (existing.status !== ORDER_STATUS.SHIPPED) {
    return NextResponse.json(
      { error: `仅「已发货」状态的订单可执行已发货后取消，当前状态为「${existing.status}」` },
      { status: 400 }
    );
  }

  const body = await req.json();
  const reason = String(body.reason || '').trim();
  const interceptResult = String(body.interceptResult || '').trim();
  const noticeTime = body.noticeTime ? new Date(body.noticeTime) : new Date();
  const confirmTime = body.confirmTime ? new Date(body.confirmTime) : null;

  if (!reason) {
    return NextResponse.json({ error: '请填写取消原因' }, { status: 400 });
  }

  const operatorName = `${user.displayName}(${user.username})`;
  const [updated] = await prisma.$transaction([
    prisma.order.update({
      where: { id: orderId },
      data: {
        status: ORDER_STATUS.CANCELLED_AFTER_SHIP,
        isException: false,
        cancelReason: reason,
        cancelNoticeTime: noticeTime,
        cancelConfirmTime: confirmTime,
        cancelInterceptResult: interceptResult || null,
      },
    }),
    prisma.exceptionEvent.updateMany({
      where: {
        orderId,
        processStatus: EXCEPTION_PROCESS_STATUS.PENDING,
      },
      data: {
        processStatus: EXCEPTION_PROCESS_STATUS.CANCELLED_NO_SETTLE,
        processResult: '订单已转为已取消（已发货后），自动闭环异常事件',
        processedBy: operatorName,
        processedAt: new Date(),
      },
    }),
  ]);

  await writeAuditLog({
    action: '取消订单',
    user,
    orderNo: existing.originalOrderNo,
    relatedOrderNo: existing.relatedOrderNo,
    factory: existing.factory,
    customer: existing.customer,
    reason,
    detail: {
      stage: '已发货后取消',
      hasTrackingNo: true,
      expressCompany: existing.expressCompany,
      trackingNo: existing.trackingNo,
      noticeTime,
      confirmTime,
      interceptResult,
    },
  });

  return NextResponse.json({
    order: updated,
    message: '已更新为「已取消（已发货后）」，原快递单号已保留供核对与物流费协商，本单不结算',
  });
}
