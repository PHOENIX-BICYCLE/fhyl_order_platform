import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';
import { ORDER_STATUS } from '@/lib/constants';
import { writeAuditLog } from '@/lib/audit';

// 第八节：未下载时修改（仅限 待发货 状态，直接覆盖原行，不生关联订单号）
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { error, status, user } = await requireRole(['ADMIN', 'SPECIALIST']);
  if (error || !user) {
    return NextResponse.json({ error }, { status });
  }

  const { id } = await context.params;
  const orderId = Number(id);
  if (!orderId) {
    return NextResponse.json({ error: '无效的订单 ID' }, { status: 400 });
  }

  const existing = await prisma.order.findUnique({ where: { id: orderId } });
  if (!existing) {
    return NextResponse.json({ error: '订单不存在' }, { status: 404 });
  }

  if (existing.status !== ORDER_STATUS.PENDING) {
    return NextResponse.json(
      {
        error: `仅允许修改「待发货（未下载）」状态的订单。当前状态为「${existing.status}」，如工厂已下载请走异常标记流程。`,
      },
      { status: 400 }
    );
  }

  const body = await req.json();
  const reason = String(body.reason || '').trim() || '未下载前专员直接调整';

  // 未下载时取消
  if (body.action === 'CANCEL_PENDING') {
    const updated = await prisma.order.update({
      where: { id: orderId },
      data: {
        status: ORDER_STATUS.PENDING_CANCELLED,
        cancelReason: reason,
      },
    });

    await writeAuditLog({
      action: '取消订单',
      user,
      orderNo: existing.originalOrderNo,
      relatedOrderNo: existing.relatedOrderNo,
      factory: existing.factory,
      customer: existing.customer,
      reason,
      detail: {
        stage: '未下载时取消',
        oldStatus: existing.status,
        newStatus: ORDER_STATUS.PENDING_CANCELLED,
        hasTrackingNo: false,
      },
    });

    return NextResponse.json({ order: updated, message: '已标记为「待发货-已取消」，工厂下载时将不下发且不结算' });
  }

  // 直接修改字段（地址/SKU/数量/颜色/型号/工厂/备注）
  const nextSkuCode = body.skuCode !== undefined ? String(body.skuCode).trim() : existing.skuCode;
  const nextColor = body.color !== undefined ? String(body.color).trim() : existing.color;
  const nextModel = body.model !== undefined ? String(body.model).trim() : existing.model;
  const nextFactory = body.factory !== undefined ? String(body.factory).trim() : existing.factory;
  const nextQty = body.quantity !== undefined ? Number(body.quantity) : existing.quantity;

  if (!Number.isInteger(nextQty) || nextQty <= 0) {
    return NextResponse.json({ error: '数量必须为正整数' }, { status: 400 });
  }

  // 校验 SKU 与颜色合法性
  const skuRecord = await prisma.skuMaster.findFirst({
    where: { skuCode: nextSkuCode, enabled: true },
  });
  if (!skuRecord) {
    return NextResponse.json({ error: `SKU「${nextSkuCode}」不存在或未启用` }, { status: 400 });
  }

  if (!nextColor) {
    return NextResponse.json({ error: '颜色不能为空（无固定色请填“随机”）' }, { status: 400 });
  }

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: {
      recipient: body.recipient !== undefined ? String(body.recipient).trim() : existing.recipient,
      phone: body.phone !== undefined ? String(body.phone).trim() : existing.phone,
      address: body.address !== undefined ? String(body.address).trim() : existing.address,
      quantity: nextQty,
      color: nextColor,
      model: nextModel || skuRecord.factoryModel,
      factory: nextFactory || skuRecord.factoryName,
      skuCode: nextSkuCode,
      remark: body.remark !== undefined ? String(body.remark).trim() || null : existing.remark,
    },
  });

  await writeAuditLog({
    action: '未下载时修改',
    user,
    orderNo: existing.originalOrderNo,
    relatedOrderNo: existing.relatedOrderNo,
    factory: updated.factory,
    customer: updated.customer,
    reason,
    detail: {
      before: {
        recipient: existing.recipient,
        phone: existing.phone,
        address: existing.address,
        quantity: existing.quantity,
        color: existing.color,
        model: existing.model,
        factory: existing.factory,
        skuCode: existing.skuCode,
        remark: existing.remark,
      },
      after: {
        recipient: updated.recipient,
        phone: updated.phone,
        address: updated.address,
        quantity: updated.quantity,
        color: updated.color,
        model: updated.model,
        factory: updated.factory,
        skuCode: updated.skuCode,
        remark: updated.remark,
      },
    },
  });

  return NextResponse.json({ order: updated, message: '修改成功（已直接覆盖原行，不生成关联订单号）' });
}

// 管理员专属：删除单条订单（留痕保存删除前完整快照，级联清理关联异常事件）
export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { error, status, user } = await requireRole(['ADMIN']);
  if (error || !user) {
    return NextResponse.json({ error }, { status });
  }

  const { id } = await context.params;
  const orderId = Number(id);
  if (!orderId) {
    return NextResponse.json({ error: '无效的订单 ID' }, { status: 400 });
  }

  const existing = await prisma.order.findUnique({ where: { id: orderId } });
  if (!existing) {
    return NextResponse.json({ error: '订单不存在或已被删除' }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const reason = String(body.reason || '').trim() || '管理员手动删除单条订单';

  await prisma.order.delete({ where: { id: orderId } });

  await writeAuditLog({
    action: '管理员删除订单',
    user,
    orderNo: existing.originalOrderNo,
    relatedOrderNo: existing.relatedOrderNo,
    factory: existing.factory,
    customer: existing.customer,
    reason,
    detail: {
      deletedOrder: {
        id: existing.id,
        orderDate: existing.orderDate,
        originalOrderNo: existing.originalOrderNo,
        relatedOrderNo: existing.relatedOrderNo,
        status: existing.status,
        skuCode: existing.skuCode,
        model: existing.model,
        color: existing.color,
        quantity: existing.quantity,
        recipient: existing.recipient,
        phone: existing.phone,
        address: existing.address,
        expressCompany: existing.expressCompany,
        trackingNo: existing.trackingNo,
      },
    },
  });

  return NextResponse.json({
    ok: true,
    message: `已删除订单「${existing.relatedOrderNo || existing.originalOrderNo}」（已记录留痕日志）`,
  });
}
