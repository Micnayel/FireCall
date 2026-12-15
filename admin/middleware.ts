import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/utils/supabase/middleware';
// Only verified dispatchers/admins reach admin routes; RLS still enforces data access.
export async function middleware(req: NextRequest) {
  const { supabase, getResponse } = createClient(req);
  const deny = () => NextResponse.redirect(new URL('/login', req.url));
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return deny();
  const { data: p } = await supabase.from('users').select('role_id,is_verified,is_active').eq('id', user.id).single();
  if (!p || !p.is_verified || !p.is_active || ![3, 4].includes(p.role_id)) return deny();
  if (req.nextUrl.pathname.startsWith('/users') && p.role_id !== 4) return deny();
  return getResponse();
}
export const config = { matcher: ['/dashboard/:path*', '/fire-stations/:path*', '/incidents/:path*', '/dispatch/:path*', '/users/:path*', '/locations/:path*', '/notifications/:path*', '/reports/:path*'] };
