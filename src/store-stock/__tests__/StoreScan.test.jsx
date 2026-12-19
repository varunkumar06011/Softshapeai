// Scan item → issue / purchase, the quick-entry forms, and the QR label sheet, with a stubbed context.
// jsdom has no camera, so the scanner shows its "no camera" message and these tests use search and typed links.
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { StoreCtx } from '../storeContext';
import { createBook } from '../storeEngine';
import { ScanSheet, LabelsSheet } from '../StoreScan';
import { IssueSheet, PurchaseSheet, AddItemSheet, ItemSheet } from '../StoreSheets';

globalThis.React = React;

const DEPTS = ['Indian Kitchen', 'Chinese Kitchen', 'Tandoori Kitchen', 'Other'];
let seq = 0;
const ent = (itemId, type, qty, extra = {}) => ({ id: 'e' + ++seq, itemId, type, qty, date: '2026-12-18', ts: 1766000000000 + seq, by: 'Ramu', ...extra });
const ITEMS = [
  { id: 'cmrice00001', name: 'Basmati Rice', unit: 'kg' },
  { id: 'cmoil000001', name: 'Mustard Oil', unit: 'litre' },
  { id: 'cmonion0001', name: 'Onion', unit: 'kg' },
];

let ctx, memo;
const mount = (ui, over = {}) => {
  seq = 0;
  const entries = [
    ent('cmrice00001', 'OPENING', 10, { rate: 50 }),
    ent('cmrice00001', 'PURCHASE', 5, { rate: 60 }),
    ent('cmoil000001', 'OPENING', 8, { rate: 180 }),
    ent('cmonion0001', 'OPENING', 0, { rate: 0 }),
  ];
  memo = {};
  ctx = {
    book: createBook({ items: ITEMS, entries, depts: DEPTS }), today: '2026-12-19', user: 'Tester', depts: DEPTS, people: ['Ramesh'],
    outlet: { name: 'Ongole' }, close: vi.fn(), notify: vi.fn(), openSheet: vi.fn(), openActivity: vi.fn(),
    recall: () => memo, remember: vi.fn((p) => { memo = { ...memo, ...p }; }),
    actions: { addEntry: vi.fn().mockResolvedValue(), addItem: vi.fn().mockResolvedValue({ id: 'cmnew000001', name: 'Ghee', unit: 'kg' }) },
    ...over,
  };
  return render(<StoreCtx.Provider value={ctx}>{ui}</StoreCtx.Provider>);
};
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => { cleanup(); });

describe('scan item', () => {
  it('without a camera says so, and searching then tapping an item opens Issue for it', async () => {
    mount(<ScanSheet />);
    await flush();
    expect(screen.getByRole('alert').textContent).toMatch(/cannot open the camera/);
    type('Search item to scan', 'oil');
    press(/Mustard Oil/);
    expect(ctx.openSheet).toHaveBeenCalledWith('issue', { itemId: 'cmoil000001', quick: true });
    expect(ctx.remember).toHaveBeenCalledWith({ mode: 'issue' });
  });

  it('Purchase mode opens the purchase form, and is remembered for the next scan', async () => {
    mount(<ScanSheet />);
    await flush();
    press(/Purchase/);
    expect(ctx.remember).toHaveBeenCalledWith({ mode: 'purchase' });
    type('Search item to scan', 'basmati');
    press(/Basmati Rice/);
    expect(ctx.openSheet).toHaveBeenCalledWith('purchase', { itemId: 'cmrice00001', quick: true });
    cleanup();
    memo = {};
    mount(<ScanSheet />, { recall: () => ({ mode: 'purchase' }) });
    await flush();
    expect(screen.getByRole('button', { name: /Purchase/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('a hand scanner typing the label link + Enter opens that item; a label from elsewhere is refused', async () => {
    mount(<ScanSheet mode="issue" />);
    await flush();
    const box = screen.getByLabelText('Search item to scan');
    fireEvent.change(box, { target: { value: 'https://www.softshape.in/store?item=cmonion0001' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(ctx.openSheet).toHaveBeenCalledWith('issue', { itemId: 'cmonion0001', quick: true });
    ctx.openSheet.mockClear();
    fireEvent.change(box, { target: { value: 'https://www.softshape.in/store?item=cmother0001' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(ctx.openSheet).not.toHaveBeenCalled();
    expect(screen.getByText('This label is not for an item in this store.')).toBeTruthy();
  });
});

describe('quick issue (after a scan)', () => {
  it('shows the item fixed, fills in the last department and person, and "Save & scan next" reopens the scanner', async () => {
    mount(<IssueSheet itemId="cmrice00001" quick />, { recall: () => ({ dept: 'Chinese Kitchen', to: 'Ramesh' }) });
    expect(screen.queryByLabelText('Item')).toBeNull(); // no item picker
    expect(screen.getByText('Basmati Rice')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chinese Kitchen' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText('Received by (chef / person)').value).toBe('Ramesh');
    expect(document.activeElement).toBe(screen.getByLabelText('Quantity'));
    type('Quantity', '4');
    press('Save & scan next');
    await flush();
    expect(ctx.actions.addEntry).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ISSUE', itemId: 'cmrice00001', qty: 4, dept: 'Chinese Kitchen', to: 'Ramesh', by: 'Tester' }));
    expect(ctx.remember).toHaveBeenCalledWith({ dept: 'Chinese Kitchen', to: 'Ramesh', note: '' });
    expect(ctx.openSheet).toHaveBeenCalledWith('scan', { mode: 'issue', after: 'cmrice00001' });
    expect(ctx.close).not.toHaveBeenCalled();
  });

  it('still refuses more than is in stock', async () => {
    mount(<IssueSheet itemId="cmoil000001" quick />, { recall: () => ({ dept: 'Indian Kitchen', to: 'Ramesh' }) });
    type('Quantity', '9');
    press('Save issue');
    await flush();
    expect(ctx.actions.addEntry).not.toHaveBeenCalled();
    expect(screen.getByText(/Only 8 L available/)).toBeTruthy();
  });

  it('a normal Issue (not from a scan) keeps the item picker and fills in nothing', () => {
    mount(<IssueSheet itemId="cmrice00001" />, { recall: () => ({ dept: 'Chinese Kitchen', to: 'Ramesh' }) });
    expect(screen.getByLabelText('Item')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chinese Kitchen' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Save & scan next' })).toBeNull();
  });
});

describe('quick purchase (after a scan)', () => {
  it('"Use last rate" fills the last purchase rate; the supplier is remembered for the next scan', async () => {
    mount(<PurchaseSheet itemId="cmrice00001" quick />, { recall: () => ({ supplier: 'Raju Traders' }) });
    expect(screen.getByLabelText('Supplier (optional)').value).toBe('Raju Traders');
    type('Quantity', '25');
    press(/Use last rate ₹60\.00\/KG/);
    expect(screen.getByLabelText('Rate per KG (₹)').value).toBe('60');
    press('Save purchase');
    await flush();
    expect(ctx.actions.addEntry).toHaveBeenCalledWith(expect.objectContaining({ kind: 'PURCHASE', itemId: 'cmrice00001', qty: 25, rate: 60, supplier: 'Raju Traders' }));
    expect(ctx.remember).toHaveBeenCalledWith({ supplier: 'Raju Traders' });
    expect(ctx.close).toHaveBeenCalled();
  });

  it('the last rate follows the unit chosen (per g when buying in grams)', () => {
    mount(<PurchaseSheet itemId="cmrice00001" quick />);
    type('Unit', 'g');
    expect(screen.getByRole('button', { name: /Use last rate ₹0\.060\/g/ })).toBeTruthy();
  });

  it('an item never bought has no last-rate button', () => {
    mount(<PurchaseSheet itemId="cmonion0001" quick />);
    expect(screen.queryByRole('button', { name: /Use last rate/ })).toBeNull();
  });
});

describe('QR labels', () => {
  it('new item: "Save and make QR label" saves, then opens its label', async () => {
    mount(<AddItemSheet />);
    type('Item name', 'Ghee');
    press('Save and make QR label');
    await flush();
    expect(ctx.actions.addItem).toHaveBeenCalled();
    expect(ctx.openSheet).toHaveBeenCalledWith('labels', { itemIds: ['cmnew000001'] });
  });

  it('item detail has a QR label button', () => {
    mount(<ItemSheet itemId="cmoil000001" />);
    press(/QR label/);
    expect(ctx.openSheet).toHaveBeenCalledWith('labels', { itemIds: ['cmoil000001'] });
  });

  it('label sheet: one item preselected from its detail, All / None, page count', () => {
    mount(<LabelsSheet itemIds={['cmoil000001']} />);
    expect(screen.getByText(/of 3 selected/).textContent).toBe('1 of 3 selected');
    expect(screen.getByLabelText('Label preview').textContent).toMatch(/Mustard Oil/);
    expect(screen.getByText(/1 label on 1 A4 page/)).toBeTruthy();
    type('Start at sticker no.', '21'); // the last sticker of a part-used sheet
    expect(screen.getByText(/1 label on 1 A4 page, starting at sticker 21/)).toBeTruthy();
    press('All');
    type('Copies of each', '8');
    expect(screen.getByText(/24 labels on 3 A4 pages/)).toBeTruthy(); // 20 skipped + 24
    type('Start at sticker no.', '1');
    expect(screen.getByText(/24 labels on 2 A4 pages/)).toBeTruthy();
    press('None');
    expect(screen.getByRole('button', { name: 'Download labels (PDF)' }).disabled).toBe(true);
  });
});
