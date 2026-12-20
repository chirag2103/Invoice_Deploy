import { z } from 'zod';
import SalesLead, { stages, closedStages } from '../models/SalesLead.js';
import Quotation from '../models/Quotation.js';
import catchAsyncError from '../middlewares/catchAsyncError.js';
import ErrorHandler from '../utils/errorHandler.js';
import paginateQuery from '../utils/paginateQuery.js';

const id = z.string().regex(/^[0-9a-f]{24}$/i);
const fields = z.object({
  company: z.string().trim().min(1).max(160),
  contact: z.string().trim().max(160).default(''),
  source: z.string().trim().max(80).default(''),
  requirement: z.string().trim().min(1).max(1500),
  stage: z.enum(stages),
  followUp: z.iso.date().nullish(),
  quotation: id.nullish(),
  note: z.string().trim().max(1500).default(''),
  version: z.number().int().nonnegative().optional(),
});

export const getLeads = catchAsyncError(async (req, res, next) => {
  const { stage, view, quotation } = req.query;
  const filter = { user: req.user.id };
  if (quotation) {
    if (!id.safeParse(quotation).success)
      return next(new ErrorHandler('Invalid quotation ID', 400));
    filter.quotation = quotation;
  }
  if (stage) {
    if (!stages.includes(stage))
      return next(new ErrorHandler('Invalid stage', 400));
    filter.stage = stage;
  }
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Kolkata',
  }).format(new Date());
  if (view === 'due') filter.followUp = { $type: 'string', $lte: today };
  if (view === 'upcoming') filter.followUp = { $gt: today };
  if (view === 'open')
    filter.stage = stage
      ? { $eq: stage, $nin: closedStages }
      : { $nin: closedStages };
  if (view === 'quoted') filter.quotation = { $type: 'objectId' };
  const result = await paginateQuery(SalesLead, {
    filter,
    query: req.query,
    searchFields: ['company', 'contact', 'requirement', 'source'],
    defaultSort: { followUp: 1, _id: 1 },
    populate: {
      path: 'quotation',
      match: { user: req.user.id },
      select: 'quoteNo financialYearLabel grandTotal customer',
      populate: {
        path: 'customer',
        select: 'name',
        match: { user: req.user.id },
      },
    },
  });
  res.json({ leads: result.data, pagination: result.pagination, today });
});

export const saveLead = catchAsyncError(async (req, res, next) => {
  const input = fields.safeParse(req.body);
  if (!input.success)
    return next(
      new ErrorHandler(
        'Check ' + input.error.issues[0].path.join('.') + ' and try again',
        400,
      ),
    );
  const { note, version, quotation, ...values } = input.data;
  if (closedStages.includes(values.stage)) values.followUp = null;
  else if (!values.followUp)
    return next(
      new ErrorHandler('Choose a follow-up date for open leads', 400),
    );
  if (req.params.id && !id.safeParse(req.params.id).success)
    return next(new ErrorHandler('Invalid lead ID', 400));
  const user = req.user.id;
  const lead = req.params.id
    ? await SalesLead.findOne({ _id: req.params.id, user })
    : new SalesLead({ user });
  if (!lead) return next(new ErrorHandler('Lead not found', 404));
  if (!lead.isNew && lead.__v !== version)
    return next(new ErrorHandler('Lead changed. Reload before editing.', 409));
  let quoteLabel = '';
  if (quotation) {
    const quote = await Quotation.findOne({ _id: quotation, user }).select(
      'quoteNo financialYearLabel',
    );
    if (!quote) return next(new ErrorHandler('Quotation not found', 404));
    quoteLabel = [quote.financialYearLabel, quote.quoteNo]
      .filter(Boolean)
      .join('/');
  }
  lead.set({ ...values, quotation: quotation || undefined });
  lead.history.push({
    note,
    stage: lead.stage,
    followUp: lead.followUp,
    quoteLabel,
  });
  try {
    await lead.save();
  } catch (error) {
    if (error.code === 11000)
      return next(
        new ErrorHandler(
          'This quotation already has a lead. Open it from Quotations.',
          409,
        ),
      );
    if (error.name === 'VersionError')
      return next(
        new ErrorHandler('Lead changed. Reload before editing.', 409),
      );
    throw error;
  }
  res.status(req.params.id ? 200 : 201).json({ lead });
});
