'use client';

import React, { useState } from 'react';
import {
  Upload,
  Download,
  CheckCircle2,
  XCircle,
  FileSpreadsheet,
  ShieldAlert,
} from 'lucide-react';

interface ValidationErrorItem {
  rowNum: number;
  orderNo: string;
  field: string;
  message: string;
}

interface UploadResult {
  ok: boolean;
  message?: string;
  error?: string;
  batchNo?: string;
  count?: number;
  directShippedCount?: number;
  noDispatchCount?: number;
  factoryBreakdown?: Record<string, number>;
  errors?: ValidationErrorItem[];
  annotatedRows?: Array<Record<string, string | number>>;
  fileName?: string;
}

export default function SpecialistUploadView() {
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [exportingErrors, setExportingErrors] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);

  async function handleExportErrorExcel(onlyErrors: boolean) {
    if (!result?.annotatedRows || result.annotatedRows.length === 0) return;
    setExportingErrors(true);
    try {
      const res = await fetch('/api/orders/export-errors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rows: result.annotatedRows,
          onlyErrors,
          fileName: result.fileName || file?.name || '汇总订单',
        }),
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const base = (result.fileName || file?.name || '汇总订单').replace(/\.(xlsx|xls|csv)$/i, '');
      a.download = `${base}_${onlyErrors ? '仅错误行' : '错误标注汇总表'}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExportingErrors(false);
    }
  }

  // 将选中的文件立即读入内存快照，避免修改本地同名文件后触发浏览器 ERR_UPLOAD_FILE_CHANGED
  async function captureFileSnapshot(raw: File | null) {
    if (!raw) {
      setFile(null);
      return;
    }
    try {
      const bytes = await raw.arrayBuffer();
      const snapshot = new File([bytes], raw.name, {
        type: raw.type || 'application/octet-stream',
        lastModified: Date.now(),
      });
      setFile(snapshot);
      setResult(null);
    } catch {
      setResult({
        ok: false,
        error: '无法读取所选文件（文件可能正在被占用或已被修改），请保存关闭 Excel 后重新选择文件。',
      });
    }
  }

  async function handleUpload() {
    if (!file) return;
    setUploading(true);
    setResult(null);
    try {
      const fd = new FormData();
      fd.append('file', file, file.name);
      const res = await fetch('/api/orders/upload', {
        method: 'POST',
        body: fd,
        cache: 'no-store',
      });
      const text = await res.text();
      try {
        const data = JSON.parse(text);
        setResult(data);
      } catch {
        setResult({ ok: false, error: `服务端返回异常（HTTP ${res.status}），请重试` });
      }
    } catch (err) {
      setResult({
        ok: false,
        error: `上传请求失败（${err instanceof Error ? err.message : '网络异常'}），若刚修改了本地 Excel 请重新点击“选择表格文件”后再上传。`,
      });
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">14:00 专员上传汇总订单</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            上传固定 16 列汇总表，系统执行 6 重必检硬拦截，任一失败整批拒绝；通过后自动按工厂拆单进入「待发货」
          </p>
        </div>
        <a
          href="/api/template"
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-blue-200 text-blue-700 hover:bg-blue-50 rounded-lg text-sm font-medium shadow-sm"
        >
          <Download className="w-4 h-4" />
          下载标准 16 列固定模板 (.xlsx)
        </a>
      </div>

      {/* 6 重必检说明 */}
      <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-blue-900 mb-2">
          <ShieldAlert className="w-4 h-4 text-blue-600" />
          上传前自检 & 系统必检硬拦截规则（任一失败整批拒绝）
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs text-blue-800">
          <div>1. 模板结构：严格 16 列，列名与列序完全一致</div>
          <div>2. 原始订单号：非空、文件内无重复、系统内未存在</div>
          <div>3. SKU编码：存在于主数据且为启用状态</div>
          <div>4. 数量：必填且为正整数</div>
          <div>5. 产品型号：等于对照表工厂型号，或字面包含在 SKU 中</div>
          <div>6. 颜色：必填不能为空（含“随机”等）；工厂须存在于字典</div>
          <div className="md:col-span-3 text-blue-900 font-medium pt-0.5">
            7. 发货状态规则：凡填写了「单号」的订单上传后直接标为「已发货」（其中「东福」客户订单必须填写快递单号，上传即已发货且不派发工厂）
          </div>
        </div>
      </div>

      {/* 上传区 */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const dropped = e.dataTransfer.files?.[0] || null;
            void captureFileSnapshot(dropped);
          }}
          className="border-2 border-dashed border-slate-300 rounded-xl p-8 text-center hover:border-blue-400 transition"
        >
          <FileSpreadsheet className="w-10 h-10 text-blue-500 mx-auto mb-3" />
          <p className="text-sm font-medium text-slate-700">
            {file ? `已选择文件：${file.name}` : '点击选择或拖拽汇总订单文件（支持 .xlsx / .csv）'}
          </p>
          <p className="text-xs text-slate-400 mt-1">
            操作连贯：校验结果与逐行错误明细将在本页直接展示；修改本地同名文件后重新点击“选择表格文件”即可直接重传，无需刷新页面
          </p>
          <div className="mt-4 flex items-center justify-center gap-3">
            <label className="cursor-pointer px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-medium">
              选择表格文件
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
                  void captureFileSnapshot(f);
                }}
              />
            </label>
            <button
              onClick={handleUpload}
              disabled={!file || uploading}
              className="inline-flex items-center gap-1.5 px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium shadow-sm"
            >
              <Upload className="w-4 h-4" />
              {uploading ? '正在校验并导入...' : '开始校验并上传'}
            </button>
          </div>
        </div>

        {/* 同页展示校验结果 */}
        {result && result.ok && (
          <div className="mt-6 bg-emerald-50 border border-emerald-200 rounded-xl p-5">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <div className="text-sm font-semibold text-emerald-900">{result.message}</div>
                {(result.factoryBreakdown ||
                  (result.directShippedCount ?? 0) > 0 ||
                  (result.noDispatchCount ?? 0) > 0) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {Object.entries(result.factoryBreakdown || {}).map(([fac, cnt]) => (
                      <span
                        key={fac}
                        className="text-xs bg-white border border-emerald-200 text-emerald-800 px-2.5 py-1 rounded-full font-medium"
                      >
                        {fac}（待发货）：{cnt} 单
                      </span>
                    ))}
                    {(result.directShippedCount ?? 0) > 0 && (
                      <span className="text-xs bg-emerald-600 text-white px-2.5 py-1 rounded-full font-medium">
                        带单号直接已发货：{result.directShippedCount} 单
                      </span>
                    )}
                    {(result.noDispatchCount ?? 0) > 0 && (
                      <span className="text-xs bg-purple-50 border border-purple-200 text-purple-800 px-2.5 py-1 rounded-full font-medium">
                        其中东福不派发工厂：{result.noDispatchCount} 单
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {result && !result.ok && (
          <div className="mt-6 bg-red-50 border border-red-200 rounded-xl p-5">
            <div className="flex items-start gap-3">
              <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm font-semibold text-red-900">{result.error}</div>
                  {result.annotatedRows && result.annotatedRows.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={exportingErrors}
                        onClick={() => handleExportErrorExcel(false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-medium rounded-lg shadow-sm"
                      >
                        <Download className="w-3.5 h-3.5" />
                        下载汇总订单（末列标出错误原因）
                      </button>
                      <button
                        type="button"
                        disabled={exportingErrors}
                        onClick={() => handleExportErrorExcel(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-red-100 disabled:opacity-50 text-red-700 border border-red-300 text-xs font-medium rounded-lg"
                      >
                        <Download className="w-3.5 h-3.5" />
                        仅下载错误行
                      </button>
                    </div>
                  )}
                </div>
                {result.annotatedRows && result.annotatedRows.length > 0 && (
                  <p className="text-xs text-red-700 mt-1.5">
                    提示：下载的 Excel 在第 17 列附加了「校验错误原因」，按该列筛选修正后删除第 17 列即可直接整批重传。
                  </p>
                )}
                {result.errors && result.errors.length > 0 && (
                  <div className="mt-4 overflow-x-auto bg-white rounded-lg border border-red-200">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-red-100/60 text-red-900">
                        <tr>
                          <th className="px-3 py-2 w-20">行号</th>
                          <th className="px-3 py-2 w-40">原始订单号</th>
                          <th className="px-3 py-2 w-28">拦截项</th>
                          <th className="px-3 py-2">错误原因</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-red-100">
                        {result.errors.map((err, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2 font-mono">第 {err.rowNum} 行</td>
                            <td className="px-3 py-2 font-mono">{err.orderNo}</td>
                            <td className="px-3 py-2 font-medium text-red-700">{err.field}</td>
                            <td className="px-3 py-2 text-slate-700">{err.message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
