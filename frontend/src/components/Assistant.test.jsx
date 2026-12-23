import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import Assistant from './Assistant';
import api from '../axiosSetup';
import { generateInvoicePDF } from '../services/pdfGeneratorService';
import { Scan } from './AssistantMedia';
import { attachmentPages } from '../services/assistantDocuments';
jest.mock('../services/assistantDocuments', () => ({
  ...jest.requireActual('../services/assistantDocuments'),
  attachmentPages: jest.fn(),
}));
jest.mock('../axiosSetup', () => ({
  __esModule: true,
  default: { post: jest.fn() },
}));
jest.mock('../services/pdfGeneratorService', () => ({
  generateInvoicePDF: jest.fn(),
}));
const item = { name: 'Bearing', quantity: 5, rate: 200 };
afterEach(() => jest.restoreAllMocks());
test('draft requires confirmation and prints only the saved server invoice', async () => {
  const user = { _id: 'owner', companyDetails: { name: 'Test' } };
  const customer = { name: 'Example', _id: 'abc' };
  const store = configureStore({ reducer: () => ({ user: { user } }) });
  Object.defineProperty(window, 'crypto', {
    value: { randomUUID: () => 'draft-id' },
    configurable: true,
  });
  api.post
    .mockResolvedValueOnce({
      data: {
        message: 'Review',
        command: { action: 'invoice', items: [item] },
        customer,
        date: '2026-12-22',
      },
    })
    .mockResolvedValueOnce({
      data: {
        invoice: {
          invoiceProducts: [item],
          customer: 'abc',
          invoiceNo: 3,
          grandTotal: 1180,
          date: '2026-12-22',
          issuedSnapshot: { customer, company: { companyName: 'Test' } },
        },
      },
    });
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <Assistant />
      </MemoryRouter>
    </Provider>,
  );
  fireEvent.click(screen.getByText('Ask assistant'));
  fireEvent.change(screen.getByLabelText('Billing question'), {
    target: { value: 'Create an invoice for Example' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText('Total ₹1180')).toBeTruthy();
  expect(api.post).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('Confirm & generate PDF'));
  await waitFor(() =>
    expect(generateInvoicePDF).toHaveBeenCalledWith(
      expect.objectContaining({ grandTotal: 1180, customer }),
    ),
  );
  expect(api.post).toHaveBeenLastCalledWith(
    '/api/ai/confirm',
    expect.objectContaining({ customer: 'abc', gst: 9, id: 'draft-id' }),
  );
});
test('uncertain scan cannot append a missing price until corrected', async () => {
  const onAdd = jest.fn();
  window.createImageBitmap = async () => ({
    width: 10,
    height: 10,
    close: jest.fn(),
  });
  jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue({ drawImage: jest.fn() });
  jest
    .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
    .mockReturnValue('data:image/jpeg;base64,AA==');
  api.post.mockResolvedValueOnce({
    data: { items: [{ ...item, rate: null, uncertain: true }] },
  });
  render(<Scan onAdd={onAdd} />);
  fireEvent.click(screen.getByText('Scan products'));
  fireEvent.change(screen.getByLabelText('Choose photo'), {
    target: { files: [new File(['abc'], 'test.jpg')] },
  });
  const button = await screen.findByText('Append reviewed items');
  expect(button.disabled).toBe(true);
  fireEvent.change(await screen.findByLabelText('Unit rate'), {
    target: { value: '250' },
  });
  fireEvent.click(button);
  expect(onAdd).toHaveBeenCalledWith([
    expect.objectContaining({ ...item, rate: 250 }),
  ]);
});

test('attaches a multi-page purchase order and passes reviewed order details to confirmation', async () => {
  const customer = { name: 'Example', _id: 'abc', gstNo: '24TEST' };
  const user = { _id: 'owner', companyDetails: { name: 'Test' } };
  const store = configureStore({ reducer: () => ({ user: { user } }) });
  attachmentPages.mockImplementation(async function* () {
    yield { data: 'page1', mime: 'image/jpeg' };
    yield { data: 'page2', mime: 'image/jpeg' };
  });
  api.post
    .mockReset()
    .mockResolvedValueOnce({
      data: {
        items: [item],
        document: {
          customerName: 'Example',
          customerGst: '24TEST',
          orderNo: 'PO-12',
          orderDate: '2026-12-12',
          gst: 18,
          gstType: 'interState',
        },
      },
    })
    .mockResolvedValueOnce({
      data: {
        items: [{ ...item, name: 'Bush' }],
        document: { deliveryDate: '2026-12-26', shipTo: { address: 'Anand' } },
      },
    })
    .mockResolvedValueOnce({ data: { customers: [customer], match: customer } })
    .mockResolvedValueOnce({
      data: {
        invoice: { invoiceNo: 3, invoiceProducts: [item], date: '2026-12-22' },
      },
    });
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <Assistant />
      </MemoryRouter>
    </Provider>,
  );
  fireEvent.click(screen.getByText('Ask assistant'));
  fireEvent.change(screen.getByLabelText('AI model'), {
    target: { value: 'gemini' },
  });
  fireEvent.change(screen.getByLabelText('Choose photo or PDF'), {
    target: {
      files: [new File(['sample'], 'order.pdf', { type: 'application/pdf' })],
    },
  });
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByDisplayValue('PO-12')).toBeTruthy();
  expect(screen.getByDisplayValue('Bush')).toBeTruthy();
  expect(api.post).toHaveBeenCalledWith(
    '/api/ai/import-page',
    expect.objectContaining({ provider: 'gemini', data: 'page2' }),
  );
  expect(api.post).toHaveBeenCalledTimes(3);
  fireEvent.click(screen.getByText('Confirm & generate PDF'));
  await waitFor(() =>
    expect(api.post).toHaveBeenLastCalledWith(
      '/api/ai/confirm',
      expect.objectContaining({
        customer: 'abc',
        orderNo: 'PO-12',
        orderDate: '2026-12-12',
        deliveryDate: '2026-12-26',
        gst: 9,
        gstType: 'interState',
        shipTo: { name: '', address: 'Anand', gstNo: '' },
      }),
    ),
  );
});
