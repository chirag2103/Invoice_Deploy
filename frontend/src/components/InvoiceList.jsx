import { useBillingRevision } from '../hooks/useBillingRevision';
import { savedDocumentPdf } from '../services/savedDocumentPdf';
import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { InvoiceStatus, VoidInvoiceButton } from './InvoiceStatus';
import AdminSidebar from './AdminSidebar';
import { fetchInvoices } from '../slices/invoiceSlice';
import { ListToolbar, PaginationControls, AMOUNT_SORT_OPTIONS } from './ListControls';
import {
  formatDocumentNumber,
  formatNumberWithCommas,
} from '../services/helper.js';
import { getPdfExtras } from '../services/pdfPayload';

const InvoiceList = () => {
  const revision = useBillingRevision();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const {
    invoices,
    pagination,
    loading,
    error,
    availableFinancialYears,
    currentFinancialYear,
  } = useSelector(
    (state) => state.invoice
  );
  const user = JSON.parse(localStorage.getItem('user') || '{}');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [selectedFinancialYear, setSelectedFinancialYear] = useState(null);
  const [sort, setSort] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const formatDate = (inputDate) => {
    if (!inputDate) return '';
    const [yyyy, mm, dd] = inputDate.split('-');
    return `${dd}-${mm}-${yyyy}`;
  };

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 250);

    return () => clearTimeout(timeoutId);
  }, [searchInput]);

  useEffect(() => {
    if (selectedFinancialYear === null && currentFinancialYear) {
      setSelectedFinancialYear(currentFinancialYear);
      return;
    }

    dispatch(
      fetchInvoices({
        page,
        limit,
        search,
        sort,
        financialYear: selectedFinancialYear || undefined,
      })
    );
  }, [dispatch, page, limit, search, sort, selectedFinancialYear, currentFinancialYear, revision]);

  const handlePrint = async (invoice, invoicefor) => {
    const { generateInvoicePDF } = await import(
      '../services/pdfGeneratorService.js'
    );
    generateInvoicePDF({
      challanNo: invoice.challanNo || '',
      gst: invoice.gst,
      gstType: invoice.gstType || 'intraState',
      invoicefor,
      billNo: formatDocumentNumber(
        invoice.invoiceNo,
        invoice.financialYearLabel
      ),
      products: invoice.invoiceProducts,
      customer: invoice.customer,
      date: invoice.date.split('T'),
      challanDate: invoice.challanDate?.split('T'),
      grandTotal: invoice.grandTotal,
      totalAmount: invoice.invoiceTotal,
      invoiceDiscount: invoice.invoiceDiscount || 0,
      termsAndConditions: invoice.termsAndConditions || '',
      orderNo: invoice?.orderNo,
      orderDate: invoice?.orderDate?.split('T'),
      ...getPdfExtras(user),
      ...savedDocumentPdf(invoice, 'invoice'),
    });
  };

  const handleOldPrint = (invoice, invoicefor) => {
    navigate('/invoices/preview', {
      state: {
        ...savedDocumentPdf(invoice, 'invoice'),
        customer: invoice.issuedSnapshot?.customer || invoice.customer,
        invoicefor,
        date: invoice.date.split('T')[0],
        challanDate: invoice.challanDate?.split('T')[0],
        orderDate: invoice.orderDate?.split('T')[0],
      },
    });
  };

  return (
    <div className='admin-container'>
      <AdminSidebar />
      <main className='invoice-list'>
        <div className='invoice-container'>
          <ListToolbar
            sort={sort}
            sortOptions={AMOUNT_SORT_OPTIONS}
            onSortChange={(value) => { setSort(value); setPage(1); }}
            title='Invoices'
            subtitle='Search invoice number, customer, amount, or place of supply.'
            search={searchInput}
            onSearchChange={setSearchInput}
            searchPlaceholder='Search invoices'
            actions={
              <select
                aria-label='Financial year'
                value={selectedFinancialYear || ''}
                onChange={(event) => {
                  setSelectedFinancialYear(event.target.value);
                  setPage(1);
                }}
              >
                <option value=''>All FY</option>
                {availableFinancialYears.map((financialYear) => (
                  <option key={financialYear} value={financialYear}>
                    FY {financialYear}
                  </option>
                ))}
              </select>
            }
          />
          {error ? <p>Error: {error}</p> : null}
          {loading ? <p>Loading...</p> : null}
          <div>
            <table>
              <thead>
                <tr>
                  <td>Invoice No</td>
                  <td>Company</td>
                  <td>Date</td>
                  <td>Amount</td>
                  <td>Status</td>
                  <td>Actions</td>
                  <td>Original Print</td>
                  <td>Duplicate Print</td>
                  <td>Old Original Print</td>
                  <td>Old Duplicate Print</td>
                </tr>
              </thead>
              <tbody>
                  {invoices.map((invoice) => (
                    <tr key={invoice._id}>
                      <td>
                        {formatDocumentNumber(
                          invoice.invoiceNo,
                          invoice.financialYearLabel
                        )}
                      </td>
                    <td>{invoice?.customer?.name}</td>
                    <td>{formatDate(invoice.date.split('T')[0])}</td>
                    <td>{formatNumberWithCommas(invoice.grandTotal)}{invoice.status === 'void' && <small className='invoice-excluded'>Excluded from totals</small>}</td>
                    <td><InvoiceStatus invoice={invoice} /></td>
                    <td><VoidInvoiceButton invoice={invoice} onVoided={() => dispatch(fetchInvoices({ page, limit, search, sort, financialYear: selectedFinancialYear || undefined }))} /></td>
                    <td>
                      <button onClick={() => handlePrint(invoice, 'Original Copy')}>
                        Original
                      </button>
                    </td>
                    <td>
                      <button onClick={() => handlePrint(invoice, 'Duplicate Copy')}>
                        Duplicate
                      </button>
                    </td>
                    <td>
                      <button onClick={() => handleOldPrint(invoice, 'Original Copy')}>
                        Old Original
                      </button>
                    </td>
                    <td>
                      <button onClick={() => handleOldPrint(invoice, 'Duplicate Copy')}>
                        Old Duplicate
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls
            pagination={pagination}
            onPageChange={setPage}
            onLimitChange={(value) => {
              setLimit(value);
              setPage(1);
            }}
          />
        </div>
      </main>
    </div>
  );
};

export default InvoiceList;
