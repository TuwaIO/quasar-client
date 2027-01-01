import { CloseIcon, cn, Dialog, DialogContent, DialogTitle } from '@tuwaio/nova-core';
import type { RefundPreview } from '@tuwaio/quasar-sdk';
import {
  answerRefundQuestion,
  keptRefundHandOver,
  type RefundPayer,
  type RefundQuestion,
  type RefundState,
  type RefundStore,
} from '@tuwaio/quasar-sdk/checkout';
import { type FormEvent, type ReactNode, useEffect, useEffectEvent, useId, useRef, useState } from 'react';

import { useConnectionLocale } from '../hooks/useConnectionLocale';
import { usePaymentsLabels } from '../hooks/usePaymentsLabels';
import { type RefundFlow, type RefundRequest, useRefund } from '../hooks/useRefund';
import { formatLabel, type NovaPaymentsLabels } from '../i18n';
import { formatFeeAmount, formatTokenAmount, shortAddress } from '../utils/format';
import type { PaymentFamily } from '../utils/methods';
import { refundRateMoved } from '../utils/outcome';
import { refundRecipient } from '../utils/refund';
import { CapsLabel } from './CapsLabel';
import { iconButton, mono, pendingNote, primaryAction } from './classes';
import { ExclamationTriangleIcon } from './icons';
import { RadioCards } from './RadioCards';
import {
  ChainLink,
  CheckBox,
  DetailRow,
  DetailsCard,
  FooterNote,
  PrimaryButton,
  ScreenContent,
  ScreenError,
  ScreenFooter,
  SecondaryButton,
  WalletWait,
} from './ScreenParts';

/** A refund of the store (`Refund` of `@tuwaio/quasar-sdk`). */
type Refund = NonNullable<RefundState['refund']>;

/** Props of {@link RefundDialog}. */
export interface RefundDialogProps {
  /** Whether the window is open. */
  open: boolean;
  /**
   * Opens or closes the window.
   *
   * @param open - Whether it is open.
   */
  onOpenChange: (open: boolean) => void;
  /**
   * The refund store (`createRefundStore` of `@tuwaio/quasar-sdk/checkout`), whose calls the app runs on its server
   * with the secret key. One store per invoice: it keeps the refund while the window is closed.
   */
  store: RefundStore;
  /** The paid invoice to refund. */
  invoiceId: string;
  /** Its number, shown in the title and in the transaction of Pulsar. */
  invoice?: string;
  /** The refund the app worked out (amount, mode, reason): asked for at once, without the amount step. */
  params?: RefundRequest;
  /** The invoice currency, for the amount step. Defaults to `USD`. */
  currency?: string;
  /** What is left to refund, with its currency, shown under the amount (`20.00 USD`). */
  refundable?: string;
  /**
   * The amount the amount step starts with, in the invoice currency (`4.75`): what the app suggests, such as what the
   * payment was worth after a discount of its method. The merchant may change it. Empty by default.
   */
  defaultAmount?: string;
  /**
   * Whether everything received can still go back as it came. Quasar allows such a refund of an accepted payment only while
   * nothing of it was refunded (`exactPossible` of a refund preview): with `false` the amount step offers an amount alone.
   * Defaults to `true`.
   */
  exactPossible?: boolean;
  /**
   * What the app says under the field of the reason, on the amount step: the reason goes on the credit note as it is
   * typed, and an app may have something not to write there. Nothing by default.
   */
  reasonHint?: ReactNode;
  /** The language (a BCP 47 tag). Defaults to `en`. */
  locale?: string;
  /** Rows the app adds: to the confirm step (what the refund takes back) and to the refunded step. */
  details?: { confirm?: ReactNode; done?: ReactNode };
  /**
   * "Record refund": the app's form for a refund sent another way; offered when the wallet does not send it. When
   * invoked from a failed refund step, receives that failed refund's ID so the app can route directly to recording the
   * transaction that paid it.
   */
  onRecord?: (refundId?: string) => void;
  /**
   * Connects a wallet of the payment's chain family, for apps without Nova Connect; overrides the `onConnectWallet` of
   * `NovaPaymentsProvider`. Inside `NovaConnectProvider` (the app's, or Nova's own connection) the window opens its
   * connect modal instead.
   *
   * @param family - The chain family of the payment.
   */
  onConnectWallet?: (family: PaymentFamily) => void;
  /**
   * Called once Quasar confirmed the refund and issued its credit note, unless it returned the overpaid excess alone
   * (`mode` `excess`) or a transfer tied to no invoice (`unmatchedTransfer`), or a correction replaced the invoice: the
   * credit note of the correction credited all of that invoice.
   *
   * @param refund - The confirmed refund (`Refund` of `@tuwaio/quasar-sdk`).
   */
  onRefunded?: (refund: NonNullable<RefundState['refund']>) => void;
}

/** Props of {@link RefundButton}. */
export interface RefundButtonProps extends Omit<RefundDialogProps, 'open' | 'onOpenChange'> {
  /** The button's text. Defaults to the `refund.button` label. */
  label?: ReactNode;
  /** Classes of the button. */
  className?: string;
  /** Whether the button is disabled. */
  disabled?: boolean;
}

/**
 * A button that refunds a paid invoice from the merchant's connected wallet: it opens {@link RefundDialog}. Put it
 * inside {@link NovaPaymentsProvider}: it uses the provider's wallet connection (the app's Satellite store and Nova
 * Connect when the app has them, else Nova's own `ownConnection`) and its adapters. In an app whose wallets connect
 * without Nova Connect, pass `onConnectWallet` here or to the provider.
 *
 * @param props - See {@link RefundButtonProps}.
 * @returns The button and its window.
 *
 * @example
 * ```tsx
 * import { createRefundStore } from '@tuwaio/quasar-sdk/checkout';
 * import { RefundButton } from '@tuwaio/nova-payments';
 *
 * // refundInvoice, submitRefund and getRefund are Server Actions calling quasar.payments
 * const refunds = createRefundStore({ request: refundInvoice, submit: submitRefund, get: getRefund });
 *
 * <RefundButton store={refunds} invoiceId={invoice.id} invoice={invoice.number} currency="USD" />;
 * ```
 */
export function RefundButton({ label, className, disabled, ...props }: RefundButtonProps) {
  const [open, setOpen] = useState(false);
  const labels = usePaymentsLabels(props.locale ?? 'en');
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        // As wide as its word, and never narrower: in a row of an app it would shrink, and the word would stand past its frame
        className={cn(primaryAction, 'novapay:w-auto novapay:min-w-auto novapay:px-4', className)}
      >
        {label ?? labels.refund.button}
      </button>
      <RefundDialog {...props} open={open} onOpenChange={setOpen} />
    </>
  );
}

/**
 * The window of a refund from the merchant's wallet: what to refund (skipped with `params`), where it goes when Quasar
 * asks for that first, a wallet of the payment's network, the confirmation (what goes where, from which wallet with its
 * balance, the network fee, and the app's rows), the wallet's prompt, the transaction on its way, and the credit note,
 * where one comes. Until the wallet is asked, "Back" returns to what to refund where the store can take a refund back (its
 * option `withdraw`). A refund the wallet did not send says why, offers to send it again and the app's "Record refund".
 * The refund goes on while the window is closed: the store follows it.
 *
 * Side effects: those of `useRefund` (the store's calls, wallet prompts, balance and fee reads, the Pulsar store).
 *
 * @param props - See {@link RefundDialogProps}.
 * @returns The window.
 */
export function RefundDialog({ open, onOpenChange, locale = 'en', onRefunded, ...props }: RefundDialogProps) {
  const labels = usePaymentsLabels(locale);
  // Nova's own connect modal speaks the language of the window while it shows
  useConnectionLocale(open ? locale : null);
  const flow = useRefund({
    store: props.store,
    invoiceId: props.invoiceId,
    invoice: props.invoice,
    params: open ? props.params : undefined,
    open,
    labels,
    locale,
    onConnectWallet: props.onConnectWallet,
  });
  const refunded = useEffectEvent((refund: Refund) => onRefunded?.(refund));
  // The store stops following a confirmed refund: this object changes once
  const confirmed = flow.phase === 'confirmed' ? flow.refund : null;
  useEffect(() => {
    if (confirmed) refunded(confirmed);
  }, [confirmed]);

  const title = props.invoice ? formatLabel(labels.refund.title, { invoice: props.invoice }) : labels.refund.button;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="novapay:w-full novapay:sm:w-[440px]">
        <div className="novapay:flex novapay:items-center novapay:justify-between novapay:gap-3 novapay:border-b novapay:border-[var(--tuwa-border-primary)] novapay:px-5 novapay:py-3">
          <DialogTitle className={cn(mono, 'novapay:m-0 novapay:truncate novapay:text-sm novapay:font-bold')}>
            {title}
          </DialogTitle>
          <button
            type="button"
            aria-label={labels.refund.close}
            onClick={() => onOpenChange(false)}
            className={iconButton}
          >
            <CloseIcon aria-hidden className="novapay:h-4 novapay:w-4" />
          </button>
        </div>
        <RefundSteps flow={flow} labels={labels} locale={locale} close={() => onOpenChange(false)} {...props} />
      </DialogContent>
    </Dialog>
  );
}

/** What a refund was asked for with, for the step with the amount. */
const draftOf = ({ mode, amount, reason }: Refund): RefundDraft => ({
  mode: mode === 'exact_received' ? mode : 'fiat_value',
  amount,
  reason: reason ?? '',
});

/** The way back to what to refund, on the steps after it, where the refund asked for can be taken back. */
const backAction = (flow: RefundFlow, text: NovaPaymentsLabels['refund']) =>
  flow.back && (
    <SecondaryButton disabled={flow.goingBack} onClick={() => void flow.back?.()}>
      {text.movedBack}
    </SecondaryButton>
  );

/** The step of a refund the window shows. @internal */
export function RefundSteps({
  flow: refundFlow,
  labels,
  locale,
  close,
  params,
  currency = 'USD',
  refundable,
  defaultAmount,
  exactPossible,
  reasonHint,
  details,
  onRecord,
}: Pick<
  RefundDialogProps,
  'params' | 'currency' | 'refundable' | 'defaultAmount' | 'exactPossible' | 'reasonHint' | 'details' | 'onRecord'
> & {
  flow: RefundFlow;
  labels: NovaPaymentsLabels;
  locale: string;
  close: () => void;
}) {
  const text = labels.refund;
  // Asking replaces the amount step with a wait: after a refusal the step comes back with what was chosen and typed in it
  const [draft, setDraft] = useState<RefundDraft | null>(null);
  // Nothing was typed here for a refund asked for elsewhere: it comes back with its own amount
  const { back, refund } = refundFlow;
  const takeBack = () => {
    if (refund) setDraft((typed) => typed ?? draftOf(refund));
    return back?.() ?? Promise.resolve();
  };
  const flow = { ...refundFlow, back: back && takeBack };
  // The same for what was answered, with the question it answers: another address may bring another question
  const [answered, setAnswered] = useState<{ question: RefundQuestion; answer: RefundAnswer } | null>(null);
  const values = {
    network: flow.network,
    symbol: flow.transfer?.symbol ?? flow.refund?.assetId ?? '',
    amount: flow.amount,
    wallet: flow.wallet?.name ?? '',
  };
  // The hash Quasar follows now: after a speed-up it is not the one this window sent
  const sentHash = flow.refund?.txHash ?? flow.txKey;
  const recordAction = onRecord && (
    <>
      <SecondaryButton onClick={() => onRecord()}>{text.record}</SecondaryButton>
      <FooterNote>{text.recordHint}</FooterNote>
    </>
  );
  const failedRecordAction = onRecord && (
    <>
      <SecondaryButton onClick={() => onRecord(flow.refund?.id)}>{text.recordFailed}</SecondaryButton>
      <FooterNote>{text.recordFailedHint}</FooterNote>
    </>
  );

  // The money left the wallet, whatever Quasar says of the refund and whatever became of it: this window alone knows the
  // hash. A transfer to the wallet it came from cost its fee: the step says so and sends the refund from another wallet
  if (flow.refusedTxKey && flow.error?.code !== 'refund_from_buyer') {
    return (
      <>
        <ScreenContent title={text.sentTitle}>
          <DetailsCard>
            <DetailRow name={text.transaction}>
              <ChainLink
                hash={flow.refusedTxKey}
                explorerUrl={flow.transactionUrl(flow.refusedTxKey)}
                labels={labels}
              />
            </DetailRow>
          </DetailsCard>
          <ScreenError>{text.sentRefused}</ScreenError>
        </ScreenContent>
        <ScreenFooter>
          <PrimaryButton onClick={close}>{text.close}</PrimaryButton>
          {recordAction}
        </ScreenFooter>
      </>
    );
  }

  // What Quasar asks first stands in place of the step that asked for the refund, until it is answered or left
  const { question } = flow;
  if (question && (flow.step === 'amount' || flow.step === 'failed')) {
    // A refund the app worked out skipped the choice of what to refund: there is no step to go back to
    const toClose = Boolean(params) && flow.step === 'amount';
    return (
      <QuestionStep
        key={[
          question.reason,
          question.destination ?? question.sender,
          ...(question.senders ?? []).map((sender) => sender.address),
          ...question.reasons,
        ].join('|')}
        flow={flow}
        question={question}
        labels={labels}
        locale={locale}
        answer={answered?.question === question ? answered.answer : NO_ANSWER}
        onAnswer={(answer) => setAnswered({ question, answer })}
        leave={toClose ? close : flow.dropQuestion}
        leaveLabel={toClose ? text.close : text.movedBack}
      />
    );
  }

  // Before a wallet is asked, or connected for it: what an earlier request sent is on the network
  if (flow.foundTxKey && (flow.step === 'connect' || flow.step === 'confirm')) {
    return <FoundStep key={flow.foundTxKey} flow={flow} labels={labels} values={values} onRecord={onRecord} />;
  }

  switch (flow.step) {
    case 'amount':
      return (
        <AmountStep
          flow={flow}
          labels={labels}
          locale={locale}
          currency={currency}
          refundable={refundable}
          defaultAmount={defaultAmount}
          exactPossible={exactPossible}
          reasonHint={reasonHint}
          draft={draft}
          onDraft={setDraft}
        />
      );
    case 'requesting':
    case 'submitting':
      return <Waiting>{flow.step === 'requesting' ? text.requesting : text.submitting}</Waiting>;
    case 'switching':
    case 'wallet':
      return (
        <>
          <Waiting walletId={flow.wallet?.walletId} walletIcon={flow.wallet?.icon}>
            <strong className={cn(mono, 'novapay:text-sm')}>
              {formatLabel(flow.step === 'switching' ? text.switchTitle : text.walletTitle, values)}
            </strong>
            {flow.step === 'wallet' && <span>{formatLabel(text.walletText, values)}</span>}
          </Waiting>
          {/* A wallet can lose the request and never answer: the merchant must not be trapped here */}
          <ScreenFooter>
            <SecondaryButton onClick={flow.dismiss}>{labels.walletPrompt.cancel}</SecondaryButton>
          </ScreenFooter>
        </>
      );
    case 'connect': {
      const savedHandOver = flow.txKey ?? (flow.refund?.id ? keptRefundHandOver(flow.refund.id)?.txHash : null);
      return (
        <>
          <ScreenContent
            title={savedHandOver ? text.sentTitle : text.connectTitle}
            subtitle={savedHandOver ? text.connectHandOverText : formatLabel(text.connectText, values)}
          >
            {savedHandOver && (
              <DetailsCard>
                <DetailRow name={text.transaction}>
                  <ChainLink hash={savedHandOver} explorerUrl={flow.transactionUrl(savedHandOver)} labels={labels} />
                </DetailRow>
              </DetailsCard>
            )}
            {flow.problem === 'noRecipient' && <ScreenError>{text.noRecipient}</ScreenError>}
            {!flow.canConnect && <ScreenError>{text.connectUnavailable}</ScreenError>}
            {flow.error && <ScreenError>{refusalText(flow.error, text)}</ScreenError>}
          </ScreenContent>
          <ScreenFooter>
            {flow.canConnect && flow.problem !== 'noRecipient' && (
              <PrimaryButton busy={flow.connecting} onClick={flow.connect}>
                {text.connect}
              </PrimaryButton>
            )}
            {recordAction}
            {!savedHandOver && backAction(flow, text)}
          </ScreenFooter>
        </>
      );
    }
    case 'confirm':
      return (
        <ConfirmStep
          flow={flow}
          labels={labels}
          locale={locale}
          values={values}
          details={details?.confirm}
          recordAction={recordAction}
        />
      );
    case 'confirming':
      return (
        <>
          <ScreenContent title={text.onItsWay}>
            <DetailsCard>
              <DetailRow name={text.status}>{text.pending}</DetailRow>
              {sentHash && (
                <DetailRow name={text.transaction}>
                  <ChainLink hash={sentHash} explorerUrl={flow.transactionUrl(sentHash)} labels={labels} />
                </DetailRow>
              )}
              <DetailRow name={text.network}>{formatLabel(text.waiting, values)}</DetailRow>
            </DetailsCard>
            {flow.otherRequest && <Caution>{text.otherRequest}</Caution>}
            {/* Nobody knows it landed: a replacement in the wallet has another hash, and the merchant can see which */}
            {isSlow(flow.refund) && <FooterNote>{text.slowNote}</FooterNote>}
          </ScreenContent>
          <ScreenFooter>
            <SecondaryButton onClick={close}>{text.close}</SecondaryButton>
            {isSlow(flow.refund) ? recordAction : <FooterNote>{text.canClose}</FooterNote>}
          </ScreenFooter>
        </>
      );
    case 'confirmed':
      return (
        <>
          <ScreenContent title={text.refunded}>
            <DetailsCard>
              {flow.refund?.creditNoteNumber && (
                <DetailRow name={text.creditNote}>{flow.refund.creditNoteNumber}</DetailRow>
              )}
              {sentHash && (
                <DetailRow name={text.transaction}>
                  <ChainLink hash={sentHash} explorerUrl={flow.transactionUrl(sentHash)} labels={labels} />
                </DetailRow>
              )}
              {details?.done}
            </DetailsCard>
            {flow.otherRequest && <Caution>{text.otherRequest}</Caution>}
          </ScreenContent>
          <ScreenFooter>
            <PrimaryButton onClick={close}>{text.done}</PrimaryButton>
          </ScreenFooter>
        </>
      );
    case 'failed':
      return (
        <FailedStep
          flow={flow}
          labels={labels}
          locale={locale}
          values={values}
          recordAction={failedRecordAction}
          close={close}
        />
      );
  }
}

// The reasons Quasar names in words: a code on the screen tells nobody what to do
const FAILURE_LABELS: Readonly<Record<string, keyof NovaPaymentsLabels['refund']>> = {
  amount_short: 'failedShort',
  over_limit: 'failedByHand',
  tx_of_another_refund: 'failedByHand',
  refund_from_buyer: 'failedFromBuyer',
  transaction_failed: 'failedNotFound',
  dropped: 'failedDropped',
  too_early: 'failedTooEarly',
  no_matching_transfer: 'failedNoTransfer',
  withdrawn: 'failedWithdrawn',
  cancelled: 'failedCancelling',
  cancelled_final: 'failedCancelled',
  resend_confirmed: 'failedResendConfirmed',
};

// Why a refund ended, as the two tables here name it. One taken back has the status `withdrawn` and no failure reason; an
// engine without that status says `failed` with the reason `withdrawn`. Both read the same: by the reason alone the first
// read as a failed transaction that cost a network fee
const endReason = (refund: Refund | null | undefined) =>
  refund?.status === 'withdrawn' ? 'withdrawn' : refund?.failureReason;

// Why it failed, in words for what the merchant can act on: part of it arrived, so asking again sends only the rest. A
// reason this package does not know reads as a failed transaction, never as its code
const failureText = (
  refund: Refund | null | undefined,
  text: NovaPaymentsLabels['refund'],
  values: Record<string, string>,
) => {
  const reason = endReason(refund);
  const label = reason ? FAILURE_LABELS[reason] : undefined;
  return label ? text[label] : formatLabel(text.failedText, values);
};

// A refund the merchant closed is no failure: under "The refund failed" it read as if something had gone wrong with the money
const FAILURE_TITLES: Readonly<Record<string, keyof NovaPaymentsLabels['refund']>> = {
  withdrawn: 'failedWithdrawnTitle',
  cancelled: 'failedCancelledTitle',
  cancelled_final: 'failedCancelledTitle',
};

const failureTitle = (refund: Refund | null | undefined, text: NovaPaymentsLabels['refund']) => {
  const reason = endReason(refund);
  return text[(reason && FAILURE_TITLES[reason]) || 'failedTitle'];
};

// What Quasar answers in English goes to the logs of an app: a merchant reads a refusal in the language of the window, in words
// for what can be done. A code this package does not know says that Quasar refused, never the code itself.
const REFUSAL_LABELS: Readonly<Record<string, keyof NovaPaymentsLabels['refund']>> = {
  refund_repriced: 'movedTitle',
  request_failed: 'unreachable',
  amount_exceeds_refundable: 'refusedAmount',
  invoice_not_refundable: 'refusedNotRefundable',
  payment_unknown: 'refusedNotRefundable',
  unmatched_transfer_not_refundable: 'refusedNotRefundable',
  review_refund_must_be_whole: 'refusedWhole',
  exact_refund_needs_whole_invoice: 'refusedExact',
  sender_blocked: 'refusedBlocked',
  sender_sanctioned: 'refusedSanctioned',
  screening_unavailable: 'refusedScreening',
  refund_not_waiting: 'refusedNotWaiting',
  refund_may_have_landed: 'refusedMayHaveLanded',
  refund_from_buyer: 'failedFromBuyer',
  refund_destination_invalid: 'refusedAddress',
  chain_unavailable: 'refusedNetwork',
  method_not_priced: 'refusedNoPrice',
  price_no_rpc: 'refusedNoPrice',
  price_unavailable: 'refusedPrice',
  mainnet_disabled_on_node: 'refusedTestOnly',
};

// How long a refund on its way looks normal. After that the window says what it knows: Quasar has not seen it land, and a
// replacement in the wallet has another hash than the one sent
const SLOW_REFUND_MS = 10 * 60 * 1000;
// Since it last changed, as Quasar counts before it takes the hash a merchant names: a refund asked for long before it was
// sent is not slow yet
/** Whether a refund has been on its way for long, from when it last changed. @internal */
export const isSlow = (refund: Pick<Refund, 'createdAt' | 'updatedAt'> | null | undefined) => {
  const since = refund?.updatedAt ?? refund?.createdAt;
  return Boolean(since) && Date.now() - Date.parse(since as string) > SLOW_REFUND_MS;
};

/** A refusal of Quasar in the words of the window, or of the app when it said it in the reader's language. @internal */
export const refusalText = (error: { code: string; text?: string }, text: NovaPaymentsLabels['refund']): string =>
  error.text ?? formatLabel(text[REFUSAL_LABELS[error.code] ?? 'refusedOther'], { exact: text.modeExact });

// Its own transaction cannot settle it: Quasar refuses another refund until a person checks it
const byHand = (refund: Refund | null | undefined) =>
  refund?.failureReason === 'over_limit' || refund?.failureReason === 'tx_of_another_refund';

// Failure reasons where the earlier transaction may still have reached the buyer: warn before offering a retry
const MAY_HAVE_LANDED: ReadonlySet<string> = new Set(['no_matching_transfer', 'transaction_failed', 'dropped']);

// The same refund asked for again, after its transaction failed on-chain: with what the merchant answered about where
// it goes, or Quasar would ask again
const requestOf = (refund: Refund, askedWith: RefundFlow['askedWith']): RefundRequest => {
  // The rest of a refund that arrived short is asked for by its amount, whatever it asked for first. Not what came in too
  // much: by its amount it would be a refund of the invoice itself, and its whole value would go out again
  const byAmount =
    refund.mode === 'fiat_value' || (refund.mode !== 'excess' && refund.failureReason === 'amount_short');
  return {
    mode: byAmount ? 'fiat_value' : refund.mode,
    ...(byAmount && { amount: refund.amount }),
    ...(refund.reason && { reason: refund.reason }),
    ...(askedWith?.to !== undefined && { to: askedWith.to }),
    ...(askedWith?.confirmReasons && { confirmReasons: askedWith.confirmReasons }),
  };
};

/**
 * Asks for a refund after looking at what it would send: once asked for, it keeps its amount until it is taken back. A
 * refund that would send a noticeably different number of tokens than its amount took at the payment waits on a screen
 * of its own, and going on looks again, so the merchant never sends another number than the one read. Nothing is asked
 * for once the step is gone.
 */
function useAskRefund(flow: RefundFlow) {
  const [checking, setChecking] = useState(false);
  const [moved, setMoved] = useState<{ preview: RefundPreview; request: RefundRequest } | null>(null);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const ask = async (request: RefundRequest, read?: RefundPreview) => {
    if (request?.mode === 'fiat_value') {
      setChecking(true);
      const preview = await flow.preview(request);
      if (gone.current) return;
      setChecking(false);
      // Refused as the refund would be: the error shows
      if (preview === 'refused') return;
      // Against what the screen showed once it showed something, else against the rate of the payment
      if (
        preview &&
        refundRateMoved(read ? { cryptoAmount: preview.cryptoAmount, atPaymentRate: read.cryptoAmount } : preview)
      ) {
        return setMoved({ preview, request });
      }
    }
    setMoved(null);
    void flow.start(request);
  };
  return { ask, checking, moved, back: () => setMoved(null) };
}

/** The screen of a refund whose price moved: what goes out against what came in, and going on or back. */
function movedScreen(
  { preview, request }: { preview: RefundPreview; request: RefundRequest },
  ask: ReturnType<typeof useAskRefund>,
  flow: RefundFlow,
  labels: NovaPaymentsLabels,
  locale: string,
  /** The amount step is what "back" returns to: its choice of the exact mode can be offered. */
  exactBehind: boolean,
) {
  const text = labels.refund;
  const tokens = (units: string) => `${formatTokenAmount(units, preview.decimals, locale)} ${preview.symbol}`;
  return (
    <>
      <ScreenContent title={text.movedTitle}>
        <p className="novapay:m-0 novapay:text-xs novapay:text-[var(--tuwa-text-secondary)]">
          {formatLabel(text.movedText, { symbol: preview.symbol })}
        </p>
        <DetailsCard>
          <DetailRow name={text.movedSend}>{tokens(preview.amountToSend ?? preview.cryptoAmount)}</DetailRow>
          {preview.atPaymentRate && <DetailRow name={text.movedAtPayment}>{tokens(preview.atPaymentRate)}</DetailRow>}
          {preview.received && <DetailRow name={text.movedReceived}>{tokens(preview.received)}</DetailRow>}
        </DetailsCard>
        {exactBehind && preview.exactPossible && (
          <FooterNote>{formatLabel(text.movedExact, { exact: text.modeExact })}</FooterNote>
        )}
        {flow.error && <ScreenError>{refusalText(flow.error, text)}</ScreenError>}
      </ScreenContent>
      <ScreenFooter>
        <PrimaryButton busy={ask.checking} onClick={() => void ask.ask(request, preview)}>
          {text.movedContinue}
        </PrimaryButton>
        <SecondaryButton disabled={ask.checking} onClick={ask.back}>
          {text.movedBack}
        </SecondaryButton>
      </ScreenFooter>
    </>
  );
}

/**
 * A refund whose transaction failed on-chain: why, then the same refund asked for again, priced now, or recorded.
 *
 * @internal
 */
export function FailedStep({
  flow,
  labels,
  locale,
  values,
  recordAction,
  close,
}: {
  flow: RefundFlow;
  labels: NovaPaymentsLabels;
  locale: string;
  values: Record<string, string>;
  recordAction: ReactNode;
  close: () => void;
}) {
  const text = labels.refund;
  const ask = useAskRefund(flow);
  // An unmatched transfer's refund is settled on the transfer's row: asked again from here it would refund the whole
  // invoice
  if (flow.refund?.unmatchedTransfer) {
    return (
      <>
        <ScreenContent title={failureTitle(flow.refund, text)}>
          <ScreenError>{failureText(flow.refund, text, values)}</ScreenError>
          <FooterNote>{text.failedUnmatchedNote}</FooterNote>
        </ScreenContent>
        <ScreenFooter>
          <PrimaryButton onClick={close}>{text.close}</PrimaryButton>
        </ScreenFooter>
      </>
    );
  }
  if (ask.moved) return movedScreen(ask.moved, ask, flow, labels, locale, false);
  const warnBeforeRetry = !byHand(flow.refund) && MAY_HAVE_LANDED.has(endReason(flow.refund) ?? '');
  return (
    <>
      <ScreenContent title={failureTitle(flow.refund, text)}>
        <ScreenError>{failureText(flow.refund, text, values)}</ScreenError>
        {warnBeforeRetry && <Caution>{text.failedMayHaveLandedWarning}</Caution>}
        {flow.error && <ScreenError>{refusalText(flow.error, text)}</ScreenError>}
      </ScreenContent>
      <ScreenFooter>
        {byHand(flow.refund) ? (
          <PrimaryButton onClick={close}>{text.close}</PrimaryButton>
        ) : (
          <PrimaryButton
            busy={ask.checking}
            onClick={() => flow.refund && void ask.ask(requestOf(flow.refund, flow.askedWith))}
          >
            {text.sendRefund}
          </PrimaryButton>
        )}
        {recordAction}
      </ScreenFooter>
    </>
  );
}

/** What can still have the buyer paid twice. */
function Caution({ children }: { children: ReactNode }) {
  return (
    <p className={cn(pendingNote, 'novapay:m-0 novapay:flex novapay:gap-2 novapay:px-3 novapay:py-2 novapay:text-xs')}>
      <ExclamationTriangleIcon aria-hidden className="novapay:h-4 novapay:w-4 novapay:shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** A step that waits: the wallet's prompt (with its icon) or Quasar. */
function Waiting({ walletId, walletIcon, children }: { walletId?: string; walletIcon?: string; children: ReactNode }) {
  return (
    <section
      role="status"
      className="novapay:flex novapay:min-h-56 novapay:flex-col novapay:items-center novapay:justify-center novapay:gap-3 novapay:px-5 novapay:py-6 novapay:text-center"
    >
      <WalletWait walletId={walletId} walletIcon={walletIcon} />
      {children}
    </section>
  );
}

/** A field of the window. */
const field =
  'novapay:h-10 novapay:w-full novapay:rounded-[var(--tuwa-rounded-corners)] novapay:border novapay:border-[var(--tuwa-border-primary)] novapay:bg-[var(--tuwa-bg-primary)] novapay:px-3 novapay:text-sm novapay:text-[var(--tuwa-text-primary)]';

/** An answer the other one rules out, as the buttons of the package look when they are off. */
const ruledOut = 'novapay:cursor-not-allowed novapay:opacity-70';

/**
 * What the merchant answers about where a refund goes: another address, the address Quasar asks about, confirmed, or one
 * of those the payment came from (`payer`: its address, or {@link ANOTHER} for the one typed in `to`).
 */
interface RefundAnswer {
  to: string;
  confirmed: boolean;
  payer?: string;
}
const NO_ANSWER: RefundAnswer = { to: '', confirmed: false };
/** The option of the list that opens the field; no address reads so. */
const ANOTHER = 'another';

/** Why Quasar asks where a refund goes, a sentence for each finding, in the words of the app when it gave them. */
const whyAsked = (question: RefundQuestion, text: NovaPaymentsLabels['refund']): string[] => {
  if (question.text !== undefined) return [question.text];
  if (question.reason === 'sender_is_contract') return [text.askContract];
  if (question.reason === 'several_senders') return [text.askSeveral];
  if (question.reason === 'unknown') return [text.askUnknown];
  const measures =
    question.reason !== 'special_measure'
      ? []
      : question.institutions.length > 0
        ? question.institutions.map((institution) => formatLabel(text.askMeasure, { institution }))
        : [text.askMeasureUnnamed];
  // A special measure is why Quasar asks; that the app's own list holds the address too, the merchant learns here
  const onOwnList = question.reason === 'merchant_list' || question.reasons.includes('merchant:listed');
  return onOwnList ? [...measures, text.askOwnList] : measures;
};

// The button that led here is gone with its step: the heading takes the focus, and a screen reader reads on from it
const focusHeading = (step: HTMLElement | null) => step?.querySelector<HTMLElement>('[data-novapay-heading]')?.focus();

/**
 * The addresses a payment came from, the first to pay first, and another one: the merchant chooses, and nothing is
 * chosen for them. Each stands whole, as it is compared with what the buyer wrote, with what it sent where Quasar knows
 * it. A contract that never confirmed the invoice is shown and not offered: a refund sent back to a pool or an exchange
 * may be lost, and a buyer who pays with a smart wallet gives its address.
 */
function payerList({
  question,
  labels,
  locale,
  value,
  onChange,
}: {
  question: RefundQuestion;
  labels: NovaPaymentsLabels;
  locale: string;
  value: string | undefined;
  onChange: (payer: string) => void;
}) {
  const text = labels.refund;
  const { senders = [], accounts = 0, symbol = '', decimals = 0 } = question;
  const more = accounts - senders.length;
  const last = senders.at(-1);
  return (
    <RadioCards<RefundPayer>
      label={text.askAddress}
      items={[...senders, { address: ANOTHER }]}
      value={value ?? null}
      getKey={(payer) => payer.address}
      onChange={onChange}
      isDisabled={(payer) => payer.contract === true}
      className="novapay:flex novapay:flex-col novapay:gap-2"
      itemClassName={() => 'novapay:flex novapay:flex-col novapay:gap-0.5 novapay:px-3 novapay:py-2.5 novapay:text-xs'}
      note={(payer) =>
        // Those Quasar does not name, after the last it does
        payer === last && more > 0 ? (
          <span className="novapay:text-xs novapay:text-[var(--tuwa-text-secondary)]">
            {formatLabel(text.askMore, { count: String(more) })}
          </span>
        ) : null
      }
    >
      {({ address, amount, contract }) =>
        address === ANOTHER ? (
          <span className="novapay:font-semibold">{text.askAnother}</span>
        ) : (
          <>
            <span className={cn(mono, 'novapay:break-all')}>{address}</span>
            {amount !== undefined && (
              <span className="novapay:text-[var(--tuwa-text-secondary)]">
                {formatLabel(text.askSent, { amount: `${formatTokenAmount(amount, decimals, locale)} ${symbol}` })}
              </span>
            )}
            {contract && <span className="novapay:text-[var(--tuwa-text-secondary)]">{text.askSentByContract}</span>}
          </>
        )
      }
    </RadioCards>
  );
}

/**
 * Where the refund goes, when Quasar asks for it first: why it asks, and the answer. For a payment a contract sent, the
 * address the buyer gave the merchant; for a payment that came from several addresses, one of them or another; for an
 * address that a special measure or the app's own list names, a box that confirms the refund to it, or another address.
 * A confirmation is of that address alone, so the two exclude each other. Going on asks for the same refund with the
 * answer, which Quasar may refuse or ask about too.
 *
 * @internal
 */
export function QuestionStep({
  flow,
  question,
  labels,
  locale,
  answer,
  onAnswer,
  leave,
  leaveLabel,
}: {
  flow: RefundFlow;
  question: RefundQuestion;
  labels: NovaPaymentsLabels;
  locale: string;
  answer: RefundAnswer;
  onAnswer: (answer: RefundAnswer) => void;
  /** Goes back to the step that asked for the refund, or closes the window. */
  leave: () => void;
  leaveLabel: string;
}) {
  const text = labels.refund;
  const id = useId();
  const ask = useAskRefund(flow);
  const { confirmed } = answer;
  const choosing = question.reason === 'several_senders' && Boolean(question.senders?.length);
  // The field stands for one answer of the list, and for the whole answer without one
  const typing = !choosing || answer.payer === ANOTHER;
  const named = typing ? answer.to.trim() : (answer.payer ?? '');
  const listed = question.reasons.length > 0;
  const ready = confirmed || named !== '';
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready) void ask.ask(answerRefundQuestion(question, confirmed ? undefined : named));
  };
  // What Quasar asks is no failure: only what it says of the answer is
  const refused = flow.error && flow.error.code !== 'refund_destination_required' ? flow.error : null;
  const invalid = refused?.code === 'refund_destination_invalid';
  // Locked while Quasar looked at it, the answer lost the focus: refused, it takes it back once it can be changed
  const answers = useRef<HTMLFieldSetElement>(null);
  const toChange = Boolean(refused) && !ask.checking;
  useEffect(() => {
    if (!toChange) return;
    const field = answers.current?.querySelector<HTMLElement>('input:enabled');
    (field ?? answers.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]'))?.focus();
  }, [toChange]);
  if (ask.moved) return movedScreen(ask.moved, ask, flow, labels, locale, false);
  return (
    <form ref={focusHeading} noValidate onSubmit={submit} className="novapay:flex novapay:flex-1 novapay:flex-col">
      <ScreenContent title={text.askTitle}>
        {whyAsked(question, text).map((sentence) => (
          <p key={sentence} className="novapay:m-0 novapay:text-xs novapay:text-[var(--tuwa-text-secondary)]">
            {sentence}
          </p>
        ))}
        {question.sender && (
          <DetailsCard>
            <DetailRow name={text.askSender}>
              <ChainLink
                hash={question.sender}
                explorerUrl={flow.addressUrl(question.sender)}
                labels={labels}
                address
              />
            </DetailRow>
          </DetailsCard>
        )}
        {/* Locked while it looks: what is asked for is what was answered */}
        <fieldset ref={answers} disabled={ask.checking} className="novapay:contents">
          {listed && (
            <label
              className={cn(
                'novapay:flex novapay:items-start novapay:gap-2.5 novapay:rounded-[var(--tuwa-rounded-corners)] novapay:border novapay:px-3 novapay:py-2.5 novapay:transition-colors',
                // As the option cards: one border width, the tick adds a ring, nothing moves
                confirmed
                  ? 'novapay:border-[var(--tuwa-text-accent)] novapay:bg-[var(--tuwa-bg-primary)] novapay:ring-1 novapay:ring-[var(--tuwa-text-accent)]'
                  : 'novapay:border-[var(--tuwa-border-primary)] novapay:bg-[var(--tuwa-bg-secondary)]',
                named !== '' ? ruledOut : 'novapay:cursor-pointer novapay:hover:border-[var(--tuwa-border-strong)]',
              )}
            >
              <CheckBox
                checked={confirmed}
                disabled={named !== ''}
                aria-labelledby={`${id}-confirm`}
                aria-describedby={`${id}-listed`}
                onChange={(event) => onAnswer({ ...answer, confirmed: event.target.checked })}
                className="novapay:mt-0.5"
              />
              <span className="novapay:flex novapay:min-w-0 novapay:flex-col novapay:gap-1 novapay:text-xs">
                <span id={`${id}-confirm`} className="novapay:font-semibold">
                  {text.askConfirm}
                </span>
                {/* The address whole: it is what the merchant confirms */}
                <span id={`${id}-listed`} className="novapay:text-[var(--tuwa-text-secondary)]">
                  <span className={cn(mono, 'novapay:break-all')}>{question.destination}</span>
                  {question.listedAt && (
                    <span className="novapay:block">
                      {formatLabel(text.askListedSince, {
                        day: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
                          Date.parse(question.listedAt),
                        ),
                      })}
                    </span>
                  )}
                </span>
              </span>
            </label>
          )}
          {choosing &&
            payerList({
              question,
              labels,
              locale,
              value: answer.payer,
              onChange: (payer) => onAnswer({ ...answer, payer }),
            })}
          {typing && (
            <label htmlFor={`${id}-address`} className="novapay:flex novapay:flex-col novapay:gap-1 novapay:text-xs">
              <span>
                {text.askAddress}
                {listed ? (
                  <span className="novapay:text-[var(--tuwa-text-secondary)]"> ({labels.buyer.optional})</span>
                ) : (
                  <span aria-hidden="true" className="novapay:text-[var(--tuwa-error-text)]">
                    {' '}
                    *
                  </span>
                )}
              </span>
              <input
                id={`${id}-address`}
                required={!listed}
                disabled={confirmed}
                value={answer.to}
                maxLength={128}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? `${id}-refused` : undefined}
                onChange={(event) => onAnswer({ ...answer, to: event.target.value })}
                className={cn(mono, field, confirmed && ruledOut)}
              />
            </label>
          )}
        </fieldset>
        {question.reason === 'several_senders' && !question.mustBeWhole && (
          <p className="novapay:m-0 novapay:text-xs novapay:text-[var(--tuwa-text-secondary)]">{text.askSplit}</p>
        )}
        {refused && (
          <div id={`${id}-refused`}>
            <ScreenError>{refusalText(refused, text)}</ScreenError>
          </div>
        )}
      </ScreenContent>
      <ScreenFooter>
        <PrimaryButton type="submit" busy={ask.checking} disabled={!ready}>
          {text.continue}
        </PrimaryButton>
        <SecondaryButton disabled={ask.checking} onClick={leave}>
          {leaveLabel}
        </SecondaryButton>
      </ScreenFooter>
    </form>
  );
}

/** What the merchant chose and typed in the amount step. */
interface RefundDraft {
  mode: 'fiat_value' | 'exact_received';
  amount: string;
  reason: string;
}

/**
 * What to refund: an amount of the invoice currency or, where it can still go back as it came, everything received. An
 * empty amount is not one: Quasar would take it for everything left to refund, which the merchant has to say.
 *
 * @internal
 */
export function AmountStep({
  flow,
  labels,
  locale,
  currency,
  refundable,
  defaultAmount = '',
  exactPossible = true,
  reasonHint,
  draft,
  onDraft,
}: {
  flow: RefundFlow;
  labels: NovaPaymentsLabels;
  locale: string;
  currency: string;
  refundable?: string;
  defaultAmount?: string;
  exactPossible?: boolean;
  reasonHint?: ReactNode;
  /** What was chosen and typed before the step went away. */
  draft?: RefundDraft | null;
  /** Told of each change, to keep it while the step is away. */
  onDraft?: (draft: RefundDraft) => void;
}) {
  const text = labels.refund;
  const amountId = useId();
  const reasonId = useId();
  const reasonHintId = useId();
  const [values, setValues] = useState<RefundDraft>(draft ?? { mode: 'fiat_value', amount: defaultAmount, reason: '' });
  const change = (next: Partial<RefundDraft>) => {
    const all = { ...values, ...next };
    setValues(all);
    onDraft?.(all);
  };
  const { amount, reason } = values;
  const mode = exactPossible ? values.mode : 'fiat_value';
  const ask = useAskRefund(flow);
  const typed = amount.trim();
  const isAmount = /^\d{1,12}(\.\d{1,2})?$/.test(typed) && Number(typed) > 0;
  const modes = [
    { key: 'fiat_value', title: text.modeFiat, hint: formatLabel(text.modeFiatText, { currency }) },
    { key: 'exact_received', title: text.modeExact, hint: text.modeExactText },
  ] as const;
  const request = {
    mode,
    ...(mode === 'fiat_value' && { amount: typed }),
    ...(reason.trim() && { reason: reason.trim() }),
  };
  if (ask.moved) return movedScreen(ask.moved, ask, flow, labels, locale, true);
  return (
    <>
      <ScreenContent title={text.amountTitle}>
        {/* Locked while it looks: what is asked for is what was typed */}
        <fieldset disabled={ask.checking} className="novapay:contents">
          {exactPossible && (
            <RadioCards
              label={text.amountTitle}
              items={[...modes]}
              value={mode}
              getKey={(item) => item.key}
              onChange={(key) => change({ mode: key as typeof mode })}
              className="novapay:flex novapay:flex-col novapay:gap-2"
              itemClassName={() => 'novapay:flex novapay:flex-col novapay:gap-0.5 novapay:px-3 novapay:py-2.5'}
            >
              {(item) => (
                <>
                  <span className="novapay:text-sm novapay:font-semibold">{item.title}</span>
                  <span className="novapay:text-xs novapay:text-[var(--tuwa-text-secondary)]">{item.hint}</span>
                </>
              )}
            </RadioCards>
          )}
          {mode === 'fiat_value' && (
            <label htmlFor={amountId} className="novapay:flex novapay:flex-col novapay:gap-1 novapay:text-xs">
              <span>
                {formatLabel(text.amount, { currency })}
                <span aria-hidden="true" className="novapay:text-[var(--tuwa-error-text)]">
                  {' '}
                  *
                </span>
              </span>
              <input
                id={amountId}
                required
                inputMode="decimal"
                value={amount}
                placeholder="0.00"
                aria-invalid={(typed !== '' && !isAmount) || undefined}
                onChange={(event) => change({ amount: event.target.value.replace(',', '.') })}
                className={cn(mono, field)}
              />
              {refundable && (
                <span className="novapay:text-[var(--tuwa-text-secondary)]">
                  {formatLabel(text.amountHint, { amount: refundable })}
                </span>
              )}
            </label>
          )}
          <div className="novapay:flex novapay:flex-col novapay:gap-1 novapay:text-xs">
            <label htmlFor={reasonId}>{text.reason}</label>
            <input
              id={reasonId}
              value={reason}
              maxLength={500}
              aria-describedby={reasonHint ? reasonHintId : undefined}
              onChange={(event) => change({ reason: event.target.value })}
              className={field}
            />
            {reasonHint && (
              <span id={reasonHintId} className="novapay:text-[var(--tuwa-text-secondary)]">
                {reasonHint}
              </span>
            )}
          </div>
        </fieldset>
        {flow.error && <ScreenError>{refusalText(flow.error, text)}</ScreenError>}
      </ScreenContent>
      <ScreenFooter>
        <PrimaryButton
          busy={ask.checking}
          disabled={mode === 'fiat_value' && !isAmount}
          onClick={() => void ask.ask(request)}
        >
          {text.continue}
        </PrimaryButton>
      </ScreenFooter>
    </>
  );
}

/**
 * A value with a note under it, both to the right edge of the row. An address link takes the whole width it is given, which left
 * it out of line with the note and with the rows above.
 */
function stackedValue(value: ReactNode, note?: string | null) {
  return (
    <span className="novapay:flex novapay:flex-col novapay:items-end novapay:gap-1">
      {value}
      {note && <span className="novapay:text-[var(--tuwa-text-secondary)]">{note}</span>}
    </span>
  );
}

/**
 * A transfer that an earlier request to a wallet sent, found by Quasar on the network: the money has most likely left. The
 * button records it. To send the refund once more takes the word of the merchant that it was another payment.
 *
 * @internal
 */
export function FoundStep({
  flow,
  labels,
  values,
  onRecord,
}: {
  flow: RefundFlow;
  labels: NovaPaymentsLabels;
  values: Record<string, string>;
  onRecord?: RefundDialogProps['onRecord'];
}) {
  const text = labels.refund;
  const [other, setOther] = useState(false);
  // Without the wallet it left, the app has the merchant record it by hand
  const record = flow.recordFound ?? (onRecord && (() => onRecord()));
  return (
    <>
      <ScreenContent title={text.foundTitle}>
        <DetailsCard>
          <DetailRow name={text.transaction}>
            <ChainLink hash={flow.foundTxKey!} explorerUrl={flow.transactionUrl(flow.foundTxKey!)} labels={labels} />
          </DetailRow>
          <DetailRow name={text.network}>{values.network}</DetailRow>
          {flow.foundFrom && (
            <DetailRow name={text.from}>
              <ChainLink hash={flow.foundFrom} explorerUrl={flow.addressUrl(flow.foundFrom)} labels={labels} address />
            </DetailRow>
          )}
        </DetailsCard>
        <Caution>{text.found}</Caution>
        {flow.problem === 'unreachable' && <ScreenError>{text.unreachable}</ScreenError>}
        {flow.problem === 'stillInWallet' && (
          <ScreenError>{formatLabel(labels.walletPrompt.stillWaiting, values)}</ScreenError>
        )}
      </ScreenContent>
      <ScreenFooter>
        {record && (
          <PrimaryButton busy={flow.sending} disabled={flow.goingBack} onClick={() => void record()}>
            {text.record}
          </PrimaryButton>
        )}
        <label className="novapay:flex novapay:cursor-pointer novapay:items-start novapay:gap-2.5 novapay:py-1 novapay:text-left novapay:text-xs">
          <CheckBox checked={other} disabled={flow.sending} onChange={(event) => setOther(event.target.checked)} />
          <span>{text.foundOther}</span>
        </label>
        <SecondaryButton
          disabled={!other || flow.sending || flow.goingBack}
          onClick={() => {
            flow.dismissFound();
            // Without a wallet the step that connects one comes next
            if (flow.wallet) void flow.send();
          }}
        >
          {text.sendRefund}
        </SecondaryButton>
        {backAction(flow, text)}
      </ScreenFooter>
    </>
  );
}

// What stands under the address a refund goes to. One the merchant named is theirs to check, and nothing stands under one
// this page was told nothing of: "the payer" there read as a check nobody made
const WHOSE_ADDRESS = { named: 'theNamed', sender: 'theSender', payer: 'thePayer' } as const;

/** What goes where: the confirmation before the wallet asks, or why it was not sent. @internal */
export function ConfirmStep({
  flow,
  labels,
  locale,
  values,
  details,
  recordAction,
}: {
  flow: RefundFlow;
  labels: NovaPaymentsLabels;
  locale: string;
  values: Record<string, string>;
  details?: ReactNode;
  recordAction: ReactNode;
}) {
  const text = labels.refund;
  const transfer = flow.transfer;
  const recipient = refundRecipient(flow.refund, flow.askedWith);
  const balance =
    typeof flow.balance === 'bigint' && transfer
      ? `${formatTokenAmount(flow.balance.toString(), transfer.decimals, locale)} ${transfer.symbol}`
      : null;
  const feeAmount = flow.fee ? formatFeeAmount(flow.fee.amount.toString(), flow.fee.decimals, locale) : null;
  const fee = flow.fee && feeAmount ? `${feeAmount} ${flow.fee.symbol}` : null;
  const problems: Record<string, string> = {
    notEnough: formatLabel(text.notEnough, {
      ...values,
      address: flow.wallet ? shortAddress(flow.wallet.address) : '',
      balance: balance ?? '',
    }),
    declined: formatLabel(text.declined, values),
    unsupported: formatLabel(text.unsupported, values),
    wrongNetwork: formatLabel(text.wrongNetwork, values),
    failed: text.failed,
    noRecipient: text.noRecipient,
    fromBuyer: text.failedFromBuyer,
    stillInWallet: formatLabel(labels.walletPrompt.stillWaiting, values),
    askedBefore: text.askedBefore,
    unreachable: text.unreachable,
  };
  const notSent = Boolean(flow.problem);
  // "Not sent" over a refund that may have left would have the merchant send it again
  const problemTitle = flow.problem === 'askedBefore' ? text.askedBeforeTitle : text.notSent;
  // The wallet sent it and Quasar has not recorded it yet: hand the same transaction over again
  const handOver = Boolean(flow.txKey);
  const sent = flow.txKey ?? flow.refusedTxKey;
  return (
    <>
      {/* A window that holds the transaction its wallet sent says so, wherever it was opened: in another tab the refund
          read "Confirm the refund", with no hash, until handing it over failed */}
      <ScreenContent title={handOver ? text.sentTitle : notSent ? problemTitle : text.confirmTitle}>
        <DetailsCard>
          <DetailRow name={text.send}>{values.amount}</DetailRow>
          <DetailRow name={text.network}>{values.network}</DetailRow>
          {sent && (
            <DetailRow name={text.transaction}>
              <ChainLink hash={sent} explorerUrl={flow.transactionUrl(sent)} labels={labels} />
            </DetailRow>
          )}
          {transfer && (
            <DetailRow name={text.to}>
              {stackedValue(
                <ChainLink hash={transfer.to} explorerUrl={flow.addressUrl(transfer.to)} labels={labels} address />,
                recipient && text[WHOSE_ADDRESS[recipient]],
              )}
            </DetailRow>
          )}
          {flow.wallet && (
            <DetailRow name={text.from}>
              {stackedValue(
                <ChainLink
                  hash={flow.wallet.address}
                  explorerUrl={flow.addressUrl(flow.wallet.address)}
                  labels={labels}
                  address
                />,
                balance && formatLabel(text.balance, { amount: balance }),
              )}
            </DetailRow>
          )}
          {fee && <DetailRow name={text.networkFee}>{formatLabel(text.feeEstimate, { amount: fee })}</DetailRow>}
          {details}
        </DetailsCard>
        {flow.problem && <ScreenError>{problems[flow.problem]}</ScreenError>}
        {flow.problem && !['noRecipient', 'unreachable', 'stillInWallet', 'askedBefore'].includes(flow.problem) && (
          <FooterNote>{text.nothingSent}</FooterNote>
        )}
        {/* Why the button hands it over again; an error once handing it over failed */}
        {handOver &&
          (flow.error ? (
            <ScreenError>{text.notHandedOver}</ScreenError>
          ) : (
            <FooterNote>{text.notHandedOver}</FooterNote>
          ))}
        {/* Quasar refused the transaction for good: it is forgotten, and the page says why instead of offering it again */}
        {!handOver && flow.error && flow.problem !== 'unreachable' && (
          <ScreenError>{refusalText(flow.error, text)}</ScreenError>
        )}
      </ScreenContent>
      <ScreenFooter>
        {flow.problem !== 'noRecipient' &&
          (flow.wrongNetwork && !handOver ? (
            <PrimaryButton disabled={flow.goingBack} onClick={() => void flow.switchNetwork()}>
              <CapsLabel label={text.switchTo} values={values} />
            </PrimaryButton>
          ) : (
            <PrimaryButton busy={flow.sending} disabled={flow.goingBack} onClick={() => void flow.send()}>
              {handOver ? text.handOver : text.sendRefund}
            </PrimaryButton>
          ))}
        {(notSent || handOver) && recordAction}
        {!notSent && !handOver && flow.wallet && (
          <SecondaryButton onClick={flow.connect}>{labels.pay.changeWallet}</SecondaryButton>
        )}
        {backAction(flow, text)}
      </ScreenFooter>
    </>
  );
}
