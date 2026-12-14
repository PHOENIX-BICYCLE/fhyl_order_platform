'use client';

import React, { useEffect, useState } from 'react';
import { UserPlus, KeyRound, Shield } from 'lucide-react';
import { ROLE_LABELS } from '@/lib/constants';

interface UserRow {
  id: number;
  username: string;
  displayName: string;
  role: 'ADMIN' | 'SPECIALIST' | 'FACTORY';
  factoryName: string | null;
  enabled: boolean;
  createdAt: string;
}

export default function AdminUsersView() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [factories, setFactories] = useState<string[]>([]);
  const [form, setForm] = useState({
    username: '',
    displayName: '',
    password: '',
    role: 'FACTORY' as 'ADMIN' | 'SPECIALIST' | 'FACTORY',
    factoryName: '',
  });
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  function notify(type: 'ok' | 'err', text: string) {
    setMsg({ type, text });
    setTimeout(() => setMsg(null), 4000);
  }

  async function loadData() {
    const [uRes, fRes] = await Promise.all([
      fetch('/api/admin/users'),
      fetch('/api/master/factories'),
    ]);
    if (uRes.ok) setUsers((await uRes.json()).users || []);
    if (fRes.ok) {
      const fd = await fRes.json();
      setFactories((fd.factories || []).map((f: { name: string }) => f.name));
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    const data = await res.json();
    if (!res.ok) {
      notify('err', data.error || '创建失败');
    } else {
      notify('ok', `已创建账号 ${data.user.username}`);
      setForm({ username: '', displayName: '', password: '', role: 'FACTORY', factoryName: '' });
      loadData();
    }
  }

  async function handleToggle(u: UserRow) {
    const res = await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: u.id, enabled: !u.enabled }),
    });
    if (res.ok) {
      notify('ok', `账号 ${u.username} 已${u.enabled ? '禁用' : '启用'}`);
      loadData();
    }
  }

  async function handleResetPwd(u: UserRow) {
    const pwd = window.prompt(`为账号「${u.username}」设置新密码：`, '123456');
    if (!pwd) return;
    const res = await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: u.id, newPassword: pwd }),
    });
    if (res.ok) {
      notify('ok', `账号 ${u.username} 密码已重置`);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">账号与权限管理</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          为订单专员与各合作工厂分配独立账号，工厂账号绑定所属工厂实现严格数据隔离
        </p>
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

      <form
        onSubmit={handleCreate}
        className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm grid grid-cols-1 md:grid-cols-6 gap-3 items-end"
      >
        <div>
          <label className="block text-xs text-slate-500 mb-1">登录用户名 *</label>
          <input
            required
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
            placeholder="例如：factory_haoli"
            className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">显示名称 *</label>
          <input
            required
            value={form.displayName}
            onChange={(e) => setForm({ ...form, displayName: e.target.value })}
            placeholder="例如：豪力工厂"
            className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">初始密码</label>
          <input
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            placeholder="默认 123456"
            className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">角色 *</label>
          <select
            value={form.role}
            onChange={(e) =>
              setForm({ ...form, role: e.target.value as 'ADMIN' | 'SPECIALIST' | 'FACTORY' })
            }
            className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm bg-white"
          >
            <option value="FACTORY">工厂</option>
            <option value="SPECIALIST">订单专员</option>
            <option value="ADMIN">管理员</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">绑定工厂（工厂角色必填）</label>
          <select
            value={form.factoryName}
            disabled={form.role !== 'FACTORY'}
            onChange={(e) => setForm({ ...form, factoryName: e.target.value })}
            className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm bg-white disabled:bg-slate-100"
          >
            <option value="">请选择工厂</option>
            {factories.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg"
        >
          <UserPlus className="w-4 h-4" />
          新建账号
        </button>
      </form>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 text-slate-600 border-b">
            <tr>
              <th className="px-4 py-3">用户名</th>
              <th className="px-4 py-3">显示名称</th>
              <th className="px-4 py-3">角色</th>
              <th className="px-4 py-3">绑定工厂</th>
              <th className="px-4 py-3">状态</th>
              <th className="px-4 py-3">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-slate-50">
                <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{u.username}</td>
                <td className="px-4 py-2.5 text-slate-700">{u.displayName}</td>
                <td className="px-4 py-2.5">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-medium">
                    <Shield className="w-3 h-3" />
                    {ROLE_LABELS[u.role] || u.role}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-slate-700">{u.factoryName || '-'}</td>
                <td className="px-4 py-2.5">
                  <span
                    className={`px-2 py-0.5 rounded-full font-medium ${
                      u.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {u.enabled ? '启用' : '已禁用'}
                  </span>
                </td>
                <td className="px-4 py-2.5 space-x-3">
                  <button
                    onClick={() => handleResetPwd(u)}
                    className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium"
                  >
                    <KeyRound className="w-3 h-3" />
                    重置密码
                  </button>
                  {u.username !== 'admin' && (
                    <button
                      onClick={() => handleToggle(u)}
                      className="text-slate-600 hover:text-red-600 font-medium"
                    >
                      {u.enabled ? '禁用' : '启用'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
