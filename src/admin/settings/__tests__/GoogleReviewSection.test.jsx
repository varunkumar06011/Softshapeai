import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

// vitest.config.js has no React plugin, so JSX compiles the classic way: the component needs `React` in scope.
globalThis.React = React;

// jsdom has no canvas drawing; a plain canvas stands in for the QR.
vi.mock('qrcode.react', () => ({
  QRCodeCanvas: ({ value }) => <canvas data-testid="qr" data-value={value} />,
}));

import GoogleReviewSection from '../GoogleReviewSection';

const LINK = 'https://g.page/r/CabcDEF123/review';

function setup(props = {}) {
  const onChange = vi.fn();
  render(
    <GoogleReviewSection
      value={{ url: LINK, enabled: true }}
      onChange={onChange}
      saved={undefined}
      slug="vgrand-lounge"
      outletName="Vgrand Lounge"
      inputClass="input"
      {...props}
    />,
  );
  return { onChange };
}

describe('GoogleReviewSection', () => {
  it('shows no QR until a link is saved with the page turned on', () => {
    setup();
    expect(screen.queryByTestId('qr')).toBeNull();
    expect(screen.getByText(/QR appears here after you save/)).toBeTruthy();
  });

  it('shows no QR when the saved setting is turned off', () => {
    setup({ saved: { url: LINK, enabled: false } });
    expect(screen.queryByTestId('qr')).toBeNull();
  });

  it('shows the QR for the outlet review page once saved and on', () => {
    setup({ saved: { url: LINK, enabled: true } });
    const qr = screen.getByTestId('qr');
    expect(qr.getAttribute('data-value')).toBe(`${window.location.origin}/review/vgrand-lounge`);
    expect(screen.getByRole('button', { name: /Download QR/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open page/ }).getAttribute('href')).toBe(`${window.location.origin}/review/vgrand-lounge`);
  });

  it('reports link and on/off changes to the settings page', () => {
    const { onChange } = setup({ value: { url: '', enabled: false } });
    fireEvent.change(screen.getByLabelText('Google review link'), { target: { value: LINK } });
    expect(onChange).toHaveBeenLastCalledWith({ url: LINK, enabled: false });
    fireEvent.click(screen.getByLabelText(/Show the review page to customers/));
    expect(onChange).toHaveBeenLastCalledWith({ url: '', enabled: true });
  });
});
