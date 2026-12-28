import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';
import { normalizeFactoryName, parseTemplateFile, splitTrackingNumbers } from '@/lib/excel';
import { generateBatchNo, isNoDispatchCustomer, ORDER_STATUS } from '@/lib/constants';
import { writeAuditLog } from '@/lib/audit';

interface ValidationErrorItem {
  rowNum: number;
  orderNo: string;
  field: string;
  message: string;
}

export async function POST(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN', 'SPECIALIST']);
  if (error || !user) {
    return NextResponse.json({ error }, { status });
  }

  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    if (!file) {
      return NextResponse.json({ error: '请选择要上传的 Excel 或 CSV 文件' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = parseTemplateFile(buffer);
    if (!parsed.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: parsed.error,
          errors: [{ rowNum: 1, orderNo: '-', field: '模板结构', message: parsed.error || '模板结构不符' }],
        },
        { status: 400 }
      );
    }

    // 加载启用的主数据字典（SKU、工厂）及全表已有单号（防 originalOrderNo / relatedOrderNo 唯一键冲突）
    const [skus, factories, existingOrders] = await Promise.all([
      prisma.skuMaster.findMany({ where: { enabled: true } }),
      prisma.factory.findMany({ where: { enabled: true } }),
      prisma.order.findMany({
        select: { originalOrderNo: true, relatedOrderNo: true, isRelated: true },
      }),
    ]);

    const skuMap = new Map(skus.map((s) => [s.skuCode, s]));
    const factorySet = new Set(factories.map((f) => normalizeFactoryName(f.name)));
    const existingOrderNoSet = new Set(
      existingOrders.filter((o) => !o.isRelated).map((o) => o.originalOrderNo)
    );
    const existingRelatedNoSet = new Set(
      existingOrders.map((o) => o.relatedOrderNo).filter((v): v is string => Boolean(v))
    );
    const seenInFile = new Map<string, number>();

    const errors: ValidationErrorItem[] = [];

    for (const row of parsed.rows) {
      const orderNo = row.原始订单号;

      // 校验 2：原始订单号存在、唯一、不重复、不为空
      if (!orderNo) {
        errors.push({
          rowNum: row.rowNum,
          orderNo: '(空)',
          field: '原始订单号',
          message: '原始订单号不能为空',
        });
      } else {
        if (seenInFile.has(orderNo)) {
          errors.push({
            rowNum: row.rowNum,
            orderNo,
            field: '原始订单号',
            message: `与文件第 ${seenInFile.get(orderNo)} 行原始订单号重复`,
          });
        } else {
          seenInFile.set(orderNo, row.rowNum);
        }

        if (existingOrderNoSet.has(orderNo) || existingRelatedNoSet.has(orderNo)) {
          errors.push({
            rowNum: row.rowNum,
            orderNo,
            field: '原始订单号',
            message: '系统内已存在该原始订单号（或与现有关联订单号冲突），禁止重复上传',
          });
        }
      }

      // 校验 3：SKU编码存在于主数据且启用
      const skuInfo = row.SKU编码 ? skuMap.get(row.SKU编码) : undefined;
      if (!row.SKU编码) {
        errors.push({
          rowNum: row.rowNum,
          orderNo: orderNo || '(空)',
          field: 'SKU编码',
          message: 'SKU编码不能为空',
        });
      } else if (!skuInfo) {
        errors.push({
          rowNum: row.rowNum,
          orderNo: orderNo || '(空)',
          field: 'SKU编码',
          message: `SKU编码「${row.SKU编码}」不存在于主数据或未启用`,
        });
      }

      // 校验 4：数量为正整数、不为空
      const qtyStr = row.数量;
      if (!qtyStr || !/^[1-9]\d*$/.test(qtyStr)) {
        errors.push({
          rowNum: row.rowNum,
          orderNo: orderNo || '(空)',
          field: '数量',
          message: `数量必须为正整数（当前值：「${qtyStr || '空'}」）`,
        });
      }

      // 校验 5：产品型号（放宽匹配：等于 SKU 对照表的工厂型号 OR 字面包含在 SKU 编码中）
      if (!row.型号) {
        errors.push({
          rowNum: row.rowNum,
          orderNo: orderNo || '(空)',
          field: '型号',
          message: '产品型号不能为空',
        });
      } else if (skuInfo) {
        const matchExactModel = row.型号 === skuInfo.factoryModel;
        const matchSubstring = row.SKU编码.includes(row.型号);
        if (!matchExactModel && !matchSubstring) {
          errors.push({
            rowNum: row.rowNum,
            orderNo: orderNo || '(空)',
            field: '型号',
            message: `型号「${row.型号}」与 SKU 不一致（对照表工厂型号为「${skuInfo.factoryModel}」，且字面未包含在 SKU 编码中）`,
          });
        }
      }

      // 校验 6：颜色必填不能为空（取消颜色字典强关联校验）
      if (!row.颜色) {
        errors.push({
          rowNum: row.rowNum,
          orderNo: orderNo || '(空)',
          field: '颜色',
          message: '颜色不能为空（无固定色请填“随机”）',
        });
      }

      // 校验工厂是否存在（截掉英文前缀只保留中文比对，确保可拆单下发）
      const normalizedFactory = normalizeFactoryName(row.工厂);
      if (!normalizedFactory) {
        errors.push({
          rowNum: row.rowNum,
          orderNo: orderNo || '(空)',
          field: '工厂',
          message: '工厂名称不能为空',
        });
      } else if (!factorySet.has(normalizedFactory)) {
        errors.push({
          rowNum: row.rowNum,
          orderNo: orderNo || '(空)',
          field: '工厂',
          message: `工厂「${row.工厂}」（识别为「${normalizedFactory}」）不在工厂字典内，请先在字典管理中维护`,
        });
      }

      if (!row.客户) {
        errors.push({
          rowNum: row.rowNum,
          orderNo: orderNo || '(空)',
          field: '客户',
          message: '客户名称不能为空',
        });
      }

      // 校验 7：快递单号规则 —— 东福客户必须填写快递单号；其他客户若填了快递公司但未填单号也做防漏拦截
      const splitNos = splitTrackingNumbers(row.单号);
      if (row.客户 && isNoDispatchCustomer(row.客户) && splitNos.length === 0) {
        errors.push({
          rowNum: row.rowNum,
          orderNo: orderNo || '(空)',
          field: '单号',
          message: `客户「${row.客户}」的订单为发货结果上传，必须填写快递单号`,
        });
      } else if (row.快递 && splitNos.length === 0) {
        errors.push({
          rowNum: row.rowNum,
          orderNo: orderNo || '(空)',
          field: '单号',
          message: `已填写快递公司「${row.快递}」但缺少快递单号，请补填单号或清空快递列`,
        });
      }
    }

    // 任一必检项失败 → 整批拒绝上传
    if (errors.length > 0) {
      const batchNo = generateBatchNo('UPFAIL');
      await writeAuditLog({
        action: '上传汇总订单',
        user,
        batchNo,
        reason: '必检硬拦截，整批拒绝',
        detail: {
          fileName: file.name,
          totalRows: parsed.rows.length,
          errorCount: errors.length,
          status: 'REJECTED',
        },
      });

      // 按行号汇总每行的错误原因，供导出带错误标注的汇总订单
      const rowErrorMap = new Map<number, string[]>();
      for (const e of errors) {
        const list = rowErrorMap.get(e.rowNum) || [];
        list.push(`[${e.field}] ${e.message}`);
        rowErrorMap.set(e.rowNum, list);
      }
      const annotatedRows = parsed.rows.map((r) => ({
        ...r,
        校验错误原因: (rowErrorMap.get(r.rowNum) || []).join('；'),
      }));

      return NextResponse.json(
        {
          ok: false,
          error: `校验未通过，共发现 ${errors.length} 处必检项错误（涉及 ${rowErrorMap.size} 行），已整批拒绝上传。可下载带错误标注的汇总表修正后整批重传。`,
          errors,
          annotatedRows,
          fileName: file.name,
        },
        { status: 400 }
      );
    }

    // 全部通过 → 使用 PostgreSQL 原生 createMany 单条 SQL 批量入库（带快递单号直接标为「已发货」，无单号进入「待发货」）
    const batchNo = generateBatchNo('UP');
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const createdBy = `${user.displayName}(${user.username})`;

    let directShippedCount = 0;
    let noDispatchCount = 0;
    const factoryCounts: Record<string, number> = {};

    const createData = parsed.rows.map((row) => {
      const splitNos = splitTrackingNumbers(row.单号);
      const hasTracking = splitNos.length > 0;
      const isNoDispatch = isNoDispatchCustomer(row.客户);
      const normalizedFactory = normalizeFactoryName(row.工厂);

      if (isNoDispatch) {
        noDispatchCount++;
      }
      if (hasTracking) {
        directShippedCount++;
      } else if (!isNoDispatch) {
        factoryCounts[normalizedFactory] = (factoryCounts[normalizedFactory] || 0) + 1;
      }

      return {
        orderDate: row.日期 || todayStr,
        materialName: row.物料名称,
        originalOrderNo: row.原始订单号,
        relatedOrderNo: row.原始订单号,
        isRelated: false,
        recipient: row.收件人,
        phone: row.电话,
        address: row.地址,
        quantity: Number(row.数量),
        color: row.颜色,
        model: row.型号,
        customer: row.客户,
        factory: normalizedFactory,
        skuCode: row.SKU编码,
        expressCompany: hasTracking ? row.快递 || null : null,
        trackingNo: hasTracking ? splitNos.join(', ') : null,
        remark: row.备注 || null,
        status: hasTracking ? ORDER_STATUS.SHIPPED : ORDER_STATUS.PENDING,
        isException: false,
        skipFactoryDispatch: isNoDispatch,
        shippedAt: hasTracking ? now : null,
        uploadBatchNo: batchNo,
        createdBy,
      };
    });

    await prisma.order.createMany({
      data: createData,
    });

    await writeAuditLog({
      action: '上传汇总订单',
      user,
      batchNo,
      detail: {
        fileName: file.name,
        totalRows: parsed.rows.length,
        successCount: parsed.rows.length,
        directShippedCount,
        noDispatchCount,
        factoryBreakdown: factoryCounts,
      },
    });

    const pendingDispatchCount = parsed.rows.length - directShippedCount;
    const summaryParts: string[] = [];
    if (pendingDispatchCount > 0) {
      summaryParts.push(`待发货派单工厂 ${pendingDispatchCount} 条`);
    }
    if (directShippedCount > 0) {
      summaryParts.push(
        `带单号直接标为「已发货」${directShippedCount} 条${
          noDispatchCount > 0 ? `（含东福不派发工厂 ${noDispatchCount} 条）` : ''
        }`
      );
    }

    return NextResponse.json({
      ok: true,
      batchNo,
      count: parsed.rows.length,
      directShippedCount,
      noDispatchCount,
      factoryBreakdown: factoryCounts,
      message: `上传成功！共导入 ${parsed.rows.length} 条订单（批次号：${batchNo}）：${summaryParts.join('，')}。`,
    });
  } catch (err) {
    return NextResponse.json(
      { error: `上传处理失败: ${err instanceof Error ? err.message : String(err)}` },
      { status: 500 }
    );
  }
}
