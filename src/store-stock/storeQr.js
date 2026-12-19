// ─────────────────────────────────────────────────────────────────────────────
// storeQr.js — the fixed QR code of each store item, reading a scan back, and
// the printable label sheet.
// ─────────────────────────────────────────────────────────────────────────────
// A label's QR holds a link to /store?item=<item id>. The id never changes, so a
// printed label keeps working after the item is renamed or its unit changes.
//   - the portal's own scanner reads the id out of the link and opens that item
//   - the phone's camera app opens the link, which opens the portal on that item
//   - a USB / Bluetooth barcode scanner types the link, which the search box accepts
// The outlet code is NOT in the link: a label on a shelf does not open the store
// for someone who does not already know the Outlet ID.
// ─────────────────────────────────────────────────────────────────────────────

export const PUBLIC_SITE = 'https://www.softshape.in';

/** Where label links point. App shells and local previews are not public sites. */
export function qrBase(loc = window.location, dev = import.meta.env.DEV) {
  const { protocol, hostname, origin } = loc;
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
  if ((protocol === 'https:' || protocol === 'http:') && (!isLocal || dev)) return origin;
  return PUBLIC_SITE;
}

/** The text inside an item's QR. */
export const itemQrValue = (itemId, base = qrBase()) => `${base}/store?item=${encodeURIComponent(itemId)}`;

const ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
/**
 * The item id a scanned text points at: one of our label links (any host, so a label printed on
 * softshape.in also works on www.softshape.in), or a bare id. null for anything else.
 * The caller still checks that the id is an item of this outlet.
 */
export function scanToItemId(text) {
  const s = String(text ?? '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      const id = u.searchParams.get('item');
      return /^\/store(\/|$)/.test(u.pathname) && id && ID_RE.test(id) ? id : null;
    } catch {
      return null;
    }
  }
  return ID_RE.test(s) ? s : null;
}

/**
 * The dark modules of a QR drawn by qrcode.react's <QRCodeSVG>: its width in modules (`n`, margin
 * included) and the runs to fill as [x, y, length]. Used to draw the QR as vector shapes in the PDF,
 * so it prints sharp at any size.
 */
export function qrRects(svg) {
  const n = Number(String(svg?.getAttribute('viewBox') || '').trim().split(/\s+/)[2]);
  const paths = svg ? svg.querySelectorAll('path') : [];
  const d = paths.length ? paths[paths.length - 1].getAttribute('d') || '' : '';
  const rects = [];
  const re = /M(\d+)[ ,](\d+) ?h(\d+)v1H\d+z/g;
  let m;
  while ((m = re.exec(d))) rects.push([+m[1], +m[2], +m[3]]);
  if (!(n > 0) || !rects.length) throw new Error('Could not draw the QR code.');
  return { n, rects };
}

// ── label sheet ──────────────────────────────────────────────────────────────
// A4 sticker sheet with 3 × 7 labels of 63.5 × 38.1 mm (the common "21 per sheet" size).
// On plain paper the faint border is the line to cut along.
export const LABEL = { cols: 3, rows: 7, w: 63.5, h: 38.1, left: 7.21, top: 15.15, pitchX: 66.04, pitchY: 38.1 };
export const LABELS_PER_PAGE = LABEL.cols * LABEL.rows;
const QR_MM = 28;
const PX_PER_MM = 300 / 25.4; // text is drawn at 300 dpi
const FONT = "'Plus Jakarta Sans', 'Inter', 'Roboto', 'Helvetica', 'Arial', sans-serif";

/** Splits text into lines no wider than `max` px (long words are broken). */
function wrap(g, text, max) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width <= max) { line = next; continue; }
    if (line) lines.push(line);
    let rest = word;
    while (g.measureText(rest).width > max && rest.length > 1) {
      let k = rest.length - 1;
      while (k > 1 && g.measureText(rest.slice(0, k)).width > max) k--;
      lines.push(rest.slice(0, k));
      rest = rest.slice(k);
    }
    line = rest;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * The words on a label, drawn on a canvas with the browser's own fonts, so names in any script
 * (Telugu, Hindi…) print correctly. Returns a PNG data URL.
 */
function labelText({ name, unit }, outletName, wMm, hMm) {
  const c = document.createElement('canvas');
  c.width = Math.round(wMm * PX_PER_MM);
  c.height = Math.round(hMm * PX_PER_MM);
  const g = c.getContext('2d');
  if (!g) throw new Error('This browser cannot draw the labels.');
  const W = c.width, H = c.height;
  g.textBaseline = 'top';
  g.fillStyle = '#111111';
  // the biggest name size that fits in three lines
  let size = 52, lines;
  for (; size >= 28; size -= 2) {
    g.font = `800 ${size}px ${FONT}`;
    lines = wrap(g, name, W);
    if (lines.length <= 3) break;
  }
  if (lines.length > 3) { lines = lines.slice(0, 3); lines[2] = lines[2].replace(/.$/, '…'); }
  let y = 0;
  lines.forEach((l) => { g.fillText(l, 0, y); y += size * 1.12; });
  g.font = `700 30px ${FONT}`;
  g.fillStyle = '#444444';
  g.fillText(`Unit: ${unit}`, 0, y + 10);
  // footer: outlet name, then what the QR is for
  g.fillStyle = '#888888';
  g.font = `600 22px ${FONT}`;
  g.fillText('Scan: issue / purchase', 0, H - 26);
  if (outletName) {
    g.font = `700 24px ${FONT}`;
    const o = wrap(g, outletName, W)[0] || '';
    g.fillText(o, 0, H - 58);
  }
  return c.toDataURL('image/png');
}

/** Where label `i` (0-based) sits: page index and top-left corner in mm. */
export function labelSlot(i) {
  const k = i % LABELS_PER_PAGE;
  return {
    page: Math.floor(i / LABELS_PER_PAGE),
    x: LABEL.left + (k % LABEL.cols) * LABEL.pitchX,
    y: LABEL.top + Math.floor(k / LABEL.cols) * LABEL.pitchY,
  };
}

/**
 * Builds the A4 label PDF. `labels` is the list to print, copies already repeated:
 * [{ name, unit, qr: { n, rects } }]. `skip` leaves the first stickers of a part-used sheet empty.
 * Returns the jsPDF document.
 */
export async function labelsPdf(labels, outletName, { skip = 0 } = {}) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  doc.setProperties({ title: `${outletName || 'Store'} — QR labels` });
  // ask the PDF viewer to print at actual size: "fit to page" shrinks the sheet and the labels miss the stickers
  doc.viewerPreferences({ PrintScaling: 'None' });
  const textW = LABEL.w - 3 - QR_MM - 2 - 2.5, textH = LABEL.h - 6;
  const texts = new Map(); // one drawing per item, reused for its copies
  labels.forEach((lb, j) => {
    const i = j + skip, { page, x, y } = labelSlot(i);
    if (page > 0 && i % LABELS_PER_PAGE === 0) doc.addPage();
    doc.setDrawColor(225);
    doc.setLineWidth(0.1);
    doc.roundedRect(x, y, LABEL.w, LABEL.h, 2, 2, 'S');
    // QR as filled rectangles (a hair of overlap so no seams show between modules)
    const qx = x + 3, qy = y + (LABEL.h - QR_MM) / 2, m = QR_MM / lb.qr.n;
    doc.setFillColor(0, 0, 0);
    lb.qr.rects.forEach(([cx, cy, len]) => doc.rect(qx + cx * m, qy + cy * m, len * m + 0.02, m + 0.02, 'F'));
    const key = `${lb.name}\u0000${lb.unit}`;
    if (!texts.has(key)) texts.set(key, { src: labelText(lb, outletName, textW, textH), alias: `label-text-${texts.size}` });
    const t = texts.get(key);
    doc.addImage(t.src, 'PNG', qx + QR_MM + 2, y + 3, textW, textH, t.alias, 'FAST');
  });
  return doc;
}
