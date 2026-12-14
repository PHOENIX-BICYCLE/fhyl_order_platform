import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth';
import { buildTemplateWorkbookBuffer, ExportOrderLike, TemplateRow } from '@/lib/excel';

// 将失败行导出为标准 16 列 .xlsx，方便工厂修正后只重传失败行
export async function POST(req: NextRequest) {
  const { error, status, user } = await requireRole(['FACTORY']);
  if (error || !user) {
    return NextResponse.json({ error }, { status });
  }

  const body = await req.json();
  const rows = (body.rows || []) as TemplateRow[];
  if (!Array.isArray(rows) || rows.length === 0) {
    return NextResponse.json({ error: '没有可导出的失败行' }, { status: 400 });
  }

  const exportList: ExportOrderLike[] = rows.map((r) => ({
    orderDate: r.日期,
    materialName: r.物料名称,
    originalOrderNo: r.原始订单号,
    relatedOrderNo: r.关联订单号,
    recipient: r.收件人,
    phone: r.电话,
    address: r.地址,
    quantity: r.数量,
    color: r.颜色,
    model: r.型号,
    customer: r.客户,
    factory: r.工厂,
    skuCode: r.SKU编码,
    expressCompany: r.快递,
    trackingNo: r.单号,
    remark: r.备注,
  }));

  const buffer = buildTemplateWorkbookBuffer(exportList, '失败行待修正重传');
  const fileName = `${user.factoryName || '工厂'}_回传失败行待修正_${new Date()
    .toISOString()
    .slice(0, 10)}.xlsx`;

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    },
  });
}
