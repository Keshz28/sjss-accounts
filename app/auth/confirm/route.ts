import { NextResponse, type NextRequest } from 'next/server';
import { supabase } from '@/lib/supabase/server';
import type { EmailOtpType } from '@supabase/supabase-js';
export async function GET(req: NextRequest) {
  const hash = req.nextUrl.searchParams.get('token_hash'),
    type = req.nextUrl.searchParams.get('type');
  if (hash && ['signup', 'email'].includes(type ?? '')) {
    const db = await supabase();
    const { error } = await db.auth.verifyOtp({ token_hash: hash, type: type as EmailOtpType });
    if (!error) return NextResponse.redirect(new URL('/', req.url));
  }
  return NextResponse.redirect(
    new URL('/login?error=Confirmation%20link%20is%20invalid%20or%20expired.', req.url),
  );
}
