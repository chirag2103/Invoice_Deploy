import express from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { isAuthenticatedUser } from '../middlewares/auth.js';
import catchAsyncError from '../middlewares/catchAsyncError.js';
import { createInvoice } from '../controller/InvoiceController.js';
import { createPayment } from '../controller/paymentController.js';
import { answer } from '../services/assistant.js';
import Customer from '../models/Customer.js';
import {
  infer,
  product,
  providerStatus,
  command,
  publicProviders,
  documentFields,
} from '../services/aiProviders.js';

const router = express.Router();
const Claim = mongoose.model(
  'AssistantConfirmation',
  new mongoose.Schema({
    _id: String,
    createdAt: { type: Date, default: Date.now },
  }),
);
const Usage = mongoose.model(
  'AssistantUsage',
  new mongoose.Schema({
    user: mongoose.Schema.Types.ObjectId,
    kind: String,
    provider: String,
    status: String,
    ms: Number,
    createdAt: { type: Date, default: Date.now },
  }),
);
const media = z.object({
  data: z.string().max(1450000).min(16).base64(),
  mime: z.string(),
  provider: z.enum(publicProviders).optional(),
});
const chat = z.object({
  pending: command.optional(),
  text: z.string().trim().min(1).max(1500),
  provider: z.enum(publicProviders).optional(),
  choice: z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .optional(),
});
const common = {
  id: z.string().uuid(),
  customer: z.string().regex(/^[a-f0-9]{24}$/),
  date: z.iso.date(),
};
const confirmation = z.discriminatedUnion('kind', [
  z.object({
    ...common,
    kind: z.literal('payment'),
    amountPaid: z.number().positive().max(1e10),
    remarks: z.string().max(500).default(''),
  }),
  z.object({
    ...common,
    kind: z.literal('invoice'),
    invoiceProducts: z.array(product).min(1).max(100),
    gst: z.union([z.literal(6), z.literal(9)]),
    gstType: z.enum(['intraState', 'interState']),
    invoiceDiscount: z.number().nonnegative().optional(),
    orderNo: z.string().optional(),
    challanNo: z.string().optional(),
    orderDate: z.union([z.iso.date(), z.literal('')]).optional(),
    challanDate: z.union([z.iso.date(), z.literal('')]).optional(),
    deliveryDate: z.union([z.iso.date(), z.literal('')]).optional(),
    disDocNo: z.string().optional(),
    dispatchedThrough: z.string().optional(),
    destination: z.string().optional(),
    shipTo: z
      .object({ name: z.string(), address: z.string(), gstNo: z.string() })
      .nullish(),
    termsAndConditions: z.string().max(5000).optional(),
  }),
]);
router.use(
  isAuthenticatedUser,
  rateLimit({
    windowMs: 60000,
    limit: 30,
    keyGenerator: (req) => req.user.id,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many assistant requests. Wait a minute.' },
  }),
);
const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success)
    return res
      .status(400)
      .json({ message: 'Check the submitted fields or file size.' });
  req.body = result.data;
  next();
};
const record = (req) => (entry) =>
  Usage.create({ ...entry, user: req.user._id }).catch(() => undefined);
router.get(
  '/usage',
  catchAsyncError(async (req, res) => {
    const usage = await Usage.aggregate([
      {
        $match: {
          user: req.user._id,
          createdAt: { $gte: new Date(new Date().setUTCHours(0, 0, 0, 0)) },
        },
      },
      {
        $group: {
          _id: { provider: '$provider', kind: '$kind', status: '$status' },
          calls: { $sum: 1 },
          averageMs: { $avg: '$ms' },
        },
      },
    ]);
    res.json({
      enabled: process.env.AI_ENABLED === 'true',
      providers: Object.fromEntries(
        Object.entries(providerStatus()).map(([kind, entries]) => [
          kind,
          entries.filter((entry) => publicProviders.includes(entry.provider)),
        ]),
      ),
      usage: usage.filter((entry) =>
        publicProviders.includes(entry._id.provider),
      ),
    });
  }),
);
router.post(
  '/chat',
  validate(chat),
  catchAsyncError(async (req, res) =>
    res.json(await answer(req.user._id, req.body, record(req))),
  ),
);
for (const [route, kind] of [
  ['scan-products', 'vision'],
  ['transcribe', 'voice'],
]) {
  router.post(
    '/' + route,
    validate(media),
    catchAsyncError(async (req, res) => {
      const bytes = Buffer.from(req.body.data, 'base64');
      const mime =
        kind === 'vision'
          ? bytes.readUInt16BE() === 0xffd8
            ? 'image/jpeg'
            : bytes.readUInt32BE() === 0x89504e47
              ? 'image/png'
              : ''
          : bytes.toString('ascii', 0, 4) === 'RIFF' &&
              bytes.toString('ascii', 8, 12) === 'WAVE'
            ? 'audio/wav'
            : '';
      if (!mime || mime !== req.body.mime)
        return res.status(400).json({ message: 'Invalid media format.' });
      res.json(
        await infer(
          kind,
          { ...req.body, publicRequest: true },
          { record: record(req) },
        ),
      );
    }),
  );
}
router.post(
  '/import-page',
  validate(
    media.extend({
      mime: z.enum(['image/jpeg', 'image/png']),
      text: z.string().trim().max(1500).optional(),
    }),
  ),
  catchAsyncError(async (req, res) => {
    const bytes = Buffer.from(req.body.data, 'base64');
    const valid =
      req.body.mime === 'image/jpeg'
        ? bytes.readUInt16BE() === 0xffd8
        : bytes
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    if (!valid)
      return res.status(400).json({ message: 'Invalid image format.' });
    res.json(
      await infer(
        'vision',
        { ...req.body, document: true, publicRequest: true },
        { record: record(req) },
      ),
    );
  }),
);

router.post(
  '/import-customers',
  validate(documentFields.pick({ customerName: true, customerGst: true })),
  catchAsyncError(async (req, res) => {
    const customers = await Customer.find({
      user: req.user.id,
      isArchived: { $ne: true },
    })
      .select('name address gstNo')
      .sort({ name: 1 })
      .lean();
    const key = (value) =>
      String(value ?? '')
        .trim()
        .replace(/\s+/g, ' ')
        .toUpperCase();
    const gst = key(req.body.customerGst);
    const name = key(req.body.customerName);
    const matches = customers.filter((customer) =>
      gst ? key(customer.gstNo) === gst : name && key(customer.name) === name,
    );
    res.json({ customers, match: matches.length === 1 ? matches[0] : null });
  }),
);
router.post(
  '/confirm',
  validate(confirmation),
  catchAsyncError(async (req, res, next) => {
    const key = req.user.id + ':' + req.body.id;
    try {
      await Claim.create({ _id: key });
    } catch (err) {
      if (err.code === 11000)
        return res.status(409).json({
          message: 'Already submitted. Check the list before retrying.',
        });
      throw err;
    }
    const save = req.body.kind === 'invoice' ? createInvoice : createPayment;
    save(req, res, async (err) => {
      if (err?.statusCode >= 400 && err.statusCode < 500)
        await Claim.deleteOne({ _id: key }).catch(() => undefined);
      next(err);
    });
  }),
);
export default router;
