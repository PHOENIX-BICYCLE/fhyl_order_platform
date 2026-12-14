'use client';

import React, { useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';

interface AuditLogRow {
  id: number;
  action: string;
  orderNo: string | null;
  relatedOrderNo: string | null;
  batchNo: string | null;
  factory: string | null;
  customer: string | null;
  operator: string;
  operatorRole: string;
  reason: string | null;
  detail: string | null;
  createdAt: string;
}

const ACTIONS = [
  '上传汇总订单',
  '未下载时修改',
  '工厂下载',
  '二次下载',
  '标记异常',
  '上传冲突',
  '处理异常',
  '下推关联订单',
  '回传快递信息',
  '取消订单',
  '导出明细',
  '主数据变更',
  '账号管理',
  '管理员新增订单',
  '管理员删除订单',
  '管理员批量删除订单',
];

export default function AuditLogsView() {
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [action, setAction] = useState('');
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(true);

  async function loadLogs() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (action) params.set('action', action);
      if (keyword) params.set('keyword', keyword);
      const res = await fetch(`/api/audit-logs?${params.toString()}`);
      if (res.ok) {
        setLogs((await res.json()).logs || []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadLogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900">全程操作留痕审计</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          覆盖上传、修改、下载、标记异常、上传冲突、下推关联单、回传、取消与导出全部 11 类留痕动作，追加记录不可覆盖
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap gap-3 items-center">
        <select
          value={action}
          onChange={(e) => setAction(e.target.value)}
          className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm bg-white"
        >
          <option value="">全部动作类型</option>
          {ACTIONS.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadLogs()}
            placeholder="搜索订单号、批次号、操作人、工厂或客户..."
            className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-sm"
          />
        </div>

        <button
          onClick={loadLogs}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          查询
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 border-b">
              <tr>
                <th className="px-3 py-2.5">时间</th>
                <th className="px-3 py-2.5">动作</th>
                <th className="px-3 py-2.5">操作人</th>
                <th className="px-3 py-2.5">原始单号 / 关联单号 / 批次</th>
                <th className="px-3 py-2.5">工厂 / 客户</th>
                <th className="px-3 py-2.5">原因 / 详情</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    {loading ? '正在加载留痕日志...' : '暂无留痕日志记录'}
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('zh-CN')}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-semibold">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-slate-700">{log.operator}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-700">
                      {log.orderNo && <div>原始：{log.orderNo}</div>}
                      {log.relatedOrderNo && (
                        <div className={log.relatedOrderNo !== log.orderNo ? 'text-blue-700' : 'text-slate-500'}>
                          关联：{log.relatedOrderNo}
                        </div>
                      )}
                      {log.batchNo && <div className="text-slate-500">批次：{log.batchNo}</div>}
                      {!log.orderNo && !log.relatedOrderNo && !log.batchNo && '-'}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {log.factory || '-'} / {log.customer || '-'}
                    </td>
                    <td className="px-3 py-2.5 max-w-md">
                      {log.reason && <div className="text-slate-800 font-medium">{log.reason}</div>}
                      {log.detail && (
                        <div className="text-[11px] font-mono text-slate-500 break-all line-clamp-2" title={log.detail}>
                          {log.detail}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
