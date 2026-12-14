import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';
import { buildTemplateWorkbookBuffer } from '@/lib/excel';
import { generateBatchNo, ORDER_STATUS } from '@/lib/constants';
import { writeAuditLog } from '@/lib/audit';

// 第七/二十节：工厂下载（ORIGINAL 原始订单下载 / RELATED 异常关联订单二次下载）
// 只下发当前 待发货 有效单（不含待发货-已取消），下载立刻转为 已接收 并保存历史批次快照
export async function POST(req: NextRequest) {
  const { error, status, user } = await requireRole(['FACTORY']);
  if (error || !user || !user.factoryName) {
    return NextResponse.json({ error: error || '账号未绑定所属工厂' }, { status: status === 200 ? 403 : status });
  }

  const body = await req.json().catch(() => ({}));
  const batchType = body.type === 'RELATED' ? 'RELATED' : 'ORIGINAL';
  const isRelated = batchType === 'RELATED';
  const factory = user.factoryName;

  const orders = await prisma.order.findMany({
    where: {
      factory,
      status: ORDER_STATUS.PENDING,
      isRelated,
      isException: false,
      skipFactoryDispatch: false,
    },
    orderBy: [{ orderDate: 'asc' }, { id: 'asc' }],
  });

  if (orders.length === 0) {
    return NextResponse.json(
      {
        error: isRelated
          ? '当前没有待下载的新增「异常关联订单」'
          : '当前没有待下载的「原始订单」（如需重新获取已下载订单，请在下方的历史下载批次中重下）',
      },
      { status: 400 }
    );
  }

  const batchNo = generateBatchNo(isRelated ? 'DLREL' : 'DL');
  const now = new Date();
  const orderIds = orders.map((o) => o.id);

  // 快照保留 16 列固定结构，用于历史批次重下
  const snapshot = orders.map((o) => ({
    orderDate: o.orderDate,
    materialName: o.materialName,
    originalOrderNo: o.originalOrderNo,
    relatedOrderNo: o.relatedOrderNo || o.originalOrderNo,
    recipient: o.recipient,
    phone: o.phone,
    address: o.address,
    quantity: o.quantity,
    color: o.color,
    model: o.model,
    customer: o.customer,
    factory: o.factory,
    skuCode: o.skuCode,
    expressCompany: '',
    trackingNo: '',
    remark: o.remark || '',
  }));

  await prisma.$transaction([
    prisma.order.updateMany({
      where: { id: { in: orderIds } },
      data: {
        status: ORDER_STATUS.RECEIVED,
        downloadBatchNo: batchNo,
        downloadedAt: now,
      },
    }),
    prisma.downloadBatch.create({
      data: {
        batchNo,
        factory,
        batchType,
        orderCount: orders.length,
        orderIdsJson: JSON.stringify(orderIds),
        snapshotJson: JSON.stringify(snapshot),
        operator: `${user.displayName}(${user.username})`,
      },
    }),
  ]);

  await writeAuditLog({
    action: isRelated ? '二次下载' : '工厂下载',
    user,
    batchNo,
    factory,
    detail: {
      batchType,
      orderCount: orders.length,
      relatedOrderNos: isRelated ? orders.map((o) => o.relatedOrderNo) : undefined,
    },
  });

  const sheetTitle = isRelated ? '异常关联订单_二次下载' : '原始待发货订单';
  const buffer = buildTemplateWorkbookBuffer(snapshot, sheetTitle);
  const fileName = `${factory}_${isRelated ? '异常关联订单' : '原始订单'}_${batchNo}.xlsx`;

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'X-Batch-No': batchNo,
      'X-Order-Count': String(orders.length),
    },
  });
}
