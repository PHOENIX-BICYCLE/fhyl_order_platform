import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';

const prisma = new PrismaClient();

// 从 SKU 编码自动解析工厂名和颜色
function parseSkuMeta(skuCode: string): { factoryName: string; color: string | null } {
  const firstDash = skuCode.indexOf('-');
  const rawFactory = firstDash > 0 ? skuCode.slice(0, firstDash).trim() : '未分类';
  // 常见缩写归一（如 “鹏” 保留独立条目还是归一，这里保持原前缀并支持后台随时修改）
  const factoryName = rawFactory || '未分类';

  // 提取最后一段作为候选颜色
  const lastDash = skuCode.lastIndexOf('-');
  let color: string | null = null;
  if (lastDash > firstDash && lastDash < skuCode.length - 1) {
    let candidate = skuCode.slice(lastDash + 1).trim();
    // 清理类似 ST粉色 -> 粉色, 20寸白蓝 -> 白蓝
    candidate = candidate.replace(/^ST/, '').trim();
    // 去除括号内附加信息，如 随机（带锁） -> 保留原样同时也提取基础色
    if (candidate && candidate.length <= 16 && !/^\d+寸/.test(candidate)) {
      color = candidate;
    }
  }
  return { factoryName, color };
}

async function main() {
  console.log('开始初始化数据库...');

  // 1. 读取全部 244 条 SKU 对照表
  const csvPath = path.join(process.cwd(), 'prisma', 'sku-data.csv');
  const content = fs.readFileSync(csvPath, 'utf-8');
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const factorySet = new Set<string>();
  const colorSet = new Set<string>([
    '随机',
    '颜色随机',
    '黑色',
    '白色',
    '红色',
    '蓝色',
    '绿色',
    '黄色',
    '粉色',
    '灰色',
    '紫色',
    '橙色',
    '米色',
    '咖色',
    '咖啡色',
    '棕色',
    '银色',
    '黑白',
    '黑红',
    '白蓝',
    '白红',
    '蓝白',
    '黑灰',
    '黑蓝',
    '灰黑',
    '灰橙',
    '灰黄',
    '蓝灰',
    '红白',
  ]);

  let skuCount = 0;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const commaIdx = line.lastIndexOf(',');
    if (commaIdx <= 0) continue;
    const skuCode = line.slice(0, commaIdx).trim();
    const factoryModel = line.slice(commaIdx + 1).trim();
    if (!skuCode || !factoryModel) continue;

    const { factoryName, color } = parseSkuMeta(skuCode);
    factorySet.add(factoryName);
    if (color) {
      colorSet.add(color);
      // 去掉括号内容也收录为基础色，例如 "中国红（赠密码锁）" -> "中国红"
      const baseColor = color.replace(/[（(].*[）)]/g, '').trim();
      if (baseColor && baseColor.length <= 12) {
        colorSet.add(baseColor);
      }
    }

    await prisma.skuMaster.upsert({
      where: { skuCode },
      update: { factoryModel, factoryName, defaultColor: color },
      create: {
        skuCode,
        factoryModel,
        factoryName,
        defaultColor: color,
        enabled: true,
      },
    });
    skuCount++;
  }

  // 1.5 读取河北云仓 SKU 对照表（仅新增第 2 列云仓SKU编码并绑定至 河北云仓，保留原自编 SKU 归原工厂）
  const yuncangCsvPath = path.join(process.cwd(), 'prisma', 'yuncang-sku-data.csv');
  if (fs.existsSync(yuncangCsvPath)) {
    const ycLines = fs
      .readFileSync(yuncangCsvPath, 'utf-8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    factorySet.add('河北云仓');
    for (let i = 1; i < ycLines.length; i++) {
      const cols = ycLines[i].split(',');
      if (cols.length < 3) continue;
      const skuCode = cols[1].trim();
      const factoryModel = cols.slice(2).join(',').trim();
      if (!skuCode || !factoryModel) continue;
      const { color } = parseSkuMeta(skuCode);
      if (color) colorSet.add(color);
      await prisma.skuMaster.upsert({
        where: { skuCode },
        update: { factoryModel, factoryName: '河北云仓', defaultColor: color },
        create: {
          skuCode,
          factoryModel,
          factoryName: '河北云仓',
          defaultColor: color,
          enabled: true,
        },
      });
      skuCount++;
    }
  }

  // 2. 写入标准工厂字典（以 prisma/factories-data.csv 权威名单为准，不再从 SKU 前缀猜测）
  const factoriesCsvPath = path.join(process.cwd(), 'prisma', 'factories-data.csv');
  const standardFactories = fs
    .readFileSync(factoriesCsvPath, 'utf-8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(1);

  for (const name of Array.from(new Set(standardFactories))) {
    await prisma.factory.upsert({
      where: { name },
      update: { enabled: true },
      create: { name, enabled: true },
    });
  }
  await prisma.factory.deleteMany({
    where: { name: { notIn: standardFactories } },
  });

  // 3. 写入颜色字典
  for (const name of Array.from(colorSet).sort()) {
    await prisma.colorDict.upsert({
      where: { name },
      update: {},
      create: { name, enabled: true },
    });
  }

  // 4. 创建基础账号（密码统一为 123456，管理员可在后台随时修改或新增）
  const defaultPwdHash = await bcrypt.hash('123456', 10);

  const baseUsers: Array<{
    username: string;
    displayName: string;
    role: string;
    factoryName?: string;
  }> = [
    { username: 'admin', displayName: '系统管理员', role: 'ADMIN' },
    { username: 'specialist', displayName: '订单专员-张敏', role: 'SPECIALIST' },
    { username: 'factory_danyang', displayName: '丹阳工厂', role: 'FACTORY', factoryName: '丹阳' },
    { username: 'factory_pengfeng', displayName: '鹏峰工厂', role: 'FACTORY', factoryName: '鹏峰' },
    { username: 'factory_suqi', displayName: '速奇工厂', role: 'FACTORY', factoryName: '速奇' },
    { username: 'factory_kaisidun', displayName: '凯斯顿工厂', role: 'FACTORY', factoryName: '凯斯顿' },
    { username: 'factory_beiyina', displayName: '贝伊纳工厂', role: 'FACTORY', factoryName: '贝伊纳' },
    { username: 'factory_hebeiyuncang', displayName: '河北云仓', role: 'FACTORY', factoryName: '河北云仓' },
  ];

  for (const u of baseUsers) {
    await prisma.user.upsert({
      where: { username: u.username },
      update: {},
      create: {
        username: u.username,
        passwordHash: defaultPwdHash,
        displayName: u.displayName,
        role: u.role,
        factoryName: u.factoryName ?? null,
        enabled: true,
      },
    });
  }

  console.log(
    `初始化完成：导入 ${skuCount} 条 SKU，${standardFactories.length} 个标准工厂，${colorSet.size} 个颜色字典项，${baseUsers.length} 个基础账号。订单表保持空白。`
  );
}

main()
  .catch((e) => {
    console.error('Seed 失败:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
