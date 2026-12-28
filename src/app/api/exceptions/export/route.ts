import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';
import { EXCEPTION_PROCESS_STATUS, generateBatchNo, ORDER_STATUS } from '@/lib/constants';
import { writeAuditLog } from '@/lib/audit';

// 异常订单池全量/筛选导出（含原始订单字段 + 异常来源、冲突快递单号、处理状态、下推关联单号、逾期状态等）
export async function GET(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN', 'SPECIALIST']);
  if (error || !user) {
    return NextResponse.json({ error }, { status });
  }

  const { searchParams } = new URL(req.url);
  const source = searchParams.get('source') || '';
  const exceptionType = searchParams.get('exceptionType') || '';
  const processStatus = searchParams.get('processStatus') || '';
  const factory = searchParams.get('factory') || '';
  const keyword = searchParams.get('keyword') || '';
  const overdueOnly = searchParams.get('overdueOnly') === 'true';

  const where: Record<string, unknown> = {
    order: {
      status: { not: ORDER_STATUS.CANCELLED_AFTER_SHIP },
    },
  };
  if (factory) where.factory = factory;
  if (source) where.source = source;
  if (exceptionType) where.exceptionType = exceptionType;
  if (processStatus) where.processStatus = processStatus;
  if (keyword) {
    where.OR = [
      { originalOrderNo: { contains: keyword, mode: 'insensitive' } },
      { relatedOrderNo: { contains: keyword, mode: 'insensitive' } },
      { customer: { contains: keyword, mode: 'insensitive' } },
      { conflictTrackingNo: { contains: keyword, mode: 'insensitive' } },
    ];
  }

  const events = await prisma.exceptionEvent.findMany({
    where,
    include: { order: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });

  const now = Date.now();
  const filtered = overdueOnly
    ? events.filter(
        (ev) =>
          ev.processStatus === EXCEPTION_PROCESS_STATUS.PENDING &&
          now - new Date(ev.createdAt).getTime() > 24 * 60 * 60 * 1000
      )
    : events;

  const headers = [
    '日期',
    '原始订单号',
    '关联订单号',
    '异常来源',
    '异常类型',
    '处理状态',
    '是否逾期(>24h)',
    '工厂',
    '客户',
    'SKU编码',
    '型号',
    '颜色',
    '数量',
    '收件人',
    '电话',
    '地址',
    '异常说明',
    '冲突回传快递',
    '冲突回传单号',
    '下推关联订单号',
    '处理结果',
    '记录人',
    '记录时间',
    '处理人',
    '处理时间',
  ];

  const aoa: (string | number)[][] = [
    headers,
    ...filtered.map((ev) => {
      const isOverdue =
        ev.processStatus === EXCEPTION_PROCESS_STATUS.PENDING &&
        now - new Date(ev.createdAt).getTime() > 24 * 60 * 60 * 1000;
      return [
        ev.order.orderDate,
        ev.originalOrderNo,
        ev.relatedOrderNo || ev.originalOrderNo,
        ev.source,
        ev.exceptionType,
        ev.processStatus,
        isOverdue ? '是' : '否',
        ev.factory,
        ev.customer,
        ev.order.skuCode,
        ev.order.model,
        ev.order.color,
        ev.order.quantity,
        ev.order.recipient,
        ev.order.phone,
        ev.order.address,
        ev.reason || '',
        ev.conflictExpressCompany || '',
        ev.conflictTrackingNo || '',
        ev.pushedRelatedOrderNo || '',
        ev.processResult || '',
        ev.operator,
        new Date(ev.createdAt).toLocaleString('zh-CN'),
        ev.processedBy || '',
        ev.processedAt ? new Date(ev.processedAt).toLocaleString('zh-CN') : '',
      ];
    }),
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:Y1');
  for (let R = 1; R <= range.e.r; R++) {
    for (let C = 0; C <= range.e.c; C++) {
      if (C === 12) continue; // 数量列保持数值
      const addr = XLSX.utils.encode_cell({ r: R, c: C });
      const cell = ws[addr];
      if (cell) {
        cell.t = 's';
        cell.v = cell.v == null ? '' : String(cell.v);
        cell.z = '@';
      }
    }
  }

  ws['!cols'] = [
    { wch: 12 }, // 日期
    { wch: 20 }, // 原始订单号
    { wch: 20 }, // 关联订单号
    { wch: 12 }, // 异常来源
    { wch: 14 }, // 异常类型
    { wch: 12 }, // 处理状态
    { wch: 14 }, // 是否逾期
    { wch: 12 }, // 工厂
    { wch: 14 }, // 客户
    { wch: 36 }, // SKU编码
    { wch: 22 }, // 型号
    { wch: 12 }, // 颜色
    { wch: 8 },  // 数量
    { wch: 10 }, // 收件人
    { wch: 15 }, // 电话
    { wch: 34 }, // 地址
    { wch: 28 }, // 异常说明
    { wch: 14 }, // 冲突回传快递
    { wch: 22 }, // 冲突回传单号
    { wch: 22 }, // 下推关联订单号
    { wch: 26 }, // 处理结果
    { wch: 18 }, // 记录人
    { wch: 20 }, // 记录时间
    { wch: 18 }, // 处理人
    { wch: 20 }, // 处理时间
  ];

  const wb = XLSX.utils.book_new();
  const sheetTitle =
    source === '上传冲突'
      ? '冲突订单明细'
      : overdueOnly
        ? '逾期未处理异常'
        : '异常订单池明细';
  XLSX.utils.book_append_sheet(wb, ws, sheetTitle);
  const out = Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));

  const batchNo = generateBatchNo('EXPEX');
  await writeAuditLog({
    action: '导出明细',
    user,
    batchNo,
    factory: factory || '全部工厂',
    detail: {
      exportType: 'exception_pool',
      sheetTitle,
      rowCount: filtered.length,
      source,
      exceptionType,
      processStatus,
      overdueOnly,
    },
  });

  const fileName = `${sheetTitle}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  return new NextResponse(new Uint8Array(out), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    },
  });
}
