import { describe, it, expect } from 'vitest';
import { fixture } from './fixtures';
import { makeReport, totals, chartData, csv } from '@/lib/domain/reports';
import { importRows, parseCsv } from '@/lib/domain/import';
import { reportPdf } from '@/lib/server/pdf';
import { PDFDocument } from 'pdf-lib';
const october = { from: '2026-10-01', to: '2026-10-31', basis: 'cash' as const };
describe('ledger-derived reports', () => {
  it('distinguishes expenses from capital assets and unpaid bills', () => {
    expect(totals(fixture(), october)).toEqual({
      income: 100000n,
      expenses: 19000n,
      net: 81000n,
      cash: 61000n,
    });
    expect(totals(fixture(), { ...october, basis: 'accrual' }).expenses).toBe(35000n);
  });
  it('honors inclusive ranges and reversal dates', () => {
    expect(
      totals(fixture(), { from: '2026-11-01', to: '2026-11-30', basis: 'cash' }).expenses,
    ).toBe(3000n);
    expect(
      totals(fixture(), { from: '2026-10-01', to: '2026-10-01', basis: 'cash' }).expenses,
    ).toBe(10000n);
  });
  it('balances the balance sheet and trial balance', () => {
    const s = fixture();
    expect(makeReport(s, 'balance-sheet', october).totals.at(-1)).toEqual([
      'Balance check',
      'MYR 0.00',
    ]);
    expect(makeReport(s, 'trial-balance', october).totals.at(-1)).toEqual([
      'Difference',
      'MYR 0.00',
    ]);
  });
  it('shares totals across charts, monthly reports and dashboard', () => {
    const s = fixture();
    expect(chartData(s, october).months[0].expenses).toBe(String(totals(s, october).expenses));
    expect(makeReport(s, 'expenses', october).totals[0]).toEqual(['Expense total', 'MYR 190.00']);
    expect(chartData(s, october).categories.find((c) => c.name === 'Supplies')?.value).toBe(
      '10000',
    );
  });
  it('preserves historical payables even if paid later', () => {
    expect(makeReport(fixture(), 'payables', october).totals).toEqual([
      ['Outstanding bills', 'MYR 150.00'],
    ]);
    expect(makeReport(fixture(), 'payables', { ...october, to: '2026-11-30' }).totals).toEqual([
      ['Outstanding bills', 'MYR 0.00'],
    ]);
  });
  it('restricts detailed staff summaries separately', () => {
    const s = fixture();
    s.membership.role = 'bookkeeper';
    s.membership.payroll_access = false;
    expect(() => makeReport(s, 'staff', october)).toThrow('access');
  });
  it('escapes CSV quotes, newlines and spreadsheet formulas', () => {
    const r = makeReport(fixture(), 'expenses', october);
    r.rows = [['=HYPERLINK("evil")', 'a,b', 'line\nbreak']];
    const text = csv(r);
    expect(text).toContain('"\'=HYPERLINK');
    expect(text).toContain('"a,b"');
    expect(text).toContain('"line\nbreak"');
  });
  it('exports a readable multi-page PDF and an empty report', async () => {
    const r = makeReport(fixture(), 'expense-detail', october);
    r.rows = Array.from({ length: 220 }, () => r.rows[0]);
    const bytes = await reportPdf(r);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    expect(pdf.getTitle()).toBe('Expense transaction detail');
    r.rows = [];
    expect((await PDFDocument.load(await reportPdf(r))).getPageCount()).toBe(1);
  });
});
describe('statement preview', () => {
  it('maps quoted CSV and flags duplicate rows', () => {
    const p = parseCsv(
      'Date,Description,Amount,Ref\n2026-11-01,"Office, supplies",-12.34,R1\n2026-11-01,"Office, supplies",-12.34,R1',
    );
    const rows = importRows(
      p.rows,
      {
        date: 'Date',
        description: 'Description',
        amount: 'Amount',
        reference: 'Ref',
        dateFormat: 'YYYY-MM-DD',
      },
      2,
    );
    expect(rows[0].amount).toBe('-1234');
    expect(rows[1].duplicate).toBe(true);
  });
  it('rejects invalid dates, zero and excessive precision', () => {
    for (const [date, amount] of [
      ['31/02/2026', '10'],
      ['01/11/2026', '0'],
      ['01/11/2026', '0.001'],
    ])
      expect(() =>
        importRows(
          [{ date, amount, description: 'Test' }],
          {
            date: 'date',
            amount: 'amount',
            description: 'description',
            reference: '',
            dateFormat: 'DD/MM/YYYY',
          },
          2,
        ),
      ).toThrow();
  });
});
