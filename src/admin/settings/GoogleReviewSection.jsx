// ─────────────────────────────────────────────────────────────────────────────
// GoogleReviewSection — Admin → Settings → "Google Reviews"
// ─────────────────────────────────────────────────────────────────────────────
// The owner pastes the outlet's Google review link (Business Profile → Read
// reviews → Get more reviews / Ask for reviews) and turns the review page on.
// Once saved, this shows the QR for table cards: it opens /review/<slug>,
// where customers pick a suggested review, copy it and post it on Google.
// Saved in enabledModules.googleReview = { url, enabled } via
// PATCH /api/restaurant/profile (the parent's Save button).
// ─────────────────────────────────────────────────────────────────────────────

import { useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Download, ExternalLink } from 'lucide-react';

const PUBLIC_SITE = 'https://www.softshape.in';

/** Where customers open the review page. App shells (desktop / Android) are not public sites. */
function reviewPageBase() {
  const { protocol, hostname, origin } = window.location;
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
  if ((protocol === 'https:' || protocol === 'http:') && (!isLocal || import.meta.env.DEV)) return origin;
  return PUBLIC_SITE;
}

export default function GoogleReviewSection({ value, onChange, saved, slug, outletName, inputClass }) {
  const qrWrapRef = useRef(null);
  const pageUrl = slug ? `${reviewPageBase()}/review/${encodeURIComponent(slug)}` : '';
  const live = Boolean(saved?.enabled && saved?.url && pageUrl);

  const downloadQr = () => {
    const qr = qrWrapRef.current?.querySelector('canvas');
    if (!qr) return;
    const size = 600;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size + 120;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(qr, 0, 0, size, size);
    ctx.fillStyle = '#1a1a1a';
    ctx.textAlign = 'center';
    ctx.font = 'bold 30px Inter, sans-serif';
    ctx.fillText('Loved your meal? Review us on Google', size / 2, size + 50);
    ctx.font = '24px Inter, sans-serif';
    ctx.fillText(outletName || '', size / 2, size + 90);
    const link = document.createElement('a');
    link.download = `google-review-qr-${slug}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-gray-500">
        Customers scan a QR on the table card, pick a suggested review, and post it on your Google page.
        Get your link in your <b>Google Business Profile → Read reviews → Get more reviews</b> (or <b>Ask for reviews</b>) → Copy link.
      </p>

      <div>
        <label htmlFor="google-review-url" className="block text-xs font-bold text-gray-600 mb-1">Google review link</label>
        <input
          id="google-review-url"
          className={inputClass}
          value={value.url}
          onChange={(e) => onChange({ ...value, url: e.target.value })}
          placeholder="https://g.page/r/…/review"
          maxLength={500}
          inputMode="url"
        />
      </div>

      <label className="flex items-center gap-2 text-sm text-gray-800">
        <input
          type="checkbox"
          checked={value.enabled}
          onChange={(e) => onChange({ ...value, enabled: e.target.checked })}
          className="h-4 w-4 accent-[#E53935]"
        />
        Show the review page to customers
      </label>

      {live ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4 sm:flex-row sm:items-center">
          <div ref={qrWrapRef} className="rounded-lg bg-white p-2">
            <QRCodeCanvas value={pageUrl} size={600} style={{ width: 128, height: 128 }} level="M" />
          </div>
          <div className="space-y-2 text-sm">
            <p className="text-gray-700">Print this QR on table cards. It opens:</p>
            <p className="break-all font-mono text-xs text-gray-600">{pageUrl}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={downloadQr} className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-2 text-xs font-bold text-white">
                <Download size={14} /> Download QR
              </button>
              <a href={pageUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-xs font-bold text-gray-700">
                <ExternalLink size={14} /> Open page
              </a>
            </div>
          </div>
        </div>
      ) : (
        <p className="text-xs text-gray-400">The QR appears here after you save a link with the review page turned on.</p>
      )}
    </div>
  );
}
