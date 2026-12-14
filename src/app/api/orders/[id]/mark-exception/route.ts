import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';
import {
  EXCEPTION_PROCESS_STATUS,
  EXCEPTION_SOURCE,
  EXCEPTION_TYPES,
  ORDER_STATUS,
} from '@/lib/constants';
import { writeAuditLog } from '@/lib/audit';

// 第九/十三节：标记异常（仅限 已接收 订单）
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

  // 第十三节严格入口校验：待发货不允许标记异常，已发货不允许走异常池
  if (existing.status === ORDER_STATUS.PENDING) {
    return NextResponse.json(
      { error: '未下载订单请直接修改，不进异常池' },
      { status: 400 }
    );
  }
  if (existing.status !== ORDER_STATUS.RECEIVED && !existing.isException) {
    return NextResponse.json(
      {
        error: `当前订单状态为「${existing.status}」，不允许标记进异常池（仅「已接收」订单可标记异常；已发货订单取消请走「已取消（已发货后）」特事特办）。`,
      },
      { status: 400 }
    );
  }

  const body = await req.json();
  const exceptionType = String(body.exceptionType || '').trim();
  const reason = String(body.reason || '').trim();

  if (!EXCEPTION_TYPES.includes(exceptionType as (typeof EXCEPTION_TYPES)[number])) {
    return NextResponse.json({ error: '请选择有效的异常类型' }, { status: 400 });
  }

  const processStatus =
    exceptionType === '异常-已取消'
      ? EXCEPTION_PROCESS_STATUS.PENDING
      : EXCEPTION_PROCESS_STATUS.PENDING;

  // 追加异常事件（不覆盖旧事件），更新订单为异常隔离状态
  const [updatedOrder, event] = await prisma.$transaction([
    prisma.order.update({
      where: { id: orderId },
      data: {
        status: exceptionType,
        isException: true,
      },
    }),
    prisma.exceptionEvent.create({
      data: {
        orderId: existing.id,
        originalOrderNo: existing.originalOrderNo,
        relatedOrderNo: existing.relatedOrderNo,
        factory: existing.factory,
        customer: existing.customer,
        source: EXCEPTION_SOURCE.SPECIALIST,
        exceptionType,
        reason: reason || null,
        processStatus,
        operator: `${user.displayName}(${user.username})`,
      },
    }),
  ]);

  await writeAuditLog({
    action: '标记异常',
    user,
    orderNo: existing.originalOrderNo,
    relatedOrderNo: existing.relatedOrderNo,
    factory: existing.factory,
    customer: existing.customer,
    reason: reason || exceptionType,
    detail: {
      previousStatus: existing.status,
      exceptionType,
      eventId: event.id,
    },
  });

  return NextResponse.json({
    order: updatedOrder,
    event,
    message: `已标记为「${exceptionType}」并转入异常订单池`,
  });
}
