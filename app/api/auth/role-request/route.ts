import { NextResponse, type NextRequest } from 'next/server';

const COOKIE_NAME = 'vx_requested_role';
const REQUESTABLE_ROLES = new Set(['rider', 'merchant']);

export async function POST(request: NextRequest) {
  let payload: { role?: unknown };

  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  if (typeof payload.role !== 'string' || !REQUESTABLE_ROLES.has(payload.role)) {
    return NextResponse.json({ error: 'Choose a valid account type.' }, { status: 400 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(COOKIE_NAME, payload.role, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 600,
    path: '/',
  });
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(COOKIE_NAME);
  return response;
}