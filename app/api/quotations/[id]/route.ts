import { z } from 'zod';
import { currentUser } from '@/lib/server/auth';
import { asUser } from '@/lib/server/db';
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  // Shown in the browser by default; ?download=1 saves the file instead.
  const download = new URL(req.url).searchParams.get('download') === '1';
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return new Response('Not found', { status: 404 });
  const user = await currentUser();
  if (!user) return new Response('Sign in required', { status: 401 });
  // Row-level security limits this to people who can see the business's quotations.
  const [f] = await asUser(user.id, (sql) =>
    sql<{ filename: string; mime: string; content: Buffer }>(
      'select filename, mime, content from public.quotation_files where id = $1',
      [id.data],
    ),
  );
  if (!f) return new Response('Not found', { status: 404 });
  const ext = f.mime === 'application/pdf' ? 'pdf' : f.mime === 'image/png' ? 'png' : 'jpg';
  return new Response(new Uint8Array(f.content), {
    headers: {
      'Content-Type': f.mime,
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="quotation.${ext}"; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      // Same policy as receipts: only checked PDF/JPEG/PNG bytes are served.
      'Content-Security-Policy':
        f.mime === 'application/pdf'
          ? "frame-ancestors 'none'"
          : "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    },
  });
}
