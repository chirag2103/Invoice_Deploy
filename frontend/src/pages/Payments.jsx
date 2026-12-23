import { useBillingRevision } from '../hooks/useBillingRevision';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useDispatch, useSelector } from 'react-redux';
import AdminSidebar from '../components/AdminSidebar';
import { ListToolbar, PaginationControls, AMOUNT_SORT_OPTIONS } from '../components/ListControls';
import { fetchCustomersForPicker } from '../slices/customerSlice';
import { fetchPayments } from '../slices/paymentSlice';
import api from '../axiosSetup.js';
import { formatNumberWithCommas } from '../services/helper.js';
import { getErrorMessage } from '../services/apiError';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

const initialForm = {
  customer: '',
  amountPaid: '',
  date: '',
  remarks: '',
};

const Payments = () => {
  const revision = useBillingRevision();
  const apiUrl = process.env.REACT_APP_API_URL;
  const dispatch = useDispatch();
  const pickerLoading = useSelector((state) => state.customers.customerOptionsLoading);
  const pickerError = useSelector((state) => state.customers.customerOptionsError);
  const { customerOptions: customers } = useSelector((state) => state.customers);
  const { payments, pagination, loading, error } = useSelector(
    (state) => state.payment
  );

  const location = useLocation();
  const owner = useSelector(state => state.user.user?._id);
  const [formData, setFormData] = useState(() => {
    const d = location.state?.assistant;
    return d && d.owner === owner && d.expires > Date.now() ? {
      customer: d.customer._id, amountPaid: d.amountPaid, date: d.date, remarks: d.remarks, id: d.id
    } : initialForm;
  });
  const [editingId, setEditingId] = useState(null);
  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput, 300);
  const [sort, setSort] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  useEffect(() => {
    dispatch(fetchCustomersForPicker());
  }, [dispatch]);

  useEffect(() => {
    dispatch(fetchPayments({ page, limit, search, sort }));
  }, [dispatch, page, limit, search, sort, revision]);

  const resetForm = () => {
    setFormData(initialForm);
    setEditingId(null);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    try {
      if (editingId) {
        await api.put(`${apiUrl}/api/payment/${editingId}`, formData);
      } else if (formData.id) {
        await api.post('/api/ai/confirm', { ...formData, kind: 'payment', amountPaid: Number(formData.amountPaid) });
      } else {
        await api.post(`${apiUrl}/api/payment/new`, formData);
      }
      toast.success(editingId ? 'Payment updated' : 'Payment added');
      resetForm();
      dispatch(fetchPayments({ page, limit, search, sort }));
    } catch (requestError) {
      toast.error(getErrorMessage(requestError, 'Unable to save payment'));
    }
  };

  const handleEdit = (payment) => {
    setEditingId(payment._id);
    setFormData({
      customer: payment.customer?._id || '',
      amountPaid: payment.amountPaid || '',
      date: payment.date?.split('T')[0] || '',
      remarks: payment.remarks || '',
    });
  };

  const handleDelete = async (paymentId) => {
    if (!window.confirm('Delete this payment?')) return;
    try {
      await api.delete(`${apiUrl}/api/payment/${paymentId}`);
      toast.success('Payment deleted');
      dispatch(fetchPayments({ page, limit, search, sort }));
    } catch (requestError) {
      toast.error(getErrorMessage(requestError, 'Unable to delete payment'));
    }
  };

  return (
    <div className='admin-container'>
      <AdminSidebar />
      <div className='customer-container'>
        <div className='add-customer'>
          <p>{editingId ? 'Update Payment' : 'Add Payment'}</p>
          <form className='invoice-form payment-form' onSubmit={handleSubmit}>
            <div className='form-group payment-form-party'>
              <label className='form-label' htmlFor='customer-payment-party'>Customer</label>
              <select
                id='customer-payment-party'
                className='form-select'
                value={formData.customer}
                onChange={(event) =>
                  setFormData((prev) => ({ ...prev, customer: event.target.value }))
                }
                required
              >
                <option value=''>Select customer</option>
                {editingId && formData.customer && !customers.some((item) => item._id === formData.customer) && <option value={formData.customer} disabled>Current customer (archived)</option>}
                {customers.map((customer) => (
                  <option key={customer._id} value={customer._id}>
                    {customer.name}
                  </option>
                ))}
              </select>
              {pickerLoading && <p>Loading options...</p>}
              {pickerError && <p role='alert'>{pickerError}</p>}
            </div>
            <div className='form-group'>
              <label className='form-label' htmlFor='customer-payment-amount'>Amount</label>
              <input
                type='number'
                id='customer-payment-amount'
                className='form-input'
                value={formData.amountPaid}
                onChange={(event) =>
                  setFormData((prev) => ({
                    ...prev,
                    amountPaid: event.target.value,
                  }))
                }
                required
              />
            </div>
            <div className='form-group'>
              <label className='form-label' htmlFor='customer-payment-date'>Date</label>
              <input
                type='date'
                id='customer-payment-date'
                className='form-input'
                value={formData.date}
                onChange={(event) =>
                  setFormData((prev) => ({ ...prev, date: event.target.value }))
                }
                required
              />
            </div>
            <div className='form-group payment-form-notes'>
              <label className='form-label' htmlFor='customer-payment-remarks'>Remarks</label>
              <textarea
                id='customer-payment-remarks'
                rows='4'
                className='form-input'
                value={formData.remarks}
                onChange={(event) =>
                  setFormData((prev) => ({ ...prev, remarks: event.target.value }))
                }
              />
            </div>
            <div className='form-actions'>
              <button type='submit' className='save-btn'>{editingId ? 'Update' : 'Add'}</button>
              {editingId ? (
                <button type='button' className='delete-btn' onClick={resetForm}>
                  Cancel
                </button>
              ) : null}
            </div>
          </form>
        </div>
        <div className='customer-list-container'>
          <ListToolbar
            sort={sort}
            sortOptions={AMOUNT_SORT_OPTIONS}
            onSortChange={(value) => { setSort(value); setPage(1); }}
            title='Payments'
            subtitle='Search and manage customer payments.'
            search={searchInput}
            onSearchChange={(value) => {
              setSearchInput(value);
              setPage(1);
            }}
            searchPlaceholder='Search by customer, amount, date, remarks'
          />
          {loading ? <p>Loading...</p> : null}
          {error ? <p>Error: {error}</p> : null}
          <div className='table-wrapper'>
            <table className='table'>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Amount</th>
                  <th>Date</th>
                  <th>Remarks</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((payment) => (
                  <tr key={payment._id}>
                    <td>{payment.customer?.name || '-'}</td>
                    <td>{formatNumberWithCommas(payment.amountPaid)}</td>
                    <td>{payment.date?.split('T')[0] || '-'}</td>
                    <td>{payment.remarks || '-'}</td>
                    <td className='row-actions'>
                      <button
                        type='button'
                        className='edit-btn'
                        onClick={() => handleEdit(payment)}
                      >
                        Edit
                      </button>
                      <button
                        type='button'
                        className='delete-btn'
                        onClick={() => handleDelete(payment._id)}
                      >
                        Delete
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
      </div>
    </div>
  );
};

export default Payments;
