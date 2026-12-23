import Customer from '../models/Customer.js';
import Payment from '../models/Payment.js';
import Invoice from '../models/Invoice.js';
import { infer, command } from './aiProviders.js';

const money = (n) =>
  '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const months =
  'january february march april may june july august september october november december'.split(
    ' ',
  );
function range(period) {
  const date = today(),
    [y, m] = date.split('-').map(Number);
  const iso = (month, day) =>
    new Date(Date.UTC(y, month, day)).toISOString().slice(0, 10);
  if (period === 'today') return [date, date];
  if (period === 'yesterday') {
    const d = new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);
    return [d, d];
  }
  if (period === 'year')
    return [iso(m >= 4 ? 3 : -9, 1), iso(m >= 4 ? 15 : 3, 0)];
  const i = months.includes(period)
    ? months.indexOf(period) - (months.indexOf(period) >= m ? 12 : 0)
    : m - (period === 'last month' ? 2 : 1);
  return [iso(i, 1), iso(i + 1, 0)];
}
const pages = {
  customers: '/admin/customers',
  customer: '/admin/customers',
  'customer list': '/admin/customers',
  dashboard: '/admin/dashboard',
  payments: '/admin/payment/new',
  invoices: '/invoices/all',
  sellers: '/sellers',
  quotations: '/quotations/all',
  challans: '/challans/all',
  profile: '/admin/profile',
};
export function localCommand(input) {
  const t = input
    .toLowerCase()
    .replace(/[૦-૯]/g, (c) => String(c.charCodeAt(0) - 0xae6))
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/[₹?!]/g, '')
    .trim();
  const period = /yesterday/.test(t)
    ? 'yesterday'
    : /today|આજે/.test(t)
      ? 'today'
      : /last month|previous month|ગયા મહિને/.test(t)
        ? 'last month'
        : months.find((x) => t.includes(x)) ||
          (/month|મહિને/.test(t) ? 'month' : 'year');
  let m;
  if (
    /^(how (do|to|can)|help)|\b(void|cancel|delete|remove|erase|discard|edit saved|seller payment|paid to)\b/.test(
      t,
    )
  )
    return { action: 'help' };
  const page = t.replace(/^(open|go to|show) (the )?/, '');
  if (Object.hasOwn(pages, page)) return { action: 'navigate', page };
  if (
    (m = t.match(
      /(?:download|reprint|print|find|show)\s+(?:invoice|bill)\s*(?:no\.?|number|#)?\s*(?:(\d\d-\d\d)\/)?(\d+)/,
    ))
  )
    return { action: 'download', number: +m[2], fy: m[1] };
  if (
    (m = t.match(
      /^(?:add\s+)?(\d+(?:\.\d+)?)\s+(.+?)\s+(?:at|@|for)\s*(?:rs\.?\s*)?(\d+(?:\.\d+)?)(?: each)?$/,
    ))
  )
    return {
      action: 'add',
      items: [{ quantity: +m[1], name: m[2], rate: +m[3] }],
    };
  if (
    (m = t.match(
      /(first|second|third|fourth|fifth|(?:row|item)\s*#?(\d+)).*?(quantity|qty|price|rate)\s*(?:to|=)?\s*(\d+(?:\.\d+)?)/,
    ))
  )
    return {
      action: 'change',
      number:
        +m[2] ||
        ['first', 'second', 'third', 'fourth', 'fifth'].indexOf(m[1]) + 1,
      [/qty|quantity/.test(m[3]) ? 'quantity' : 'rate']: +m[4],
    };
  if ((m = t.match(/^(?:apply |set )?(\d+(?:\.\d+)?)\s*%\s*(i?gst)$/)))
    return { action: 'tax', tax: +m[1], inter: m[2] === 'igst' };
  if (
    /(?:create|make|new|generate|prepare|બનાવ).*?(invoice|bill)|invoice.*બનાવ/.test(
      t,
    ) &&
    !/\d/.test(t)
  )
    return { action: 'invoice' };
  if (/statement|સ્ટેટમેન્ટ/.test(t)) return { action: 'statement', period };
  if (/pending|outstanding|balance|unpaid|\bdue\b|બાકી|\bowes?\b/.test(t))
    return { action: 'balance' };
  if (/top .*customer|rank customers/.test(t))
    return { action: 'top', period, number: Number(t.match(/\d+/)?.[0]) || 5 };
  if (/compare|versus|\bvs\b/.test(t)) {
    const periods = months
      .filter((x) => t.includes(x))
      .sort((a, b) => t.indexOf(a) - t.indexOf(b));
    if (periods.length === 2) return { action: 'compare', periods };
    if (t.includes('last month') && t.includes('this month'))
      return { action: 'compare', periods: ['last month', 'month'] };
  }
  if (/sales|revenue|વેચાણ|collections|receipts/.test(t) && !/\d/.test(t))
    return {
      action: /collections|receipts/.test(t) ? 'receipts' : 'sales',
      period,
    };
  if (
    /received|record|add|paid us|enter|મળ્યા|જમા/.test(t) &&
    /payment|received|receipt|paid us|જમા|મળ્યા/.test(t)
  ) {
    const nums = t.match(/\d+(?:\.\d+)?/g);
    if (nums?.length === 1) return { action: 'payment', amount: +nums[0] };
  }
  return null;
}
const normalize = (s) =>
  ' ' +
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\d]+/gu, ' ')
    .trim() +
  ' ';
const help =
  'Ask for today’s sales, a customer balance, a statement or an invoice PDF. Try “Create invoice for ABC” then “Add 5 bearings at 200”. To void an invoice, open Invoices, choose Void and enter a reason. Changes to saved records must be made in the app.';
export async function answer(
  user,
  { text, provider, choice, pending },
  record,
) {
  let cmd =
    localCommand(text) || (choice && pending ? command.parse(pending) : null);
  const parties = await Customer.find({ user })
    .select('name address gstNo openingBalance isArchived')
    .lean();
  const matches = (s) =>
    parties.filter((c) => normalize(s).includes(normalize(c.name)));
  let found = matches(text);
  if (!cmd) {
    let safe = text;
    for (const c of found)
      safe = safe.toLowerCase().replaceAll(c.name.toLowerCase(), 'CUSTOMER');
    cmd = await infer(
      'chat',
      { text: safe, provider, publicRequest: true },
      { record },
    );
    // Only resolve names actually supplied by the user. Never select a party invented by a model.
  }
  const { action, number, period = 'year' } = cmd;
  if (action === 'navigate')
    return { message: 'Open ' + cmd.page, path: pages[cmd.page] };
  if (action === 'help' || action === 'unknown') return { message: help };
  if (action === 'download') {
    const rows = number
      ? await Invoice.find({
          user,
          invoiceNo: number,
          ...(cmd.fy ? { financialYearLabel: cmd.fy } : {}),
        })
          .select('financialYearLabel invoiceNo date status')
          .lean()
      : [];
    const invoice =
      rows.find((x) => String(x._id) === choice) ||
      (rows.length === 1 ? rows[0] : null);
    if (!invoice)
      return {
        message: rows.length
          ? 'Select a financial year.'
          : 'Invoice not found.',
        choices: rows.map((x) => ({
          id: x._id,
          label:
            (x.financialYearLabel || x.date.toISOString().slice(0, 10)) +
            ' / ' +
            number,
        })),
      };
    return {
      message:
        'Download invoice ' +
        number +
        (invoice.status === 'void' ? ' (VOID)' : ''),
      invoice: await Invoice.findOne({ _id: invoice._id, user }).populate(
        'customer',
      ),
    };
  }
  if (['sales', 'receipts', 'top', 'compare'].includes(action)) {
    if (found.length > 1 && action !== 'top') {
      found = found.filter((c) => String(c._id) === choice);
      if (!found.length)
        return {
          message: 'Choose a customer for this report.',
          choices: matches(text).map((c) => ({
            id: c._id,
            label: c.name + ' / ' + c.gstNo,
          })),
        };
    }
    const results = [];
    for (const p of cmd.periods || [period]) {
      const [from, to] = range(p),
        payments = action === 'receipts';
      const rows = await (payments ? Payment : Invoice).aggregate([
        {
          $match: {
            user,
            ...(found.length === 1 && action !== 'top'
              ? { customer: found[0]._id }
              : {}),
            ...(payments ? {} : { status: { $ne: 'void' } }),
            date: {
              $gte: new Date(from),
              $lte: new Date(to + 'T23:59:59.999Z'),
            },
          },
        },
        {
          $group: {
            _id: '$customer',
            amount: { $sum: payments ? '$amountPaid' : '$grandTotal' },
          },
        },
        { $sort: { amount: -1 } },
      ]);
      const total = rows.reduce((a, b) => a + b.amount, 0);
      if (action === 'top')
        return {
          message:
            from +
            ' to ' +
            to +
            '\n' +
            (rows
              .slice(0, Math.min(number || 5, 20))
              .map(
                (x) =>
                  (parties.find((c) => c._id.equals(x._id))?.name ||
                    'Customer') +
                  ' ' +
                  money(x.amount),
              )
              .join('\n') || 'No sales'),
        };
      results.push({ total, label: from + ' to ' + to + ' · ' + money(total) });
    }
    const [a, b] = results;
    return {
      message:
        (action === 'receipts' ? 'Receipts' : 'Sales') +
        (found[0] ? ' for ' + found[0].name : ' for all customers') +
        '\n' +
        results.map((x) => x.label).join('\n') +
        (b
          ? '\nChange ' +
            money(b.total - a.total) +
            (a.total
              ? ' (' + ((b.total / a.total - 1) * 100).toFixed(1) + '%)'
              : '')
          : ''),
    };
  }
  if (['add', 'change', 'tax'].includes(action))
    return { command: cmd, message: 'Review your invoice draft.' };
  const writing = ['invoice', 'payment'].includes(action);
  const options = parties.filter((c) => !writing || !c.isArchived);
  found = found.filter((c) => !writing || !c.isArchived);
  const customer =
    options.find((c) => String(c._id) === choice) ||
    (found.length === 1 ? found[0] : null);
  if (!customer) {
    if (
      action === 'balance' &&
      /^(?:show )?(?:all )?(?:pending (?:customer )?payments|outstanding balances)$/.test(
        text.toLowerCase(),
      )
    )
      return { message: 'View customer balances', path: '/admin/billinfo' };
    return {
      message: options.length
        ? 'Choose the customer to continue.'
        : 'Add a customer first.',
      pending: cmd,
      ...(!options.length ? { path: '/admin/customers' } : {}),
      choices: (found.length ? found : options)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((c) => ({ id: c._id, label: c.name + ' · ' + c.gstNo })),
    };
  }
  if (action === 'statement') {
    const [from, to] = range(period);
    return {
      message: 'View statement for ' + customer.name,
      path: '/statement/' + customer._id + '?from=' + from + '&to=' + to,
    };
  }
  if (action === 'balance') {
    const sums = await Promise.all(
      [Invoice, Payment].map((Model, i) =>
        Model.aggregate([
          {
            $match: {
              user,
              customer: customer._id,
              ...(i ? {} : { status: { $ne: 'void' } }),
            },
          },
          {
            $group: {
              _id: null,
              total: { $sum: i ? '$amountPaid' : '$grandTotal' },
            },
          },
        ]),
      ),
    );
    const balance =
      (customer.openingBalance || 0) +
      (sums[0][0]?.total || 0) -
      (sums[1][0]?.total || 0);
    return {
      message:
        customer.name +
        ' · ' +
        (balance < 0 ? 'Credit ' : 'Amount due ') +
        money(Math.abs(balance)),
      path: '/statement/' + customer._id,
    };
  }
  return {
    command: cmd,
    customer,
    date: today(),
    remarks: text.match(/\b(?:neft|upi|cash|rtgs|cheque)\b/i)?.[0] || '',
    message: 'Review the ' + action + ' for ' + customer.name + '.',
  };
}
