import Quotation from '../models/Quotation.js';
import SalesLead from '../models/SalesLead.js';
import Customer from '../models/Customer.js';
import catchAsyncError from '../middlewares/catchAsyncError.js';
import ErrorHandler from '../utils/errorHandler.js';
import paginateQuery from '../utils/paginateQuery.js';
import { pickProducts } from '../utils/pickProduct.js';
import computeDocumentTotals from '../services/documentTotals.js';
import createNumberedDocument from '../services/createNumberedDocument.js';
import {
  buildFinancialYearFilter,
  getAvailableFinancialYearsForUser,
  getFinancialYearInfo,
  peekNextDocumentNumber,
} from '../utils/financialYear.js';

const QUOTATION_SEARCH_FIELDS = [
  { field: 'quoteNo', type: 'number' },
  'financialYearLabel',
  { field: 'date', type: 'date' },
];
const QUOTATION_ALLOWED_SORT = {
  date: { date: -1 },
  '-date': { date: 1 },
  amount: { grandTotal: -1 },
  '-amount': { grandTotal: 1 },
};
const QUOTATION_DEFAULT_SORT = { financialYearStart: -1, quoteNo: -1 };

export const createQuotation = catchAsyncError(async (req, res, next) => {
  const {
    customer,
    gst,
    gstType,
    quotationProducts,
    invoiceDiscount,
    date,
    termsAndConditions,
    technicalSpecifications,
  } = req.body;

  if (
    !customer ||
    !date ||
    !Array.isArray(quotationProducts) ||
    quotationProducts.length === 0
  ) {
    return next(
      new ErrorHandler(
        'Customer, date and at least one product are required',
        400
      )
    );
  }

  const customerDoc = await Customer.findOne({
    _id: customer,
    user: req.user.id,
    isArchived: { $ne: true },
  });
  if (!customerDoc) {
    return next(new ErrorHandler('Customer not found', 404));
  }

  const products = pickProducts(quotationProducts);
  const totals = computeDocumentTotals({ products, invoiceDiscount, gst, gstType });

  const quotation = await createNumberedDocument({
    Model: Quotation,
    userId: req.user.id,
    documentType: 'quotation',
    dateInput: date,
    buildDoc: ({ numbering }) => ({
      user: req.user.id,
      customer,
      gst,
      gstType,
      quotationProducts: products,
      invoiceDiscount: totals.invoiceDiscount,
      invoiceTotal: totals.subTotal,
      grandTotal: totals.grandTotal,
      taxBreakup: totals.taxBreakup,
      date,
      termsAndConditions: termsAndConditions || '',
      technicalSpecifications: technicalSpecifications || '',
      quoteNo: numbering.quoteNo,
      sequenceNumber: numbering.sequenceNumber,
      financialYearStart: numbering.financialYearStart,
      financialYearLabel: numbering.financialYearLabel,
    }),
  });

  res.status(201).json({ quotation });
});

export const getQuotations = catchAsyncError(async (req, res, next) => {
  const filter = {
    user: req.user.id,
    ...buildFinancialYearFilter(req.query, 'date'),
  };

  const [{ data, pagination }, availableFinancialYears] = await Promise.all([
    paginateQuery(Quotation, {
      filter,
      query: req.query,
      searchFields: QUOTATION_SEARCH_FIELDS,
      searchRefs: [
        {
          RefModel: Customer,
          refField: 'name',
          localField: 'customer',
          scopeField: 'user',
        },
      ],
      allowedSort: QUOTATION_ALLOWED_SORT,
      defaultSort: QUOTATION_DEFAULT_SORT,
      populate: 'customer',
    }),
    getAvailableFinancialYearsForUser(Quotation, req.user.id),
  ]);

  const tracked = await SalesLead.find({
    user: req.user.id,
    quotation: { $in: data.map((quote) => quote._id) },
  }).select('quotation stage followUp').lean();
  const byQuotation = new Map(
    tracked.map(({ quotation, stage, followUp }) => [
      String(quotation),
      { stage, followUp },
    ])
  );

  res.status(200).json({
    quotations: data.map((quote) => ({
      ...quote,
      sales: byQuotation.get(String(quote._id)) || null,
    })),
    pagination,
    availableFinancialYears,
    currentFinancialYear: getFinancialYearInfo().financialYearLabel,
  });
});

export const getSingleQuotation = catchAsyncError(async (req, res, next) => {
  const quotation = await Quotation.findOne({
    _id: req.params.id,
    user: req.user.id,
  });

  if (!quotation) {
    return next(new ErrorHandler('Quotation not found', 404));
  }

  res.status(200).json({ quotation });
});

export const updateQuotation = catchAsyncError(async (req, res, next) => {
  const quotation = await Quotation.findOne({
    _id: req.params.id,
    user: req.user.id,
  });

  if (!quotation) {
    return next(new ErrorHandler('Quotation not found', 404));
  }

  const {
    customer,
    gst,
    gstType,
    quotationProducts,
    invoiceDiscount,
    date,
    termsAndConditions,
    technicalSpecifications,
  } = req.body;

  if (quotation.financialYearStart && date) {
    const nextFinancialYear = getFinancialYearInfo(date);
    if (nextFinancialYear.financialYearStart !== quotation.financialYearStart) {
      return next(
        new ErrorHandler(
          'Cannot move a numbered quotation to a different financial year. Create a new one instead.',
          409
        )
      );
    }
  }

  if (customer && String(customer) !== String(quotation.customer)) {
    const customerDoc = await Customer.findOne({
      _id: customer,
      user: req.user.id,
      isArchived: { $ne: true },
    });
    if (!customerDoc) {
      return next(new ErrorHandler('Customer not found', 404));
    }
    quotation.customer = customer;
  }

  if (Array.isArray(quotationProducts)) {
    quotation.quotationProducts = pickProducts(quotationProducts);
  }
  if (gst !== undefined) quotation.gst = gst;
  if (gstType !== undefined) quotation.gstType = gstType;
  if (invoiceDiscount !== undefined) quotation.invoiceDiscount = invoiceDiscount;
  if (date !== undefined) quotation.date = date;
  if (termsAndConditions !== undefined) {
    quotation.termsAndConditions = termsAndConditions;
  }
  if (technicalSpecifications !== undefined) {
    quotation.technicalSpecifications = technicalSpecifications;
  }

  const totals = computeDocumentTotals({
    products: quotation.quotationProducts,
    invoiceDiscount: quotation.invoiceDiscount,
    gst: quotation.gst,
    gstType: quotation.gstType,
  });
  quotation.invoiceDiscount = totals.invoiceDiscount;
  quotation.invoiceTotal = totals.subTotal;
  quotation.grandTotal = totals.grandTotal;
  quotation.taxBreakup = totals.taxBreakup;

  await quotation.save();

  res.status(200).json({ quotation });
});

export const deleteQuotation = catchAsyncError(async (req, res, next) => {
  const quotation = await Quotation.findOneAndDelete({
    _id: req.params.id,
    user: req.user.id,
  });

  if (!quotation) {
    return next(new ErrorHandler('Quotation not found', 404));
  }

  res.status(200).json({ message: 'Quotation deleted successfully' });
});

export const getLastQuotation = catchAsyncError(async (req, res, next) => {
  const { nextNumber, financialYearLabel, financialYearStart } =
    await peekNextDocumentNumber(
      req.user.id,
      'quotation',
      req.query.date || new Date()
    );

  res.status(200).json({
    quotation: {
      quoteNo: nextNumber,
      sequenceNumber: nextNumber,
      financialYearLabel,
      financialYearStart,
    },
  });
});
