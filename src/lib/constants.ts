// 16 列固定模板表头（专员上传 / 工厂回传 / 客户明细 三模板完全一致）
export const TEMPLATE_HEADERS = [
  '日期',
  '物料名称',
  '原始订单号',
  '关联订单号',
  '收件人',
  '电话',
  '地址',
  '数量',
  '颜色',
  '型号',
  '客户',
  '工厂',
  'SKU编码',
  '快递',
  '单号',
  '备注',
] as const;

export type TemplateHeader = (typeof TEMPLATE_HEADERS)[number];

export const ORDER_STATUS = {
  PENDING: '待发货',
  PENDING_CANCELLED: '待发货-已取消',
  RECEIVED: '已接收',
  SHIPPED: '已发货',
  CANCELLED_AFTER_SHIP: '已取消（已发货后）',
} as const;

export const EXCEPTION_TYPES = [
  '异常-已取消',
  '异常-地址不详',
  '异常-需换快递',
  '异常-产品缺货',
  '异常-产品缺色',
] as const;

export type ExceptionType = (typeof EXCEPTION_TYPES)[number];

export const EXCEPTION_SOURCE = {
  SPECIALIST: '专员标记',
  CONFLICT: '上传冲突',
} as const;

export const EXCEPTION_PROCESS_STATUS = {
  PENDING: '待处理',
  PROCESSED: '已处理',
  CANCELLED_NO_SETTLE: '已取消不结算',
} as const;

export const ROLES = {
  ADMIN: 'ADMIN',
  SPECIALIST: 'SPECIALIST',
  FACTORY: 'FACTORY',
} as const;

export const ROLE_LABELS: Record<string, string> = {
  ADMIN: '管理员',
  SPECIALIST: '订单专员',
  FACTORY: '工厂',
};

// 不派发给各家工厂的客户名称关键词（保留入库供专员/管理员查看与导出，对所有工厂角色隔离隐藏）
export const NO_DISPATCH_CUSTOMER_KEYWORDS = ['东福'] as const;

export function isNoDispatchCustomer(customer: string | null | undefined): boolean {
  const text = String(customer || '').trim();
  if (!text) return false;
  return NO_DISPATCH_CUSTOMER_KEYWORDS.some((kw) => text.includes(kw));
}

export function generateBatchNo(prefix: string): string {
  const now = new Date();
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const rand = Math.floor(100 + Math.random() * 900);
  return `${prefix}${stamp}${rand}`;
}
