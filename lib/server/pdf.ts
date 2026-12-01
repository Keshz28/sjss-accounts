import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Report } from '@/lib/domain/reports';
export async function reportPdf(report: Report) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(report.title);
  pdf.setAuthor(report.business);
  pdf.setCreationDate(new Date(report.generated));
  const font = await pdf.embedFont(
    await readFile(path.join(process.cwd(), 'public/fonts/NotoSans-Regular.ttf')),
    { subset: true },
  );
  const landscape = report.columns.length > 5;
  const width = landscape ? 842 : 595,
    height = landscape ? 595 : 842,
    margin = 36,
    usable = width - margin * 2;
  let page = pdf.addPage([width, height]),
    y = height - margin;
  const fontSize = landscape ? 7.5 : 8.5;
  const supported = new Set(font.getCharacterSet());
  const clean = (s: string) => {
    const text = s.replace(/[\u0000-\u001F]/g, ' ');
    if ([...text].some((c) => !supported.has(c.codePointAt(0)!)))
      throw new Error(
        'This report contains characters unavailable in the PDF font. Download CSV or configure an appropriate Unicode font; no characters have been silently removed.',
      );
    return text;
  };
  const draw = (s: string, x: number, yy: number, size = fontSize, color = rgb(0.15, 0.2, 0.18)) =>
    page.drawText(clean(s), { x, y: yy, size, font, color });
  function wrap(text: string, max: number, size = fontSize) {
    const lines: string[] = [];
    let line = '';
    for (const char of clean(text)) {
      if (font.widthOfTextAtSize(line + char, size) > max && line) {
        lines.push(line);
        line = char;
      } else line += char;
    }
    if (line || !lines.length) lines.push(line);
    return lines;
  }
  function header() {
    draw('SJSS ACCOUNTS', margin, y, 9, rgb(0.2, 0.45, 0.34));
    y -= 25;
    draw(report.title, margin, y, 20);
    y -= 19;
    for (const t of wrap(
      `${report.business} | ${report.period} | ${report.currency} | ${report.basis}`,
      usable,
      9,
    )) {
      draw(t, margin, y, 9);
      y -= 13;
    }
    for (const t of wrap(`Generated ${report.generated} · ${report.filters}`, usable, 7)) {
      draw(t, margin, y, 7);
      y -= 10;
    }
    y -= 12;
  }
  const colWidth = usable / report.columns.length;
  function tableHeader() {
    page.drawRectangle({
      x: margin,
      y: y - 9,
      width: usable,
      height: 23,
      color: rgb(0.9, 0.94, 0.91),
    });
    report.columns.forEach((c, i) => draw(c, margin + i * colWidth + 5, y, 7.5));
    y -= 28;
  }
  function newPage(table = true) {
    page = pdf.addPage([width, height]);
    y = height - margin;
    header();
    if (table) tableHeader();
  }
  header();
  tableHeader();
  if (!report.rows.length) {
    draw('No records match this selection.', margin, y);
    y -= 24;
  }
  for (const row of report.rows) {
    const cells = row.map((cell) => wrap(cell, colWidth - 10));
    const count = Math.max(...cells.map((c) => c.length));
    let line = 0;
    while (line < count) {
      if (y < margin + 35) newPage();
      const room = Math.max(1, Math.floor((y - margin - 25) / 12));
      const end = Math.min(count, line + room);
      for (let l = line; l < end; l++) {
        cells.forEach((cell, i) => {
          if (cell[l]) draw(cell[l], margin + i * colWidth + 5, y);
        });
        y -= 12;
      }
      line = end;
      if (line < count) newPage();
    }
    page.drawLine({
      start: { x: margin, y: y + 3 },
      end: { x: width - margin, y: y + 3 },
      thickness: 0.4,
      color: rgb(0.85, 0.88, 0.86),
    });
    y -= 10;
  }
  y -= 12;
  for (const row of report.totals) {
    if (y < margin + 35) newPage(false);
    for (const line of wrap(row.join(': '), usable, 10)) {
      draw(line, margin, y, 10);
      y -= 15;
    }
  }
  y -= 10;
  for (const line of wrap(report.note, usable, 8)) {
    if (y < margin + 30) newPage(false);
    draw(line, margin, y, 8);
    y -= 12;
  }
  const pages = pdf.getPages();
  pages.forEach((p, i) =>
    p.drawText(`${report.business} · ${report.currency}     Page ${i + 1} of ${pages.length}`, {
      x: margin,
      y: 20,
      font,
      size: 7,
      color: rgb(0.4, 0.45, 0.42),
    }),
  );
  return pdf.save();
}
