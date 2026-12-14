'use client';

import React, { useEffect, useState } from 'react';
import {
  Clock,
  CheckCircle2,
  AlertTriangle,
  Package,
  Truck,
  Flame,
  Database,
  Building2,
  RefreshCw,
} from 'lucide-react';

interface DashboardStats {
  pendingTotal: number;
  pendingOriginalCount: number;
  pendingRelatedCount: number;
  noDispatchCount?: number;
  receivedCount: number;
  shippedCount: number;
  shippedVehicleTotal: number;
  todayShippedVehicleTotal: number;
  cancelledPendingCount: number;
  cancelledAfterShipCount: number;
  exceptionPendingOrderCount: number;
  conflictPendingCount: number;
  overdueExceptionCount: number;
  skuCount: number;
  factoryCount: number;
}

interface DashboardViewProps {
  role: 'ADMIN' | 'SPECIALIST' | 'FACTORY';
  factoryName: string | null;
  onNavigate: (tab: string) => void;
}

const SOP_SCHEDULE = [
  { time: '14:00', action: '专员上传汇总订单（6重硬拦截）', owner: '订单专员' },
  { time: '14:00-15:00', action: '未下载前直接修改地址/SKU/数量或取消', owner: '订单专员' },
  { time: '15:00', action: '工厂下载自家订单（后台自动变已接收）', owner: '工厂' },
  { time: '15:00-17:00', action: '工厂微信反馈异常 → 专员标记进异常池（仅已接收）', owner: '工厂 / 专员' },
  { time: '17:00', action: '工厂原样回传快递+单号 → 系统自动分流正常/冲突/失败', owner: '工厂' },
  { time: '17:00 后 / 次日', action: '专员处理异常并下推关联订单 → 工厂二次下载回传', owner: '专员 / 工厂' },
];

export default function DashboardView({ role, factoryName, onNavigate }: DashboardViewProps) {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  async function loadStats(silent = false) {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/dashboard', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setStats(data.stats);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    loadStats(false);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadStats(true);
      }
    }, 10000);
    const onVis = () => {
      if (document.visibilityState === 'visible') void loadStats(true);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {role === 'FACTORY' ? `${factoryName} · 工厂协同概览` : '订单中台运行总览'}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            今日事今日毕，明日事明日定 · 正常发货池与异常订单池物理隔离
          </p>
        </div>
        <button
          onClick={() => loadStats(false)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          刷新数据
        </button>
      </div>

      {/* 逾期提醒横幅 */}
      {stats && stats.overdueExceptionCount > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Flame className="w-5 h-5 text-red-600 shrink-0" />
            <div>
              <div className="text-sm font-semibold text-red-800">
                逾期异常提醒：当前有 {stats.overdueExceptionCount} 条异常事件超过 24 小时未处理！
              </div>
              <div className="text-xs text-red-600 mt-0.5">
                请及时在异常订单池跟进处理或下推关联订单，避免客户交付延期。
              </div>
            </div>
          </div>
          <button
            onClick={() => onNavigate('exceptions')}
            className="px-3 py-1.5 bg-red-600 text-white text-xs font-medium rounded-lg hover:bg-red-700 shrink-0"
          >
            立即处理
          </button>
        </div>
      )}

      {/* 核心指标卡片 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div
          onClick={() => onNavigate(role === 'FACTORY' ? 'factory' : 'orders')}
          className="bg-white rounded-xl border border-slate-200 p-5 cursor-pointer hover:border-blue-400 transition shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">待发货（未下载）</span>
            <Package className="w-5 h-5 text-blue-500" />
          </div>
          <div className="text-3xl font-bold text-slate-900 mt-2">{stats?.pendingTotal ?? '-'}</div>
          <div className="text-xs text-slate-500 mt-2">
            原始单 {stats?.pendingOriginalCount ?? 0} · 关联新单 {stats?.pendingRelatedCount ?? 0}
            {role !== 'FACTORY' && (stats?.noDispatchCount ?? 0) > 0 && (
              <span className="text-purple-700"> · 不派发 {stats?.noDispatchCount}</span>
            )}
          </div>
        </div>

        <div
          onClick={() => onNavigate(role === 'FACTORY' ? 'factory' : 'orders')}
          className="bg-white rounded-xl border border-slate-200 p-5 cursor-pointer hover:border-indigo-400 transition shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">已接收（工厂处理中）</span>
            <Clock className="w-5 h-5 text-indigo-500" />
          </div>
          <div className="text-3xl font-bold text-slate-900 mt-2">{stats?.receivedCount ?? '-'}</div>
          <div className="text-xs text-slate-500 mt-2">等待工厂 17:00 回传快递单号</div>
        </div>

        <div
          onClick={() => onNavigate('orders')}
          className="bg-white rounded-xl border border-slate-200 p-5 cursor-pointer hover:border-emerald-400 transition shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">已发货订单数</span>
            <Truck className="w-5 h-5 text-emerald-500" />
          </div>
          <div className="text-3xl font-bold text-emerald-700 mt-2">{stats?.shippedCount ?? '-'}</div>
          <div className="text-xs text-slate-500 mt-2">
            已发货后取消 {stats?.cancelledAfterShipCount ?? 0} · 未下载取消 {stats?.cancelledPendingCount ?? 0}
          </div>
        </div>

        <div
          onClick={() => onNavigate('orders')}
          className="bg-white rounded-xl border border-emerald-200 bg-emerald-50/30 p-5 cursor-pointer hover:border-emerald-400 transition shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-emerald-800">已发货车辆总数</span>
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="text-3xl font-bold text-emerald-700 mt-2">
            {stats?.shippedVehicleTotal ?? '-'}
            <span className="text-sm font-medium text-emerald-600 ml-1">辆</span>
          </div>
          <div className="text-xs text-emerald-700 mt-2">
            每日累计叠加 · 今日已发 {stats?.todayShippedVehicleTotal ?? 0} 辆
          </div>
        </div>

        <div
          onClick={() => onNavigate('exceptions')}
          className="bg-white rounded-xl border border-slate-200 p-5 cursor-pointer hover:border-amber-400 transition shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">异常池待处理单</span>
            <AlertTriangle className="w-5 h-5 text-amber-500" />
          </div>
          <div className="text-3xl font-bold text-amber-600 mt-2">
            {stats?.exceptionPendingOrderCount ?? '-'}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            其中上传冲突 {stats?.conflictPendingCount ?? 0} · 逾期(&gt;24h) {stats?.overdueExceptionCount ?? 0}
          </div>
        </div>
      </div>

      {/* 主数据状态 + 每日 SOP 时间表 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-4">
            <CheckCircle2 className="w-5 h-5 text-blue-600" />
            <h2 className="text-base font-semibold text-slate-800">每日协同运行时间节点</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {SOP_SCHEDULE.map((item) => (
              <div key={item.time} className="py-2.5 flex items-center justify-between gap-4 text-sm">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-xs font-semibold bg-blue-50 text-blue-700 px-2.5 py-1 rounded-md w-28 text-center shrink-0">
                    {item.time}
                  </span>
                  <span className="text-slate-700">{item.action}</span>
                </div>
                <span className="text-xs text-slate-500 shrink-0">{item.owner}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-800 mb-4">系统主数据概览</h2>
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg">
                <div className="flex items-center gap-2.5">
                  <Database className="w-4 h-4 text-blue-600" />
                  <span className="text-sm text-slate-700">启用 SKU 编码数</span>
                </div>
                <span className="text-lg font-bold text-slate-900">{stats?.skuCount ?? '-'}</span>
              </div>
              <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg">
                <div className="flex items-center gap-2.5">
                  <Building2 className="w-4 h-4 text-indigo-600" />
                  <span className="text-sm text-slate-700">启用合作工厂数</span>
                </div>
                <span className="text-lg font-bold text-slate-900">{stats?.factoryCount ?? '-'}</span>
              </div>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 text-xs text-slate-500 space-y-1.5">
            <div className="font-semibold text-slate-700">核心防错铁律：</div>
            <p>• 仅「已接收」订单允许标记进异常池，待发货订单请直接修改。</p>
            <p>• 异常修改下推必生成关联订单号，结算以已发货且未取消的订单为准。</p>
            <p>• 工厂只填快递+单号，非快递列改动该行直接拦截失败。</p>
          </div>
        </div>
      </div>
    </div>
  );
}
