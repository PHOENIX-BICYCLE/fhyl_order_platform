import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';
import { buildTemplateWorkbookBuffer } from '@/lib/excel';
import { generateBatchNo, ORDER_STATUS } from '@/lib/constants';
import { writeAuditLog } from '@/lib/audit';

// 第十一节：4 类明细导出（已发货明细 / 异常明细 / 待发货及已接收明细 / 全量明细）；工厂角色严格限定仅导出本厂订单
export async function GET(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN', 'SPECIALIST', 'FACTORY']);
  if (error || !user) {
    return NextResponse.json({ error }, { status });
  }

  const { searchParams } = new URL(req.url);
  const exportType = searchParams.get('type') || 'shipped'; // shipped | exception | pending | all
  const customer = searchParams.get('customer') || '';
  const factoryParam = searchParams.get('factory') || '';
  const factory = user.role === 'FACTORY' ? user.factoryName || '__NONE__' : factoryParam;
  const dateFrom = searchParams.get('dateFrom') || '';
  const dateTo = searchParams.get('dateTo') || '';
  const statusFilter = searchParams.get('status') || '';
  const keyword = searchParams.get('keyword') || '';

  const where: Record<string, unknown> = {};
  if (customer) where.customer = { contains: customer, mode: 'insensitive' };
  if (factory) where.factory = factory;
  if (user.role === 'FACTORY') {
    where.skipFactoryDispatch = false;
  }
  if (dateFrom || dateTo) {
    where.orderDate = {
      ...(dateFrom ? { gte: dateFrom } : {}),
      ...(dateTo ? { lte: dateTo } : {}),
    };
  }
  if (keyword) {
    where.OR = [
      { originalOrderNo: { contains: keyword, mode: 'insensitive' } },
      { relatedOrderNo: { contains: keyword, mode: 'insensitive' } },
      { recipient: { contains: keyword, mode: 'insensitive' } },
      { phone: { contains: keyword, mode: 'insensitive' } },
      { skuCode: { contains: keyword, mode: 'insensitive' } },
      { trackingNo: { contains: keyword, mode: 'insensitive' } },
      { customer: { contains: keyword, mode: 'insensitive' } },
    ];
  }

  const isInternalUser = user.role === 'ADMIN' || user.role === 'SPECIALIST';

  let typeLabel = '全量明细';
  if (exportType === 'shipped') {
    // 管理员与专员导出「已发货明细」时一并导出「已发货」与「已取消（已发货后）」；工厂仅导出正常「已发货」
    where.status = isInternalUser
      ? { in: [ORDER_STATUS.SHIPPED, ORDER_STATUS.CANCELLED_AFTER_SHIP] }
      : ORDER_STATUS.SHIPPED;
    typeLabel = '已发货明细';
  } else if (exportType === 'exception') {
    where.isException = true;
    where.status = { not: ORDER_STATUS.CANCELLED_AFTER_SHIP };
    typeLabel = '异常明细';
  } else if (exportType === 'pending') {
    where.status = { in: [ORDER_STATUS.PENDING, ORDER_STATUS.RECEIVED] };
    where.isException = false;
    typeLabel = '待发货_已接收明细';
  } else if (statusFilter) {
    if (statusFilter === 'ALL_EXCEPTION') {
      where.isException = true;
    } else if (statusFilter === 'NO_DISPATCH' && user.role !== 'FACTORY') {
      where.skipFactoryDispatch = true;
      typeLabel = '不派发工厂明细';
    } else {
      where.status = statusFilter;
    }
  }

  const orders = await prisma.order.findMany({
    where,
    orderBy: [{ orderDate: 'asc' }, { id: 'asc' }],
  });

  const batchNo = generateBatchNo('EXP');
  // 兜底确保历史存量原始单导出的“关联订单号”列非空；工厂角色严格屏蔽取消原因与拦截费用
  const exportOrders = orders.map((o) => ({
    ...o,
    relatedOrderNo: o.relatedOrderNo || o.originalOrderNo,
    cancelReason: isInternalUser ? o.cancelReason : null,
    cancelInterceptResult: isInternalUser ? o.cancelInterceptResult : null,
  }));
  const buffer = buildTemplateWorkbookBuffer(exportOrders, typeLabel, {
    includeStatusColumn: true,
    includeCancelColumns: isInternalUser,
  });

  await writeAuditLog({
    action: '导出明细',
    user,
    batchNo,
    customer: customer || '全部客户',
    factory: factory || '全部工厂',
    detail: {
      exportType,
      typeLabel,
      rowCount: orders.length,
      dateFrom,
      dateTo,
    },
  });

  const prefix = user.role === 'FACTORY' && user.factoryName ? `${user.factoryName}_` : customer ? `${customer}_` : '';
  const fileName = `${prefix}${typeLabel}_${new Date().toISOString().slice(0, 10)}.xlsx`;

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    },
  });
}
