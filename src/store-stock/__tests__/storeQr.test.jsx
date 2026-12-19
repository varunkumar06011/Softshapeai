// QR labels: what a label holds, reading a scan back, and that the QR drawn into the label PDF still scans.
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { QRCodeSVG } from 'qrcode.react';
import jsQR from 'jsqr';
import { qrBase, itemQrValue, scanToItemId, qrRects, labelSlot, LABEL, LABELS_PER_PAGE, PUBLIC_SITE } from '../storeQr';

globalThis.React = React;

const loc = (href) => { const u = new URL(href); return { protocol: u.protocol, hostname: u.hostname, origin: u.origin }; };

describe('label link', () => {
  it('points at the site the labels were printed from, or the public site from an app shell / local preview', () => {
    expect(qrBase(loc('https://softshape.in/store/ABC'), false)).toBe('https://softshape.in');
    expect(qrBase(loc('capacitor://localhost/store'), false)).toBe(PUBLIC_SITE);
    expect(qrBase(loc('http://localhost:4173/store'), false)).toBe(PUBLIC_SITE);
    expect(qrBase(loc('http://localhost:5173/store'), true)).toBe('http://localhost:5173');
  });

  it('holds only the item id (no outlet code)', () => {
    expect(itemQrValue('cmabc123xyz', 'https://www.softshape.in')).toBe('https://www.softshape.in/store?item=cmabc123xyz');
  });
});

describe('reading a scan', () => {
  it('finds the item id in a label link from any of our hosts, with or without the outlet in the path', () => {
    expect(scanToItemId('https://www.softshape.in/store?item=cmabc123xyz')).toBe('cmabc123xyz');
    expect(scanToItemId('  https://softshape.in/store/ONG01?item=cmabc123xyz \n')).toBe('cmabc123xyz');
    expect(scanToItemId('http://localhost:5173/store?item=cm_ab-c123')).toBe('cm_ab-c123');
  });

  it('accepts a bare id (what a hand scanner may type) and refuses everything else', () => {
    expect(scanToItemId('cmabc123xyz')).toBe('cmabc123xyz');
    expect(scanToItemId('https://www.softshape.in/review/abc?item=cmabc123xyz')).toBeNull(); // not a store link
    expect(scanToItemId('https://www.softshape.in/store')).toBeNull(); // no item
    expect(scanToItemId('https://example.com/store?item=<script>')).toBeNull();
    expect(scanToItemId('mustard oil')).toBeNull();
    expect(scanToItemId('8901234567890 ')).toBe('8901234567890'); // looks like an id: the caller checks it is an item of this outlet
    expect(scanToItemId('')).toBeNull();
    expect(scanToItemId(null)).toBeNull();
  });
});

describe('QR drawn into the label PDF', () => {
  it('reads the modules from <QRCodeSVG> and they decode back to the label link', () => {
    const value = itemQrValue('cmz9k2p0q0001abcd1234efgh', 'https://www.softshape.in');
    const { container } = render(<QRCodeSVG data-qr="x" value={value} size={36} marginSize={2} level="M" />);
    const { n, rects } = qrRects(container.querySelector('svg[data-qr]'));
    expect(rects[0]).toEqual([2, 2, 7]); // top row of the top-left finder pattern, after the 2-module margin
    // paint the runs at 6 px per module, the way the PDF fills them, and scan the picture
    const px = 6, W = n * px, data = new Uint8ClampedArray(W * W * 4).fill(255);
    rects.forEach(([x, y, len]) => {
      for (let yy = y * px; yy < (y + 1) * px; yy++) {
        for (let xx = x * px; xx < (x + len) * px; xx++) { const o = (yy * W + xx) * 4; data[o] = data[o + 1] = data[o + 2] = 0; }
      }
    });
    expect(jsQR(data, W, W)?.data).toBe(value);
    cleanup();
  });

  it('refuses an element that is not a QR', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    expect(() => qrRects(svg)).toThrow('Could not draw the QR code.');
    expect(() => qrRects(undefined)).toThrow();
  });
});

describe('label sheet layout', () => {
  it('fills 3 × 7 labels per A4 page, left to right, top to bottom, inside the page', () => {
    expect(LABELS_PER_PAGE).toBe(21);
    expect(labelSlot(0)).toEqual({ page: 0, x: LABEL.left, y: LABEL.top });
    expect(labelSlot(1).x).toBeCloseTo(LABEL.left + LABEL.pitchX, 6);
    expect(labelSlot(3)).toEqual({ page: 0, x: LABEL.left, y: LABEL.top + LABEL.pitchY });
    const last = labelSlot(20);
    expect(last.page).toBe(0);
    expect(last.x + LABEL.w).toBeLessThanOrEqual(210);
    expect(last.y + LABEL.h).toBeLessThanOrEqual(297);
    expect(labelSlot(21)).toEqual({ page: 1, x: LABEL.left, y: LABEL.top });
  });
});
