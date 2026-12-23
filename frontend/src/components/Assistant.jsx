import { billingChanged } from '../hooks/useBillingRevision';
import { useState, useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  FiArrowUp,
  FiBarChart2,
  FiFileText,
  FiMessageSquare,
  FiPaperclip,
  FiX,
} from 'react-icons/fi';
import api from '../axiosSetup';
import { Rows, Voice, cleanRows, validRows } from './AssistantMedia';
import { recalculateDocument } from '../services/documentTotals';
import { savedDocumentPdf } from '../services/savedDocumentPdf';
import { getPdfExtras } from '../services/pdfPayload';
import { DEFAULT_PAYMENT_TERMS } from '../services/invoiceTerms';
import {
  attachmentPages,
  mergeImportPages,
} from '../services/assistantDocuments';

const models = {
  gemini: 'Gemini Flash Lite',
  cloudflare: 'Cloudflare Workers AI',
};
const starterPrompts = [
  'Show today’s sales',
  'Check a customer balance',
  'Create an invoice',
];

export default function Assistant() {
  const user = useSelector((s) => s.user.user);
  const { pathname } = useLocation();
  if (
    !user ||
    ['/', '/login', '/register', '/invoices/preview'].includes(pathname)
  )
    return null;
  return <Panel key={user._id} user={user} />;
}
const fresh = () => ({
  id: crypto.randomUUID(),
  kind: 'invoice',
  date: new Date(Date.now() + 19800000).toISOString().slice(0, 10),
  gst: 9,
  gstType: 'intraState',
  invoiceProducts: [],
  expires: Date.now() + 1800000,
});
function Panel({ user }) {
  const [open, setOpen] = useState(false),
    [text, setText] = useState(''),
    [busy, setBusy] = useState(false),
    [provider, setProvider] = useState('cloudflare');
  const [attachment, setAttachment] = useState(null);
  const [progress, setProgress] = useState('');
  const [customerOptions, setCustomerOptions] = useState([]);
  const [messages, setMessages] = useState([]),
    [draft, setDraft] = useState(null),
    [reply, setReply] = useState(null);
  const navigate = useNavigate(),
    history = useRef(),
    picker = useRef();

  const [usage, setUsage] = useState(null);
  async function showUsage() {
    try {
      const { data } = await api.get('/api/ai/usage');
      setUsage(data);
    } catch {
      say('Usage details unavailable.');
    }
  }
  const say = (message, role = 'assistant') =>
    setMessages((old) => [...old.slice(-39), { message, role }]);
  useEffect(() => {
    if (history.current)
      history.current.scrollTop = history.current.scrollHeight;
  }, [messages, open]);
  useEffect(() => {
    if (!draft) return;
    const t = setTimeout(
      () => {
        setDraft(null);
        say('Draft expired after 30 minutes.');
      },
      Math.max(0, draft.expires - Date.now()),
    );
    return () => clearTimeout(t);
  }, [draft]);
  const payment = draft?.kind === 'payment';
  const rows = draft?.invoiceProducts || [];
  const totals = {
    products: cleanRows(rows),
    gst: draft?.gst,
    gstType: draft?.gstType,
    invoiceDiscount: draft?.invoiceDiscount,
  };
  recalculateDocument(totals);
  const update = (fields) => setDraft((old) => ({ ...old, ...fields }));
  function append(items) {
    if (payment) {
      say('Finish or cancel the payment first.');
      return;
    }
    setDraft((old) => ({
      ...(old || fresh()),
      invoiceProducts: [...(old?.invoiceProducts || []), ...items],
    }));
  }
  async function ask(prompt, choice) {
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setText('');
    setReply(null);
    if (!choice) say(prompt, 'user');
    try {
      const { data } = await api.post('/api/ai/chat', {
        text: prompt,
        choice,
        pending: choice ? reply?.pending : undefined,
        provider,
      });
      setReply({ ...data, prompt });
      say(data.message);
      const c = data.command;
      if (!c) return;
      if (c.action === 'add') append(c.items || []);
      if (c.action === 'change') {
        if (!rows[c.number - 1]) return say('Choose an existing item number.');
        update({
          invoiceProducts: rows.map((r, i) =>
            i === c.number - 1
              ? {
                  ...r,
                  quantity: c.quantity ?? r.quantity,
                  rate: c.rate ?? r.rate,
                }
              : r,
          ),
        });
      }
      if (c.action === 'tax') {
        if (!draft || payment || ![12, 18].includes(c.tax))
          return say('Start an invoice and choose 12% or 18% GST.');
        update({
          gst: c.tax / 2,
          gstType: c.inter ? 'interState' : 'intraState',
        });
      }
      if (['invoice', 'payment'].includes(c.action)) {
        if (
          draft &&
          (payment ||
            c.action === 'payment' ||
            (draft.customer && draft.customer._id !== data.customer._id))
        )
          return say('Finish or cancel your existing draft first.');
        setDraft({
          ...(draft || fresh()),
          kind: c.action,
          customer: data.customer,
          date: data.date,
          amountPaid: c.amount ?? '',
          remarks: data.remarks,
          invoiceProducts: [...rows, ...(c.items || [])],
          ...(c.inter ? { gstType: 'interState' } : {}),
          ...([12, 18].includes(c.tax) ? { gst: c.tax / 2 } : {}),
        });
      }
    } catch (e) {
      say(e.response?.data?.message || 'Request failed. Try again.');
      setText(prompt);
    } finally {
      setBusy(false);
    }
  }
  async function send() {
    if (busy) return;
    if (!attachment) return ask(text);
    if (payment)
      return say(
        'Finish or cancel the payment draft before importing a document.',
      );
    if (draft && (draft.invoiceProducts.length || draft.orderNo)) {
      return say(
        'Finish or cancel the current invoice draft before importing another document.',
      );
    }
    setBusy(true);
    setReply(null);
    say([text.trim(), attachment.name].filter(Boolean).join('\n'), 'user');
    try {
      const pages = [];
      setProgress('Preparing attachment…');
      for await (const page of attachmentPages(attachment)) {
        setProgress('Reading page ' + (pages.length + 1) + '…');
        const { data } = await api.post('/api/ai/import-page', {
          ...page,
          provider,
          text: text.trim(),
        });
        pages.push(data);
      }
      const { items, document, conflicts } = mergeImportPages(pages);
      if (!items.length)
        throw new Error('No invoice items were found. Try a clearer copy.');
      if (items.length > 100)
        throw new Error(
          'The document contains more than 100 items. Import a smaller section.',
        );
      const { customerName, customerGst, gst, gstType, ...fields } = document;
      const conflictingBuyer = conflicts.some((field) =>
        ['customerName', 'customerGst'].includes(field),
      );
      const { data } = await api.post(
        '/api/ai/import-customers',
        conflictingBuyer ? {} : { customerName, customerGst },
      );
      setCustomerOptions(data.customers);
      setDraft({
        ...fresh(),
        ...fields,
        imported: true,
        customer:
          data.match ||
          (!customerName && !customerGst && !conflictingBuyer
            ? draft?.customer
            : null),
        sourceBuyer: [customerName, customerGst].filter(Boolean).join(' · '),
        invoiceProducts: items,
        gst:
          [12, 18].includes(gst) && !conflicts.includes('gst') ? gst / 2 : '',
        gstType: gstType && !conflicts.includes('gstType') ? gstType : '',
      });
      const providerNames = [
        ...new Set(pages.map((p) => models[p.provider]).filter(Boolean)),
      ].join(' and ');
      say(
        'Imported ' +
          items.length +
          ' item' +
          (items.length === 1 ? '' : 's') +
          (providerNames ? ' using ' + providerNames : '') +
          '. Review the customer, order details and tax before saving.' +
          (conflicts.length
            ? ' Pages disagree on ' +
              [...new Set(conflicts)].join(', ') +
              '. Check the original document.'
            : ''),
      );
      setAttachment(null);
      setText('');
    } catch (error) {
      say(
        error.response?.data?.message ||
          error.message ||
          'Could not read the attachment.',
      );
    } finally {
      setProgress('');
      setBusy(false);
    }
  }
  function orderFields() {
    return {
      orderNo: draft.orderNo || '',
      orderDate: draft.orderDate || '',
      deliveryDate: draft.deliveryDate || '',
      destination: draft.destination || '',
      invoiceDiscount: Number(draft.invoiceDiscount || 0),
      shipTo: draft.shipTo
        ? {
            name: draft.shipTo.name || '',
            address: draft.shipTo.address || '',
            gstNo: draft.shipTo.gstNo || '',
          }
        : null,
    };
  }
  function go(path, state) {
    setOpen(false);
    navigate(path, { state });
  }
  async function print(invoice) {
    try {
      const { generateInvoicePDF } =
        await import('../services/pdfGeneratorService');
      generateInvoicePDF({
        ...getPdfExtras(user),
        customer: invoice.customer,
        ...savedDocumentPdf(invoice, 'invoice'),
      });
    } catch {
      say('PDF unavailable. Download again from Invoices.');
    }
  }
  async function confirm() {
    if (busy || !draft || draft.expires < Date.now()) return;
    setBusy(true);
    try {
      const payload = {
        id: draft.id,
        kind: draft.kind,
        customer: draft.customer._id,
        date: draft.date,
        ...(payment
          ? { amountPaid: Number(draft.amountPaid), remarks: draft.remarks }
          : {
              ...orderFields(),
              invoiceProducts: cleanRows(rows),
              gst: draft.gst,
              gstType: draft.gstType,
              termsAndConditions: DEFAULT_PAYMENT_TERMS,
            }),
      };
      const { data } = await api.post('/api/ai/confirm', payload);
      setDraft(null);
      setReply(null);
      setUsage(null);
      billingChanged();
      say(
        payment
          ? 'Payment saved.'
          : 'Invoice ' + data.invoice.invoiceNo + ' saved.',
      );
      if (data.invoice) await print(data.invoice);
    } catch (e) {
      say(
        e.response?.data?.message ||
          'Save status unknown. Check your list or retry this same confirmation.',
      );
    } finally {
      setBusy(false);
    }
  }
  if (!open)
    return (
      <button className="ai-launch" onClick={() => setOpen(true)}>
        Ask assistant
      </button>
    );
  return (
    <section
      className="ai-panel"
      aria-label="Billing assistant"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !busy) setOpen(false);
      }}
    >
      <header>
        <div className="ai-identity">
          <span>
            <FiMessageSquare aria-hidden="true" />
          </span>
          <strong>Billing assistant</strong>
        </div>
        <button
          className="ai-icon"
          aria-label="Usage"
          title="Usage"
          onClick={() => (usage ? setUsage(null) : showUsage())}
        >
          <FiBarChart2 />
        </button>
        <button
          className="ai-icon"
          aria-label="Close assistant"
          title="Close assistant"
          onClick={() => setOpen(false)}
        >
          <FiX />
        </button>
      </header>
      <div className="ai-body" ref={history}>
        {usage && (
          <div>
            <strong>Cloud calls today (UTC)</strong>
            {Object.entries(usage.providers).map(([kind, providers]) => (
              <p key={kind}>
                {kind} ·{' '}
                {providers
                  .map((p) => p.provider + (p.retryAt ? ' (paused)' : ''))
                  .join(', ') || 'unconfigured'}
              </p>
            ))}
            {usage.usage.map((u, i) => (
              <small key={i}>
                {u._id.provider} · {u._id.kind} · {u._id.status} · {u.calls}{' '}
                calls
                <br />
              </small>
            ))}
            {!usage.usage.length && <small>No calls recorded</small>}
          </div>
        )}
        <div className="ai-history" aria-live="polite">
          {!messages.length && (
            <div className="ai-welcome">
              <h2>How can I help?</h2>
              <p>
                Ask about your billing or attach a purchase order to start an
                invoice.
              </p>
              <div>
                {starterPrompts.map((prompt) => (
                  <button key={prompt} onClick={() => setText(prompt)}>
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <p key={i} className={'ai-bubble ai-bubble-' + m.role}>
              {m.message}
            </p>
          ))}
          {busy && (
            <p role="status" className="ai-bubble ai-bubble-assistant">
              {progress || 'Working…'}
            </p>
          )}
        </div>
        {reply?.path && <button onClick={() => go(reply.path)}>Open</button>}
        {reply?.invoice && (
          <button onClick={() => print(reply.invoice)}>Download PDF</button>
        )}
        {!!reply?.choices?.length && (
          <select
            aria-label="Choose matching record"
            value=""
            onChange={(e) => ask(reply.prompt, e.target.value)}
          >
            <option value="">Choose…</option>
            {reply.choices.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        )}
        {draft && (
          <fieldset disabled={busy} className="ai-review">
            <legend>{payment ? 'Customer receipt' : 'Invoice draft'}</legend>
            <strong>
              {draft.customer?.name ||
                'Type “Create invoice for …” to select a customer'}
            </strong>
            {draft.imported && (
              <>
                {draft.sourceBuyer && (
                  <p>Buyer on document · {draft.sourceBuyer}</p>
                )}
                <label>
                  Customer
                  <select
                    value={draft.customer?._id || ''}
                    onChange={(e) =>
                      update({
                        customer:
                          customerOptions.find(
                            (c) => c._id === e.target.value,
                          ) || null,
                      })
                    }
                  >
                    <option value="">Select customer</option>
                    {customerOptions.map((customer) => (
                      <option key={customer._id} value={customer._id}>
                        {customer.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="ai-order-fields">
                  {[
                    ['orderNo', 'PO number', 'text'],
                    ['orderDate', 'PO date', 'date'],
                    ['deliveryDate', 'Delivery date', 'date'],
                    ['destination', 'Destination', 'text'],
                    ['invoiceDiscount', 'Order discount', 'number'],
                  ].map(([field, label, type]) => (
                    <label key={field}>
                      {label}
                      <input
                        type={type}
                        min={type === 'number' ? 0 : undefined}
                        step={type === 'number' ? 'any' : undefined}
                        value={draft[field] ?? ''}
                        onChange={(e) => update({ [field]: e.target.value })}
                      />
                    </label>
                  ))}
                </div>
                {draft.shipTo && (
                  <p>
                    Ship to ·{' '}
                    {[
                      draft.shipTo.name,
                      draft.shipTo.address,
                      draft.shipTo.gstNo,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </>
            )}
            <label>
              Date
              <input
                type="date"
                value={draft.date}
                onChange={(e) => update({ date: e.target.value })}
              />
            </label>
            {payment ? (
              <>
                <label>
                  Amount received
                  <input
                    type="number"
                    value={draft.amountPaid}
                    onChange={(e) => update({ amountPaid: e.target.value })}
                  />
                </label>
                <label>
                  Remarks
                  <input
                    value={draft.remarks}
                    onChange={(e) => update({ remarks: e.target.value })}
                  />
                </label>
              </>
            ) : (
              <>
                <Rows
                  rows={rows}
                  setRows={(invoiceProducts) => update({ invoiceProducts })}
                />
                <button onClick={() => append([{}])}>Add item</button>
                <label>
                  GST
                  <select
                    value={draft.gst}
                    onChange={(e) => update({ gst: Number(e.target.value) })}
                  >
                    <option value="">Select rate</option>
                    <option value="6">12%</option>
                    <option value="9">18%</option>
                  </select>
                </label>
                <select
                  aria-label="Tax type"
                  value={draft.gstType}
                  onChange={(e) => update({ gstType: e.target.value })}
                >
                  <option value="">Select tax type</option>
                  <option value="intraState">CGST + SGST</option>
                  <option value="interState">IGST</option>
                </select>
                {validRows(rows) && draft.gst && draft.gstType && (
                  <p>
                    Subtotal ₹{totals.totalAmount} · Tax ₹
                    {(
                      totals.taxBreakup.cgst +
                      totals.taxBreakup.sgst +
                      totals.taxBreakup.igst
                    ).toFixed(2)}{' '}
                    · Round off ₹{totals.taxBreakup.roundOff}
                    <br />
                    <strong>Total ₹{totals.grandTotal}</strong>
                  </p>
                )}
              </>
            )}
            <button
              disabled={
                !draft.customer ||
                !draft.date ||
                (payment
                  ? !(Number(draft.amountPaid) > 0)
                  : !validRows(rows) ||
                    !draft.gst ||
                    !draft.gstType ||
                    Number(draft.invoiceDiscount) < 0)
              }
              onClick={confirm}
            >
              {payment ? 'Confirm payment' : 'Confirm & generate PDF'}
            </button>
            <button
              disabled={!payment && rows.length > 0 && !validRows(rows)}
              onClick={() => {
                go(payment ? '/admin/payment/new' : '/admin/invoice/new', {
                  assistant: {
                    ...draft,
                    ...(!payment ? orderFields() : {}),
                    owner: user._id,
                    invoiceProducts: cleanRows(rows),
                  },
                });
                setDraft(null);
              }}
            >
              Edit in full form
            </button>
            <button onClick={() => setDraft(null)}>Cancel draft</button>
          </fieldset>
        )}
      </div>
      <form
        className="ai-composer"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        {attachment && (
          <div className="ai-attachment">
            <FiFileText aria-hidden="true" />
            <span>{attachment.name}</span>
            <button
              type="button"
              className="ai-icon"
              disabled={busy}
              aria-label="Remove attachment"
              onClick={() => setAttachment(null)}
            >
              <FiX />
            </button>
          </div>
        )}
        <textarea
          aria-label="Billing question"
          placeholder="Type or speak, then send"
          maxLength={1500}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              if (attachment || text.trim()) send();
            }
          }}
        />
        <div className="ai-composer-tools">
          <input
            ref={picker}
            hidden
            type="file"
            accept="image/*,application/pdf,.pdf"
            aria-label="Choose photo or PDF"
            onChange={(e) => {
              if (e.target.files[0]) setAttachment(e.target.files[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="ai-icon"
            title="Attach photo or PDF"
            aria-label="Attach photo or PDF"
            disabled={busy}
            onClick={() => picker.current.click()}
          >
            <FiPaperclip />
          </button>
          <Voice provider={provider} onText={setText} disabled={busy} compact />
          <select
            aria-label="AI model"
            value={provider}
            disabled={busy}
            onChange={(e) => setProvider(e.target.value)}
          >
            {Object.entries(models).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="ai-send"
            disabled={busy || (!text.trim() && !attachment)}
            aria-label="Send"
            title="Send"
          >
            <FiArrowUp />
          </button>
        </div>
        {provider === 'gemini' && (
          <small className="ai-provider-note">
            Use Gemini Free with sample data. Use Cloudflare for customer
            purchase orders.
          </small>
        )}
      </form>
    </section>
  );
}
