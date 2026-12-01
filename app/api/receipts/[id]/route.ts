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
  // Row-level security on both tables limits this to receipts the user may read.
  const [a] = await asUser(user.id, (sql) =>
    sql<{ filename: string; mime: string; content: Buffer }>(
      `select a.filename, a.mime, f.content
         from public.attachments a
         join public.attachment_files f on f.org_id = a.org_id and f.attachment_id = a.id
        where a.id = $1`,
      [id.data],
    ),
  );
  if (!a) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(a.content), {
    headers: {
      'Content-Type': a.mime,
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="receipt.${a.mime === 'application/pdf' ? 'pdf' : a.mime === 'image/png' ? 'png' : 'jpg'}"; filename*=UTF-8''${encodeURIComponent(a.filename)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      // Only checked PDF/JPEG/PNG bytes are served. Images get a policy that allows nothing
      // else; PDFs only refuse framing so the browser's own PDF viewer can display them.
      'Content-Security-Policy':
        a.mime === 'application/pdf'
          ? "frame-ancestors 'none'"
          : "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    },
  });
}
