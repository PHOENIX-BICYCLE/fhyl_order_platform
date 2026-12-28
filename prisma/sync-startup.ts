import { PrismaClient } from '@prisma/client';
import fs from 'fs';
import path from 'path';

const prisma = new PrismaClient();

export function loadStandardFactories(): string[] {
  const csvPath = path.join(process.cwd(), 'prisma', 'factories-data.csv');
  const lines = fs
    .readFileSync(csvPath, 'utf-8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  // 跳过表头“工厂”
  const list = lines.slice(1).filter(Boolean);
  return Array.from(new Set(list));
}

async function main() {
  const standardFactories = loadStandardFactories();
  if (standardFactories.length === 0) {
    throw new Error('prisma/factories-data.csv 中未读取到有效工厂名单');
  }

  // 1. 幂等覆盖同步最新标准工厂字典（启用全部 27 家，物理清理不在名单内的旧冗余字典项）
  for (const name of standardFactories) {
    await prisma.factory.upsert({
      where: { name },
      update: { enabled: true },
      create: { name, enabled: true },
    });
  }

  const deletedFactories = await prisma.factory.deleteMany({
    where: {
      name: { notIn: standardFactories },
    },
  });

  // 2. 存量订单状态订正：
  // 2.1 任何客户含「东福」或已填写快递单号、但仍停留在「待发货」的订单，统一订正为「已发货」
  const now = new Date();
  const fixedDongfuOrders = await prisma.order.updateMany({
    where: {
      status: '待发货',
      OR: [
        { customer: { contains: '东福', mode: 'insensitive' } },
        {
          AND: [{ trackingNo: { not: null } }, { trackingNo: { not: '' } }],
        },
      ],
    },
    data: {
      status: '已发货',
      shippedAt: now,
    },
  });

  // 确保所有含「东福」的已发货订单均标记 skipFactoryDispatch = true
  await prisma.order.updateMany({
    where: {
      customer: { contains: '东福', mode: 'insensitive' },
      skipFactoryDispatch: false,
      status: '已发货',
    },
    data: {
      skipFactoryDispatch: true,
    },
  });

  // 2.2 确保所有「已取消（已发货后）」订单脱离异常标记（isException = false），并闭环残留待处理异常事件
  const cancelledAfterShipOrders = await prisma.order.findMany({
    where: { status: '已取消（已发货后）' },
    select: { id: true },
  });

  let fixedCancelledExceptionFlag = 0;
  if (cancelledAfterShipOrders.length > 0) {
    const ids = cancelledAfterShipOrders.map((o) => o.id);
    const upd = await prisma.order.updateMany({
      where: { id: { in: ids }, isException: true },
      data: { isException: false },
    });
    fixedCancelledExceptionFlag = upd.count;

    await prisma.exceptionEvent.updateMany({
      where: {
        orderId: { in: ids },
        processStatus: '待处理',
      },
      data: {
        processStatus: '已取消不结算',
        processResult: '订单已转为已取消（已发货后），自动闭环异常事件',
        processedAt: now,
      },
    });
  }

  console.log(
    `[sync-startup] 工厂字典已同步为 ${standardFactories.length} 家（清理旧冗余 ${deletedFactories.count} 家）；` +
      `订正存量待发货为已发货 ${fixedDongfuOrders.count} 单；` +
      `清理已发货取消异常标记 ${fixedCancelledExceptionFlag} 单。`
  );
}

main()
  .catch((err) => {
    console.error('[sync-startup] 执行失败:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
