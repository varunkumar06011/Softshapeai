// StoreScan.jsx — scan an item's QR label (or search the item) to issue or buy it, and print QR labels.
import { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Flashlight } from 'lucide-react';
import { useStore } from './storeContext';
import { Sheet, Field, Btn, ErrorText, Label, inputCls } from './ui';
import { UNITS, unitSym, fq } from './storeEngine';
import { itemQrValue, qrBase, qrRects, labelsPdf, scanToItemId, LABELS_PER_PAGE } from './storeQr';
import { download } from './storeExport';

const matchWords = (q) => q.trim().toLowerCase().split(/\s+/).filter(Boolean);
const itemHay = (i) => `${i.name} ${UNITS[i.unit]?.l || i.unit} ${unitSym(i)}`.toLowerCase();

// ── camera QR reader ─────────────────────────────────────────────────────────
const CAMERA_ERR = {
  NotAllowedError: 'Camera permission was refused. Allow the camera for this site in the browser settings, or search the item below.',
  SecurityError: 'Camera permission was refused. Allow the camera for this site in the browser settings, or search the item below.',
  NotFoundError: 'No camera found on this device. Search the item below.',
  OverconstrainedError: 'No camera found on this device. Search the item below.',
  NotReadableError: 'The camera is in use by another app. Close it and try again, or search the item below.',
};

/** Returns decode(video) → text | null. Uses the browser's own QR reader where there is one (Chrome on Android), else jsQR. */
async function makeDecoder() {
  if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      if (formats.includes('qr_code')) {
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        return async (v) => (await det.detect(v))[0]?.rawValue || null;
      }
    } catch { /* fall back to jsQR */ }
  }
  const jsQR = (await import('jsqr')).default;
  const c = document.createElement('canvas');
  const g = c.getContext('2d', { willReadFrequently: true });
  return async (v) => {
    const w = v.videoWidth, h = v.videoHeight;
    if (!w || !h || !g) return null;
    const k = Math.min(1, 800 / Math.max(w, h));
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    g.drawImage(v, 0, 0, c.width, c.height);
    const img = g.getImageData(0, 0, c.width, c.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data || null;
  };
}

/** Live camera view that calls onScan(text) for every QR it reads (several times a second while one is in view). */
export function QrScanner({ onScan }) {
  const videoRef = useRef(null), trackRef = useRef(null), onScanRef = useRef(onScan);
  const [state, setState] = useState('starting'); // starting | live | error
  const [err, setErr] = useState('');
  const [torch, setTorch] = useState(null); // null: the camera has no light
  useEffect(() => { onScanRef.current = onScan; });

  useEffect(() => {
    let stream = null, stopped = false, timer = 0;
    const fail = (msg) => { if (!stopped) { setErr(msg); setState('error'); } };
    const start = async () => {
      await Promise.resolve();
      if (!navigator.mediaDevices?.getUserMedia) {
        fail(window.isSecureContext === false ? 'The camera only works on a secure (https) page. Search the item below.' : 'This browser cannot open the camera. Search the item below.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      } catch (e) {
        fail(CAMERA_ERR[e?.name] || 'Could not open the camera. Search the item below.');
        return;
      }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
      const v = videoRef.current;
      v.srcObject = stream;
      try { await v.play(); } catch { /* muted + playsInline normally plays */ }
      const track = stream.getVideoTracks()[0];
      trackRef.current = track;
      if (track?.getCapabilities?.().torch) setTorch(false);
      let decode;
      try { decode = await makeDecoder(); } catch { fail('The scanner could not load. Check the internet, or search the item below.'); return; }
      if (stopped) return;
      setState('live');
      const tick = async () => {
        if (stopped) return;
        let text = null;
        try { if (v.readyState >= 2) text = await decode(v); } catch { /* frame not ready yet */ }
        if (stopped) return;
        if (text) onScanRef.current(text);
        timer = setTimeout(tick, 180);
      };
      tick();
    };
    start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      trackRef.current = null;
    };
  }, []);

  const toggleTorch = async () => {
    const t = trackRef.current;
    if (!t) return;
    try { await t.applyConstraints({ advanced: [{ torch: !torch }] }); setTorch(!torch); } catch { setTorch(null); }
  };

  return (
    <div>
      <div className={`relative overflow-hidden rounded-[24px] bg-gray-900 ${state === 'error' ? 'hidden' : ''}`}>
        <video ref={videoRef} muted playsInline autoPlay aria-label="Camera" className="block aspect-[4/3] w-full object-cover" />
        {state === 'live' ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="aspect-square h-[64%] rounded-3xl border-4 border-white/90 shadow-[0_0_0_2000px_rgba(0,0,0,0.28)]" />
          </div>
        ) : (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-[13px] font-bold text-white/80">Opening the camera…</p>
        )}
        {torch !== null && (
          <button type="button" onClick={toggleTorch} aria-pressed={torch} aria-label="Torch"
            className={`absolute bottom-3 right-3 flex h-11 w-11 items-center justify-center rounded-2xl transition-all active:scale-90 ${torch ? 'bg-amber-300 text-gray-900' : 'bg-black/50 text-white'}`}>
            <Flashlight size={18} />
          </button>
        )}
      </div>
      {state === 'error' && <p role="alert" className="rounded-[24px] border-2 border-dashed border-gray-200 p-5 text-center text-[13px] font-bold text-gray-500">{err}</p>}
    </div>
  );
}

// ── scan or search → issue / purchase ────────────────────────────────────────
const MODES = [['issue', 'Issue', 'take out (−)'], ['purchase', 'Purchase', 'bring in (+)']];

/** The quick-entry sheet: choose Issue or Purchase, then scan the item's QR or search it.
 *  `after`: the item just saved with "Save & scan next"; its label, if still in front of the camera, is ignored for a moment. */
export function ScanSheet({ mode: initial, after }) {
  const { book, close, openSheet, recall, remember } = useStore();
  const [openedAt] = useState(() => Date.now());
  const [mode, setMode] = useState(() => initial || recall().mode || 'issue');
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const last = useRef({ text: '', at: 0 });
  const words = matchWords(q);
  const list = words.length ? book.items.filter((i) => words.every((w) => itemHay(i).includes(w))) : [];

  const go = (itemId) => { remember({ mode }); openSheet(mode, { itemId, quick: true }); };
  const onScan = (text) => {
    const id = scanToItemId(text);
    if (id && id === after && Date.now() - openedAt < 2500) return;
    if (id && book.itemById[id]) {
      try { navigator.vibrate?.(60); } catch { /* not on every phone */ }
      go(id);
      return;
    }
    const now = Date.now();
    if (text === last.current.text && now - last.current.at < 3000) return; // the same wrong label, still in view
    last.current = { text, at: now };
    setMsg(id ? 'This label is not for an item in this store. It may be from another outlet, or the item was deleted.' : 'This is not a Store Stock label. Print labels from Stock → QR labels.');
  };
  // a USB / Bluetooth barcode scanner types the label's link into the search box and presses Enter
  const enter = () => {
    if (list.length === 1) { go(list[0].id); return; }
    const id = scanToItemId(q);
    if (id && book.itemById[id]) { go(id); return; }
    if (id || /^https?:\/\//i.test(q.trim())) setMsg('This label is not for an item in this store.');
  };
  const pick = (m) => { setMode(m); remember({ mode: m }); };

  return (
    <Sheet title="Scan item" onClose={close}>
      <div className="grid grid-cols-2 gap-2.5">
        {MODES.map(([k, t, s]) => (
          <button key={k} type="button" aria-pressed={mode === k} onClick={() => pick(k)}
            className={`min-h-14 rounded-2xl border-2 px-2 py-2 transition-all active:scale-95 ${mode === k ? 'border-[#B71C1C] bg-[#B71C1C] text-white' : 'border-gray-100 bg-gray-50 text-gray-700 hover:border-[#E53935]'}`}>
            <span className="block text-[13px] font-black uppercase tracking-wide">{t}</span>
            <span className="block text-[11px] font-bold opacity-80">{s}</span>
          </button>
        ))}
      </div>
      <QrScanner onScan={onScan} />
      <p className="px-1 text-[12px] font-bold text-gray-400">
        {mode === 'issue' ? 'Point the camera at the item’s QR label, then enter how much is going out.' : 'Point the camera at the item’s QR label, then enter how much came in and its rate.'}
      </p>
      <ErrorText>{msg}</ErrorText>
      <div>
        <Label>No label? Search the item</Label>
        <input value={q} onChange={(e) => { setQ(e.target.value); setMsg(''); }} onKeyDown={(e) => e.key === 'Enter' && enter()}
          type="search" placeholder="e.g. mustard oil, onion" aria-label="Search item to scan" className={inputCls} autoComplete="off" />
      </div>
      {list.length > 0 && (
        <div className="space-y-2">
          {list.slice(0, 12).map((it) => (
            <button key={it.id} type="button" onClick={() => go(it.id)}
              className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border-2 border-gray-100 bg-white px-4 py-2.5 text-left transition-all hover:border-[#E53935] active:scale-[0.99]">
              <span className="text-[14px] font-black text-gray-900">{it.name}</span>
              <span className="whitespace-nowrap font-mono text-[13px] text-gray-500">{fq(book.bal(it.id).q)} {unitSym(it)}</span>
            </button>
          ))}
          {list.length > 12 && <p className="px-1 text-[12px] font-bold text-gray-400">Showing 12 of {list.length}. Type more of the name.</p>}
        </div>
      )}
      {words.length > 0 && !list.length && !/^https?:\/\//i.test(q.trim()) && <p className="px-1 text-[12px] font-bold text-gray-400">No item matches “{q.trim()}”.</p>}
    </Sheet>
  );
}

// ── QR labels ────────────────────────────────────────────────────────────────
/** Pick items and download an A4 sheet of QR labels (21 per page). `itemIds` preselects; otherwise every item is selected. */
export function LabelsSheet({ itemIds }) {
  const { book, close, outlet, notify } = useStore();
  const [sel, setSel] = useState(() => new Set(itemIds?.length ? itemIds : book.items.map((i) => i.id)));
  const [q, setQ] = useState(''), [copies, setCopies] = useState('1'), [start, setStart] = useState('1');
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const box = useRef(null);
  const base = useMemo(() => qrBase(), []);
  const words = matchWords(q);
  const chosen = book.items.filter((i) => sel.has(i.id));
  const n = Math.min(10, Math.max(1, parseInt(copies, 10) || 1));
  const skip = Math.min(LABELS_PER_PAGE, Math.max(1, parseInt(start, 10) || 1)) - 1;
  const total = chosen.length * n, pages = Math.ceil((skip + total) / LABELS_PER_PAGE);
  const first = chosen[0];
  const toggle = (id) => setSel((s) => { const x = new Set(s); if (x.has(id)) x.delete(id); else x.add(id); return x; });

  const make = async () => {
    setErr('');
    if (!chosen.length) { setErr('Select at least one item.'); return; }
    setBusy(true);
    try {
      const svgs = new Map([...box.current.querySelectorAll('svg[data-qr]')].map((s) => [s.getAttribute('data-qr'), s]));
      const labels = [];
      chosen.forEach((it) => {
        const qr = qrRects(svgs.get(it.id));
        for (let c = 0; c < n; c++) labels.push({ name: it.name, unit: UNITS[it.unit]?.s || it.unit, qr });
      });
      const doc = await labelsPdf(labels, outlet?.name, { skip });
      download(`qr-labels-${(outlet?.name || 'store').replace(/\W+/g, '-')}${chosen.length === 1 ? '-' + chosen[0].name.replace(/\W+/g, '-') : ''}.pdf`, doc.output('blob'));
      notify(`${total} label${total === 1 ? '' : 's'} downloaded`);
    } catch (e) {
      setErr(e.message || 'Could not make the labels.');
    } finally { setBusy(false); }
  };

  return (
    <Sheet title="QR labels" onClose={close}>
      <p className="px-1 text-[12px] font-bold text-gray-400">
        Each item has its own QR code that never changes, even if the item is renamed. Stick the label on the shelf, bin or tin.
        Scanning it (Stock → Scan to issue / Scan to purchase, or the phone camera) opens that item.
      </p>
      {first && (
        <div className="mx-auto flex aspect-[63.5/38.1] w-full max-w-[320px] items-center gap-3 rounded-2xl border border-gray-200 bg-white p-3" aria-label="Label preview">
          <QRCodeSVG value={itemQrValue(first.id, base)} size={112} marginSize={2} level="M" className="h-[86%] w-auto shrink-0" />
          <div className="flex h-full min-w-0 flex-col py-1">
            <p className="line-clamp-3 break-words text-[15px] font-black leading-tight text-gray-900">{first.name}</p>
            <p className="mt-1 text-[11px] font-bold text-gray-500">Unit: {unitSym(first)}</p>
            <p className="mt-auto truncate text-[10px] font-bold text-gray-400">{outlet?.name}</p>
          </div>
        </div>
      )}
      {book.items.length > 6 && (
        <input value={q} onChange={(e) => setQ(e.target.value)} type="search" placeholder="Search items" aria-label="Search labels" className={inputCls} autoComplete="off" />
      )}
      <div className="flex items-center justify-between gap-2 px-1 text-[12px] font-bold text-gray-500">
        <span><b className="text-gray-900">{chosen.length}</b> of {book.items.length} selected</span>
        <span className="flex gap-4">
          <button type="button" className="py-1 text-[11px] font-black uppercase tracking-wider text-gray-900" onClick={() => setSel(new Set(book.items.map((i) => i.id)))}>All</button>
          <button type="button" className="py-1 text-[11px] font-black uppercase tracking-wider text-[#B71C1C]" onClick={() => setSel(new Set())}>None</button>
        </span>
      </div>
      <div ref={box} className="max-h-[34vh] space-y-1.5 overflow-y-auto rounded-2xl border border-gray-100 p-1.5">
        {book.items.map((it) => (
          <label key={it.id} className={`flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-1.5 hover:bg-gray-50 ${words.length && !words.every((w) => itemHay(it).includes(w)) ? 'hidden' : ''}`}>
            <input type="checkbox" checked={sel.has(it.id)} onChange={() => toggle(it.id)} className="h-5 w-5 shrink-0 accent-[#B71C1C]" />
            <QRCodeSVG data-qr={it.id} value={itemQrValue(it.id, base)} size={36} marginSize={2} level="M" className="shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-[14px] font-bold text-gray-900">{it.name}</span>
            <span className="text-[11px] font-bold text-gray-400">{unitSym(it)}</span>
          </label>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Copies of each">
          <input type="number" inputMode="numeric" min="1" max="10" step="1" value={copies} onChange={(e) => setCopies(e.target.value)} className={inputCls} />
        </Field>
        <Field label="Start at sticker no.">
          <input type="number" inputMode="numeric" min="1" max={LABELS_PER_PAGE} step="1" value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} />
        </Field>
      </div>
      <p className="px-1 text-[12px] font-bold text-gray-400">
        {total ? `${total} label${total === 1 ? '' : 's'} on ${pages} A4 page${pages === 1 ? '' : 's'}${skip ? `, starting at sticker ${skip + 1} (stickers are numbered left to right, top to bottom)` : ''}` : 'No labels selected'} · fits 21-per-sheet sticker paper (63.5 × 38.1 mm); on a part-used sheet, set the first empty sticker. Or print on plain paper and cut along the faint lines. Print at 100% / actual size, not “fit to page”.
      </p>
      <ErrorText>{err}</ErrorText>
      <Btn className="w-full" disabled={busy || !chosen.length} onClick={make}>{busy ? 'Preparing…' : 'Download labels (PDF)'}</Btn>
    </Sheet>
  );
}
