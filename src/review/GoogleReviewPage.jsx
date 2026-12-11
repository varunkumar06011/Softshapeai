// ─────────────────────────────────────────────────────────────────────────────
// GoogleReviewPage — /review/:slug (public, no login)
// ─────────────────────────────────────────────────────────────────────────────
// The page behind the review QR on table cards. Shows a few suggested reviews
// the customer can pick and edit (or write their own), then one button copies
// the text and opens the restaurant's official Google review box, where the
// customer pastes it, picks the stars and posts it themselves. Nothing is
// posted by Softshape: Google offers no way to do that.
// Data: GET /api/public/review/:slug → { name, reviewUrl, dishes }.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Check, Copy, ExternalLink, PencilLine, Star } from 'lucide-react';
import { apiFetch } from '../services/apiConfig';
import { buildReviewSuggestions } from './reviewSuggestions';

/** Copies text; returns true when it worked. Falls back for older / in-app browsers. */
async function copyText(text, textarea) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall back below */ }
  try {
    if (!textarea) return false;
    textarea.focus();
    textarea.select();
    return document.execCommand('copy');
  } catch {
    return false;
  }
}

export default function GoogleReviewPage() {
  const { slug } = useParams();
  const [state, setState] = useState({ loading: true, error: null, data: null });
  const [selected, setSelected] = useState(0); // index into suggestions, -1 = write my own
  const [customText, setCustomText] = useState(null); // null = the picked suggestion, unedited
  const [copyFailed, setCopyFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const textareaRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch(`/api/public/review/${encodeURIComponent(slug || '')}`)
      .then((data) => { if (!cancelled) setState({ loading: false, error: null, data }); })
      .catch(() => { if (!cancelled) setState({ loading: false, error: 'not-available', data: null }); });
    return () => { cancelled = true; };
  }, [slug]);

  const suggestions = useMemo(
    () => (state.data ? buildReviewSuggestions({ name: state.data.name, dishes: state.data.dishes }) : []),
    [state.data],
  );

  const text = customText ?? (selected >= 0 ? suggestions[selected] || '' : '');

  const pick = (index) => {
    setSelected(index);
    setCustomText(index >= 0 ? null : '');
    setCopyFailed(false);
    setCopied(false);
  };

  const reviewUrl = state.data?.reviewUrl;

  const handleContinue = async () => {
    if (!reviewUrl) return;
    const value = text.trim();
    if (value) {
      const ok = await copyText(value, textareaRef.current);
      if (!ok) {
        setCopyFailed(true);
        return;
      }
      setCopied(true);
    }
    window.location.href = reviewUrl;
  };

  if (state.loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="h-8 w-8 rounded-full border-2 border-gray-300 border-t-[#E53935] animate-spin" aria-label="Loading" />
      </div>
    );
  }

  if (state.error || !state.data) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center px-6 text-center">
        <p className="text-gray-600">Reviews are not available for this restaurant right now.</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <main className="mx-auto max-w-md px-4 pb-10 pt-8">
        <div className="text-center">
          <div className="mx-auto mb-3 flex justify-center gap-1 text-amber-400" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => <Star key={i} size={22} fill="currentColor" />)}
          </div>
          <h1 className="text-xl font-bold text-gray-900">How was your visit to {state.data.name}?</h1>
          <p className="mt-1 text-sm text-gray-600">Pick a review below and change it however you like, or write your own.</p>
        </div>

        <div className="mt-6 space-y-2" role="radiogroup" aria-label="Suggested reviews">
          {suggestions.map((s, i) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={selected === i}
              onClick={() => pick(i)}
              className={`w-full rounded-xl border px-4 py-3 text-left text-sm transition-colors ${
                selected === i ? 'border-[#E53935] bg-red-50 text-gray-900' : 'border-gray-200 bg-white text-gray-700'
              }`}
            >
              {s}
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={selected === -1}
            onClick={() => pick(-1)}
            className={`flex w-full items-center gap-2 rounded-xl border px-4 py-3 text-left text-sm transition-colors ${
              selected === -1 ? 'border-[#E53935] bg-red-50 text-gray-900' : 'border-gray-200 bg-white text-gray-700'
            }`}
          >
            <PencilLine size={16} /> Write my own
          </button>
        </div>

        <label htmlFor="review-text" className="mt-5 block text-sm font-semibold text-gray-800">Your review</label>
        <textarea
          id="review-text"
          ref={textareaRef}
          value={text}
          onChange={(e) => { setCustomText(e.target.value); setCopyFailed(false); setCopied(false); }}
          rows={4}
          maxLength={1000}
          placeholder="Write about your visit…"
          className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 focus:border-[#E53935] focus:outline-none"
        />

        <button
          type="button"
          onClick={handleContinue}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#E53935] px-4 py-3.5 text-base font-bold text-white active:bg-[#B71C1C]"
        >
          {text.trim() ? (copied ? <Check size={18} /> : <Copy size={18} />) : <ExternalLink size={18} />}
          {text.trim() ? 'Copy & open Google' : 'Open Google'}
        </button>

        {copyFailed && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
            Couldn't copy automatically. Press and hold the text above, tap <b>Copy</b>, then{' '}
            <a href={reviewUrl} className="font-semibold underline">open Google</a>.
          </div>
        )}

        <ol className="mt-6 space-y-1 text-sm text-gray-600">
          <li>1. Tap the button. Your review is copied and Google opens.</li>
          <li>2. Choose your stars.</li>
          <li>3. Press and hold in the review box, tap <b>Paste</b>, then <b>Post</b>.</li>
        </ol>
      </main>
    </div>
  );
}
