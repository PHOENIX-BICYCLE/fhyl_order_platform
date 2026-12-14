'use client';

import React, { useEffect, useState } from 'react';
import {
  Download,
  Upload,
  History,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  FileDown,
} from 'lucide-react';

interface BatchRecord {
  id: number;
  batchNo: string;
  factory: string;
  batchType: 'ORIGINAL' | 'RELATED';
  orderCount: number;
  operator: string;
  createdAt: string;
}

interface UploadFeedbackResult {
  ok: boolean;
  error?: string;
  batchNo?: string;
  mode?: 'ORIGINAL' | 'RELATED';
  summaryText?: string;
  stats?: {
    totalUploadedRows: number;
    normalSuccessRowCount: number;
    aggregatedOrderCount: number;
    conflictCount: number;
    failedCount: number;
    skippedUnshippedCount: number;
  };
  conflictRows?: Array<{
    rowNum: number;
    matchKey: string;
    systemStatus: string;
    expressCompany: string;
    trackingNo: string;
  }>;
  failedRows?: Array<{
    rowNum: number;
    matchKey: string;
    reason: string;
    rowData: Record<string, string>;
  }>;
}

export default function FactoryWorkbenchView() {
  const [factory, setFactory] = useState('');
  const [summary, setSummary] = useState({
    pendingOriginal: 0,
    pendingRelated: 0,
    receivedOriginal: 0,
    receivedRelated: 0,
  });
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingType, setDownloadingType] = useState<'ORIGINAL' | 'RELATED' | null>(null);

  const [origFile, setOrigFile] = useState<File | null>(null);
  const [relFile, setRelFile] = useState<File | null>(null);
  const [uploadingMode, setUploadingMode] = useState<'ORIGINAL' | 'RELATED' | null>(null);
  const [feedbackResult, setFeedbackResult] = useState<UploadFeedbackResult | null>(null);
  const [alertMsg, setAlertMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function loadData() {
    setLoading(true);
    try {
      const res = await fetch('/api/factory/batches');
      if (res.ok) {
        const data = await res.json();
        setFactory(data.factory);
        setSummary(data.summary);
        setBatches(data.batches || []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleDownload(type: 'ORIGINAL' | 'RELATED') {
    setDownloadingType(type);
    setAlertMsg(null);
    try {
      const res = await fetch('/api/factory/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      });
      if (!res.ok) {
        const data = await res.json();
        setAlertMsg({ type: 'err', text: data.error || '下载失败' });
        return;
      }
      const blob = await res.blob();
      const batchNo = res.headers.get('X-Batch-No') || '';
      const count = res.headers.get('X-Order-Count') || '0';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${factory}_${type === 'RELATED' ? '异常关联订单' : '原始订单'}_${batchNo}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      setAlertMsg({
        type: 'ok',
        text: `下载成功！共 ${count} 单（批次 ${batchNo}），后台状态已更新为「已接收」。请只填写“快递”和“单号”两列后原样回传。`,
      });
      loadData();
    } finally {
      setDownloadingType(null);
    }
  }

  async function captureFactoryFile(mode: 'ORIGINAL' | 'RELATED', raw: File | null) {
    if (!raw) {
      if (mode === 'ORIGINAL') setOrigFile(null);
      else setRelFile(null);
      return;
    }
    try {
      const bytes = await raw.arrayBuffer();
      const snapshot = new File([bytes], raw.name, {
        type: raw.type || 'application/octet-stream',
        lastModified: Date.now(),
      });
      if (mode === 'ORIGINAL') setOrigFile(snapshot);
      else setRelFile(snapshot);
    } catch {
      setFeedbackResult({
        ok: false,
        error: '无法读取所选文件，请先保存并关闭 Excel 后重新选择。',
      });
    }
  }

  async function handleUploadTracking(mode: 'ORIGINAL' | 'RELATED') {
    const file = mode === 'ORIGINAL' ? origFile : relFile;
    if (!file) return;
    setUploadingMode(mode);
    setFeedbackResult(null);
    try {
      const fd = new FormData();
      fd.append('file', file, file.name);
      fd.append('mode', mode);
      const res = await fetch('/api/factory/upload-tracking', {
        method: 'POST',
        body: fd,
        cache: 'no-store',
      });
      const data = await res.json();
      setFeedbackResult(data);
      if (data.ok) {
        loadData();
      }
    } catch (err) {
      setFeedbackResult({
        ok: false,
        error: `上传失败（${err instanceof Error ? err.message : '网络异常'}），如刚修改了表格请重新选择文件后上传`,
      });
    } finally {
      setUploadingMode(null);
    }
  }

  async function handleExportFailedRows() {
    if (!feedbackResult?.failedRows || feedbackResult.failedRows.length === 0) return;
    const res = await fetch('/api/factory/export-failed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rows: feedbackResult.failedRows.map((r) => r.rowData),
      }),
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${factory}_失败行待修正重传.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">工厂发货协同工作台 · {factory}</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            规则：下载什么就回传什么，仅填写「快递」「单号」两列；一单多包裹可用逗号分隔或多行回传，自动聚合去重
          </p>
        </div>
        <button
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          刷新状态
        </button>
      </div>

      {alertMsg && (
        <div
          className={`px-4 py-3 rounded-xl text-sm font-medium border ${
            alertMsg.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-amber-50 text-amber-800 border-amber-200'
          }`}
        >
          {alertMsg.text}
        </div>
      )}

      {/* 双独立通道：原始订单 vs 异常关联订单 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 通道一：原始订单 */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wide text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
                通道一 · 日常 15:00 / 17:00
              </span>
              <h2 className="text-lg font-bold text-slate-900 mt-1.5">原始订单下载与回传</h2>
            </div>
            <div className="text-right">
              <div className="text-2xl font-bold text-blue-600">{summary.pendingOriginal}</div>
              <div className="text-xs text-slate-500">待下载新单（已接收 {summary.receivedOriginal}）</div>
            </div>
          </div>

          <button
            onClick={() => handleDownload('ORIGINAL')}
            disabled={downloadingType !== null || summary.pendingOriginal === 0}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-45 text-white text-sm font-medium rounded-xl shadow-sm transition"
          >
            <Download className="w-4 h-4" />
            {downloadingType === 'ORIGINAL'
              ? '正在生成表格...'
              : `下载待发货原始订单（${summary.pendingOriginal} 单）`}
          </button>

          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="text-xs font-semibold text-slate-700">17:00 原始订单快递回传（按原始订单号匹配）</div>
            <div className="flex items-center gap-2">
              <label className="flex-1 cursor-pointer border border-dashed border-slate-300 hover:border-blue-400 rounded-lg px-3 py-2 text-xs text-slate-600 truncate">
                {origFile ? origFile.name : '点击选择已填快递单号的原始订单表 (.xlsx/.csv)'}
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onClick={(e) => {
                    e.currentTarget.value = '';
                  }}
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    e.target.value = '';
                    void captureFactoryFile('ORIGINAL', f);
                  }}
                />
              </label>
              <button
                onClick={() => handleUploadTracking('ORIGINAL')}
                disabled={!origFile || uploadingMode !== null}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-medium rounded-lg shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploadingMode === 'ORIGINAL' ? '回传中...' : '上传回传'}
              </button>
            </div>
          </div>
        </div>

        {/* 通道二：异常关联订单二次下载与回传 */}
        <div className="bg-white rounded-2xl border border-indigo-200 p-6 shadow-sm space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wide text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded">
                通道二 · 异常处理二次下载
              </span>
              <h2 className="text-lg font-bold text-slate-900 mt-1.5">异常关联订单下载与回传</h2>
            </div>
            <div className="text-right">
              <div className="text-2xl font-bold text-indigo-600">{summary.pendingRelated}</div>
              <div className="text-xs text-slate-500">待二次下载新单（已接收 {summary.receivedRelated}）</div>
            </div>
          </div>

          <button
            onClick={() => handleDownload('RELATED')}
            disabled={downloadingType !== null || summary.pendingRelated === 0}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-sm font-medium rounded-xl shadow-sm transition"
          >
            <Download className="w-4 h-4" />
            {downloadingType === 'RELATED'
              ? '正在生成表格...'
              : `二次下载新增关联订单（${summary.pendingRelated} 单）`}
          </button>

          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="text-xs font-semibold text-slate-700">二次关联订单快递回传（按关联订单号匹配）</div>
            <div className="flex items-center gap-2">
              <label className="flex-1 cursor-pointer border border-dashed border-indigo-300 hover:border-indigo-500 rounded-lg px-3 py-2 text-xs text-slate-600 truncate">
                {relFile ? relFile.name : '点击选择已填快递单号的关联订单表 (.xlsx/.csv)'}
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onClick={(e) => {
                    e.currentTarget.value = '';
                  }}
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    e.target.value = '';
                    void captureFactoryFile('RELATED', f);
                  }}
                />
              </label>
              <button
                onClick={() => handleUploadTracking('RELATED')}
                disabled={!relFile || uploadingMode !== null}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-xs font-medium rounded-lg shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploadingMode === 'RELATED' ? '回传中...' : '上传回传'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 回传结果同页连贯展示 */}
      {feedbackResult && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          {!feedbackResult.ok ? (
            <div className="flex items-center gap-2 text-red-700 text-sm font-medium">
              <XCircle className="w-5 h-5 shrink-0" />
              <span>{feedbackResult.error}</span>
            </div>
          ) : (
            <>
              <div className="flex items-start gap-3 bg-emerald-50 border border-emerald-200 rounded-xl p-4">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-bold text-emerald-900">{feedbackResult.summaryText}</div>
                  <div className="text-xs text-emerald-700 mt-1">
                    回传批次：{feedbackResult.batchNo} · 提示：冲突行已自动转入异常池由专员核对，工厂无需重传冲突行；请仅修正并重传下方的「失败行」。
                  </div>
                </div>
              </div>

              {/* 冲突行提示 */}
              {feedbackResult.conflictRows && feedbackResult.conflictRows.length > 0 && (
                <div className="border border-amber-200 rounded-xl overflow-hidden">
                  <div className="bg-amber-50 px-4 py-2.5 flex items-center gap-2 text-xs font-semibold text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    冲突转入异常池明细（{feedbackResult.conflictRows.length} 行，无需重传，已交由专员核对）
                  </div>
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2">行号</th>
                        <th className="px-3 py-2">匹配单号</th>
                        <th className="px-3 py-2">系统异常状态</th>
                        <th className="px-3 py-2">回传快递/单号（已保留至异常池）</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {feedbackResult.conflictRows.map((c, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-mono">第 {c.rowNum} 行</td>
                          <td className="px-3 py-2 font-mono font-medium">{c.matchKey}</td>
                          <td className="px-3 py-2 text-amber-700 font-medium">{c.systemStatus}</td>
                          <td className="px-3 py-2 font-mono">
                            {c.expressCompany} / {c.trackingNo}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* 失败行明细 + 一键导出修正重传 */}
              {feedbackResult.failedRows && feedbackResult.failedRows.length > 0 && (
                <div className="border border-red-200 rounded-xl overflow-hidden">
                  <div className="bg-red-50 px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-red-900">
                      <XCircle className="w-4 h-4 text-red-600" />
                      失败行明细（{feedbackResult.failedRows.length} 行，请修正后单独重传）
                    </div>
                    <button
                      onClick={handleExportFailedRows}
                      className="inline-flex items-center gap-1 px-3 py-1 bg-red-600 hover:bg-red-700 text-white text-xs font-medium rounded-lg"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      导出失败行 (.xlsx)
                    </button>
                  </div>
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 w-20">行号</th>
                        <th className="px-3 py-2 w-44">匹配单号</th>
                        <th className="px-3 py-2">失败原因</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {feedbackResult.failedRows.map((f, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-mono">第 {f.rowNum} 行</td>
                          <td className="px-3 py-2 font-mono font-medium">{f.matchKey}</td>
                          <td className="px-3 py-2 text-red-700">{f.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 历史下载批次列表（支持随时重下且不重复触发状态变更） */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
          <History className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-800">历史下载批次（随时重下，不重复变更订单状态）</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5">下载批次号</th>
                <th className="px-4 py-2.5">类型</th>
                <th className="px-4 py-2.5">订单行数</th>
                <th className="px-4 py-2.5">下载人</th>
                <th className="px-4 py-2.5">下载时间</th>
                <th className="px-4 py-2.5">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    暂无历史下载记录
                  </td>
                </tr>
              ) : (
                batches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono font-medium text-slate-800">{b.batchNo}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          b.batchType === 'RELATED'
                            ? 'bg-indigo-50 text-indigo-700'
                            : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {b.batchType === 'RELATED' ? '异常关联订单' : '原始订单'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-semibold">{b.orderCount} 单</td>
                    <td className="px-4 py-2.5 text-slate-600">{b.operator}</td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {new Date(b.createdAt).toLocaleString('zh-CN')}
                    </td>
                    <td className="px-4 py-2.5">
                      <a
                        href={`/api/factory/batches/${encodeURIComponent(b.batchNo)}/download`}
                        className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 font-medium"
                      >
                        <Download className="w-3.5 h-3.5" />
                        重新下载
                      </a>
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
