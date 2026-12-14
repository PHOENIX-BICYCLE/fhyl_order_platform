'use client';

import React, { useEffect, useState } from 'react';
import {
  Boxes,
  LayoutDashboard,
  UploadCloud,
  PackageCheck,
  AlertTriangle,
  Factory,
  Database,
  Users,
  FileClock,
  LogOut,
} from 'lucide-react';
import LoginView from '@/components/LoginView';
import DashboardView from '@/components/DashboardView';
import SpecialistUploadView from '@/components/SpecialistUploadView';
import NormalOrdersView from '@/components/NormalOrdersView';
import ExceptionPoolView from '@/components/ExceptionPoolView';
import FactoryWorkbenchView from '@/components/FactoryWorkbenchView';
import MasterDataView from '@/components/MasterDataView';
import AdminUsersView from '@/components/AdminUsersView';
import AuditLogsView from '@/components/AuditLogsView';
import { ROLE_LABELS } from '@/lib/constants';

interface CurrentUser {
  id: number;
  username: string;
  displayName: string;
  role: 'ADMIN' | 'SPECIALIST' | 'FACTORY';
  factoryName: string | null;
}

export default function HomePage() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState('dashboard');

  async function fetchMe() {
    setCheckingAuth(true);
    try {
      const res = await fetch('/api/auth/me');
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        setActiveTab(data.user?.role === 'FACTORY' ? 'factory' : 'dashboard');
      } else {
        setUser(null);
      }
    } finally {
      setCheckingAuth(false);
    }
  }

  useEffect(() => {
    fetchMe();
  }, []);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        正在加载团购中心订单中台...
      </div>
    );
  }

  if (!user) {
    return <LoginView onSuccess={fetchMe} />;
  }

  const navItems: Array<{
    key: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    roles: Array<'ADMIN' | 'SPECIALIST' | 'FACTORY'>;
  }> = [
    { key: 'dashboard', label: '运行总览', icon: LayoutDashboard, roles: ['ADMIN', 'SPECIALIST', 'FACTORY'] },
    { key: 'upload', label: '14:00 专员上传', icon: UploadCloud, roles: ['ADMIN', 'SPECIALIST'] },
    { key: 'factory', label: '工厂协同工作台', icon: Factory, roles: ['FACTORY'] },
    {
      key: 'orders',
      label: user.role === 'FACTORY' ? '本厂订单明细' : '正常发货池',
      icon: PackageCheck,
      roles: ['ADMIN', 'SPECIALIST', 'FACTORY'],
    },
    {
      key: 'exceptions',
      label: user.role === 'FACTORY' ? '本厂异常(只读)' : '异常池 & 冲突视图',
      icon: AlertTriangle,
      roles: ['ADMIN', 'SPECIALIST', 'FACTORY'],
    },
    { key: 'master', label: 'SKU 与字典管理', icon: Database, roles: ['ADMIN', 'SPECIALIST'] },
    { key: 'audit', label: '操作留痕日志', icon: FileClock, roles: ['ADMIN', 'SPECIALIST'] },
    { key: 'users', label: '账号权限管理', icon: Users, roles: ['ADMIN'] },
  ];

  const visibleNav = navItems.filter((item) => item.roles.includes(user.role));

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* 左侧导航栏 */}
      <aside className="w-60 bg-slate-900 text-slate-200 flex flex-col shrink-0">
        <div className="px-5 py-5 border-b border-slate-800 flex items-center gap-2.5">
          <div className="p-2 bg-blue-600 rounded-lg text-white">
            <Boxes className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-white leading-tight">团购订单中台</div>
            <div className="text-[11px] text-slate-400">三端协同发货系统</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => setActiveTab(item.key)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* 当前登录信息 */}
        <div className="p-4 border-t border-slate-800">
          <div className="bg-slate-800/80 rounded-xl p-3">
            <div className="text-xs font-semibold text-white truncate">{user.displayName}</div>
            <div className="text-[11px] text-slate-400 mt-0.5 flex items-center justify-between">
              <span>{ROLE_LABELS[user.role]}</span>
              {user.factoryName && (
                <span className="text-blue-400 font-medium">{user.factoryName}</span>
              )}
            </div>
            <button
              onClick={handleLogout}
              className="mt-2.5 w-full inline-flex items-center justify-center gap-1.5 py-1.5 text-xs bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-lg transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              退出登录
            </button>
          </div>
        </div>
      </aside>

      {/* 主内容区 */}
      <main className="flex-1 min-w-0 p-6 overflow-y-auto">
        <div className="max-w-[1440px] mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              role={user.role}
              factoryName={user.factoryName}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'upload' && user.role !== 'FACTORY' && <SpecialistUploadView />}
          {activeTab === 'factory' && user.role === 'FACTORY' && <FactoryWorkbenchView />}
          {activeTab === 'orders' && <NormalOrdersView role={user.role} />}
          {activeTab === 'exceptions' && <ExceptionPoolView role={user.role} />}
          {activeTab === 'master' && user.role !== 'FACTORY' && <MasterDataView role={user.role} />}
          {activeTab === 'audit' && user.role !== 'FACTORY' && <AuditLogsView />}
          {activeTab === 'users' && user.role === 'ADMIN' && <AdminUsersView />}
        </div>
      </main>
    </div>
  );
}
