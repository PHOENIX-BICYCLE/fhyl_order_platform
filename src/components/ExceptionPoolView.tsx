'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Flame,
  GitBranch,
  RefreshCw,
  Search,
  X,
  Ban,
  Download,
} from 'lucide-react';
import { EXCEPTION_TYPES } from '@/lib/constants';
import { OrderItem } from './NormalOrdersView';

interface ExceptionEventItem {
  id: number;
  orderId: number;
  originalOrderNo: string;
  relatedOrderNo: string | null;
  factory: string;
  customer: string;
  source: string;
  exceptionType: string;
  batchNo: string | null;
  reason: string | null;
  conflictExpressCompany: string | null;
  conflictTrackingNo: string | null;
  processStatus: string;
  processResult: string | null;
  pushedRelatedOrderNo: string | null;
  operator: string;
  processedBy: string | null;
  processedAt: string | null;
  createdAt: string;
}

interface ExceptionGroup {
  originalOrderNo: string;
  latestEvent: ExceptionEventItem;
  order: OrderItem;
  events: ExceptionEventItem[];
  hasConflict: boolean;
  hasPending: boolean;
  isOverdue: boolean;
  conflictExpressCompany: string | null;
  conflictTrackingNo: string | null;
}

interface ExceptionPoolViewProps {
  role: 'ADMIN' | 'SPECIALIST' | 'FACTORY';
  initialConflictOnly?: boolean;
}

export default function ExceptionPoolView({
  role,
  initialConflictOnly = false,
}: ExceptionPoolViewProps) {
  const [groups, setGroups] = useState<ExceptionGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedNo, setExpandedNo] = useState<string | null>(null);

  // 视图切换：全部异常 / 冲突订单视图 / 逾期>24h
  const [viewMode, setViewMode] = useState<'ALL' | 'CONFLICT' | 'OVERDUE'>(
    initialConflictOnly ? 'CONFLICT' : 'ALL'
  );
  const [exTypeFilter, setExTypeFilter] = useState('');
  const [processFilter, setProcessFilter] = useState('');
  const [keyword, setKeyword] = useState('');

  // 下推关联订单弹窗
  const [handleGroup, setHandleGroup] = useState<ExceptionGroup | null>(null);
  const [skus, setSkus] = useState<Array<{ skuCode: string; factoryModel: string; factoryName: string }>>([]);
  const [colors, setColors] = useState<string[]>([]);
  const [pushForm, setPushForm] = useState({
    recipient: '',
    phone: '',
    address: '',
    quantity: 1,
    skuCode: '',
    model: '',
    color: '',
    factory: '',
    remark: '',
    processResult: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const canHandle = role === 'ADMIN' || role === 'SPECIALIST';

  const filterRef = useRef({
    viewMode,
    exTypeFilter,
    processFilter,
    keyword,
    modalOpen: false,
  });
  filterRef.current = {
    viewMode,
    exTypeFilter,
    processFilter,
    keyword,
    modalOpen: Boolean(handleGroup),
  };

  function showToast(type: 'ok' | 'err', msg: string) {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 6000);
  }

  async function loadGroups(silent = false) {
    if (!silent) setLoading(true);
    try {
      const f = silent
        ? filterRef.current
        : { viewMode, exTypeFilter, processFilter, keyword };
      const params = new URLSearchParams();
      if (f.viewMode === 'CONFLICT') params.set('source', '上传冲突');
      if (f.viewMode === 'OVERDUE') params.set('overdueOnly', 'true');
      if (f.exTypeFilter) params.set('exceptionType', f.exTypeFilter);
      if (f.processFilter) params.set('processStatus', f.processFilter);
      if (f.keyword) params.set('keyword', f.keyword);

      const res = await fetch(`/api/exceptions?${params.toString()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setGroups(data.groups || []);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    loadGroups(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && !filterRef.current.modalOpen) {
        void loadGroups(true);
      }
    }, 10000);
    const onVis = () => {
      if (document.visibilityState === 'visible' && !filterRef.current.modalOpen) {
        void loadGroups(true);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!canHandle) return;
    Promise.all([fetch('/api/master/skus?enabledOnly=true'), fetch('/api/master/colors')]).then(
      async ([sRes, cRes]) => {
        if (sRes.ok) {
          const sd = await sRes.json();
          setSkus(sd.skus || []);
        }
        if (cRes.ok) {
          const cd = await cRes.json();
          setColors(
            (cd.colors || [])
              .filter((c: { enabled: boolean }) => c.enabled)
              .map((c: { name: string }) => c.name)
          );
        }
      }
    );
  }, [canHandle]);

  function openHandleModal(g: ExceptionGroup) {
    setHandleGroup(g);
    setPushForm({
      recipient: g.order.recipient,
      phone: g.order.phone,
      address: g.order.address,
      quantity: g.order.quantity,
      skuCode: g.order.skuCode,
      model: g.order.model,
      color: g.order.color,
      factory: g.order.factory,
      remark: g.order.remark || '',
      processResult: '',
    });
  }

  async function submitPushRelated() {
    if (!handleGroup) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/exceptions/handle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originalOrderNo: handleGroup.originalOrderNo,
          handleType: 'PUSH_RELATED',
          ...pushForm,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('err', data.error || '下推失败');
      } else {
        showToast('ok', data.message);
        setHandleGroup(null);
        loadGroups();
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function submitConfirmCancel(g: ExceptionGroup) {
    const note = window.prompt(
      `确认将异常单【${g.originalOrderNo}】闭环为「异常-已取消（不结算）」？${
        g.conflictTrackingNo ? `\n注意：工厂已回传冲突单号 ${g.conflictTrackingNo}，请先核对撕单！` : ''
      }\n请输入处理备注：`,
      '已核对取消，不结算'
    );
    if (note === null) return;
    const res = await fetch('/api/exceptions/handle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        originalOrderNo: g.originalOrderNo,
        handleType: 'CONFIRM_CANCEL',
        processResult: note,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('err', data.error || '操作失败');
    } else {
      showToast('ok', data.message);
      loadGroups();
    }
  }

  function buildExportUrl() {
    const params = new URLSearchParams();
    if (viewMode === 'CONFLICT') params.set('source', '上传冲突');
    if (viewMode === 'OVERDUE') params.set('overdueOnly', 'true');
    if (exTypeFilter) params.set('exceptionType', exTypeFilter);
    if (processFilter) params.set('processStatus', processFilter);
    if (keyword) params.set('keyword', keyword);
    return `/api/exceptions/export?${params.toString()}`;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {role === 'FACTORY' ? '本厂异常与冲突订单（只读查看）' : '异常订单池 & 冲突订单视图'}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {role === 'FACTORY'
              ? '工厂端仅可只读查看自家异常与上传冲突单号，无需重传冲突行，有疑问请微信反馈专员'
              : '按原始订单号聚合展示，事件追加不覆盖；冲突订单为「来源=上传冲突」的独立筛选视图'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canHandle && (
            <a
              href={buildExportUrl()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium rounded-lg shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              导出异常池 (.xlsx)
            </a>
          )}

          {/* 视图切换胶囊 */}
          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              onClick={() => setViewMode('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                viewMode === 'ALL' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              全部异常池
            </button>
            <button
              onClick={() => setViewMode('CONFLICT')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                viewMode === 'CONFLICT' ? 'bg-red-600 text-white shadow-sm' : 'text-slate-600'
              }`}
            >
              冲突订单视图（上传冲突）
            </button>
            <button
              onClick={() => setViewMode('OVERDUE')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                viewMode === 'OVERDUE' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-600'
              }`}
            >
              逾期未处理(&gt;24h)
            </button>
          </div>
        </div>
      </div>

      {toast && (
        <div
          className={`px-4 py-3 rounded-xl text-sm font-medium border ${
            toast.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-800 border-red-200'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* 筛选栏 */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs text-slate-500 mb-1">异常类型</label>
          <select
            value={exTypeFilter}
            onChange={(e) => setExTypeFilter(e.target.value)}
            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm bg-white"
          >
            <option value="">全部类型</option>
            {EXCEPTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-slate-500 mb-1">处理状态</label>
          <select
            value={processFilter}
            onChange={(e) => setProcessFilter(e.target.value)}
            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm bg-white"
          >
            <option value="">全部</option>
            <option value="待处理">待处理</option>
            <option value="已处理">已处理（已下推）</option>
            <option value="已取消不结算">已取消不结算</option>
          </select>
        </div>

        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs text-slate-500 mb-1">搜索（原始订单号/客户/冲突快递单号）</label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadGroups()}
              placeholder="输入订单号或单号"
              className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-sm"
            />
          </div>
        </div>

        <button
          onClick={() => loadGroups(false)}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          查询
        </button>
      </div>

      {/* 聚合列表 */}
      <div className="space-y-3">
        {groups.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-sm text-slate-400">
            {loading ? '正在加载异常订单池...' : '当前视图下暂无异常订单记录'}
          </div>
        ) : (
          groups.map((g) => {
            const isExpanded = expandedNo === g.originalOrderNo;
            return (
              <div
                key={g.originalOrderNo}
                className={`bg-white rounded-xl border shadow-sm overflow-hidden ${
                  g.isOverdue
                    ? 'border-red-300'
                    : g.hasConflict
                      ? 'border-amber-300'
                      : 'border-slate-200'
                }`}
              >
                <div className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <button
                      onClick={() => setExpandedNo(isExpanded ? null : g.originalOrderNo)}
                      className="mt-0.5 p-1 rounded hover:bg-slate-100 text-slate-500"
                    >
                      {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </button>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-sm text-slate-900">
                          {g.originalOrderNo}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-800">
                          {g.latestEvent.exceptionType}
                        </span>
                        {g.hasConflict && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-100 text-red-700">
                            含上传冲突
                          </span>
                        )}
                        {g.isOverdue && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-600 text-white">
                            <Flame className="w-3 h-3" />
                            逾期未处理(&gt;24h)
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            g.hasPending
                              ? 'bg-blue-50 text-blue-700'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {g.hasPending ? '待处理' : g.latestEvent.processStatus}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                        <span>工厂：<b>{g.order.factory}</b></span>
                        <span>客户：{g.order.customer}</span>
                        <span>SKU：{g.order.skuCode}</span>
                        <span>数量：{g.order.quantity}</span>
                        <span>收件人：{g.order.recipient} ({g.order.phone})</span>
                      </div>
                      {g.conflictTrackingNo && (
                        <div className="mt-2 inline-flex items-center gap-2 bg-red-50 border border-red-200 text-red-800 px-2.5 py-1 rounded-lg text-xs">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            工厂冲突回传快递：<b>{g.conflictExpressCompany}</b> /{' '}
                            <span className="font-mono font-semibold">{g.conflictTrackingNo}</span>
                            （请核对是否需撕单或沿用）
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 专员处理按钮 */}
                  {canHandle && g.hasPending && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => openHandleModal(g)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg shadow-sm"
                      >
                        <GitBranch className="w-3.5 h-3.5" />
                        处理并下推关联订单
                      </button>
                      <button
                        onClick={() => submitConfirmCancel(g)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-lg border border-slate-300"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        确认取消不结算
                      </button>
                    </div>
                  )}
                </div>

                {/* 展开显示该原始订单号下的全部历史异常事件（追加不覆盖） */}
                {isExpanded && (
                  <div className="border-t border-slate-100 bg-slate-50/70 px-6 py-3">
                    <div className="text-xs font-semibold text-slate-600 mb-2">
                      异常事件时间轴（共 {g.events.length} 条，追加记录不覆盖）：
                    </div>
                    <div className="space-y-2">
                      {g.events.map((ev) => (
                        <div
                          key={ev.id}
                          className="bg-white border border-slate-200 rounded-lg p-3 text-xs flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-1.5 py-0.5 rounded font-medium ${
                                  ev.source === '上传冲突'
                                    ? 'bg-red-100 text-red-700'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                来源：{ev.source}
                              </span>
                              <span className="font-semibold text-slate-800">{ev.exceptionType}</span>
                              <span className="text-slate-400">
                                {new Date(ev.createdAt).toLocaleString('zh-CN')}
                              </span>
                              <span className="text-slate-500">操作人：{ev.operator}</span>
                            </div>
                            {ev.reason && <div className="text-slate-600">说明：{ev.reason}</div>}
                            {ev.conflictTrackingNo && (
                              <div className="text-red-700 font-mono">
                                冲突快递：{ev.conflictExpressCompany} | 单号：{ev.conflictTrackingNo}
                              </div>
                            )}
                            {ev.processResult && (
                              <div className="text-emerald-700">
                                处理结果：{ev.processResult}
                                {ev.pushedRelatedOrderNo ? ` → 关联单号：${ev.pushedRelatedOrderNo}` : ''}
                                {ev.processedBy ? `（处理人：${ev.processedBy}）` : ''}
                              </div>
                            )}
                          </div>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                            {ev.processStatus}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* 下推关联订单弹窗 */}
      {handleGroup && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">处理异常并下推关联订单</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  原始订单号：{handleGroup.originalOrderNo} → 系统将自动生成{' '}
                  <code className="text-blue-700 font-semibold">{handleGroup.originalOrderNo}-1</code>{' '}
                  （多次下推递增 -2/-3）进入正常发货池（待发货），请微信通知工厂二次下载
                </p>
              </div>
              <button onClick={() => setHandleGroup(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <label className="block text-xs text-slate-500 mb-1">新收件人</label>
                <input
                  value={pushForm.recipient}
                  onChange={(e) => setPushForm({ ...pushForm, recipient: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">新电话</label>
                <input
                  value={pushForm.phone}
                  onChange={(e) => setPushForm({ ...pushForm, phone: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-500 mb-1">新收件地址</label>
                <input
                  value={pushForm.address}
                  onChange={(e) => setPushForm({ ...pushForm, address: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-500 mb-1">新 SKU 编码（缺货/换款时更换）</label>
                <select
                  value={pushForm.skuCode}
                  onChange={(e) => {
                    const chosen = skus.find((s) => s.skuCode === e.target.value);
                    setPushForm({
                      ...pushForm,
                      skuCode: e.target.value,
                      model: chosen ? chosen.factoryModel : pushForm.model,
                      factory: chosen ? chosen.factoryName : pushForm.factory,
                    });
                  }}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
                >
                  {skus.map((s) => (
                    <option key={s.skuCode} value={s.skuCode}>
                      {s.skuCode} ({s.factoryModel})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">新颜色</label>
                <select
                  value={pushForm.color}
                  onChange={(e) => setPushForm({ ...pushForm, color: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
                >
                  {colors.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">数量</label>
                <input
                  type="number"
                  min={1}
                  value={pushForm.quantity}
                  onChange={(e) => setPushForm({ ...pushForm, quantity: Number(e.target.value) })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-500 mb-1">订单备注（如换快递费用变更说明）</label>
                <input
                  value={pushForm.remark}
                  onChange={(e) => setPushForm({ ...pushForm, remark: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-500 mb-1">异常处理说明（留痕记录）</label>
                <input
                  value={pushForm.processResult}
                  onChange={(e) => setPushForm({ ...pushForm, processResult: e.target.value })}
                  placeholder="例如：客户同意换皓月白，下推新单重发"
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                onClick={() => setHandleGroup(null)}
                className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                取消
              </button>
              <button
                onClick={submitPushRelated}
                disabled={submitting}
                className="px-4 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg disabled:opacity-50"
              >
                {submitting ? '正在下推...' : '确认下推关联订单'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
