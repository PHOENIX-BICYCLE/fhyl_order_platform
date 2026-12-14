import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';
import { writeAuditLog } from '@/lib/audit';

// 管理员专属：颜色字典批量上传（支持 Excel/CSV 文件上传 或 批量文本数组）
export async function POST(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN']);
  if (error || !user) {
    return NextResponse.json({ error }, { status });
  }

  try {
    const contentType = req.headers.get('content-type') || '';
    const candidateColors: string[] = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file') as File | null;
      if (!file) {
        return NextResponse.json({ error: '请选择包含颜色的 Excel 或 CSV 文件' }, { status: 400 });
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      const wb = XLSX.read(buffer, { type: 'buffer', raw: true });
      const sheetName = wb.SheetNames[0];
      if (!sheetName) {
        return NextResponse.json({ error: '文件中没有有效工作表' }, { status: 400 });
      }
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
        header: 1,
        defval: '',
        blankrows: false,
      });

      if (matrix.length === 0) {
        return NextResponse.json({ error: '文件内容为空' }, { status: 400 });
      }

      // 智能识别：如果第一行有“颜色”表头列，则只读该列；否则读取第 1 列（自动跳过“颜色”表头词）
      const headerRow = matrix[0].map((v) => String(v ?? '').trim());
      let colorColIdx = headerRow.findIndex((h) => h === '颜色' || h === '颜色名称' || h === 'color');
      let startRow = 0;
      if (colorColIdx >= 0) {
        startRow = 1;
      } else {
        colorColIdx = 0;
        if (['颜色', '颜色名称', '名称', 'color'].includes(headerRow[0]?.toLowerCase())) {
          startRow = 1;
        }
      }

      for (let r = startRow; r < matrix.length; r++) {
        const val = String(matrix[r]?.[colorColIdx] ?? '').trim();
        if (val) candidateColors.push(val);
      }
    } else {
      const body = await req.json();
      if (Array.isArray(body.colors)) {
        for (const item of body.colors) {
          const val = String(item ?? '').trim();
          if (val) candidateColors.push(val);
        }
      } else if (typeof body.text === 'string') {
        const parts = body.text
          .split(/[\r\n,，、;；]+/)
          .map((s: string) => s.trim())
          .filter(Boolean);
        candidateColors.push(...parts);
      }
    }

    const uniqueColors = Array.from(new Set(candidateColors));
    if (uniqueColors.length === 0) {
      return NextResponse.json({ error: '未解析到有效颜色名称' }, { status: 400 });
    }

    const existing = await prisma.colorDict.findMany({
      where: { name: { in: uniqueColors } },
      select: { name: true },
    });
    const existingSet = new Set(existing.map((e) => e.name));
    const toInsert = uniqueColors.filter((c) => !existingSet.has(c));

    if (toInsert.length > 0) {
      await prisma.$transaction(
        toInsert.map((name) =>
          prisma.colorDict.create({
            data: { name, enabled: true },
          })
        )
      );
    }

    await writeAuditLog({
      action: '主数据变更',
      user,
      detail: {
        type: '批量导入颜色字典',
        totalParsed: uniqueColors.length,
        addedCount: toInsert.length,
        skippedCount: existingSet.size,
        addedColors: toInsert.slice(0, 50),
      },
    });

    return NextResponse.json({
      ok: true,
      totalParsed: uniqueColors.length,
      addedCount: toInsert.length,
      skippedCount: existingSet.size,
      message: `批量导入完成：新增 ${toInsert.length} 个颜色，跳过已存在 ${existingSet.size} 个。`,
    });
  } catch (err) {
    return NextResponse.json(
      { error: `批量导入失败: ${err instanceof Error ? err.message : String(err)}` },
      { status: 500 }
    );
  }
}
