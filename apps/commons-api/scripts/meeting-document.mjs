// Run Studio's renderer in an empty offline browser, never the user's tab.
import { Unzip, UnzipInflate } from 'fflate';
import * as XLSX from 'xlsx';
import { powerpointPreview } from '../../commons-app/lib/tools/powerpoint';
import { meetingFrame } from '../../commons-app/lib/meeting-frame';

function workbookPages(bytes) {
  // Enforce archive bounds before handing any bytes to the workbook reader.
  let entries = 0, total = 0;
  const zip = new Unzip(file => {
    if (++entries > 1000 || file.originalSize > 12_000_000) throw Error();
    file.ondata = (err, data) => {
      if (err || (total += data.length) > 24_000_000) throw Error();
    };
    file.start();
  });
  zip.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 4096) zip.push(bytes.subarray(i, i + 4096));
  zip.push(new Uint8Array(0), true);
  if (!entries) throw Error();
  const book = XLSX.read(bytes, { type: 'array', cellStyles: true, cellFormula: false, cellHTML: false, sheetRows: 500 });
  const pages = [];
  for (let i = 0; i < book.SheetNames.length; i++) {
    if (book.Workbook?.Sheets?.[i]?.Hidden) continue;
    const name = book.SheetNames[i];
    const sheet = book.Sheets[name];
    if (!sheet?.['!ref']) continue;
    const { s, e } = XLSX.utils.decode_range(sheet['!ref']);
    if (e.c > 59 || e.r > 499 || s.c < 0 || s.r < 0) throw Error();
    const rows = [];
    for (let r = s.r; r <= e.r; r++) {
      if (sheet['!rows']?.[r]?.hidden) continue;
      const row = [];
      for (let c = s.c; c <= e.c; c++) {
        if (sheet['!cols']?.[c]?.hidden) continue;
        const cell = sheet[XLSX.utils.encode_cell({ r, c })];
        row.push(String(cell?.w ?? '').slice(0, 120));
      }
      if (row.some(Boolean)) rows.push(row);
    }
    if (!rows.length) continue;
    for (let c = 0; c < rows[0].length; c += 5) {
      for (let r = 1; r < Math.max(2, rows.length); r += 8) {
        pages.push({ title: name + ' · ' + (pages.length + 1),
          rows: [rows[0], ...rows.slice(r, r + 8)].map(row => row.slice(c, c + 5)) });
        if (pages.length >= 100) return pages;
      }
    }
  }
  return pages;
}

window.renderSlide = async (kind, base64, page) => {
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  const pages = kind === 'pptx' ? await powerpointPreview(new Response(bytes)) : workbookPages(bytes);
  if (!pages[page - 1]) return null;
  const frame = await meetingFrame(pages[page - 1], new AbortController().signal);
  return { jpeg: frame.split(',')[1], count: pages.length };
};
