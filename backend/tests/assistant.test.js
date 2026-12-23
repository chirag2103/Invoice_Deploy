import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import {
  authAgent,
  makeUser,
  makeCustomer,
  sampleProduct,
} from './helpers/index.js';
import { infer } from '../services/aiProviders.js';
import Payment from '../models/Payment.js';
import Invoice from '../models/Invoice.js';
import { localCommand } from '../services/assistant.js';

afterEach(() => jest.restoreAllMocks());
test('local customer lookup, review, scoped writes and duplicate prevention', async () => {
  const { token } = await makeUser(),
    api = authAgent(token),
    other = authAgent((await makeUser()).token);
  const customer = await makeCustomer(token, {
    name: 'Example Engineering',
    openingBalance: 10,
  });
  const cloud = jest
    .spyOn(global, 'fetch')
    .mockRejectedValue(new Error('Unexpected network'));
  const chat = (text) => api.post('/api/ai/chat').send({ text });
  const draft = await chat('Create an invoice for Example Engineering');
  expect(draft.body.customer._id).toBe(customer._id);
  expect(await Invoice.countDocuments()).toBe(0);
  const invoice = {
    kind: 'invoice',
    id: randomUUID(),
    customer: customer._id,
    gst: 9,
    gstType: 'intraState',
    date: '2026-05-12',
    invoiceProducts: [sampleProduct()],
  };
  expect((await other.post('/api/ai/confirm').send(invoice)).status).toBe(404);
  const saved = await api
    .post('/api/ai/confirm')
    .send({ ...invoice, grandTotal: 9999 });
  expect(saved.body.invoice.grandTotal).toBe(118);
  expect((await api.post('/api/ai/confirm').send(invoice)).status).toBe(409);
  const payment = {
    kind: 'payment',
    id: randomUUID(),
    customer: customer._id,
    date: invoice.date,
    amountPaid: 28,
  };
  const results = await Promise.all(
    [1, 2].map(() => api.post('/api/ai/confirm').send(payment)),
  );
  expect(results.map((x) => x.status).sort()).toEqual([201, 409]);
  expect(await Payment.countDocuments()).toBe(1);
  expect(
    (await chat('Example Engineering નું બાકી કેટલું છે?')).body.message,
  ).toContain('₹100');
  await api
    .post('/api/invoice/' + saved.body.invoice._id + '/void')
    .send({ reason: 'Cancelled' });
  expect((await chat('Example Engineering balance')).body.message).toContain(
    'Credit ₹18',
  );
  expect(
    (
      await other
        .post('/api/ai/chat')
        .send({ text: 'Example Engineering balance', choice: customer._id })
    ).body.choices,
  ).toEqual([]);
  expect(cloud).not.toHaveBeenCalled();
});
test('parses follow-ups and common mixed speech without inference', () => {
  expect(localCommand('Add 5 bearings at ₹200').items[0]).toMatchObject({
    quantity: 5,
    rate: 200,
  });
  expect(localCommand('Change the second item quantity to 10')).toMatchObject({
    number: 2,
    quantity: 10,
  });
  expect(localCommand('ABC નું ૫,૦૦૦ payment add કરી દે')).toMatchObject({
    action: 'payment',
    amount: 5000,
  });
  expect(localCommand('આજે કેટલું વેચાણ થયું છે?')).toEqual({
    action: 'sales',
    period: 'today',
  });
});
test('choosing a party reuses intent and full form confirmation retains invoice details', async () => {
  const { token } = await makeUser();
  const api = authAgent(token);
  const customer = await makeCustomer(token);
  const cloud = jest
    .spyOn(global, 'fetch')
    .mockRejectedValue(new Error('Unexpected network'));
  const selected = await api.post('/api/ai/chat').send({
    text: 'prepare paperwork',
    pending: { action: 'invoice' },
    choice: customer._id,
  });
  expect(selected.body.customer._id).toBe(customer._id);
  expect(cloud).not.toHaveBeenCalled();
  const response = await api.post('/api/ai/confirm').send({
    id: randomUUID(),
    kind: 'invoice',
    customer: customer._id,
    date: '2026-08-10',
    gst: 9,
    gstType: 'intraState',
    invoiceProducts: [sampleProduct()],
    invoiceDiscount: 10,
    shipTo: null,
    orderDate: '',
    deliveryDate: '2026-08-11',
    destination: 'Anand',
  });
  expect(response.body.invoice).toMatchObject({
    destination: 'Anand',
    grandTotal: 106,
    invoiceDiscount: 10,
  });
});
test('Gemini quota fallback uses Cloudflare and keeps OpenRouter out of assistant requests', async () => {
  const original = { ...process.env };
  Object.assign(process.env, {
    ...process.env,
    AI_ENABLED: 'true',
    AI_AUTO_FALLBACK: 'true',
    AI_CHAT_PROVIDERS: 'openrouter,cloudflare,gemini',
    OPENROUTER_API_KEY: 'test',
    CLOUDFLARE_ACCOUNT_ID: 'test',
    CLOUDFLARE_API_TOKEN: 'test',
    GEMINI_API_KEY: 'test',
  });
  const request = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(
      new Response('{"error":{"message":"daily quota exceeded"}}', {
        status: 429,
      }),
    )
    .mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            result: { response: '{"action":"sales"}' },
          }),
        ),
    );
  expect(
    await infer('chat', {
      text: 'sales',
      provider: 'gemini',
      publicRequest: true,
    }),
  ).toMatchObject({ provider: 'cloudflare', action: 'sales' });
  expect(request.mock.calls[0][0]).toContain(
    'generativelanguage.googleapis.com',
  );
  expect(request.mock.calls[1][0]).toContain('api.cloudflare.com');
  expect(request).toHaveBeenCalledTimes(2);
  for (const key of Object.keys(process.env))
    if (!(key in original)) delete process.env[key];
  Object.assign(process.env, original);
});
