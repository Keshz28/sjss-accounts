import { supabase } from '@/lib/supabase/server';
import { z } from 'zod';
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return new Response('Not found', { status: 404 });
  const db = await supabase();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return new Response('Sign in required', { status: 401 });
  const { data: a } = await db.from('attachments').select('*').eq('id', id.data).single();
  if (!a) return new Response('Not found', { status: 404 });
  const { data, error } = await db.storage.from('receipts').download(a.path);
  if (error || !data) return new Response('Document unavailable', { status: 404 });
  return new Response(data, {
    headers: {
      'Content-Type': a.mime,
      'Content-Disposition': `attachment; filename="receipt.${a.mime === 'application/pdf' ? 'pdf' : a.mime === 'image/png' ? 'png' : 'jpg'}"; filename*=UTF-8''${encodeURIComponent(a.filename)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
