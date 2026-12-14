'use client';

import React, { useState } from 'react';
import { Boxes, Lock, User as UserIcon, AlertCircle, ShieldCheck } from 'lucide-react';

interface LoginViewProps {
  onSuccess: () => void;
}

const PRESET_ACCOUNTS = [
  { label: '系统管理员', username: 'admin', desc: '全权限 + 账号/字典维护' },
  { label: '订单专员', username: 'specialist', desc: '上传/异常处理/下推/导出' },
  { label: '丹阳工厂', username: 'factory_danyang', desc: '仅看丹阳订单与回传' },
  { label: '鹏峰工厂', username: 'factory_pengfeng', desc: '仅看鹏峰订单与回传' },
  { label: '速奇工厂', username: 'factory_suqi', desc: '仅看速奇订单与回传' },
  { label: '河北云仓', username: 'factory_hebeiyuncang', desc: '仅看河北云仓订单与回传' },
];

export default function LoginView({ onSuccess }: LoginViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '登录失败');
      } else {
        onSuccess();
      }
    } catch {
      setError('网络请求失败，请检查服务是否运行');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-5 bg-white rounded-2xl shadow-2xl overflow-hidden">
        {/* 左侧系统介绍 */}
        <div className="md:col-span-2 bg-gradient-to-b from-blue-600 to-blue-800 text-white p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3 mb-6">
              <div className="p-2.5 bg-white/15 rounded-xl">
                <Boxes className="w-7 h-7 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight">团购中心订单中台</h1>
                <p className="text-xs text-blue-100 mt-0.5">客户 · 我方 · 工厂三端协同</p>
              </div>
            </div>
            <div className="space-y-3 text-sm text-blue-100">
              <div className="bg-white/10 rounded-lg p-3">
                <div className="font-semibold text-white mb-1">严格 SKU 防错与状态闭环</div>
                <p className="text-xs leading-relaxed">
                  内置 336 条自编 SKU 与工厂型号映射，上传 6 重硬拦截，正常池与异常池物理隔离。
                </p>
              </div>
              <div className="bg-white/10 rounded-lg p-3">
                <div className="font-semibold text-white mb-1">工厂数据隔离与原样回传</div>
                <p className="text-xs leading-relaxed">
                  工厂仅见自家订单，原始单与关联单独立下载回传，防篡改校验与冲突自动分流。
                </p>
              </div>
            </div>
          </div>
          <div className="text-xs text-blue-200 flex items-center gap-1.5 mt-6">
            <ShieldCheck className="w-4 h-4" />
            全程操作留痕 · 关联订单追溯
          </div>
        </div>

        {/* 右侧登录表单 */}
        <div className="md:col-span-3 p-8">
          <h2 className="text-2xl font-bold text-slate-800">账号登录</h2>
          <p className="text-sm text-slate-500 mt-1">请输入您的系统账号和密码进入工作台</p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">用户名</label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="请输入用户名"
                  required
                  className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">密码</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入密码"
                  required
                  className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-medium py-2.5 rounded-lg text-sm transition shadow-sm"
            >
              {loading ? '正在登录...' : '登录系统'}
            </button>
          </form>

          {/* 快捷填入基础账号 */}
          <div className="mt-7 pt-5 border-t border-slate-200">
            <div className="text-xs font-medium text-slate-500 mb-2.5">
              初始基础账号（默认密码均为 <code className="bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">123456</code>，点击快速填入）：
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PRESET_ACCOUNTS.map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  onClick={() => {
                    setUsername(acc.username);
                    setPassword('123456');
                    setError('');
                  }}
                  className="text-left p-2.5 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 transition"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-800">{acc.label}</span>
                    <span className="text-[11px] font-mono text-blue-600">{acc.username}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{acc.desc}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
