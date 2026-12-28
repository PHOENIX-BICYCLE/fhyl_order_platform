import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser } from '@/lib/auth';
import { EXCEPTION_PROCESS_STATUS, ORDER_STATUS } from '@/lib/constants';

// 第十五节：异常订单池聚合视图（按原始订单号聚合，展开看所有事件，支持冲突视图筛选和逾期提醒）
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const source = searchParams.get('source') || ''; // 专员标记 | 上传冲突
  const exceptionType = searchParams.get('exceptionType') || '';
  const processStatus = searchParams.get('processStatus') || ''; // 待处理 | 已处理 | 已取消不结算
  const factory = searchParams.get('factory') || '';
  const keyword = searchParams.get('keyword') || '';
  const overdueOnly = searchParams.get('overdueOnly') === 'true';

  const where: Record<string, unknown> = {};
  if (user.role === 'FACTORY') {
    where.factory = user.factoryName || '__NONE__';
    where.order = {
      skipFactoryDispatch: false,
      status: { not: ORDER_STATUS.CANCELLED_AFTER_SHIP },
    };
  } else {
    where.order = {
      status: { not: ORDER_STATUS.CANCELLED_AFTER_SHIP },
    };
    if (factory) {
      where.factory = factory;
    }
  }

  if (source) where.source = source;
  if (exceptionType) where.exceptionType = exceptionType;
  if (processStatus) where.processStatus = processStatus;
  if (keyword) {
    where.OR = [
      { originalOrderNo: { contains: keyword, mode: 'insensitive' } },
      { relatedOrderNo: { contains: keyword, mode: 'insensitive' } },
      { customer: { contains: keyword, mode: 'insensitive' } },
      { conflictTrackingNo: { contains: keyword, mode: 'insensitive' } },
    ];
  }

  const events = await prisma.exceptionEvent.findMany({
    where,
    include: {
      order: true,
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 1000,
  });

  // 按原始订单号聚合
  const now = Date.now();
  const groupMap = new Map<
    string,
    {
      originalOrderNo: string;
      latestEvent: (typeof events)[number];
      order: (typeof events)[number]['order'];
      events: typeof events;
      hasConflict: boolean;
      hasPending: boolean;
      isOverdue: boolean;
      conflictExpressCompany: string | null;
      conflictTrackingNo: string | null;
    }
  >();

  for (const ev of events) {
    const key = ev.originalOrderNo;
    const isPending = ev.processStatus === EXCEPTION_PROCESS_STATUS.PENDING;
    const isOverdue = isPending && now - new Date(ev.createdAt).getTime() > 24 * 60 * 60 * 1000;

    if (!groupMap.has(key)) {
      groupMap.set(key, {
        originalOrderNo: key,
        latestEvent: ev,
        order: ev.order,
        events: [ev],
        hasConflict: ev.source === '上传冲突',
        hasPending: isPending,
        isOverdue,
        conflictExpressCompany: ev.conflictExpressCompany,
        conflictTrackingNo: ev.conflictTrackingNo,
      });
    } else {
      const g = groupMap.get(key)!;
      g.events.push(ev);
      if (ev.source === '上传冲突') g.hasConflict = true;
      if (isPending) g.hasPending = true;
      if (isOverdue) g.isOverdue = true;
      if (!g.conflictExpressCompany && ev.conflictExpressCompany) {
        g.conflictExpressCompany = ev.conflictExpressCompany;
      }
      if (!g.conflictTrackingNo && ev.conflictTrackingNo) {
        g.conflictTrackingNo = ev.conflictTrackingNo;
      }
    }
  }

  let groups = Array.from(groupMap.values());
  if (overdueOnly) {
    groups = groups.filter((g) => g.isOverdue);
  }

  return NextResponse.json({ groups });
}
