import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import AdminSidebar from '../components/AdminSidebar';
import { PaginationControls } from '../components/ListControls';
import { formatDocumentNumber } from '../services/helper';
import api from '../axiosSetup';
import './Sales.scss';

const stages = ['New', 'Contacted', 'Qualified', 'Quoted', 'Won', 'Lost'];
const closed = (stage) => stage === 'Won' || stage === 'Lost';
const displayDate = (value) => value.split('-').reverse().join('/');
const quoteLabel = (quote) =>
  [
    formatDocumentNumber(quote.quoteNo, quote.financialYearLabel),
    quote.customer?.name,
    quote.grandTotal != null && '₹' + quote.grandTotal.toLocaleString('en-IN'),
  ]
    .filter(Boolean)
    .join(' · ');

function QuotePicker({ quote, onChange }) {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (quote || !search.trim()) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get('/api/quotations', {
          params: { search, limit: 10 },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setResults(data.quotations);
        setMessage(
          data.quotations.length
            ? 'Select a quotation or refine your search.'
            : 'No quotations found.',
        );
      } catch (e) {
        if (!controller.signal.aborted)
          setMessage(e.uiMessage || 'Could not search quotations.');
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, quote]);
  if (quote)
    return (
      <div className="sales-link">
        <strong>{quoteLabel(quote)}</strong>
        <button type="button" onClick={() => onChange(null)}>
          Unlink
        </button>
      </div>
    );
  return (
    <div>
      <label>
        Link a saved quotation
        <input
          type="search"
          placeholder="Search by customer or quote number"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setResults([]);
            setMessage('');
          }}
        />
      </label>
      {search.trim() && (
        <div className="sales-choices">
          <small>{message}</small>
          {results.map((item) => (
            <button
              type="button"
              key={item._id}
              onClick={() => {
                onChange(item);
                setSearch('');
              }}
            >
              {quoteLabel(item)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function LeadEditor({ initial, onClose, onSaved }) {
  const [lead, setLead] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const update = (patch) => setLead((current) => ({ ...current, ...patch }));
  const field = (name) => ({
    value: lead[name] || '',
    onChange: (e) => update({ [name]: e.target.value }),
  });
  const link = (quotation) => {
    const stage = quotation && !closed(lead.stage) ? 'Quoted' : lead.stage;
    update({
      quotation,
      stage,
      company: lead.company || quotation?.customer?.name || '',
    });
  };
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const {
        company,
        contact,
        requirement,
        source,
        stage,
        followUp,
        quotation,
        note,
      } = lead;
      const body = {
        company,
        contact,
        requirement,
        source,
        stage,
        note,
        followUp: closed(stage) ? null : followUp,
        quotation: quotation?._id || null,
        version: lead.__v,
      };
      if (lead._id) await api.put('/api/leads/' + lead._id, body);
      else await api.post('/api/leads', body);
      toast.success('Lead saved');
      onSaved();
    } catch (e) {
      setError(e.uiMessage || 'Could not save this lead.');
      setBusy(false);
    }
  }
  return (
    <section className="sales-editor">
      <form onSubmit={submit}>
        <h2>{lead._id ? 'Update lead' : 'New lead'}</h2>
        <fieldset disabled={busy}>
          <div className="sales-pair">
            <label>
              Company or buyer
              <input required maxLength={160} {...field('company')} />
            </label>
            <label>
              Contact person, phone or email
              <input maxLength={160} {...field('contact')} />
            </label>
          </div>
          <label>
            Requirement
            <textarea
              required
              maxLength={1500}
              placeholder="Equipment, capacity and site"
              {...field('requirement')}
            />
          </label>
          <QuotePicker quote={lead.quotation} onChange={link} />
          <div className="sales-pair">
            <label>
              Lead source
              <input list="sales-sources" maxLength={80} {...field('source')} />
            </label>
            <datalist id="sales-sources">
              {[
                'Instagram',
                'Website',
                'WhatsApp',
                'Referral',
                'Existing customer',
                'Site visit',
                'Direct enquiry',
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </datalist>
            <label>
              Stage
              <select {...field('stage')}>
                {stages.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          </div>
          {!closed(lead.stage) && (
            <label>
              Next follow-up (IST)
              <input type="date" required {...field('followUp')} />
            </label>
          )}
          <label>
            New activity note
            <textarea
              maxLength={1500}
              placeholder="What happened? What is the next step?"
              {...field('note')}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="sales-actions">
            <button className="sales-primary" type="submit">
              {busy ? 'Saving…' : 'Save lead'}
            </button>
            <button type="button" onClick={onClose}>
              Cancel
            </button>
          </div>
        </fieldset>
      </form>
      {!!lead.history?.length && (
        <div className="sales-history">
          <h3>Activity</h3>
          {[...lead.history].reverse().map((item) => (
            <article key={item._id}>
              <strong>
                {item.stage} ·{' '}
                {new Date(item.date).toLocaleString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                })}{' '}
                IST
              </strong>
              {item.quoteLabel && <p>Quote {item.quoteLabel}</p>}
              {item.followUp && <p>Follow-up {displayDate(item.followUp)}</p>}
              <p>{item.note}</p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

const defaults = { view: 'open', stage: '', search: '', page: 1, limit: 10 };
export default function Sales() {
  const navigate = useNavigate();
  const location = useLocation();
  const fromQuote = location.state?.quotation;
  const [query, setQuery] = useState(defaults);
  const [editor, setEditor] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError('');
    const timer = setTimeout(
      async () => {
        try {
          const { data } = await api.get('/api/leads', {
            params: fromQuote ? { quotation: fromQuote._id } : query,
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          setResult(data);
          if (fromQuote)
            setEditor(
              data.leads[0] || {
                company: fromQuote.customer?.name || '',
                requirement:
                  fromQuote.quotationProducts
                    ?.map((p) => p.name)
                    .join(', ')
                    .slice(0, 1500) || '',
                quotation: fromQuote,
                stage: 'Quoted',
                followUp: data.today,
              },
            );
        } catch (e) {
          if (!controller.signal.aborted)
            setError(e.uiMessage || 'Could not load leads.');
        }
      },
      query.search ? 250 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, revision, fromQuote]);
  function filter(patch) {
    setQuery({ ...query, page: 1, ...patch });
  }
  function close() {
    setEditor(null);
    if (fromQuote) navigate('/quotations/all', { replace: true });
    else setRevision((n) => n + 1);
  }
  return (
    <div className="admin-container">
      <AdminSidebar />
      <main className="sales">
        <header>
          <h1>Sales &amp; follow-ups</h1>
          {!editor && !fromQuote && (
            <div className="sales-actions">
              <Link to="/quotations/all">Quotations</Link>
              <button
                className="sales-primary"
                disabled={!result}
                onClick={() =>
                  setEditor({ stage: 'New', followUp: result.today })
                }
              >
                New lead
              </button>
            </div>
          )}
        </header>
        {editor ? (
          <LeadEditor initial={editor} onClose={close} onSaved={close} />
        ) : (
          <>
            {!fromQuote && (
              <div className="sales-filters">
                <input
                  type="search"
                  aria-label="Search leads"
                  placeholder="Company, requirement, contact or source"
                  maxLength={64}
                  value={query.search}
                  onChange={(e) => filter({ search: e.target.value })}
                />
                <select
                  aria-label="Follow-up view"
                  value={query.view}
                  onChange={(e) => filter({ view: e.target.value, stage: '' })}
                >
                  <option value="open">Open leads</option>
                  <option value="due">Due or overdue</option>
                  <option value="upcoming">Upcoming</option>
                  <option value="quoted">Linked quotations</option>
                  <option value="all">All leads</option>
                </select>
                <select
                  aria-label="Filter by stage"
                  value={query.stage}
                  onChange={(e) =>
                    filter({
                      stage: e.target.value,
                      view: closed(e.target.value) ? 'all' : query.view,
                    })
                  }
                >
                  <option value="">All stages</option>
                  {stages.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </div>
            )}
            {error ? (
              <p role="alert">
                {error}{' '}
                <button onClick={() => setRevision((n) => n + 1)}>Retry</button>
              </p>
            ) : !result ? (
              <p>Loading leads…</p>
            ) : (
              <>
                {!result.leads.length && (
                  <p className="sales-empty">
                    No leads in this view. Add a lead or choose another filter.
                  </p>
                )}
                {result.leads.map((lead) => (
                  <article className="sales-row" key={lead._id}>
                    <div>
                      <h3>{lead.company}</h3>
                      <p>
                        {[lead.contact, lead.source]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <div>
                      <p>{lead.requirement}</p>
                      {lead.quotation && (
                        <strong>Quote {quoteLabel(lead.quotation)}</strong>
                      )}
                      {!lead.quotation && lead.history.at(-1)?.quoteLabel && (
                        <small>Previous quotation unavailable</small>
                      )}
                    </div>
                    <div>
                      <strong>{lead.stage}</strong>
                      {lead.followUp && (
                        <p
                          className={
                            lead.followUp <= result.today ? 'sales-due' : ''
                          }
                        >
                          {lead.followUp === result.today
                            ? 'Due today'
                            : (lead.followUp < result.today
                                ? 'Overdue · '
                                : '') + displayDate(lead.followUp)}
                        </p>
                      )}
                    </div>
                    <button onClick={() => setEditor(lead)}>Review</button>
                  </article>
                ))}
                <PaginationControls
                  pagination={result.pagination}
                  onPageChange={(page) => filter({ page })}
                  onLimitChange={(limit) => filter({ limit })}
                />
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
