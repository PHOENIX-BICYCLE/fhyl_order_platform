import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';
import {
  normalizeDateString,
  normalizeFactoryName,
  normalizeText,
  parseTemplateFile,
  splitTrackingNumbers,
  TemplateRow,
} from '@/lib/excel';
import {
  EXCEPTION_PROCESS_STATUS,
  EXCEPTION_SOURCE,
  generateBatchNo,
  ORDER_STATUS,
} from '@/lib/constants';
import { writeAuditLog } from '@/lib/audit';

interface FailedRowDetail {
  rowNum: number;
  matchKey: string;
  reason: string;
  rowData: TemplateRow;
}

interface ConflictRowDetail {
  rowNum: number;
  matchKey: string;
  systemStatus: string;
  expressCompany: string;
  trackingNo: string;
}

// 校验除“快递”“单号”外的 14 列是否被篡改（日期与首尾空格归一化）
function findTamperedFields(
  row: TemplateRow,
  order: {
    orderDate: string;
    materialName: string;
    originalOrderNo: string;
    relatedOrderNo: string | null;
    isRelated: boolean;
    recipient: string;
    phone: string;
    address: string;
    quantity: number;
    color: string;
    model: string;
    customer: string;
    factory: string;
    skuCode: string;
    remark: string | null;
  }
): string[] {
  const diffs: string[] = [];
  const check = (label: string, uploaded: string, expected: string) => {
    if (normalizeText(uploaded) !== normalizeText(expected)) {
      diffs.push(label);
    }
  };

  if (normalizeDateString(row.日期) !== normalizeDateString(order.orderDate)) {
    diffs.push('日期');
  }
  check('物料名称', row.物料名称, order.materialName);
  check('原始订单号', row.原始订单号, order.originalOrderNo);
  // 关联订单号防篡改：异常关联单严格匹配；原始单允许等于原始订单号，或兼容改版前已下载旧表为空
  const uploadedRel = normalizeText(row.关联订单号);
  if (order.isRelated) {
    check('关联订单号', uploadedRel, order.relatedOrderNo || '');
  } else {
    const expectedRel = normalizeText(order.relatedOrderNo || order.originalOrderNo);
    const isValidOriginalRel = uploadedRel === expectedRel || uploadedRel === '';
    if (!isValidOriginalRel) {
      diffs.push('关联订单号');
    }
  }
  check('收件人', row.收件人, order.recipient);
  check('电话', row.电话, order.phone);
  check('地址', row.地址, order.address);
  if (String(Number(row.数量)) !== String(order.quantity)) {
    diffs.push('数量');
  }
  check('颜色', row.颜色, order.color);
  check('型号', row.型号, order.model);
  check('客户', row.客户, order.customer);
  if (normalizeFactoryName(row.工厂) !== normalizeFactoryName(order.factory)) {
    diffs.push('工厂');
  }
  check('SKU编码', row.SKU编码, order.skuCode);
  check('备注', row.备注, order.remark || '');

  return diffs;
}

// 第十/十四/二十节：工厂回传快递信息（双独立入口：mode=ORIGINAL 或 mode=RELATED）
export async function POST(req: NextRequest) {
  const { error, status, user } = await requireRole(['FACTORY']);
  if (error || !user || !user.factoryName) {
    return NextResponse.json({ error: error || '未绑定所属工厂' }, { status: status === 200 ? 403 : status });
  }

  const factory = user.factoryName;

  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const mode = String(formData.get('mode') || 'ORIGINAL') === 'RELATED' ? 'RELATED' : 'ORIGINAL';

    if (!file) {
      return NextResponse.json({ error: '请选择要上传的回传表格文件' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = parseTemplateFile(buffer);
    if (!parsed.ok) {
      return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
    }

    const batchNo = generateBatchNo(mode === 'RELATED' ? 'FBREL' : 'FB');

    // 拉取本工厂可派发的相关订单做内存匹配（排除不派发工厂客户订单，如东福）
    const factoryOrders = await prisma.order.findMany({
      where: {
        factory,
        isRelated: mode === 'RELATED',
        skipFactoryDispatch: false,
      },
    });

    const orderMap = new Map<string, (typeof factoryOrders)[number]>();
    for (const o of factoryOrders) {
      const key = mode === 'RELATED' ? o.relatedOrderNo || '' : o.originalOrderNo;
      if (key) orderMap.set(key, o);
    }

    const failedRows: FailedRowDetail[] = [];
    const conflictRows: ConflictRowDetail[] = [];
    let skippedUnshippedCount = 0;

    // 按匹配键聚合正常行（支持同订单多行回传 + 一行多单号分隔符拆分去重）
    const normalAggMap = new Map<
      string,
      {
        order: (typeof factoryOrders)[number];
        expressCompanies: Set<string>;
        trackingNos: Set<string>;
        rowCount: number;
      }
    >();

    // 同批次冲突去重：原始订单号 + 来源 + 状态 + 批次
    const conflictDedupSet = new Set<string>();

    for (const row of parsed.rows) {
      const matchKey = mode === 'RELATED' ? row.关联订单号 : row.原始订单号;

      if (!matchKey) {
        failedRows.push({
          rowNum: row.rowNum,
          matchKey: '(空)',
          reason:
            mode === 'RELATED'
              ? '关联订单号为空（当前为“异常关联订单二次回传”入口，请确认文件是否放错入口）'
              : '原始订单号为空',
          rowData: row,
        });
        continue;
      }

      if (mode === 'ORIGINAL' && row.关联订单号 && row.关联订单号 !== row.原始订单号) {
        failedRows.push({
          rowNum: row.rowNum,
          matchKey,
          reason: '该行为异常关联订单（关联订单号与原始订单号不同），请前往「异常关联订单二次回传」入口上传',
          rowData: row,
        });
        continue;
      }

      if (mode === 'RELATED' && row.关联订单号 === row.原始订单号) {
        failedRows.push({
          rowNum: row.rowNum,
          matchKey,
          reason: '该行为原始订单（关联订单号等于原始订单号），请前往「原始订单回传」入口上传',
          rowData: row,
        });
        continue;
      }

      // 快递、单号均未填 → 视为未发货（跳过）
      if (!row.快递 && !row.单号) {
        skippedUnshippedCount++;
        continue;
      }

      // 只填了其一 → 失败行
      if (!row.快递 || !row.单号) {
        failedRows.push({
          rowNum: row.rowNum,
          matchKey,
          reason: '「快递」与「单号」必须同时填写完整',
          rowData: row,
        });
        continue;
      }

      // 匹配系统订单（仅限本工厂）
      const order = orderMap.get(matchKey);
      if (!order) {
        failedRows.push({
          rowNum: row.rowNum,
          matchKey,
          reason: `${mode === 'RELATED' ? '关联订单号' : '原始订单号'}不存在或不属于本工厂【${factory}】`,
          rowData: row,
        });
        continue;
      }

      // 防篡改校验：除快递/单号外其他 14 列不可改动
      const tampered = findTamperedFields(row, order);
      if (tampered.length > 0) {
        failedRows.push({
          rowNum: row.rowNum,
          matchKey,
          reason: `除快递和单号外禁止修改其他列，检测到被改动列：${tampered.join('、')}`,
          rowData: row,
        });
        continue;
      }

      // 拆分单号
      const splitNos = splitTrackingNumbers(row.单号);
      if (splitNos.length === 0) {
        failedRows.push({
          rowNum: row.rowNum,
          matchKey,
          reason: '未能解析出有效快递单号',
          rowData: row,
        });
        continue;
      }

      // 状态分流（第十/十四节）：
      // 1) 系统状态 = 异常-XXX → 冲突行，整行含快递信息进异常池（来源=上传冲突）
      if (order.isException || order.status.startsWith('异常-')) {
        const dedupKey = `${order.originalOrderNo}|${EXCEPTION_SOURCE.CONFLICT}|${order.status}|${batchNo}`;
        conflictRows.push({
          rowNum: row.rowNum,
          matchKey,
          systemStatus: order.status,
          expressCompany: row.快递,
          trackingNo: splitNos.join(', '),
        });

        if (!conflictDedupSet.has(dedupKey)) {
          conflictDedupSet.add(dedupKey);
          await prisma.exceptionEvent.create({
            data: {
              orderId: order.id,
              originalOrderNo: order.originalOrderNo,
              relatedOrderNo: order.relatedOrderNo,
              factory: order.factory,
              customer: order.customer,
              source: EXCEPTION_SOURCE.CONFLICT,
              exceptionType: order.status.startsWith('异常-') ? order.status : '异常-已取消',
              batchNo,
              reason: `工厂回传快递时命中系统异常状态（${order.status}），触发上传冲突`,
              conflictExpressCompany: row.快递,
              conflictTrackingNo: splitNos.join(', '),
              processStatus: EXCEPTION_PROCESS_STATUS.PENDING,
              operator: `${user.displayName}(${user.username})`,
            },
          });

          await writeAuditLog({
            action: '上传冲突',
            user,
            orderNo: order.originalOrderNo,
            relatedOrderNo: order.relatedOrderNo,
            batchNo,
            factory,
            customer: order.customer,
            reason: `系统状态为 ${order.status}`,
            detail: {
              expressCompany: row.快递,
              trackingNo: splitNos.join(', '),
              systemStatus: order.status,
            },
          });
        }
        continue;
      }

      // 2) 已发货 / 已取消（已发货后） / 待发货-已取消 → 重复上传或已取消失败
      if (order.status === ORDER_STATUS.SHIPPED) {
        failedRows.push({
          rowNum: row.rowNum,
          matchKey,
          reason: '该订单已是「已发货」状态，禁止重复上传快递单号',
          rowData: row,
        });
        continue;
      }
      if (
        order.status === ORDER_STATUS.CANCELLED_AFTER_SHIP ||
        order.status === ORDER_STATUS.PENDING_CANCELLED
      ) {
        failedRows.push({
          rowNum: row.rowNum,
          matchKey,
          reason: `该订单状态为「${order.status}」，不可回传发货`,
          rowData: row,
        });
        continue;
      }

      // 3) 正常行（已接收 / 待发货）→ 聚合多包裹单号
      if (!normalAggMap.has(matchKey)) {
        normalAggMap.set(matchKey, {
          order,
          expressCompanies: new Set([row.快递]),
          trackingNos: new Set(splitNos),
          rowCount: 1,
        });
      } else {
        const agg = normalAggMap.get(matchKey)!;
        agg.expressCompanies.add(row.快递);
        splitNos.forEach((n) => agg.trackingNos.add(n));
        agg.rowCount += 1;
      }
    }

    // 批量更新正常行为 已发货
    let normalSuccessRowCount = 0;
    const now = new Date();
    const updates = Array.from(normalAggMap.values()).map((agg) => {
      normalSuccessRowCount += agg.rowCount;
      return prisma.order.update({
        where: { id: agg.order.id },
        data: {
          expressCompany: Array.from(agg.expressCompanies).join(' / '),
          trackingNo: Array.from(agg.trackingNos).join(', '),
          status: ORDER_STATUS.SHIPPED,
          shippedAt: now,
        },
      });
    });

    if (updates.length > 0) {
      await prisma.$transaction(updates);
    }

    const totalUploadedRows = parsed.rows.length;
    const aggregatedOrderCount = normalAggMap.size;

    await writeAuditLog({
      action: '回传快递信息',
      user,
      batchNo,
      factory,
      detail: {
        mode,
        fileName: file.name,
        totalRows: totalUploadedRows,
        normalSuccessRowCount,
        aggregatedOrderCount,
        conflictCount: conflictRows.length,
        failedCount: failedRows.length,
        skippedUnshippedCount,
      },
    });

    const summaryText = `本次上传 ${totalUploadedRows} 行：正常成功 ${normalSuccessRowCount} 行（聚合 ${aggregatedOrderCount} 个${
      mode === 'RELATED' ? '关联订单号' : '原始订单号'
    }），冲突转入异常池 ${conflictRows.length} 行，失败 ${failedRows.length} 行${
      skippedUnshippedCount > 0 ? `，未填快递跳过 ${skippedUnshippedCount} 行` : ''
    }。`;

    return NextResponse.json({
      ok: true,
      batchNo,
      mode,
      summaryText,
      stats: {
        totalUploadedRows,
        normalSuccessRowCount,
        aggregatedOrderCount,
        conflictCount: conflictRows.length,
        failedCount: failedRows.length,
        skippedUnshippedCount,
      },
      conflictRows,
      failedRows,
    });
  } catch (err) {
    return NextResponse.json(
      { error: `回传处理失败: ${err instanceof Error ? err.message : String(err)}` },
      { status: 500 }
    );
  }
}
