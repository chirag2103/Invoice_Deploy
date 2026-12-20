import { savedDocumentPdf } from '../services/savedDocumentPdf';
import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import AdminSidebar from './AdminSidebar';
import { fetchQuotations } from '../slices/quotationSlice';
import { formatDocumentNumber, formatNumberWithCommas } from '../services/helper';
import { getPdfExtras } from '../services/pdfPayload';
import { ListToolbar, PaginationControls, AMOUNT_SORT_OPTIONS } from './ListControls';

const QuotationList = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const {
    quotations,
    pagination,
    loading,
    error,
    availableFinancialYears,
    currentFinancialYear,
  } = useSelector(
    (state) => state.quotation
  );
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [selectedFinancialYear, setSelectedFinancialYear] = useState(null);
  const [sort, setSort] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const user = JSON.parse(localStorage.getItem('user') || '{}');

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
      fetchQuotations({
        page,
        limit,
        search,
        sort,
        financialYear: selectedFinancialYear || undefined,
      })
    );
  }, [dispatch, page, limit, search, sort, selectedFinancialYear, currentFinancialYear]);

  const handlePrint = async (quotation) => {
    const { generateQuotationPDF } = await import(
      '../services/pdfGeneratorService'
    );
    generateQuotationPDF({
      customer: quotation.customer,
      quotationNo: formatDocumentNumber(
        quotation.quoteNo,
        quotation.financialYearLabel
      ),
      date: quotation.date.split('T')[0],
      products: quotation.quotationProducts,
      gst: quotation.gst,
      gstType: quotation.gstType || 'intraState',
      totalAmount: quotation.invoiceTotal,
      grandTotal: quotation.grandTotal,
      technicalSpecifications: quotation.technicalSpecifications || [],
      termsAndConditions: quotation.termsAndConditions || [],
      ...savedDocumentPdf(quotation, 'quotation'),
      ...getPdfExtras(user),
    });
  };

  const handleConvertToInvoice = (quotation) => {
    navigate('/admin/invoice/new', {
      state: { fromQuotation: true, quotation },
    });
  };

  const handleEditQuotation = (quotation) => {
    navigate(`/quotations/${quotation._id}/edit`, { state: { quotation } });
  };

  const handleOldPrint = (quotation) => {
    navigate('/invoices/preview', {
      state: {
        ...savedDocumentPdf(quotation, 'quotation'),
        gst: quotation.gst,
        invoicefor: 'Quotation',
        billNo: formatDocumentNumber(
          quotation.quoteNo,
          quotation.financialYearLabel
        ),
        products: quotation.quotationProducts,
        customer: quotation.customer,
        date: quotation.date.split('T')[0],
        grandTotal: quotation.grandTotal,
        totalAmount: quotation.invoiceTotal,
      },
    });
  };

  return (
    <div className='admin-container'>
      <AdminSidebar />
      <main className='invoice-list'>
        <div className='invoice-container'>
          <h2>Quotation List</h2>
          <ListToolbar
            sort={sort}
            sortOptions={AMOUNT_SORT_OPTIONS}
            onSortChange={(value) => { setSort(value); setPage(1); }}
            search={searchInput}
            onSearchChange={setSearchInput}
            searchPlaceholder='Search quotations'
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
          <table>
            <thead>
              <tr>
                <th>Quote No</th>
                <th>Customer</th>
                <th>Date</th>
                <th>Total</th>
                <th>Sales</th>
                <th>Print</th>
                <th>Convert</th>
                <th>Edit</th>
                <th>Old Print</th>
              </tr>
            </thead>
            <tbody>
                {quotations.map((quotation) => (
                  <tr key={quotation._id}>
                    <td>
                      {formatDocumentNumber(
                        quotation.quoteNo,
                        quotation.financialYearLabel
                      )}
                    </td>
                  <td>{quotation.customer?.name}</td>
                  <td>{formatDate(quotation.date.split('T')[0])}</td>
                  <td>Rs {formatNumberWithCommas(quotation.grandTotal)}</td>
                  <td>
                    {quotation.sales && (
                      <div>
                        {quotation.sales.stage}
                        {quotation.sales.followUp && (
                          <div>{formatDate(quotation.sales.followUp)}</div>
                        )}
                      </div>
                    )}
                    <button onClick={() => navigate('/admin/sales', { state: { quotation } })}>
                      Follow up
                    </button>
                  </td>
                  <td>
                    <button onClick={() => handlePrint(quotation)}>Print</button>
                  </td>
                  <td>
                    <button onClick={() => handleConvertToInvoice(quotation)}>
                      Convert
                    </button>
                  </td>
                  <td>
                    <button onClick={() => handleEditQuotation(quotation)}>
                      Edit
                    </button>
                  </td>
                  <td>
                    <button onClick={() => handleOldPrint(quotation)}>
                      Old Print
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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

export default QuotationList;
