'use client';

import React, { useEffect, useState } from 'react';
import { Plus, Search, RefreshCw, Database, Building2, Palette, Upload } from 'lucide-react';

interface SkuItem {
  id: number;
  skuCode: string;
  factoryModel: string;
  factoryName: string;
  defaultColor: string | null;
  enabled: boolean;
}

interface FactoryItem {
  id: number;
  name: string;
  code: string | null;
  contact: string | null;
  enabled: boolean;
}

interface ColorItem {
  id: number;
  name: string;
  enabled: boolean;
}

export default function MasterDataView({ role }: { role: 'ADMIN' | 'SPECIALIST' | 'FACTORY' }) {
  const isAdmin = role === 'ADMIN';
  const [subTab, setSubTab] = useState<'sku' | 'factory' | 'color'>('sku');
  const [skus, setSkus] = useState<SkuItem[]>([]);
  const [factories, setFactories] = useState<FactoryItem[]>([]);
  const [colors, setColors] = useState<ColorItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [skuKeyword, setSkuKeyword] = useState('');
  const [skuFactoryFilter, setSkuFactoryFilter] = useState('');

  const [newSku, setNewSku] = useState({ skuCode: '', factoryModel: '', factoryName: '', defaultColor: '' });
  const [newFactory, setNewFactory] = useState({ name: '', code: '', contact: '' });
  const [newColor, setNewColor] = useState('');
  const [batchColorText, setBatchColorText] = useState('');
  const [batchColorUploading, setBatchColorUploading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  function notify(type: 'ok' | 'err', text: string) {
    setMsg({ type, text });
    setTimeout(() => setMsg(null), 4000);
  }

  async function loadAll() {
    setLoading(true);
    try {
      const skuParams = new URLSearchParams();
      if (skuKeyword) skuParams.set('keyword', skuKeyword);
      if (skuFactoryFilter) skuParams.set('factory', skuFactoryFilter);

      const [sRes, fRes, cRes] = await Promise.all([
        fetch(`/api/master/skus?${skuParams.toString()}`),
        fetch('/api/master/factories'),
        fetch('/api/master/colors'),
      ]);
      if (sRes.ok) setSkus((await sRes.json()).skus || []);
      if (fRes.ok) setFactories((await fRes.json()).factories || []);
      if (cRes.ok) setColors((await cRes.json()).colors || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleAddSku(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/master/skus', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newSku),
    });
    const data = await res.json();
    if (!res.ok) {
      notify('err', data.error || '新增失败');
    } else {
      notify('ok', `已新增 SKU：${data.sku.skuCode}`);
      setNewSku({ skuCode: '', factoryModel: '', factoryName: '', defaultColor: '' });
      loadAll();
    }
  }

  async function handleToggleSku(sku: SkuItem) {
    const res = await fetch('/api/master/skus', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: sku.id, enabled: !sku.enabled }),
    });
    if (res.ok) {
      notify('ok', `SKU 已${sku.enabled ? '停用' : '启用'}`);
      loadAll();
    }
  }

  async function handleChangeSkuFactory(sku: SkuItem, factoryName: string) {
    const res = await fetch('/api/master/skus', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: sku.id, factoryName }),
    });
    if (res.ok) {
      notify('ok', `已更新 SKU 归属工厂为「${factoryName}」`);
      loadAll();
    }
  }

  async function handleAddFactory(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/master/factories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newFactory),
    });
    const data = await res.json();
    if (!res.ok) {
      notify('err', data.error || '新增失败');
    } else {
      notify('ok', `已新增工厂：${data.factory.name}`);
      setNewFactory({ name: '', code: '', contact: '' });
      loadAll();
    }
  }

  async function handleAddColor(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/master/colors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newColor }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify('err', data.error || '新增失败');
    } else {
      notify('ok', `已新增颜色：${data.color.name}`);
      setNewColor('');
      loadAll();
    }
  }

  async function handleBatchColorText() {
    if (!batchColorText.trim()) return;
    setBatchColorUploading(true);
    try {
      const res = await fetch('/api/master/colors/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: batchColorText }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify('err', data.error || '批量导入失败');
      } else {
        notify('ok', data.message);
        setBatchColorText('');
        loadAll();
      }
    } finally {
      setBatchColorUploading(false);
    }
  }

  async function handleBatchColorFile(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.files?.[0];
    e.target.value = '';
    if (!raw) return;
    setBatchColorUploading(true);
    try {
      const bytes = await raw.arrayBuffer();
      const freshFile = new File([bytes], raw.name, { type: raw.type });
      const fd = new FormData();
      fd.append('file', freshFile);
      const res = await fetch('/api/master/colors/batch', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        notify('err', data.error || '批量上传失败');
      } else {
        notify('ok', data.message);
        loadAll();
      }
    } catch {
      notify('err', '文件读取或上传失败，请重新选择文件');
    } finally {
      setBatchColorUploading(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">SKU 与基础字典管理</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            维护自编 SKU 与工厂型号对照表、归属工厂字典及合法颜色字典（含“随机”）
          </p>
        </div>

        <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
          <button
            onClick={() => setSubTab('sku')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
              subTab === 'sku' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            SKU 对照表 ({skus.length})
          </button>
          <button
            onClick={() => setSubTab('factory')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
              subTab === 'factory' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            工厂字典 ({factories.length})
          </button>
          <button
            onClick={() => setSubTab('color')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
              subTab === 'color' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            颜色字典 ({colors.length})
          </button>
        </div>
      </div>

      {msg && (
        <div
          className={`px-4 py-2.5 rounded-xl text-sm border ${
            msg.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-800 border-red-200'
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* SKU 主数据 */}
      {subTab === 'sku' && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddSku}
            className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
          >
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-500 mb-1">自编 SKU 码 *</label>
              <input
                required
                value={newSku.skuCode}
                onChange={(e) => setNewSku({ ...newSku, skuCode: e.target.value })}
                placeholder="例如：丹阳-X660铝架线碟-26寸21速-暗夜黑"
                className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">工厂型号 *</label>
              <input
                required
                value={newSku.factoryModel}
                onChange={(e) => setNewSku({ ...newSku, factoryModel: e.target.value })}
                placeholder="例如：X660-26寸21速-山地车"
                className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">归属工厂 *</label>
              <input
                required
                value={newSku.factoryName}
                onChange={(e) => setNewSku({ ...newSku, factoryName: e.target.value })}
                placeholder="例如：丹阳"
                className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg"
            >
              <Plus className="w-4 h-4" />
              新增 SKU
            </button>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap gap-3 items-center">
            <select
              value={skuFactoryFilter}
              onChange={(e) => setSkuFactoryFilter(e.target.value)}
              className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm bg-white"
            >
              <option value="">全部工厂</option>
              {factories.map((f) => (
                <option key={f.id} value={f.name}>
                  {f.name}
                </option>
              ))}
            </select>
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={skuKeyword}
                onChange={(e) => setSkuKeyword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadAll()}
                placeholder="搜索 SKU 编码或工厂型号..."
                className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <button
              onClick={loadAll}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm rounded-lg"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              筛选
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto max-h-[540px]">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 sticky top-0 border-b">
                  <tr>
                    <th className="px-4 py-2.5">自编 SKU 码</th>
                    <th className="px-4 py-2.5">工厂型号</th>
                    <th className="px-4 py-2.5">归属工厂（可调整）</th>
                    <th className="px-4 py-2.5">状态</th>
                    <th className="px-4 py-2.5">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {skus.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2 font-medium text-slate-900">{s.skuCode}</td>
                      <td className="px-4 py-2 text-slate-700">{s.factoryModel}</td>
                      <td className="px-4 py-2">
                        <select
                          value={s.factoryName}
                          onChange={(e) => handleChangeSkuFactory(s, e.target.value)}
                          className="border border-slate-200 rounded px-2 py-0.5 text-xs bg-white"
                        >
                          {factories.map((f) => (
                            <option key={f.id} value={f.name}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            s.enabled
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {s.enabled ? '启用' : '停用'}
                        </span>
                      </td>
                      <td className="px-4 py-2">
                        <button
                          onClick={() => handleToggleSku(s)}
                          className="text-blue-600 hover:underline font-medium"
                        >
                          {s.enabled ? '停用' : '启用'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 工厂字典 */}
      {subTab === 'factory' && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddFactory}
            className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap gap-3 items-end"
          >
            <div>
              <label className="block text-xs text-slate-500 mb-1">工厂名称 *</label>
              <input
                required
                value={newFactory.name}
                onChange={(e) => setNewFactory({ ...newFactory, name: e.target.value })}
                placeholder="例如：丹阳"
                className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">工厂编码（选填）</label>
              <input
                value={newFactory.code}
                onChange={(e) => setNewFactory({ ...newFactory, code: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">联系人/微信（选填）</label>
              <input
                value={newFactory.contact}
                onChange={(e) => setNewFactory({ ...newFactory, contact: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg"
            >
              <Plus className="w-4 h-4" />
              新增工厂
            </button>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
            {factories.map((f) => (
              <div
                key={f.id}
                className="border border-slate-200 rounded-lg px-3 py-2 flex items-center justify-between text-xs"
              >
                <span className="font-semibold text-slate-800">{f.name}</span>
                <span className="text-[11px] text-emerald-600">{f.enabled ? '启用' : '停用'}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 颜色字典 */}
      {subTab === 'color' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form
              onSubmit={handleAddColor}
              className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap gap-3 items-end"
            >
              <div className="flex-1 min-w-[180px]">
                <label className="block text-xs text-slate-500 mb-1">单个新增合法颜色 *</label>
                <input
                  required
                  value={newColor}
                  onChange={(e) => setNewColor(e.target.value)}
                  placeholder="例如：星耀银"
                  className="w-full border border-slate-300 rounded-lg px-3 py-1.5 text-sm"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg"
              >
                <Plus className="w-4 h-4" />
                添加到颜色字典
              </button>
            </form>

            {isAdmin && (
              <div className="bg-white rounded-xl border border-indigo-200 p-4 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-indigo-900">管理员批量上传颜色字典</div>
                    <div className="text-[11px] text-slate-500">
                      支持上传 Excel/CSV（自动识别「颜色」列或第 1 列）或直接粘贴多行/逗号分隔文本
                    </div>
                  </div>
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg">
                    <Upload className="w-3.5 h-3.5" />
                    {batchColorUploading ? '上传中...' : '批量上传 Excel/CSV'}
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      disabled={batchColorUploading}
                      className="hidden"
                      onChange={handleBatchColorFile}
                    />
                  </label>
                </div>
                <div className="flex gap-2">
                  <textarea
                    rows={2}
                    value={batchColorText}
                    onChange={(e) => setBatchColorText(e.target.value)}
                    placeholder="或粘贴多个颜色（换行、逗号或顿号分隔，例如：黛紫色、象牙白（24速）、银灰色（24速））"
                    className="flex-1 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={batchColorUploading || !batchColorText.trim()}
                    onClick={handleBatchColorText}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-40 text-white text-xs font-medium rounded-lg shrink-0"
                  >
                    批量导入
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap gap-2">
            {colors.map((c) => (
              <span
                key={c.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border border-slate-200 bg-slate-50 text-slate-700"
              >
                {c.name}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
