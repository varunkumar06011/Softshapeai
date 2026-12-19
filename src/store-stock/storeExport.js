// storeExport.js — Excel and PDF downloads for the Store Stock reports.
// Libraries are loaded on demand so the portal opens fast.
import { fd } from './storeEngine';

export function download(filename, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const stamp = (from, to) => (from === to ? from : `${from}_to_${to}`);
const fileBase = (kind, outletName, from, to) => `${kind}-${(outletName || 'outlet').replace(/\W+/g, '-')}-${stamp(from, to)}`;
const cell = (v) => (typeof v === 'number' ? (Math.round(v * 100) / 100).toLocaleString('en-IN') : v);

/** `registers: true` gives only the purchase and issue registers (the Reports → Purchases & issues view). */
export async function exportExcel(book, from, to, outletName, { registers = false } = {}) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const add = (name, t) => {
    const rows = [t.head, ...t.body];
    if (t.foot) rows.push(t.foot);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  };
  if (registers) {
    add('Purchases', book.tPurchases(from, to));
    add('Issues', book.tIssues(from, to));
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    download(`${fileBase('store-purchases-issues', outletName, from, to)}.xlsx`, new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    return;
  }
  const Rp = book.buildReports(from, to);
  add('Stock Movement', book.tStock(Rp));
  add('Purchase Prices', book.tPrice(Rp));
  add('Consumption', book.tCons(Rp));
  add('Dept Summary', book.tDeptValue(Rp));
  add('Price History', book.tHistory());
  add('Purchases', book.tPurchases(from, to));
  add('Issues', book.tIssues(from, to));
  add('Ledger', book.tLedger(from, to));
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  download(`${fileBase('store-report', outletName, from, to)}.xlsx`,
    new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}

export async function exportPdf(book, from, to, outletName, { registers = false } = {}) {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  let y = 40;
  const section = (name, t) => {
    if (y > 480) { doc.addPage(); y = 40; }
    doc.setFontSize(12); doc.setTextColor(20); doc.text(name, 30, y);
    const body = t.body.map((r) => r.map(cell));
    if (t.foot) body.push(t.foot.map(cell));
    autoTable(doc, { head: [t.head], body, startY: y + 8, theme: 'grid', styles: { fontSize: 7, cellPadding: 3 }, headStyles: { fillColor: [183, 28, 28] }, margin: { left: 30, right: 30 } });
    y = doc.lastAutoTable.finalY + 26;
  };
  const when = from === to ? fd(from) : fd(from) + ' to ' + fd(to);
  doc.setFontSize(16);
  if (registers) {
    const P = book.tPurchases(from, to), I = book.tIssues(from, to);
    doc.text(`${outletName || 'Store'} · purchases and issues: ${when}`, 30, y);
    y += 24;
    section(`Purchases (${P.body.length}) · total Rs ${cell(P.total)}`, P);
    section(`Issues (${I.body.length}) · total value Rs ${cell(I.total)}`, I);
    download(`${fileBase('store-purchases-issues', outletName, from, to)}.pdf`, doc.output('blob'));
    return;
  }
  const Rp = book.buildReports(from, to);
  doc.text(`${outletName || 'Store'} · store report: ${when}`, 30, y);
  y += 24;
  section('1. Inventory and stock movement', book.tStock(Rp));
  doc.addPage(); y = 40;
  section('2a. Purchase price analysis', book.tPrice(Rp));
  section('2b. Consumption by department', book.tCons(Rp));
  section('Department summary', book.tDeptValue(Rp));
  doc.addPage(); y = 40;
  const P = book.tPurchases(from, to), I = book.tIssues(from, to);
  section(`3a. Purchases (${P.body.length}) · total Rs ${cell(P.total)}`, P);
  section(`3b. Issues (${I.body.length}) · total value Rs ${cell(I.total)}`, I);
  const adj = book.tLedger(from, to);
  adj.body = adj.body.filter((r) => r[4] === 'Adjust' || r[4] === 'Correction');
  if (adj.body.length) section('Adjustments and corrections', adj);
  download(`${fileBase('store-report', outletName, from, to)}.pdf`, doc.output('blob'));
}
