import * as XLSX from 'xlsx';
import { TEMPLATE_HEADERS } from './constants';

export interface TemplateRow {
  rowNum: number; // Excel 中的实际行号（表头为第 1 行，数据从第 2 行开始）
  日期: string;
  物料名称: string;
  原始订单号: string;
  关联订单号: string;
  收件人: string;
  电话: string;
  地址: string;
  数量: string;
  颜色: string;
  型号: string;
  客户: string;
  工厂: string;
  SKU编码: string;
  快递: string;
  单号: string;
  备注: string;
}

// 将日期值归一化为 YYYY-MM-DD（兼容 Excel 序列号、YYYY/M/D、YYYY.MM.DD 等）
export function normalizeDateString(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number' && raw > 20000 && raw < 90000) {
    // Excel 日期序列号
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const m = String(parsed.m).padStart(2, '0');
      const d = String(parsed.d).padStart(2, '0');
      return `${parsed.y}-${m}-${d}`;
    }
  }
  const str = String(raw).trim();
  if (!str) return '';
  const match = str.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/);
  if (match) {
    const [, y, m, d] = match;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  // 处理带时间后缀的情况如 2026-12-03 00:00:00
  const dtMatch = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\s+/);
  if (dtMatch) {
    const [, y, m, d] = dtMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  return str;
}

export function normalizeText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim();
}

// 工厂名称归一化：统一全角括号，含中文时截掉英文字母前缀只保留中文与括号进行比对（如 "F旗舰店(侯)" -> "旗舰店（侯）"）；纯英文/数字代号保留原样
export function normalizeFactoryName(raw: unknown): string {
  const str = normalizeText(raw).replace(/\(/g, '（').replace(/\)/g, '）');
  if (!str) return '';
  const chineseOnly = str.replace(/[A-Za-z\s]+/g, '').trim();
  if (/[\u4e00-\u9fa5]/.test(chineseOnly)) {
    return chineseOnly;
  }
  return str;
}

// 拆分多包裹单号并去重（支持英文逗号、中文逗号、分号、中文分号、斜杠、换行、竖线）
export function splitTrackingNumbers(raw: string): string[] {
  if (!raw) return [];
  const parts = raw
    .split(/[,，;；/\r\n|]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return Array.from(new Set(parts));
}

export interface ParseResult {
  ok: boolean;
  error?: string;
  rows: TemplateRow[];
}

export function parseTemplateFile(buffer: Buffer): ParseResult {
  try {
    const workbook = XLSX.read(buffer, { type: 'buffer', raw: true });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return { ok: false, error: '文件中未找到有效的工作表', rows: [] };
    }
    const sheet = workbook.Sheets[firstSheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      blankrows: false,
    });

    if (matrix.length === 0) {
      return { ok: false, error: '表格内容为空，请使用标准 16 列固定模板', rows: [] };
    }

    const headerRow = matrix[0].map((h) => normalizeText(h));
    // 严格校验列数、列名、列序
    if (headerRow.length !== TEMPLATE_HEADERS.length) {
      return {
        ok: false,
        error: `模板列数不一致：应为 ${TEMPLATE_HEADERS.length} 列，实际为 ${headerRow.length} 列。请勿增删或调整列顺序。`,
        rows: [],
      };
    }

    for (let i = 0; i < TEMPLATE_HEADERS.length; i++) {
      if (headerRow[i] !== TEMPLATE_HEADERS[i]) {
        return {
          ok: false,
          error: `模板第 ${i + 1} 列表头不匹配：应为「${TEMPLATE_HEADERS[i]}」，实际为「${headerRow[i] || '(空)'}」。请使用标准 16 列固定模板。`,
          rows: [],
        };
      }
    }

    const rows: TemplateRow[] = [];
    for (let r = 1; r < matrix.length; r++) {
      const cols = matrix[r];
      // 跳过全空行
      const isAllEmpty = cols.every((c) => normalizeText(c) === '');
      if (isAllEmpty) continue;

      rows.push({
        rowNum: r + 1,
        日期: normalizeDateString(cols[0]),
        物料名称: normalizeText(cols[1]),
        原始订单号: normalizeText(cols[2]),
        关联订单号: normalizeText(cols[3]),
        收件人: normalizeText(cols[4]),
        电话: normalizeText(cols[5]),
        地址: normalizeText(cols[6]),
        数量: normalizeText(cols[7]),
        颜色: normalizeText(cols[8]),
        型号: normalizeText(cols[9]),
        客户: normalizeText(cols[10]),
        工厂: normalizeText(cols[11]),
        SKU编码: normalizeText(cols[12]),
        快递: normalizeText(cols[13]),
        单号: normalizeText(cols[14]),
        备注: normalizeText(cols[15]),
      });
    }

    if (rows.length === 0) {
      return { ok: false, error: '表格中没有数据行（仅包含表头）', rows: [] };
    }

    return { ok: true, rows };
  } catch (err) {
    return {
      ok: false,
      error: `文件解析失败，请确认上传的是有效的 .xlsx 或 .csv 文件：${
        err instanceof Error ? err.message : String(err)
      }`,
      rows: [],
    };
  }
}

export interface ExportOrderLike {
  orderDate: string;
  materialName: string;
  originalOrderNo: string;
  relatedOrderNo?: string | null;
  recipient: string;
  phone: string;
  address: string;
  quantity: number | string;
  color: string;
  model: string;
  customer: string;
  factory: string;
  skuCode: string;
  expressCompany?: string | null;
  trackingNo?: string | null;
  remark?: string | null;
  status?: string | null;
  cancelReason?: string | null;
  cancelInterceptResult?: string | null;
}

// 生成标准 16 列（或工厂明细 17 列含状态 / 内部对账 19 列含取消与拦截费用）.xlsx Buffer，并将电话、单号、订单号、日期设为文本格式防止 Excel 自动变形
export function buildTemplateWorkbookBuffer(
  orders: ExportOrderLike[],
  sheetName = '订单明细',
  options?: { includeStatusColumn?: boolean; includeCancelColumns?: boolean }
): Buffer {
  const includeCancel = Boolean(options?.includeCancelColumns);
  const includeStatus = Boolean(options?.includeStatusColumn || includeCancel);
  const headers = includeCancel
    ? [...TEMPLATE_HEADERS, '订单状态', '取消原因', '拦截结果/费用']
    : includeStatus
      ? [...TEMPLATE_HEADERS, '订单状态']
      : [...TEMPLATE_HEADERS];

  const aoa: (string | number)[][] = [
    headers,
    ...orders.map((o) => {
      const baseRow: (string | number)[] = [
        o.orderDate ?? '',
        o.materialName ?? '',
        o.originalOrderNo ?? '',
        o.relatedOrderNo ?? '',
        o.recipient ?? '',
        o.phone ?? '',
        o.address ?? '',
        typeof o.quantity === 'number' ? o.quantity : Number(o.quantity) || 0,
        o.color ?? '',
        o.model ?? '',
        o.customer ?? '',
        o.factory ?? '',
        o.skuCode ?? '',
        o.expressCompany ?? '',
        o.trackingNo ?? '',
        o.remark ?? '',
      ];
      if (includeCancel) {
        baseRow.push(o.status ?? '', o.cancelReason ?? '', o.cancelInterceptResult ?? '');
      } else if (includeStatus) {
        baseRow.push(o.status ?? '');
      }
      return baseRow;
    }),
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // 将所有非“数量”列强制设置为文本单元格类型 ('s')，避免电话、单号、日期被 Excel 转换
  const defaultRef = includeCancel ? 'A1:S1' : includeStatus ? 'A1:Q1' : 'A1:P1';
  const range = XLSX.utils.decode_range(ws['!ref'] || defaultRef);
  for (let R = 1; R <= range.e.r; R++) {
    for (let C = 0; C <= range.e.c; C++) {
      if (C === 7) continue; // 第 8 列“数量”保留数字格式
      const cellAddr = XLSX.utils.encode_cell({ r: R, c: C });
      const cell = ws[cellAddr];
      if (cell) {
        cell.t = 's';
        cell.v = cell.v == null ? '' : String(cell.v);
        cell.z = '@';
      }
    }
  }

  // 设置合理列宽
  const baseCols = [
    { wch: 12 }, // 日期
    { wch: 24 }, // 物料名称
    { wch: 20 }, // 原始订单号
    { wch: 22 }, // 关联订单号
    { wch: 10 }, // 收件人
    { wch: 15 }, // 电话
    { wch: 36 }, // 地址
    { wch: 8 },  // 数量
    { wch: 12 }, // 颜色
    { wch: 22 }, // 型号
    { wch: 16 }, // 客户
    { wch: 14 }, // 工厂
    { wch: 38 }, // SKU编码
    { wch: 14 }, // 快递
    { wch: 24 }, // 单号
    { wch: 22 }, // 备注
  ];
  ws['!cols'] = includeCancel
    ? [...baseCols, { wch: 18 }, { wch: 24 }, { wch: 28 }]
    : includeStatus
      ? [...baseCols, { wch: 18 }]
      : baseCols;

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const out = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  return Buffer.from(out);
}
