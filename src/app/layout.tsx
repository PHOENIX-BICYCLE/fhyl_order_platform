import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '团购中心订单中台系统',
  description: '客户-我方-工厂三端订单跟踪与发货协同中台',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
