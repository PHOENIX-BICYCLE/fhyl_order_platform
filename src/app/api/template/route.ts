import { NextResponse } from 'next/server';
import { buildTemplateWorkbookBuffer } from '@/lib/excel';

export async function GET() {
  const buffer = buildTemplateWorkbookBuffer([], '标准订单模板');
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('团购订单中台_标准16列固定模板.xlsx')}`,
    },
  });
}
