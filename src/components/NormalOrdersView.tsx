'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  Download,
  Edit3,
  AlertTriangle,
  Ban,
  RefreshCw,
  X,
  Plus,
  Trash2,
} from 'lucide-react';
import { EXCEPTION_TYPES, ORDER_STATUS } from '@/lib/constants';

export interface OrderItem {
  id: number;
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
  expressCompany: string | null;
  trackingNo: string | null;
  remark: string | null;
  status: string;
  isException: boolean;
  skipFactoryDispatch?: boolean;
  uploadBatchNo: string;
  downloadBatchNo: string | null;
  cancelReason: string | null;
  cancelInterceptResult: string | null;
}

interface NormalOrdersViewProps {
  role: 'ADMIN' | 'SPECIALIST' | 'FACTORY';
}

function getStatusBadge(status: string) {
  if (status === ORDER_STATUS.PENDING) {
    return 'bg-blue-50 text-blue-700 border-blue-200';
  }
  if (status === ORDER_STATUS.RECEIVED) {
    return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  }
  if (status === ORDER_STATUS.SHIPPED) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (status.startsWith('异常-')) {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  return 'bg-slate-100 text-slate-600 border-slate-300';
}

export default function NormalOrdersView({ role }: NormalOrdersViewProps) {
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [factories, setFactories] = useState<string[]>([]);
  const [skus, setSkus] = useState<
    Array<{ skuCode: string; factoryModel: string; factoryName: string; defaultColor?: string | null }>
  >([]);
  const [colors, setColors] = useState<string[]>([]);

  // 筛选条件
  const [statusFilter, setStatusFilter] = useState('');
  const [factoryFilter, setFactoryFilter] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [keyword, setKeyword] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // 弹窗状态
  const [editOrder, setEditOrder] = useState<OrderItem | null>(null);
  const [editForm, setEditForm] = useState({
    recipient: '',
    phone: '',
    address: '',
    quantity: 1,
    skuCode: '',
    model: '',
    color: '',
    factory: '',
    remark: '',
    reason: '',
  });

  const [markExOrder, setMarkExOrder] = useState<OrderItem | null>(null);
  const [markExType, setMarkExType] = useState<string>(EXCEPTION_TYPES[1]);
  const [markExReason, setMarkExReason] = useState('');

  const [cancelShipOrder, setCancelShipOrder] = useState<OrderItem | null>(null);
  const [cancelShipForm, setCancelShipForm] = useState({
    reason: '',
    interceptResult: '',
    noticeTime: '',
    confirmTime: '',
  });

  // 管理员新增单条订单弹窗
  const [showAddModal, setShowAddModal] = useState(false);
  const [addForm, setAddForm] = useState({
    orderDate: new Date().toISOString().slice(0, 10),
    originalOrderNo: '',
    materialName: '',
    customer: '',
    recipient: '',
    phone: '',
    address: '',
    skuCode: '',
    model: '',
    factory: '',
    color: '随机',
    quantity: 1,
    expressCompany: '',
    trackingNo: '',
    remark: '',
    reason: '',
  });

  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');

  // 分页与车辆总数合计状态（每页最多 100 条）
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [totalOrders, setTotalOrders] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [totalQuantity, setTotalQuantity] = useState(0);

  const canOperate = role === 'ADMIN' || role === 'SPECIALIST';
  const isAdmin = role === 'ADMIN';
  const pageVehicleTotal = orders.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);

  // 保存最新查询参数与弹窗状态，供后台静默轮询使用
  const queryRef = useRef({
    statusFilter,
    factoryFilter,
    customerFilter,
    keyword,
    dateFrom,
    dateTo,
    page,
    pageSize,
    modalOpen: false,
  });
  queryRef.current = {
    statusFilter,
    factoryFilter,
    customerFilter,
    keyword,
    dateFrom,
    dateTo,
    page,
    pageSize,
    modalOpen: Boolean(editOrder || markExOrder || cancelShipOrder || showAddModal),
  };

  function showToast(type: 'ok' | 'err', msg: string) {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 5000);
  }

  async function loadOrders(targetPage = page, targetPageSize = pageSize, silent = false) {
    if (!silent) setLoading(true);
    try {
      const q = silent ? queryRef.current : {
        statusFilter,
        factoryFilter,
        customerFilter,
        keyword,
        dateFrom,
        dateTo,
      };
      const params = new URLSearchParams();
      if (q.statusFilter) params.set('status', q.statusFilter);
      if (q.factoryFilter) params.set('factory', q.factoryFilter);
      if (q.customerFilter) params.set('customer', q.customerFilter);
      if (q.keyword) params.set('keyword', q.keyword);
      if (q.dateFrom) params.set('dateFrom', q.dateFrom);
      if (q.dateTo) params.set('dateTo', q.dateTo);
      params.set('page', String(targetPage));
      params.set('pageSize', String(Math.min(targetPageSize, 100)));

      const res = await fetch(`/api/orders?${params.toString()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        const nextOrders: OrderItem[] = data.orders || [];
        setOrders(nextOrders);
        if (!silent) {
          setSelectedIds([]);
        } else {
          // 静默同步时保留仍存在于当前页的勾选状态
          const idSet = new Set(nextOrders.map((o) => o.id));
          setSelectedIds((prev) => prev.filter((id) => idSet.has(id)));
        }
        if (data.pagination) {
          setPage(data.pagination.page);
          setPageSize(data.pagination.pageSize);
          setTotalOrders(data.pagination.total);
          setTotalPages(data.pagination.totalPages);
        }
        setTotalQuantity(Number(data.totalQuantity) || 0);
        setLastSyncedAt(new Date().toLocaleTimeString('zh-CN', { hour12: false }));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  async function loadDicts() {
    const [fRes, sRes, cRes] = await Promise.all([
      fetch('/api/master/factories'),
      fetch('/api/master/skus?enabledOnly=true'),
      fetch('/api/master/colors'),
    ]);
    if (fRes.ok) {
      const fd = await fRes.json();
      setFactories((fd.factories || []).map((f: { name: string }) => f.name));
    }
    if (sRes.ok) {
      const sd = await sRes.json();
      setSkus(sd.skus || []);
    }
    if (cRes.ok) {
      const cd = await cRes.json();
      setColors((cd.colors || []).filter((c: { enabled: boolean }) => c.enabled).map((c: { name: string }) => c.name));
    }
  }

  useEffect(() => {
    loadDicts();
    loadOrders(1, 100, false);

    // 每 5 秒静默自动同步订单状态（弹窗打开或页面隐藏时跳过）
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible' || queryRef.current.modalOpen) return;
      void loadOrders(queryRef.current.page, queryRef.current.pageSize, true);
    }, 5000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && !queryRef.current.modalOpen) {
        void loadOrders(queryRef.current.page, queryRef.current.pageSize, true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openEditModal(o: OrderItem) {
    setEditOrder(o);
    setEditForm({
      recipient: o.recipient,
      phone: o.phone,
      address: o.address,
      quantity: o.quantity,
      skuCode: o.skuCode,
      model: o.model,
      color: o.color,
      factory: o.factory,
      remark: o.remark || '',
      reason: '',
    });
  }

  async function handleSaveEdit() {
    if (!editOrder) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/orders/${editOrder.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('err', data.error || '修改失败');
      } else {
        showToast('ok', data.message || '修改成功');
        setEditOrder(null);
        loadOrders();
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelPending(o: OrderItem) {
    const reason = window.prompt(`确认取消待发货订单【${o.originalOrderNo}】？请输入取消原因：`, '客户取消');
    if (reason === null) return;
    const res = await fetch(`/api/orders/${o.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'CANCEL_PENDING', reason }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('err', data.error || '取消失败');
    } else {
      showToast('ok', data.message);
      loadOrders();
    }
  }

  async function handleMarkException() {
    if (!markExOrder) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/orders/${markExOrder.id}/mark-exception`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exceptionType: markExType, reason: markExReason }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('err', data.error || '标记异常失败');
      } else {
        showToast('ok', data.message);
        setMarkExOrder(null);
        setMarkExReason('');
        loadOrders();
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelAfterShip() {
    if (!cancelShipOrder) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/orders/${cancelShipOrder.id}/cancel-after-ship`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cancelShipForm),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('err', data.error || '操作失败');
      } else {
        showToast('ok', data.message);
        setCancelShipOrder(null);
        loadOrders();
      }
    } finally {
      setSubmitting(false);
    }
  }

  function openAddModal() {
    const firstSku = skus[0];
    setAddForm({
      orderDate: new Date().toISOString().slice(0, 10),
      originalOrderNo: '',
      materialName: '',
      customer: '',
      recipient: '',
      phone: '',
      address: '',
      skuCode: firstSku?.skuCode || '',
      model: firstSku?.factoryModel || '',
      factory: firstSku?.factoryName || '',
      color: (firstSku?.defaultColor && colors.includes(firstSku.defaultColor) ? firstSku.defaultColor : colors[0]) || '随机',
      quantity: 1,
      expressCompany: '',
      trackingNo: '',
      remark: '',
      reason: '',
    });
    setShowAddModal(true);
  }

  async function handleCreateSingleOrder() {
    setSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(addForm),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('err', data.error || '新增失败');
      } else {
        showToast('ok', data.message || '新增成功');
        setShowAddModal(false);
        loadOrders();
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdminDeleteOrder(o: OrderItem) {
    const displayNo = o.relatedOrderNo || o.originalOrderNo;
    const reason = window.prompt(
      `【管理员操作】确认永久删除订单「${displayNo}」（状态：${o.status}，工厂：${o.factory}）？\n此操作将同时清理其关联异常事件并记录审计日志。\n请输入删除原因：`,
      '管理员清理测试/错误订单'
    );
    if (reason === null) return;
    const res = await fetch(`/api/orders/${o.id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('err', data.error || '删除失败');
    } else {
      showToast('ok', data.message || '已删除');
      loadOrders();
    }
  }

  function toggleSelectOrder(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleSelectAll() {
    if (orders.length > 0 && selectedIds.length === orders.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(orders.map((o) => o.id));
    }
  }

  async function handleBatchDelete() {
    if (selectedIds.length === 0) return;
    const reason = window.prompt(
      `【管理员批量删除】确认永久删除已勾选的 ${selectedIds.length} 条订单？\n此操作将同步清理关联异常事件并记录审计日志。\n请输入删除原因：`,
      '管理员批量清理测试/错误订单'
    );
    if (reason === null) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedIds, reason }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('err', data.error || '批量删除失败');
      } else {
        showToast('ok', data.message || '批量删除成功');
        setSelectedIds([]);
        loadOrders();
      }
    } finally {
      setSubmitting(false);
    }
  }

  function buildExportUrl(type: 'shipped' | 'exception' | 'pending' | 'all') {
    const params = new URLSearchParams({ type });
    if (customerFilter) params.set('customer', customerFilter);
    if (factoryFilter) params.set('factory', factoryFilter);
    if (dateFrom) params.set('dateFrom', dateFrom);
    if (dateTo) params.set('dateTo', dateTo);
    if (statusFilter && type === 'all') params.set('status', statusFilter);
    if (keyword) params.set('keyword', keyword);
    return `/api/orders/export?${params.toString()}`;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-slate-900">
              {role === 'FACTORY' ? '本厂订单明细（只读）' : '正常发货池 & 客户明细导出'}
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              状态实时同步（每5秒{lastSyncedAt ? ` · ${lastSyncedAt}` : ''}）
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            {role === 'FACTORY'
              ? '仅展示归属本工厂的订单，发货下载与回传请前往「工厂协同工作台」'
              : '待发货可直接修改/取消；已接收可标记异常进异常池；已发货支持特事特办取消'}
          </p>
        </div>

        {/* 专员 4 类客户明细导出 + 管理员新增单条订单 */}
        {canOperate && (
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  新增单条订单
                </button>
                {selectedIds.length > 0 && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleBatchDelete}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-medium rounded-lg shadow-sm"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    批量删除已选 ({selectedIds.length})
                  </button>
                )}
              </>
            )}
            <a
              href={buildExportUrl('shipped')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium rounded-lg shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              导出已发货明细
            </a>
            <a
              href={buildExportUrl('exception')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-medium rounded-lg shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              导出异常明细
            </a>
            <a
              href={buildExportUrl('pending')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              导出待发货/已接收
            </a>
            <a
              href={buildExportUrl('all')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-700 hover:bg-slate-800 text-white text-xs font-medium rounded-lg shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              导出全量明细
            </a>
          </div>
        )}

        {/* 工厂角色：导出本厂订单明细 */}
        {role === 'FACTORY' && (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={buildExportUrl('shipped')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium rounded-lg shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              导出已发货明细
            </a>
            <a
              href={buildExportUrl('all')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              导出本厂订单明细
            </a>
          </div>
        )}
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
          <label className="block text-xs text-slate-500 mb-1">状态</label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm bg-white"
          >
            <option value="">全部状态</option>
            <option value="待发货">待发货（未下载）</option>
            <option value="已接收">已接收（已下载）</option>
            <option value="已发货">已发货（可结算）</option>
            <option value="待发货-已取消">待发货-已取消</option>
            <option value="已取消（已发货后）">已取消（已发货后）</option>
            <option value="ALL_EXCEPTION">全部异常状态</option>
            {canOperate && <option value="NO_DISPATCH">不派发工厂（东福）</option>}
          </select>
        </div>

        {canOperate && (
          <div>
            <label className="block text-xs text-slate-500 mb-1">工厂</label>
            <select
              value={factoryFilter}
              onChange={(e) => setFactoryFilter(e.target.value)}
              className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm bg-white"
            >
              <option value="">全部工厂</option>
              {factories.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="block text-xs text-slate-500 mb-1">客户名称</label>
          <input
            type="text"
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            placeholder="按客户筛选/导出"
            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm w-36"
          />
        </div>

        <div>
          <label className="block text-xs text-slate-500 mb-1">开始日期</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">结束日期</label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm"
          />
        </div>

        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs text-slate-500 mb-1">关键词（订单号/收件人/SKU/单号）</label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadOrders(1, pageSize)}
              placeholder="输入订单号、收件人、电话或快递单号"
              className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-sm"
            />
          </div>
        </div>

        <button
          onClick={() => loadOrders(1, pageSize)}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          查询
        </button>
      </div>

      {/* 订单列表（固定视口内滚动，横向滚动条/表头/合计行始终在可视区内可见） */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-auto max-h-[calc(100vh-285px)] min-h-[320px]">
          <table className="w-full text-xs text-left whitespace-nowrap">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0 z-20 shadow-[0_1px_0_0_#e2e8f0]">
              <tr>
                {isAdmin && (
                  <th className="px-3 py-3 w-10">
                    <input
                      type="checkbox"
                      checked={orders.length > 0 && selectedIds.length === orders.length}
                      onChange={toggleSelectAll}
                      className="rounded border-slate-300"
                      title="全选/取消全选当前列表"
                    />
                  </th>
                )}
                <th className="px-3 py-3">状态</th>
                <th className="px-3 py-3">日期</th>
                <th className="px-3 py-3">原始订单号</th>
                <th className="px-3 py-3">关联订单号</th>
                <th className="px-3 py-3">客户</th>
                <th className="px-3 py-3">工厂</th>
                <th className="px-3 py-3">SKU编码 / 型号 / 颜色</th>
                <th className="px-3 py-3">数量</th>
                <th className="px-3 py-3">收件人 / 电话 / 地址</th>
                <th className="px-3 py-3">快递 / 单号</th>
                <th className="px-3 py-3">备注</th>
                {canOperate && <th className="px-3 py-3">取消原因 / 拦截结果</th>}
                {canOperate && <th className="px-3 py-3 sticky right-0 z-30 bg-slate-50 shadow-[-2px_0_4px_rgba(0,0,0,0.04)]">操作</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={(canOperate ? 13 : 11) + (isAdmin ? 1 : 0)} className="px-4 py-12 text-center text-slate-400">
                    {loading ? '正在加载订单...' : '暂无符合条件的订单记录（可先通过「14:00 专员上传」导入订单）'}
                  </td>
                </tr>
              ) : (
                orders.map((o) => (
                  <tr
                    key={o.id}
                    className={`hover:bg-slate-50/80 ${selectedIds.includes(o.id) ? 'bg-red-50/40' : ''}`}
                  >
                    {isAdmin && (
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(o.id)}
                          onChange={() => toggleSelectOrder(o.id)}
                          className="rounded border-slate-300"
                        />
                      </td>
                    )}
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium border ${getStatusBadge(
                            o.status
                          )}`}
                        >
                          {o.status}
                        </span>
                        {canOperate && o.skipFactoryDispatch && (
                          <span
                            className="inline-flex px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-purple-50 text-purple-700 border border-purple-200"
                            title="该客户订单保留在系统内，不派发给各家工厂"
                          >
                            不派发工厂
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-600">{o.orderDate}</td>
                    <td className="px-3 py-2.5 font-mono font-medium text-slate-900">
                      {o.originalOrderNo}
                    </td>
                    <td
                      className={`px-3 py-2.5 font-mono ${
                        o.isRelated ? 'text-blue-700 font-medium' : 'text-slate-600'
                      }`}
                    >
                      {o.relatedOrderNo || o.originalOrderNo}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">{o.customer}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-800">{o.factory}</td>
                    <td className="px-3 py-2.5 max-w-[260px] truncate" title={`${o.skuCode} | ${o.model} | ${o.color}`}>
                      <div className="font-medium text-slate-800 truncate">{o.skuCode}</div>
                      <div className="text-[11px] text-slate-500">
                        型号：{o.model} · 颜色：{o.color}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">{o.quantity}</td>
                    <td className="px-3 py-2.5 max-w-[240px] truncate" title={`${o.recipient} ${o.phone} ${o.address}`}>
                      <div className="text-slate-800">
                        {o.recipient} <span className="font-mono text-slate-500">{o.phone}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{o.address}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      {o.expressCompany || o.trackingNo ? (
                        <div>
                          <div className="font-medium text-emerald-700">{o.expressCompany}</div>
                          <div className="font-mono text-[11px] text-slate-600 max-w-[180px] truncate" title={o.trackingNo || ''}>
                            {o.trackingNo}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 max-w-[200px] truncate text-slate-600" title={o.remark || ''}>
                      {o.remark || '-'}
                    </td>
                    {canOperate && (
                      <td
                        className="px-3 py-2.5 max-w-[260px]"
                        title={[
                          o.cancelReason ? `取消原因：${o.cancelReason}` : '',
                          o.cancelInterceptResult ? `拦截结果：${o.cancelInterceptResult}` : '',
                        ]
                          .filter(Boolean)
                          .join('\n')}
                      >
                        {o.cancelReason || o.cancelInterceptResult ? (
                          <div className="space-y-0.5">
                            {o.cancelReason && (
                              <div className="text-red-700 font-medium truncate">
                                原因：{o.cancelReason}
                              </div>
                            )}
                            {o.cancelInterceptResult && (
                              <div className="text-[11px] text-slate-600 truncate">
                                拦截：{o.cancelInterceptResult}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                    )}
                    {canOperate && (
                      <td className="px-3 py-2.5 sticky right-0 z-10 bg-white shadow-[-2px_0_4px_rgba(0,0,0,0.04)]">
                        <div className="flex items-center gap-1.5">
                          {o.status === ORDER_STATUS.PENDING && (
                            <>
                              <button
                                onClick={() => openEditModal(o)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-blue-50 text-blue-700 hover:bg-blue-100 rounded border border-blue-200"
                              >
                                <Edit3 className="w-3 h-3" />
                                修改
                              </button>
                              <button
                                onClick={() => handleCancelPending(o)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-slate-100 text-slate-700 hover:bg-slate-200 rounded border border-slate-300"
                              >
                                <Ban className="w-3 h-3" />
                                取消
                              </button>
                            </>
                          )}
                          {o.status === ORDER_STATUS.RECEIVED && (
                            <button
                              onClick={() => {
                                setMarkExOrder(o);
                                setMarkExType(EXCEPTION_TYPES[1]);
                                setMarkExReason('');
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-amber-50 text-amber-800 hover:bg-amber-100 rounded border border-amber-300"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              标记异常
                            </button>
                          )}
                          {o.status === ORDER_STATUS.SHIPPED && (
                            <button
                              onClick={() => {
                                setCancelShipOrder(o);
                                setCancelShipForm({
                                  reason: '',
                                  interceptResult: '',
                                  noticeTime: new Date().toISOString().slice(0, 16),
                                  confirmTime: '',
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-red-50 text-red-700 hover:bg-red-100 rounded border border-red-200"
                            >
                              <Ban className="w-3 h-3" />
                              已发货取消
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              onClick={() => handleAdminDeleteOrder(o)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-red-600 text-white hover:bg-red-700 rounded"
                              title="管理员专属：永久删除此订单并留痕"
                            >
                              <Trash2 className="w-3 h-3" />
                              删除
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
            {orders.length > 0 && (
              <tfoot className="bg-blue-50 border-t-2 border-blue-200 font-semibold text-slate-800 sticky bottom-0 z-20 shadow-[0_-1px_0_0_#bfdbfe]">
                <tr>
                  <td colSpan={7 + (isAdmin ? 1 : 0)} className="px-3 py-3 text-right text-xs text-slate-700">
                    合计（车辆具体数量，非订单条数）：
                  </td>
                  <td className="px-3 py-3 text-sm font-bold text-blue-700">
                    {pageVehicleTotal} 辆
                  </td>
                  <td colSpan={canOperate ? 5 : 3} className="px-3 py-3 text-xs text-slate-600">
                    本页共 {orders.length} 条订单，合计 <b className="text-blue-700">{pageVehicleTotal}</b> 辆
                    {totalOrders > orders.length && (
                      <span className="ml-3 text-emerald-700">
                        ｜ 当前筛选全部 {totalOrders} 条订单总计：<b>{totalQuantity}</b> 辆
                      </span>
                    )}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* 翻页控件（一页最多支持 100 条） */}
        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-3">
            <span>
              共 <b className="text-slate-900">{totalOrders}</b> 条订单 · 全部车辆合计{' '}
              <b className="text-blue-700">{totalQuantity}</b> 辆
            </span>
            <label className="inline-flex items-center gap-1.5">
              每页显示
              <select
                value={pageSize}
                onChange={(e) => {
                  const nextSize = Math.min(Number(e.target.value) || 100, 100);
                  setPageSize(nextSize);
                  loadOrders(1, nextSize);
                }}
                className="border border-slate-300 rounded px-1.5 py-0.5 bg-white text-slate-800"
              >
                <option value={20}>20 条</option>
                <option value={50}>50 条</option>
                <option value={100}>100 条（上限）</option>
              </select>
            </label>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => loadOrders(1, pageSize)}
              className="px-2.5 py-1 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40"
            >
              首页
            </button>
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => loadOrders(page - 1, pageSize)}
              className="px-2.5 py-1 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40"
            >
              上一页
            </button>
            <span className="px-2 font-medium text-slate-800">
              第 {page} / {totalPages} 页
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => loadOrders(page + 1, pageSize)}
              className="px-2.5 py-1 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40"
            >
              下一页
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => loadOrders(totalPages, pageSize)}
              className="px-2.5 py-1 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40"
            >
              末页
            </button>
          </div>
        </div>
      </div>

      {/* 弹窗 1：未下载修改（直接覆盖原行） */}
      {editOrder && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">未下载订单直接修改</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  原始订单号：{editOrder.originalOrderNo}（直接覆盖原行，不生关联单号，不进异常池）
                </p>
              </div>
              <button onClick={() => setEditOrder(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <label className="block text-xs text-slate-500 mb-1">收件人</label>
                <input
                  value={editForm.recipient}
                  onChange={(e) => setEditForm({ ...editForm, recipient: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">电话</label>
                <input
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-500 mb-1">收件地址</label>
                <input
                  value={editForm.address}
                  onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-500 mb-1">SKU编码（选择后自动同步型号与工厂）</label>
                <select
                  value={editForm.skuCode}
                  onChange={(e) => {
                    const chosen = skus.find((s) => s.skuCode === e.target.value);
                    setEditForm({
                      ...editForm,
                      skuCode: e.target.value,
                      model: chosen ? chosen.factoryModel : editForm.model,
                      factory: chosen ? chosen.factoryName : editForm.factory,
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
                <label className="block text-xs text-slate-500 mb-1">颜色</label>
                <select
                  value={editForm.color}
                  onChange={(e) => setEditForm({ ...editForm, color: e.target.value })}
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
                  value={editForm.quantity}
                  onChange={(e) => setEditForm({ ...editForm, quantity: Number(e.target.value) })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-500 mb-1">备注</label>
                <input
                  value={editForm.remark}
                  onChange={(e) => setEditForm({ ...editForm, remark: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-500 mb-1">修改原因（留痕必填）</label>
                <input
                  value={editForm.reason}
                  onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })}
                  placeholder="例如：客户补全门牌号 / 临时更换颜色"
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                onClick={() => setEditOrder(null)}
                className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                取消
              </button>
              <button
                onClick={handleSaveEdit}
                disabled={submitting}
                className="px-4 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg disabled:opacity-50"
              >
                {submitting ? '保存中...' : '确认覆盖修改'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 弹窗 2：已接收标记异常 */}
      {markExOrder && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">标记异常并转入异常订单池</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  订单号：{markExOrder.originalOrderNo}（工厂：{markExOrder.factory}）
                </p>
              </div>
              <button onClick={() => setMarkExOrder(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">异常类型</label>
                <select
                  value={markExType}
                  onChange={(e) => setMarkExType(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  {EXCEPTION_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">异常说明（如微信反馈内容）</label>
                <textarea
                  rows={3}
                  value={markExReason}
                  onChange={(e) => setMarkExReason(e.target.value)}
                  placeholder="例如：工厂反馈烟雨青缺货，需联系客户换色"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                onClick={() => setMarkExOrder(null)}
                className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                取消
              </button>
              <button
                onClick={handleMarkException}
                disabled={submitting}
                className="px-4 py-2 text-sm bg-amber-600 hover:bg-amber-700 text-white font-medium rounded-lg disabled:opacity-50"
              >
                {submitting ? '提交中...' : '确认标记进异常池'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 弹窗 3：已发货后取消（特事特办） */}
      {cancelShipOrder && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-base font-bold text-red-700">已发货后取消（特事特办）</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  保留原快递单号（{cancelShipOrder.expressCompany} {cancelShipOrder.trackingNo}）供拦截核对，不进异常池，不结算
                </p>
              </div>
              <button onClick={() => setCancelShipOrder(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">取消原因 *</label>
                <input
                  value={cancelShipForm.reason}
                  onChange={(e) => setCancelShipForm({ ...cancelShipForm, reason: e.target.value })}
                  placeholder="例如：客户临时取消，已通知工厂拦截"
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">通知工厂时间</label>
                <input
                  type="datetime-local"
                  value={cancelShipForm.noticeTime}
                  onChange={(e) => setCancelShipForm({ ...cancelShipForm, noticeTime: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">工厂确认时间（选填）</label>
                <input
                  type="datetime-local"
                  value={cancelShipForm.confirmTime}
                  onChange={(e) => setCancelShipForm({ ...cancelShipForm, confirmTime: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">拦截结果 / 物流费用协商说明</label>
                <textarea
                  rows={2}
                  value={cancelShipForm.interceptResult}
                  onChange={(e) => setCancelShipForm({ ...cancelShipForm, interceptResult: e.target.value })}
                  placeholder="例如：快递已撕单拦截成功，无退回运费"
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                onClick={() => setCancelShipOrder(null)}
                className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                取消
              </button>
              <button
                onClick={handleCancelAfterShip}
                disabled={submitting}
                className="px-4 py-2 text-sm bg-red-600 hover:bg-red-700 text-white font-medium rounded-lg disabled:opacity-50"
              >
                {submitting ? '提交中...' : '确认标记为已取消（已发货后）'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 弹窗 4：管理员单独新增一条订单 */}
      {showAddModal && isAdmin && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">新增单条订单（管理员专属）</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  未填快递单号则进入「待发货」；填写快递单号则直接标为「已发货」（东福客户必填单号）
                </p>
              </div>
              <button onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <label className="block text-xs text-slate-500 mb-1">日期 *</label>
                <input
                  type="date"
                  value={addForm.orderDate}
                  onChange={(e) => setAddForm({ ...addForm, orderDate: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">原始订单号 *（唯一）</label>
                <input
                  value={addForm.originalOrderNo}
                  onChange={(e) => setAddForm({ ...addForm, originalOrderNo: e.target.value })}
                  placeholder="例如：TG20261203001"
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">客户 *</label>
                <input
                  value={addForm.customer}
                  onChange={(e) => setAddForm({ ...addForm, customer: e.target.value })}
                  placeholder="客户名称"
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">物料名称（选填，默认同型号）</label>
                <input
                  value={addForm.materialName}
                  onChange={(e) => setAddForm({ ...addForm, materialName: e.target.value })}
                  placeholder="客户原始商品描述"
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">收件人 *</label>
                <input
                  value={addForm.recipient}
                  onChange={(e) => setAddForm({ ...addForm, recipient: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">电话 *</label>
                <input
                  value={addForm.phone}
                  onChange={(e) => setAddForm({ ...addForm, phone: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-500 mb-1">收件地址 *</label>
                <input
                  value={addForm.address}
                  onChange={(e) => setAddForm({ ...addForm, address: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-500 mb-1">SKU编码 *（选择后自动填充型号与工厂）</label>
                <select
                  value={addForm.skuCode}
                  onChange={(e) => {
                    const chosen = skus.find((s) => s.skuCode === e.target.value);
                    setAddForm({
                      ...addForm,
                      skuCode: e.target.value,
                      model: chosen ? chosen.factoryModel : addForm.model,
                      factory: chosen ? chosen.factoryName : addForm.factory,
                      color:
                        chosen?.defaultColor && colors.includes(chosen.defaultColor)
                          ? chosen.defaultColor
                          : addForm.color,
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
                <label className="block text-xs text-slate-500 mb-1">工厂 *</label>
                <select
                  value={addForm.factory}
                  onChange={(e) => setAddForm({ ...addForm, factory: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
                >
                  {factories.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">型号</label>
                <input
                  value={addForm.model}
                  onChange={(e) => setAddForm({ ...addForm, model: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">颜色 *</label>
                <select
                  value={addForm.color}
                  onChange={(e) => setAddForm({ ...addForm, color: e.target.value })}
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
                <label className="block text-xs text-slate-500 mb-1">数量 *</label>
                <input
                  type="number"
                  min={1}
                  value={addForm.quantity}
                  onChange={(e) => setAddForm({ ...addForm, quantity: Number(e.target.value) })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">快递公司（填单号时选填）</label>
                <input
                  value={addForm.expressCompany}
                  onChange={(e) => setAddForm({ ...addForm, expressCompany: e.target.value })}
                  placeholder="例如：中通 / 顺丰"
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">快递单号（填写即标为已发货；东福必填）</label>
                <input
                  value={addForm.trackingNo}
                  onChange={(e) => setAddForm({ ...addForm, trackingNo: e.target.value })}
                  placeholder="多个单号可用逗号分隔"
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-500 mb-1">备注</label>
                <input
                  value={addForm.remark}
                  onChange={(e) => setAddForm({ ...addForm, remark: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-500 mb-1">补录原因（留痕）</label>
                <input
                  value={addForm.reason}
                  onChange={(e) => setAddForm({ ...addForm, reason: e.target.value })}
                  placeholder="例如：临时加单补录"
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                取消
              </button>
              <button
                onClick={handleCreateSingleOrder}
                disabled={submitting}
                className="px-4 py-2 text-sm bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg disabled:opacity-50"
              >
                {submitting ? '正在保存...' : '确认新增订单'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
