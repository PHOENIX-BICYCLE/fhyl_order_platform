import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';
import {
  EXCEPTION_PROCESS_STATUS,
  generateBatchNo,
  isNoDispatchCustomer,
  ORDER_STATUS,
} from '@/lib/constants';
import { writeAuditLog } from '@/lib/audit';

// 第十六节：专员处理异常（下推关联订单回正常池待发货，或确认取消不结算）
export async function POST(req: NextRequest) {
  const { error, status, user } = await requireRole(['ADMIN', 'SPECIALIST']);
  if (error || !user) {
    return NextResponse.json({ error }, { status });
  }

  const body = await req.json();
  const originalOrderNo = String(body.originalOrderNo || '').trim();
  const handleType = String(body.handleType || '').trim(); // PUSH_RELATED | CONFIRM_CANCEL
  const processResult = String(body.processResult || '').trim();

  if (!originalOrderNo) {
    return NextResponse.json({ error: '缺少原始订单号' }, { status: 400 });
  }

  // 查找该原始订单号的主订单（优先取最新的订单信息作为默认底稿）
  const baseOrder = await prisma.order.findFirst({
    where: { originalOrderNo },
    orderBy: { id: 'asc' },
  });
  if (!baseOrder) {
    return NextResponse.json({ error: `未找到原始订单号 ${originalOrderNo}` }, { status: 404 });
  }

  // 模式 B：确认取消（不结算）
  if (handleType === 'CONFIRM_CANCEL') {
    await prisma.$transaction([
      prisma.exceptionEvent.updateMany({
        where: {
          originalOrderNo,
          processStatus: EXCEPTION_PROCESS_STATUS.PENDING,
        },
        data: {
          processStatus: EXCEPTION_PROCESS_STATUS.CANCELLED_NO_SETTLE,
          processResult: processResult || '确认客户取消，不结算',
          processedBy: `${user.displayName}(${user.username})`,
          processedAt: new Date(),
        },
      }),
      prisma.order.update({
        where: { id: baseOrder.id },
        data: {
          status: '异常-已取消',
          isException: true,
          cancelReason: processResult || '异常处理确认取消',
        },
      }),
    ]);

    await writeAuditLog({
      action: '处理异常',
      user,
      orderNo: originalOrderNo,
      factory: baseOrder.factory,
      customer: baseOrder.customer,
      reason: processResult || '确认异常-已取消，不结算',
      detail: { handleType: 'CONFIRM_CANCEL' },
    });

    return NextResponse.json({
      ok: true,
      message: `订单 ${originalOrderNo} 已确认取消（不结算），待处理异常事件已闭环。`,
    });
  }

  // 模式 A：改地址/换快递/换SKU → 下推生成关联订单（{原始订单号}-1/-2）
  if (handleType === 'PUSH_RELATED') {
    const nextRecipient = String(body.recipient ?? baseOrder.recipient).trim();
    const nextPhone = String(body.phone ?? baseOrder.phone).trim();
    const nextAddress = String(body.address ?? baseOrder.address).trim();
    const nextQty = Number(body.quantity ?? baseOrder.quantity);
    const nextSkuCode = String(body.skuCode ?? baseOrder.skuCode).trim();
    const nextColor = String(body.color ?? baseOrder.color).trim();
    const nextModel = String(body.model ?? baseOrder.model).trim();
    const nextFactory = String(body.factory ?? baseOrder.factory).trim();
    const nextRemark = String(body.remark ?? baseOrder.remark ?? '').trim();

    if (!Number.isInteger(nextQty) || nextQty <= 0) {
      return NextResponse.json({ error: '数量必须为正整数' }, { status: 400 });
    }

    const skuInfo = await prisma.skuMaster.findFirst({
      where: { skuCode: nextSkuCode, enabled: true },
    });
    if (!skuInfo) {
      return NextResponse.json({ error: `SKU「${nextSkuCode}」不存在或未启用` }, { status: 400 });
    }

    if (!nextColor) {
      return NextResponse.json({ error: '颜色不能为空（无固定色请填“随机”）' }, { status: 400 });
    }

    // 计算关联订单号后缀 -1 / -2 / ...（同时避免与任意已有单号冲突）
    const existingRelatedCount = await prisma.order.count({
      where: { originalOrderNo, isRelated: true },
    });
    let seq = existingRelatedCount + 1;
    let relatedOrderNo = `${originalOrderNo}-${seq}`;
    while (
      await prisma.order.findFirst({
        where: {
          OR: [{ relatedOrderNo }, { originalOrderNo: relatedOrderNo }],
        },
        select: { id: true },
      })
    ) {
      seq++;
      relatedOrderNo = `${originalOrderNo}-${seq}`;
    }

    const pushBatchNo = generateBatchNo('PUSH');
    const todayStr = new Date().toISOString().slice(0, 10);

    const [newRelatedOrder] = await prisma.$transaction([
      prisma.order.create({
        data: {
          orderDate: todayStr,
          materialName: baseOrder.materialName,
          originalOrderNo,
          relatedOrderNo,
          isRelated: true,
          recipient: nextRecipient,
          phone: nextPhone,
          address: nextAddress,
          quantity: nextQty,
          color: nextColor,
          model: nextModel || skuInfo.factoryModel,
          customer: baseOrder.customer,
          factory: nextFactory || skuInfo.factoryName,
          skuCode: nextSkuCode,
          expressCompany: null,
          trackingNo: null,
          remark: nextRemark || null,
          status: ORDER_STATUS.PENDING,
          isException: false,
          skipFactoryDispatch: isNoDispatchCustomer(baseOrder.customer),
          uploadBatchNo: pushBatchNo,
          createdBy: `${user.displayName}(${user.username})`,
        },
      }),
      prisma.exceptionEvent.updateMany({
        where: {
          originalOrderNo,
          processStatus: EXCEPTION_PROCESS_STATUS.PENDING,
        },
        data: {
          processStatus: EXCEPTION_PROCESS_STATUS.PROCESSED,
          processResult: processResult || `已下推关联订单 ${relatedOrderNo}`,
          pushedRelatedOrderNo: relatedOrderNo,
          processedBy: `${user.displayName}(${user.username})`,
          processedAt: new Date(),
        },
      }),
    ]);

    await writeAuditLog({
      action: '下推关联订单',
      user,
      orderNo: originalOrderNo,
      relatedOrderNo,
      batchNo: pushBatchNo,
      factory: newRelatedOrder.factory,
      customer: newRelatedOrder.customer,
      reason: processResult || '异常处理下推关联订单',
      detail: {
        newSkuCode: newRelatedOrder.skuCode,
        newColor: newRelatedOrder.color,
        newModel: newRelatedOrder.model,
        newAddress: newRelatedOrder.address,
        newFactory: newRelatedOrder.factory,
        newQuantity: newRelatedOrder.quantity,
      },
    });

    return NextResponse.json({
      ok: true,
      relatedOrder: newRelatedOrder,
      message: newRelatedOrder.skipFactoryDispatch
        ? `已生成关联订单 ${relatedOrderNo} 并留存在正常发货池（客户「${baseOrder.customer}」按规则不派发给工厂）。`
        : `已生成关联订单 ${relatedOrderNo} 并进入「待发货」正常发货池，请微信通知【${newRelatedOrder.factory}】二次下载！`,
    });
  }

  return NextResponse.json({ error: '无效的处理方式' }, { status: 400 });
}
