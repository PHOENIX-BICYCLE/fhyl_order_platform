import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';
import { buildTemplateWorkbookBuffer, ExportOrderLike } from '@/lib/excel';

// 历史下载批次重下（不重复触发状态变更）
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ batchNo: string }> }
) {
  const { error, status, user } = await requireRole(['FACTORY', 'ADMIN', 'SPECIALIST']);
  if (error || !user) {
    return NextResponse.json({ error }, { status });
  }

  const { batchNo } = await context.params;
  const batch = await prisma.downloadBatch.findUnique({ where: { batchNo } });
  if (!batch) {
    return NextResponse.json({ error: '下载批次不存在' }, { status: 404 });
  }

  if (user.role === 'FACTORY' && batch.factory !== user.factoryName) {
    return NextResponse.json({ error: '无权下载其他工厂的批次文件' }, { status: 403 });
  }

  const snapshot = JSON.parse(batch.snapshotJson) as ExportOrderLike[];
  const isRelated = batch.batchType === 'RELATED';
  const buffer = buildTemplateWorkbookBuffer(
    snapshot,
    isRelated ? '异常关联订单_历史重下' : '原始订单_历史重下'
  );
  const fileName = `${batch.factory}_${isRelated ? '异常关联订单' : '原始订单'}_${batch.batchNo}.xlsx`;

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    },
  });
}
