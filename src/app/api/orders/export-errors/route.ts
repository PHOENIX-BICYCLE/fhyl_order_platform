import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { requireRole } from '@/lib/auth';
import { TEMPLATE_HEADERS } from '@/lib/constants';

interface AnnotatedRow {
  日期?: string;
  物料名称?: string;
  原始订单号?: string;
  关联订单号?: string;
  收件人?: string;
  电话?: string;
  地址?: string;
  数量?: string;
  颜色?: string;
  型号?: string;
  客户?: string;
  工厂?: string;
  SKU编码?: string;
  快递?: string;
  单号?: string;
  备注?: string;
  校验错误原因?: string;
}

// 导出带“校验错误原因”标注列的汇总订单 .xlsx
export async function POST(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN', 'SPECIALIST']);
  if (error || !user) {
    return NextResponse.json({ error }, { status });
  }

  const body = await req.json();
  const rows = (body.rows || []) as AnnotatedRow[];
  const onlyErrors = Boolean(body.onlyErrors);
  const originalFileName = String(body.fileName || '汇总订单').replace(/\.(xlsx|xls|csv)$/i, '');

  if (!Array.isArray(rows) || rows.length === 0) {
    return NextResponse.json({ error: '没有可导出的订单数据' }, { status: 400 });
  }

  const targetRows = onlyErrors ? rows.filter((r) => Boolean(r.校验错误原因)) : rows;
  if (targetRows.length === 0) {
    return NextResponse.json({ error: '没有包含错误的订单行' }, { status: 400 });
  }

  const headers = [...TEMPLATE_HEADERS, '校验错误原因'];
  const aoa: (string | number)[][] = [
    headers,
    ...targetRows.map((r) => [
      r.日期 ?? '',
      r.物料名称 ?? '',
      r.原始订单号 ?? '',
      r.关联订单号 ?? '',
      r.收件人 ?? '',
      r.电话 ?? '',
      r.地址 ?? '',
      r.数量 ?? '',
      r.颜色 ?? '',
      r.型号 ?? '',
      r.客户 ?? '',
      r.工厂 ?? '',
      r.SKU编码 ?? '',
      r.快递 ?? '',
      r.单号 ?? '',
      r.备注 ?? '',
      r.校验错误原因 ?? '',
    ]),
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // 全部强制按文本写入，保持原始数据原貌不发生科学计数法/日期变形
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:Q1');
  for (let R = 1; R <= range.e.r; R++) {
    for (let C = 0; C <= range.e.c; C++) {
      const cellAddr = XLSX.utils.encode_cell({ r: R, c: C });
      const cell = ws[cellAddr];
      if (cell) {
        cell.t = 's';
        cell.v = cell.v == null ? '' : String(cell.v);
        cell.z = '@';
      }
    }
  }

  ws['!cols'] = [
    { wch: 12 }, // 日期
    { wch: 24 }, // 物料名称
    { wch: 20 }, // 原始订单号
    { wch: 20 }, // 关联订单号
    { wch: 10 }, // 收件人
    { wch: 15 }, // 电话
    { wch: 36 }, // 地址
    { wch: 8 },  // 数量
    { wch: 14 }, // 颜色
    { wch: 22 }, // 型号
    { wch: 16 }, // 客户
    { wch: 12 }, // 工厂
    { wch: 38 }, // SKU编码
    { wch: 12 }, // 快递
    { wch: 20 }, // 单号
    { wch: 20 }, // 备注
    { wch: 56 }, // 校验错误原因
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, onlyErrors ? '仅错误行明细' : '汇总订单_错误标注');
  const out = Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));

  const suffix = onlyErrors ? '仅错误行' : '错误标注汇总表';
  const downloadName = `${originalFileName}_${suffix}_${new Date().toISOString().slice(0, 10)}.xlsx`;

  return new NextResponse(new Uint8Array(out), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
    },
  });
}
