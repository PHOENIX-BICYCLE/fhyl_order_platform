import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { prisma } from './prisma';

const COOKIE_NAME = 'fhyl_session';
const SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET || 'fhyl-order-platform-secret-2026-change-in-production'
);

export interface SessionUser {
  id: number;
  username: string;
  displayName: string;
  role: 'ADMIN' | 'SPECIALIST' | 'FACTORY';
  factoryName: string | null;
}

export async function createSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    factoryName: user.factoryName,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(SECRET);
}

export async function setSessionCookie(user: SessionUser) {
  const token = await createSessionToken(user);
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    // 局域网 HTTP 试用默认 false；后续部署 HTTPS 域名时在 .env 设置 COOKIE_SECURE=true
    secure: process.env.COOKIE_SECURE === 'true',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_NAME);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, SECRET);
    const userId = Number(payload.id);
    if (!userId) return null;

    const dbUser = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        displayName: true,
        role: true,
        factoryName: true,
        enabled: true,
      },
    });
    if (!dbUser || !dbUser.enabled) return null;

    return {
      id: dbUser.id,
      username: dbUser.username,
      displayName: dbUser.displayName,
      role: dbUser.role as SessionUser['role'],
      factoryName: dbUser.factoryName,
    };
  } catch {
    return null;
  }
}

export async function requireRole(allowedRoles: Array<'ADMIN' | 'SPECIALIST' | 'FACTORY'>) {
  const user = await getSessionUser();
  if (!user) {
    return { error: '请先登录系统', status: 401 as const, user: null };
  }
  if (!allowedRoles.includes(user.role)) {
    return { error: '当前账号无权执行此操作', status: 403 as const, user: null };
  }
  return { error: null, status: 200 as const, user };
}
