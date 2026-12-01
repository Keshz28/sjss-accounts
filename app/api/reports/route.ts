import { NextRequest } from 'next/server';
import { snapshot } from '@/lib/server/data';
import { reportFilters } from '@/lib/server/report-filters';
import { makeReport, csv } from '@/lib/domain/reports';
import { reportPdf } from '@/lib/server/pdf';
export const runtime = 'nodejs';
export async function GET(req: NextRequest) {
  const s = await snapshot();
  try {
    const { kind, filters } = reportFilters(Object.fromEntries(req.nextUrl.searchParams), s);
    const report = makeReport(s, kind, filters);
    const pdf = req.nextUrl.searchParams.get('format') === 'pdf';
    const body = pdf ? Buffer.from(await reportPdf(report)) : csv(report);
    const projectLabel =
      filters.project === 'general'
        ? 'general'
        : s.projects.find((project) => project.id === filters.project)?.name;
    const projectSlug =
      projectLabel
        ?.normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 50) || 'project';
    const projectSuffix = filters.project
      ? `-${projectSlug}${filters.project === 'general' ? '' : `-${filters.project.slice(0, 8)}`}`
      : '';
    return new Response(body, {
      headers: {
        'Content-Type': pdf ? 'application/pdf' : 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${kind}${projectSuffix}-${filters.to}.${pdf ? 'pdf' : 'csv'}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (e) {
    return new Response(e instanceof Error ? e.message : 'Cannot export report', {
      status: 400,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
}
