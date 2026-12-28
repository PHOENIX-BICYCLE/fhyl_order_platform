import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser, requireRole } from '@/lib/auth';
import { generateBatchNo, isNoDispatchCustomer, ORDER_STATUS } from '@/lib/constants';
import { normalizeFactoryName, splitTrackingNumbers } from '@/lib/excel';
import { writeAuditLog } from '@/lib/audit';

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const statusFilter = searchParams.get('status') || '';
  const factory = searchParams.get('factory') || '';
  const customer = searchParams.get('customer') || '';
  const keyword = searchParams.get('keyword') || '';
  const isRelatedParam = searchParams.get('isRelated') || '';
  const dateFrom = searchParams.get('dateFrom') || '';
  const dateTo = searchParams.get('dateTo') || '';
  const rawPage = Number(searchParams.get('page') || '1');
  const rawPageSize = Number(searchParams.get('pageSize') || '100');
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const pageSize =
    Number.isInteger(rawPageSize) && rawPageSize > 0 ? Math.min(rawPageSize, 100) : 100;

  const where: Record<string, unknown> = {};

  // 工厂角色严格数据隔离（同时排除“不派发工厂”客户订单，如东福）
  if (user.role === 'FACTORY') {
    where.factory = user.factoryName || '__NONE__';
    where.skipFactoryDispatch = false;
  } else if (factory) {
    where.factory = factory;
  }

  if (statusFilter) {
    if (statusFilter === 'ALL_EXCEPTION') {
      where.isException = true;
    } else if (statusFilter === 'NORMAL_ACTIVE') {
      where.isException = false;
    } else if (statusFilter === 'NO_DISPATCH' && user.role !== 'FACTORY') {
      where.skipFactoryDispatch = true;
    } else {
      where.status = statusFilter;
    }
  }

  if (customer) {
    where.customer = { contains: customer, mode: 'insensitive' };
  }

  if (isRelatedParam === 'true') {
    where.isRelated = true;
  } else if (isRelatedParam === 'false') {
    where.isRelated = false;
  }

  if (dateFrom || dateTo) {
    where.orderDate = {
      ...(dateFrom ? { gte: dateFrom } : {}),
      ...(dateTo ? { lte: dateTo } : {}),
    };
  }

  if (keyword) {
    where.OR = [
      { originalOrderNo: { contains: keyword, mode: 'insensitive' } },
      { relatedOrderNo: { contains: keyword, mode: 'insensitive' } },
      { recipient: { contains: keyword, mode: 'insensitive' } },
      { phone: { contains: keyword, mode: 'insensitive' } },
      { skuCode: { contains: keyword, mode: 'insensitive' } },
      { trackingNo: { contains: keyword, mode: 'insensitive' } },
      { customer: { contains: keyword, mode: 'insensitive' } },
    ];
  }

  const [orders, total, qtyAgg] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.order.count({ where }),
    prisma.order.aggregate({
      where,
      _sum: { quantity: true },
    }),
  ]);

  // 管理员与订单专员可查看取消原因与拦截结果（便于对账）；所有工厂角色强制脱敏不返回
  const sanitizedOrders =
    user.role !== 'FACTORY'
      ? orders
      : orders.map((o) => ({
          ...o,
          cancelReason: null,
          cancelNoticeTime: null,
          cancelConfirmTime: null,
          cancelInterceptResult: null,
        }));

  return NextResponse.json({
    orders: sanitizedOrders,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
    totalQuantity: qtyAgg._sum.quantity ?? 0,
  });
}

// 管理员专属：在正常发货池单独新增一条订单
export async function POST(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN']);
  if (error || !user) {
    return NextResponse.json({ error }, { status });
  }

  try {
    const body = await req.json();
    const orderDate = String(body.orderDate || '').trim() || new Date().toISOString().slice(0, 10);
    const originalOrderNo = String(body.originalOrderNo || '').trim();
    const recipient = String(body.recipient || '').trim();
    const phone = String(body.phone || '').trim();
    const address = String(body.address || '').trim();
    const quantity = Number(body.quantity);
    const skuCode = String(body.skuCode || '').trim();
    const color = String(body.color || '').trim();
    const customer = String(body.customer || '').trim();
    const remark = String(body.remark || '').trim() || null;
    const expressCompanyInput = String(body.expressCompany || '').trim();
    const splitNos = splitTrackingNumbers(String(body.trackingNo || ''));
    const hasTracking = splitNos.length > 0;

    if (!originalOrderNo) {
      return NextResponse.json({ error: '原始订单号不能为空' }, { status: 400 });
    }
    if (!recipient || !phone || !address || !customer) {
      return NextResponse.json({ error: '收件人、电话、地址、客户均为必填项' }, { status: 400 });
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return NextResponse.json({ error: '数量必须为正整数' }, { status: 400 });
    }

    const exists = await prisma.order.findFirst({
      where: {
        OR: [
          { originalOrderNo, isRelated: false },
          { relatedOrderNo: originalOrderNo },
        ],
      },
    });
    if (exists) {
      return NextResponse.json(
        { error: `原始订单号「${originalOrderNo}」已存在（或与现有关联订单号冲突），请勿重复创建` },
        { status: 400 }
      );
    }

    const skuInfo = await prisma.skuMaster.findFirst({
      where: { skuCode, enabled: true },
    });
    if (!skuInfo) {
      return NextResponse.json({ error: `SKU「${skuCode}」不存在或未启用` }, { status: 400 });
    }

    if (!color) {
      return NextResponse.json({ error: '颜色不能为空（无固定色请填“随机”）' }, { status: 400 });
    }

    const model = String(body.model || '').trim() || skuInfo.factoryModel;
    const factory = normalizeFactoryName(body.factory || skuInfo.factoryName);
    const materialName = String(body.materialName || '').trim() || model;

    const factoryInfo = await prisma.factory.findFirst({
      where: { name: factory, enabled: true },
    });
    if (!factoryInfo) {
      return NextResponse.json({ error: `工厂「${factory}」不在工厂字典内` }, { status: 400 });
    }

    const skipFactoryDispatch = isNoDispatchCustomer(customer);
    if (skipFactoryDispatch && !hasTracking) {
      return NextResponse.json(
        { error: `客户「${customer}」的订单必须填写快递单号` },
        { status: 400 }
      );
    }
    if (expressCompanyInput && !hasTracking) {
      return NextResponse.json(
        { error: '已填写快递公司但缺少快递单号，请补填单号或清空快递' },
        { status: 400 }
      );
    }

    const batchNo = generateBatchNo('ADM');
    const created = await prisma.order.create({
      data: {
        orderDate,
        materialName,
        originalOrderNo,
        relatedOrderNo: originalOrderNo,
        isRelated: false,
        recipient,
        phone,
        address,
        quantity,
        color,
        model,
        customer,
        factory,
        skuCode,
        expressCompany: hasTracking ? expressCompanyInput || null : null,
        trackingNo: hasTracking ? splitNos.join(', ') : null,
        remark,
        status: hasTracking ? ORDER_STATUS.SHIPPED : ORDER_STATUS.PENDING,
        shippedAt: hasTracking ? new Date() : null,
        isException: false,
        skipFactoryDispatch,
        uploadBatchNo: batchNo,
        createdBy: `${user.displayName}(${user.username})`,
      },
    });

    await writeAuditLog({
      action: '管理员新增订单',
      user,
      orderNo: created.originalOrderNo,
      batchNo,
      factory: created.factory,
      customer: created.customer,
      reason: String(body.reason || '').trim() || '管理员手动补录单条订单',
      detail: {
        skuCode: created.skuCode,
        model: created.model,
        color: created.color,
        quantity: created.quantity,
        recipient: created.recipient,
      },
    });

    return NextResponse.json({
      order: created,
      message: hasTracking
        ? `已成功新增订单「${created.originalOrderNo}」，检测到快递单号，已直接标为「已发货」${
            skipFactoryDispatch ? '（东福客户不派发工厂）' : ''
          }`
        : `已成功新增订单「${created.originalOrderNo}」（待发货）`,
    });
  } catch (err) {
    return NextResponse.json(
      { error: `新增订单失败: ${err instanceof Error ? err.message : String(err)}` },
      { status: 500 }
    );
  }
}

// 管理员专属：批量删除订单（留痕记录被删订单清单，级联清理异常事件）
export async function DELETE(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN']);
  if (error || !user) {
    return NextResponse.json({ error }, { status });
  }

  try {
    const body = await req.json();
    const rawIds = Array.isArray(body.ids) ? body.ids : [];
    const ids = Array.from(
      new Set(rawIds.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0))
    ) as number[];
    const reason = String(body.reason || '').trim() || '管理员批量删除订单';

    if (ids.length === 0) {
      return NextResponse.json({ error: '请至少选择一条要删除的订单' }, { status: 400 });
    }

    const targets = await prisma.order.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        originalOrderNo: true,
        relatedOrderNo: true,
        factory: true,
        customer: true,
        status: true,
      },
    });

    if (targets.length === 0) {
      return NextResponse.json({ error: '未找到可删除的订单' }, { status: 404 });
    }

    const result = await prisma.order.deleteMany({
      where: { id: { in: targets.map((t) => t.id) } },
    });

    await writeAuditLog({
      action: '管理员批量删除订单',
      user,
      reason,
      detail: {
        deletedCount: result.count,
        orders: targets.map((t) => ({
          id: t.id,
          originalOrderNo: t.originalOrderNo,
          relatedOrderNo: t.relatedOrderNo,
          factory: t.factory,
          status: t.status,
        })),
      },
    });

    return NextResponse.json({
      ok: true,
      deletedCount: result.count,
      message: `已成功批量删除 ${result.count} 条订单（已记录审计日志）`,
    });
  } catch (err) {
    return NextResponse.json(
      { error: `批量删除失败: ${err instanceof Error ? err.message : String(err)}` },
      { status: 500 }
    );
  }
}
