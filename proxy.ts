import { NextResponse } from 'next/server';
// Sessions are opaque database-backed cookies checked on the server for every protected
// page and action (lib/server/auth.ts), so the proxy only marks responses as private.
export function proxy() {
  const response = NextResponse.next();
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|fonts/).*)'] };
