import { cn } from '@tuwaio/nova-core';

import { useCheckoutContext } from '../hooks/useCheckoutContext';
import { formatLabel } from '../i18n';
import { joinSentences } from '../utils/format';
import { pendingNote } from './classes';
import { ExclamationTriangleIcon } from './icons';

/**
 * What is not over of the invoices this one replaced (`earlierInvoices` of the checkout), over every step: a payment request the
 * wallet still shows, which it shows before any other, and a payment that did not move to this invoice. The buyer opened
 * this invoice from the corrected one, whose page said so too, and would pay twice here without a word.
 *
 * @internal
 */
export function EarlierInvoiceNotes({ canPay }: { canPay: boolean }) {
  const { checkout, earlierInvoices, labels, display } = useCheckoutContext();
  const merchant = checkout?.merchant.name ?? '';
  const notes = (checkout ? earlierInvoices : []).flatMap(({ number, asked, paid }) => [
    ...(asked ? [formatLabel(labels.outcome.replacesAsked, { number })] : []),
    ...(paid === 'sent' || (paid && canPay)
      ? [
          joinSentences(
            formatLabel(labels.outcome.replacesPaid, { number, merchant }),
            canPay ? formatLabel(labels.outcome.replacesPaidContact, { merchant }) : null,
          ),
        ]
      : []),
  ]);
  return (
    // Always there: a screen reader reads out what comes into a region it knows
    <div
      role="status"
      className={cn(
        notes.length > 0 && 'novapay:flex novapay:shrink-0 novapay:flex-col novapay:gap-2 novapay:px-5 novapay:pt-4',
        notes.length > 0 && display === 'page' && 'novapay-page-notes',
      )}
    >
      {notes.map((note) => (
        <p
          key={note}
          className={cn(
            pendingNote,
            'novapay:m-0 novapay:flex novapay:gap-2 novapay:px-3 novapay:py-2 novapay:text-xs',
          )}
        >
          <ExclamationTriangleIcon aria-hidden className="novapay:h-4 novapay:w-4 novapay:shrink-0" />
          <span>{note}</span>
        </p>
      ))}
    </div>
  );
}
