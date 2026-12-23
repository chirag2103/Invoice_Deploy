import { useEffect, useState } from 'react';

export const billingChanged = () => window.dispatchEvent(new Event('billing-saved'));

export function useBillingRevision() {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener('billing-saved', refresh);
    return () => window.removeEventListener('billing-saved', refresh);
  }, []);
  return revision;
}
