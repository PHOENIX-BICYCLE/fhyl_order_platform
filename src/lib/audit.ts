import { prisma } from './prisma';
import { SessionUser } from './auth';

export interface AuditInput {
  action: string;
  user: SessionUser;
  orderNo?: string | null;
  relatedOrderNo?: string | null;
  batchNo?: string | null;
  factory?: string | null;
  customer?: string | null;
  reason?: string | null;
  detail?: Record<string, unknown> | string | null;
}

export async function writeAuditLog(input: AuditInput) {
  try {
    await prisma.auditLog.create({
      data: {
        action: input.action,
        orderNo: input.orderNo ?? null,
        relatedOrderNo: input.relatedOrderNo ?? null,
        batchNo: input.batchNo ?? null,
        factory: input.factory ?? null,
        customer: input.customer ?? null,
        operator: `${input.user.displayName}(${input.user.username})`,
        operatorRole: input.user.role,
        reason: input.reason ?? null,
        detail:
          input.detail == null
            ? null
            : typeof input.detail === 'string'
              ? input.detail
              : JSON.stringify(input.detail),
      },
    });
  } catch (err) {
    console.error('写入留痕日志失败:', err);
  }
}
