import { NovaTransactionsLabelsProvider, useLabels } from '@tuwaio/nova-transactions/providers';
import { type ReactNode, useMemo } from 'react';

import { useOptionalCheckoutContext } from '../hooks/useCheckoutContext';
import type { NovaPaymentsLabels } from '../i18n';

/**
 * Gives the parts of Nova Transactions the checkout reuses (progress, status, transaction link) the texts of the
 * checkout language: Sent, Confirming or Confirmed, Paid. Outside a checkout (the refund window) `labels` gives them.
 * With `address` the link is of an address: its copy button copies the address.
 *
 * @internal
 */
export function TxLabels({
  children,
  labels: given,
  address = false,
}: {
  children: ReactNode;
  labels?: NovaPaymentsLabels;
  address?: boolean;
}) {
  const context = useOptionalCheckoutContext();
  const labels = (given ?? context?.labels) as NovaPaymentsLabels;
  const base = useLabels();
  const merged = useMemo(() => {
    const copy = address ? labels.pay.copyAddress : labels.confirm.copyHash;
    return {
      ...base,
      trackingModal: {
        ...base.trackingModal,
        progressIndicator: {
          created: labels.confirm.sent,
          processing: labels.confirm.confirming,
          succeed: labels.confirm.paid,
        },
      },
      statuses: { ...base.statuses, confirmed: labels.confirm.confirmed, failed: labels.confirm.failed },
      actions: {
        ...base.actions,
        viewOnExplorer: labels.confirm.viewOnExplorer,
        copy,
        // Newer @tuwaio/nova-transactions HashLink reads `actions.copyHash` in place of `actions.copy`
        copyHash: copy,
      } as typeof base.actions,
      txError: { ...base.txError, copied: labels.pay.copied },
    };
  }, [base, labels, address]);
  return <NovaTransactionsLabelsProvider labels={merged}>{children}</NovaTransactionsLabelsProvider>;
}
