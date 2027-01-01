import { cn } from '@tuwaio/nova-core';
import type { CheckoutMethod, CheckoutQuote } from '@tuwaio/quasar-sdk/checkout';
import { type ReactNode, useState } from 'react';

import { useAsyncValue, useRereadValue } from '../hooks/useAsyncValue';
import { useCheckoutContext } from '../hooks/useCheckoutContext';
import { useOutOfGas } from '../hooks/useOutOfGas';
import { usePayerProof } from '../hooks/usePayerProof';
import { usePayment } from '../hooks/usePayment';
import { useSolanaClusterSync } from '../hooks/useSolanaClusterSync';
import { useStepHeight } from '../hooks/useStepHeight';
import { formatLabel } from '../i18n';
import {
  isQuoteEnding,
  priceEndsWithInvoice,
  priceLockMinutes,
  QUOTE_WARNING_MS,
  screensPayingWallets,
} from '../utils/checkout';
import {
  baseUnitsToDecimal,
  formatCountdown,
  formatFeeAmount,
  formatFiat,
  formatTokenAmount,
  joinSentences,
  minorToDecimal,
  shortAddress,
} from '../utils/format';
import { methodFamily, methodToken, networkName, payerFor } from '../utils/methods';
import { failedPaymentTx, restRateText } from '../utils/outcome';
import { balanceShortfall, instructionsChainId, payPath, quoteAmounts, quoteRate } from '../utils/pay';
import { payeeStatus } from '../utils/payee';
import { isConfirmationError, isSmartWallet, needsPayerProof, payerProofErrorText } from '../utils/payerProof';
import { phantomNetworkHint } from '../utils/phantomNetwork';
import { problemText } from '../utils/problemText';
import { safeHttpUrl } from '../utils/safeHttpUrl';
import { solanaNetworkHint } from '../utils/solanaNetwork';
import { CapsLabel } from './CapsLabel';
import { focusRing, label, mono, pendingNote, screenHeading, smallAction, smallPrimaryAction } from './classes';
import { ClockIcon, ExclamationTriangleIcon, InformationCircleIcon } from './icons';
import { PayeeScreen } from './PayeeScreen';
import {
  ChainLink,
  CheckoutWalletIcon,
  CopyButton,
  DetailRow,
  DetailsCard,
  FailedTransaction,
  FooterAction,
  FooterNote,
  PrimaryButton,
  ScreenContent,
  ScreenError,
  ScreenFooter,
  SecondaryButton,
} from './ScreenParts';
import { WalletPrompt } from './WalletPrompt';

/** A price shown with up to two decimals, or more significant digits under one unit of the currency. */
function formatRate(rate: number, locale: string): string {
  if (rate >= 1) return formatFiat(rate, locale);
  return new Intl.NumberFormat(locale, { maximumSignificantDigits: 6 }).format(rate);
}

/** The methods of the wallet's family it holds a balance of, for "Pay from what this wallet has". */
function useAlternatives(methods: CheckoutMethod[], quote: CheckoutQuote | null, short: boolean) {
  const { wallet, adapterFor } = useCheckoutContext();
  const family = quote?.instructions.family;
  const adapter = family ? adapterFor(family) : undefined;
  const others = methods.filter((method) => method.id !== quote?.methodId && methodFamily(method) === family);
  const balances = useAsyncValue(
    short && adapter && wallet && others.length
      ? `${wallet.address}:${others.map((method) => method.id).join()}`
      : null,
    () =>
      Promise.all(
        others.map((method) => {
          const token = methodToken(method);
          if (!token) return Promise.resolve(0n);
          return adapter!.getBalance({ chainId: method.chainId, account: wallet!.address, token }).catch(() => 0n);
        }),
      ),
  );
  return balances
    ? others.map((method, i) => ({ method, balance: balances[i] })).filter((item) => item.balance > 0n)
    : [];
}

/**
 * The pay step: the connected wallet (with "Change"), the exact amount to send with its network and invoice value,
 * the price lock with "Keep this price" in its last minute, the rate, the network fee (the merchant's or an estimate),
 * the recipient, and the main action — "Sign to pay" when the merchant pays the gas, "Pay" otherwise, "Switch to …"
 * on the wrong network, "Confirm this wallet to pay" before a transfer or a paymaster payment of a method the gasless
 * relay could pay (the wallet signs Quasar's free confirmation of the invoice first; the relay's authorization needs
 * none). Before the prompt it reads the wallet's balance (unless `config.balanceCheck` is `false`)
 * and, when it is short, offers the methods the wallet can pay and the seller's top-up link. `handlers.onSubmit` wraps
 * the pay button. A Solana payment off mainnet reminds the buyer to switch the wallet to its cluster (Solana wallets
 * choose their network themselves), with the steps of Phantom and Solflare. The note under the buttons says that the
 * payment goes straight to the merchant and, when the merchant checks paying wallets (`amlScreening` of the
 * checkout), that it does. After a payment whose transaction ran out of the gas its wallet gave it, the error says what
 * gas limit to set.
 *
 * Side effects: balance, fee and wallet capability reads from the network through the chain adapter, and the reads of a
 * transaction that reverted (no request to Quasar); wallet prompts; checkout requests to Quasar; on a Solana payment,
 * `switchNetwork` of the Satellite store moves the app's Solana connection to the payment's cluster (no wallet request).
 *
 * @returns The pay step.
 */
export function PayScreen() {
  const {
    checkout,
    state,
    store,
    labels,
    locale,
    now,
    wallet,
    walletBusy,
    adapterFor,
    connectWallet,
    backToMethods,
    onPaymentSent,
    customization,
    lockPrice,
    display,
  } = useCheckoutContext();
  const balanceCheck = customization.config?.balanceCheck !== false;
  const quote = state.quote;
  const methods = checkout?.methods ?? [];
  const method = methods.find((item) => item.id === quote?.methodId);
  const family = quote?.instructions.family ?? 'eip155';
  const adapter = adapterFor(family);
  const chainId = quote ? instructionsChainId(quote.instructions) : '';
  const account = wallet?.address ?? '';
  const [withGas, setWithGas] = useState(false);

  const sponsorable = useAsyncValue(
    quote?.gasless?.paymaster && adapter?.canSponsorCalls && wallet ? `${chainId}:${account}` : null,
    () => adapter!.canSponsorCalls!({ chainId, account }),
  );
  const path = quote ? payPath(quote, { withGas, canSponsorCalls: sponsorable === true }) : 'transfer';
  // Read again when the buyer comes back: "Not enough" sends them to top up the wallet, and Pay must open on their return
  const balance = useRereadValue(
    balanceCheck && quote && adapter && wallet ? `${chainId}:${account}:${quote.instructions.token}` : null,
    () => adapter!.getBalance({ chainId, account, token: quote!.instructions.token }),
    quote?.expiresAt,
  );
  const fee = useAsyncValue(
    quote && path === 'transfer' && adapter?.estimateFee && wallet
      ? `${chainId}:${account}:${quote.amountToSend}`
      : null,
    () => adapter!.estimateFee!({ instructions: quote!.instructions, account }),
  );
  const payment = usePayment({
    adapter,
    store,
    quote,
    wallet,
    path,
    paymasterUrl: state.paymasterUrl,
    invoiceId: checkout?.invoice.id,
    onSent: onPaymentSent,
  });
  // A transfer or a paymaster payment of a method the gasless relay could pay: the wallet confirms the invoice first
  const proof = usePayerProof({ adapter, store, wallet, chainId });
  useSolanaClusterSync(chainId, wallet);
  const native = quote?.instructions.token === 'native';
  const shortfall =
    quote && typeof balance === 'bigint' ? balanceShortfall(balance, quote, native && fee ? fee.amount : 0n) : null;
  // Quasar takes the rest of an underpaid invoice only in the method that paid first: another one could only be refused
  const paysRest = (state.invoiceStatus ?? checkout?.invoice.status) === 'underpaid';
  const alternatives = useAlternatives(methods, quote, balanceCheck && Boolean(shortfall) && !paysRest);
  const [cannotConnect, setCannotConnect] = useState(false);
  // The wallet asks (the prompt below shows): on a phone the prompt keeps the height of the step
  const prompting =
    proof.step === 'switching' ||
    proof.step === 'signing' ||
    payment.status === 'switching' ||
    payment.status === 'submitting' ||
    payment.status === 'wallet' ||
    state.phase === 'submitting';
  const [stepRef, stepHeight] = useStepHeight(prompting);
  // "Pay again" opens this step after a payment that reverted: if it ran out of the gas its wallet gave it, the step
  // says what limit to set, or the buyer pays with the same limit again
  const outOfGas = useOutOfGas(state.error, failedPaymentTx(state.error));

  // The merchant turned the method of a locked price off: a page reloaded on it must not be an empty pane with no way on
  if (checkout && quote && !method) {
    return (
      <>
        <ScreenContent title={labels.method.methodUnavailable}>{null}</ScreenContent>
        <ScreenFooter>
          <SecondaryButton onClick={backToMethods}>{labels.pay.back}</SecondaryButton>
        </ScreenFooter>
      </>
    );
  }
  if (!checkout || !quote || !method) return null;
  // Nothing of a price whose payee is not verified shows, and the wallet is not asked; a payment already under way keeps
  // its step
  const payee = payeeStatus(state);
  if (payee.status !== 'verified' && state.phase !== 'submitting' && payment.status === 'idle') {
    return <PayeeScreen payee={payee} />;
  }

  const merchant = checkout.merchant.name;
  const fundingUrl = safeHttpUrl(checkout.merchant.fundingUrl);
  const network = networkName(chainId);
  const token = (amount: string) => `${formatTokenAmount(amount, quote.decimals, locale)} ${quote.instructions.symbol}`;
  const amounts = quoteAmounts(quote);
  // A request that waits in the wallet keeps its amount: under a new price the page must name what the wallet shows
  const inWallet = payment.askedInstructions;
  const askedAmount =
    inWallet && inWallet.amount !== quote.instructions.amount
      ? `${formatTokenAmount(inWallet.amount, inWallet.decimals, locale)} ${inWallet.symbol}`
      : token(amounts.send);
  const left = quote.expiresAt ? Date.parse(quote.expiresAt) - now : Number.POSITIVE_INFINITY;
  const expired = left <= 0;
  // A price that ends with the invoice cannot be kept any longer: nothing to offer
  const ending = isQuoteEnding(left) && !priceEndsWithInvoice(quote.expiresAt, checkout.invoice.dueAt);
  const quoting = state.phase === 'quoting';
  const rate = checkout.invoice.amountPaid ? null : quoteRate(quote, checkout.invoice.totalMinor);
  // The rest of an underpaid invoice: what is sent is not the total of the invoice
  const rest = (state.invoiceStatus ?? checkout.invoice.status) === 'underpaid';
  const page = display === 'page';
  const feeAmount = fee ? formatFeeAmount(String(fee.amount), fee.decimals, locale) : null;
  const restRate = rest ? restRateText(quote, now, labels, merchant, locale) : null;
  const total = checkout.invoice.totalMinor ? formatFiat(minorToDecimal(checkout.invoice.totalMinor), locale) : null;
  const walletMatches = Boolean(wallet && quote.payer && payerFor(wallet, method) === quote.payer);
  const wrongNetwork = family === 'eip155' && wallet && wallet.chainId !== chainId && Boolean(adapter?.switchChain);
  const busy =
    payment.status !== 'idle' ||
    state.phase === 'submitting' ||
    quoting ||
    // Busy only while the wallet window of the confirmation is open: once closed, the buyer can ask again
    proof.step !== 'idle';
  const solanaNetwork = solanaNetworkHint(chainId, wallet, labels);
  const renew = () => void store.getState().requestQuote();
  // `payerProof` is newer than some `@tuwaio/quasar-sdk` alphas: read it as a string
  const payerProof: string | undefined = state.payerProof;
  const confirmFirst = needsPayerProof(payerProof, path);
  const proofError = confirmFirst
    ? payerProofErrorText(isConfirmationError(state.error) ? state.error : null, proof.problem, labels, {
        wallet: wallet?.name ?? '',
        network,
        merchant,
      })
    : null;
  // The confirmation's own failures show once, under it
  const shownError =
    state.phase === 'awaitingPayment' && !(confirmFirst && isConfirmationError(state.error)) ? state.error : undefined;
  const problem = problemText(
    labels,
    { wallet: wallet?.name ?? '', network, merchant },
    payment.problem,
    shownError,
    outOfGas,
  );
  // Where Phantom turns on the network it did not switch to, under the refusal that says so
  const proofHint = proofError ? phantomNetworkHint(chainId, wallet, proof.problem, labels) : null;
  const problemHint = problem ? phantomNetworkHint(chainId, wallet, payment.problem, labels) : null;
  // The last payment of this page ended without paying the invoice, and the screen says so: the button pays again
  const paysAgain =
    !payment.problem && (shownError?.code === 'payment_failed' || shownError?.code === 'payment_mismatch');

  // An app with neither Nova Connect nor a handler of its own: the control would do nothing, with no word why
  const connect = () => {
    if (!connectWallet(method)) setCannotConnect(true);
  };
  let action: { label: ReactNode; run: () => void; disabled?: boolean; asksWallet?: boolean };
  if (expired) action = { label: rest ? labels.outcome.payRest : labels.pay.newPrice, run: renew };
  else if (!walletMatches) action = { label: labels.pay.connect, run: connect };
  else if (wrongNetwork)
    action = {
      label: <CapsLabel label={labels.pay.switchTo} values={{ network }} />,
      run: () => void payment.switchNetwork(),
      asksWallet: true,
    };
  else if (confirmFirst)
    action = { label: labels.payerProof.confirmToPay, run: () => void proof.confirm(), asksWallet: true };
  else {
    action = {
      // After a payment that ended without paying the invoice the button says what it does now; the amount is above it
      label: paysAgain ? (
        labels.pay.payAgain
      ) : (
        <CapsLabel
          label={path === 'transfer' ? labels.pay.payAmount : labels.pay.signToPay}
          values={{
            amount: token(amounts.send),
          }}
        />
      ),
      // `onSubmit` of the app wraps the wallet prompt
      run: () =>
        void (customization.handlers?.onSubmit
          ? customization.handlers.onSubmit({ quote, method, proceed: payment.pay })
          : payment.pay()),
      // Sent and not confirmed yet: another payment could pay the invoice twice
      disabled: Boolean(shortfall) || payment.problem === 'sentUnconfirmed',
      asksWallet: true,
    };
  }
  // The wallet still shows the payment of the invoice this one replaced, and a buyer may confirm both
  const held = walletBusy && Boolean(action.asksWallet);
  const prompt =
    proof.step === 'switching'
      ? 'switch'
      : proof.step === 'signing'
        ? 'proof'
        : payment.status === 'switching'
          ? 'switch'
          : payment.status === 'submitting' || state.phase === 'submitting'
            ? 'submitting'
            : payment.status === 'wallet'
              ? path === 'transfer'
                ? 'confirm'
                : 'sign'
              : null;
  const invoice = checkout.invoice.number ?? checkout.invoice.id;
  // The wallet that was asked, also once the buyer disconnected it while the request waits there
  const asked = wallet ?? payment.askedWallet;
  const proofValues = { wallet: asked?.name ?? '', invoice, merchant };

  return (
    <div className="novapay:relative novapay:flex novapay:flex-1 novapay:flex-col">
      {/* While the wallet asks, the step leaves the layout (keeping its state): the prompt takes its place */}
      <div
        ref={stepRef}
        inert={prompting}
        className={cn('novapay:flex novapay:flex-1 novapay:flex-col', prompting && 'novapay:hidden')}
      >
        <section
          className={cn(
            'novapay:flex novapay:flex-1 novapay:flex-col novapay:gap-3 novapay:px-5 novapay:py-4',
            page && 'novapay-page-screen novapay-page-pay',
          )}
        >
          <h2 {...screenHeading} className="novapay:sr-only">
            {labels.pay.title}
          </h2>

          {wallet && (
            <div className="novapay:flex novapay:items-center novapay:gap-2.5 novapay:rounded-[var(--tuwa-rounded-corners)] novapay:border novapay:border-[var(--tuwa-border-primary)] novapay:px-3 novapay:py-2">
              <span className="novapay:h-7 novapay:w-7 novapay:shrink-0">
                <CheckoutWalletIcon walletId={wallet.walletId} icon={wallet.icon} />
              </span>
              <span className="novapay:flex novapay:min-w-0 novapay:flex-1 novapay:flex-col">
                <span className="novapay:text-[13px] novapay:font-semibold">{wallet.name}</span>
                <span
                  className={cn(
                    mono,
                    'novapay:break-words novapay:text-[11px] novapay:text-[var(--tuwa-text-secondary)]',
                  )}
                >
                  {formatLabel(labels.pay.walletLine, {
                    address: shortAddress(wallet.address),
                    network: networkName(wallet.chainId),
                  })}
                </span>
              </span>
              <button type="button" aria-label={labels.pay.changeWallet} onClick={connect} className={smallAction}>
                {labels.pay.change}
              </button>
            </div>
          )}

          {wrongNetwork && walletMatches && !expired && (
            <div
              role="status"
              className={cn(pendingNote, 'novapay:flex novapay:gap-2 novapay:px-3 novapay:py-2 novapay:text-xs')}
            >
              <ExclamationTriangleIcon aria-hidden className="novapay:h-4 novapay:w-4 novapay:shrink-0" />
              <span>
                <strong className="novapay:block">{labels.pay.wrongNetwork}</strong>
                {formatLabel(labels.pay.wrongNetworkText, { current: networkName(wallet!.chainId), network })}{' '}
                {labels.pay.switchHint}
              </span>
            </div>
          )}

          {solanaNetwork && !expired && (
            <div className="novapay:flex novapay:gap-2 novapay:rounded-[var(--tuwa-rounded-corners)] novapay:border novapay:border-[var(--tuwa-border-primary)] novapay:px-3 novapay:py-2 novapay:text-xs">
              <InformationCircleIcon
                aria-hidden
                className="novapay:h-4 novapay:w-4 novapay:shrink-0 novapay:text-[var(--tuwa-text-secondary)]"
              />
              <span className="novapay:flex novapay:flex-col novapay:gap-0.5">
                <strong>{solanaNetwork.title}</strong>
                <span>{solanaNetwork.text}</span>
                {solanaNetwork.hint && (
                  <span className="novapay:text-[var(--tuwa-text-secondary)]">{solanaNetwork.hint}</span>
                )}
              </span>
            </div>
          )}

          <div>
            <span className={cn(label, 'novapay:block')}>{rest ? labels.pay.youSendRest : labels.pay.youSend}</span>
            {/* As on the QR step: a long amount wraps inside the card, its copy button keeps its size */}
            <div
              data-amount-row
              className={cn(
                'novapay:flex novapay:flex-wrap novapay:items-baseline novapay:gap-x-2 novapay:gap-y-1',
                page && 'novapay-page-amount-row',
              )}
            >
              <span
                className={cn(
                  mono,
                  'novapay:min-w-0 novapay:text-[28px] novapay:font-bold novapay:leading-tight novapay:[overflow-wrap:anywhere]',
                  page && 'novapay-page-amount',
                )}
              >
                {formatTokenAmount(amounts.send, quote.decimals, locale)}
              </span>
              <span className={cn(mono, 'novapay:text-sm novapay:font-semibold')}>{quote.instructions.symbol}</span>
              <span className="novapay:inline-flex novapay:shrink-0">
                <CopyButton
                  text={baseUnitsToDecimal(amounts.send, quote.decimals)}
                  label={labels.pay.copyAmount}
                  copiedLabel={labels.pay.copied}
                />
              </span>
            </div>
            <span className="novapay:text-xs novapay:text-[var(--tuwa-text-secondary)]">
              {formatLabel(labels.pay.onNetwork, { network })}
              {total && !amounts.fee && !rest && (
                <> · {formatLabel(labels.pay.fiatValue, { amount: total, currency: checkout.invoice.currency })}</>
              )}
            </span>
          </div>

          {amounts.fee && (
            <div className="novapay:flex novapay:flex-col novapay:gap-1.5">
              <DetailsCard>
                <DetailRow name={rest ? labels.pay.invoiceRest : labels.pay.invoiceTotal}>
                  {formatTokenAmount(amounts.receives, quote.decimals, locale)}
                </DetailRow>
                <DetailRow longName name={formatLabel(labels.pay.transferFee, { percent: amounts.fee.percent })}>
                  {formatTokenAmount(amounts.fee.amount, quote.decimals, locale)}
                </DetailRow>
                <DetailRow longName name={formatLabel(labels.pay.merchantReceives, { merchant })}>
                  {token(amounts.receives)}
                </DetailRow>
              </DetailsCard>
              <p className="novapay:m-0 novapay:text-[11px] novapay:text-[var(--tuwa-text-secondary)]">
                {labels.pay.transferFeeNote}
              </p>
            </div>
          )}

          {!expired && (
            <div className="novapay:flex novapay:items-center novapay:gap-2 novapay:text-xs">
              <ClockIcon aria-hidden className="novapay:h-4 novapay:w-4 novapay:text-[var(--tuwa-text-secondary)]" />
              <span role="timer" aria-live="off" className="novapay:flex-1">
                {formatLabel(restRate ? labels.pay.restTimeLeft : labels.pay.priceLocked, {
                  time: formatCountdown(left),
                })}
              </span>
              {!rest && (
                <FooterAction disabled={quoting} onClick={renew}>
                  {labels.pay.refreshPrice}
                </FooterAction>
              )}
            </div>
          )}

          {ending && !restRate && (
            <div className="novapay:flex novapay:flex-col novapay:gap-2 novapay:rounded-[var(--tuwa-rounded-corners)] novapay:border novapay:border-[var(--tuwa-text-accent)] novapay:px-3 novapay:py-2">
              <span aria-hidden className="novapay:text-xs">
                {formatLabel(labels.pay.priceEnding, { time: formatCountdown(left) })}
              </span>
              {/* Announced once when the last minute starts, not every second */}
              <span role="status" className="novapay:sr-only">
                {formatLabel(labels.pay.priceEnding, { time: formatCountdown(QUOTE_WARNING_MS) })}
              </span>
              <button type="button" onClick={renew} disabled={quoting} className={smallPrimaryAction}>
                <CapsLabel
                  label={labels.pay.keepPrice}
                  values={{
                    minutes: priceLockMinutes({
                      ttlSeconds: checkout.quoteTtlSeconds,
                      dueAt: checkout.invoice.dueAt,
                      now,
                    }),
                  }}
                />
              </button>
            </div>
          )}

          {expired && <ScreenError>{labels.pay.priceExpired}</ScreenError>}
          {restRate && (
            <p className="novapay:m-0 novapay:text-xs novapay:text-[var(--tuwa-text-secondary)]">{restRate}</p>
          )}

          {shortfall && !expired && (
            <div className="novapay:flex novapay:flex-col novapay:gap-2 novapay:rounded-[var(--tuwa-rounded-corners)] novapay:border novapay:border-[var(--tuwa-border-primary)] novapay:px-3 novapay:py-2 novapay:text-xs">
              <div role="alert">
                <strong className="novapay:block">{labels.pay.notEnough}</strong>
                {formatLabel(labels.pay.walletHas, { amount: token(shortfall.have), network })}.{' '}
                {formatLabel(labels.pay.shortBy, { short: token(shortfall.short), need: token(shortfall.need) })}
              </div>
              {alternatives.length > 0 && (
                <div className="novapay:flex novapay:flex-col novapay:gap-1.5">
                  <span className="novapay:text-[var(--tuwa-text-secondary)]">{labels.pay.payFromBalance}</span>
                  {alternatives.map(({ method: other, balance: owned }) => (
                    <button
                      key={other.id}
                      type="button"
                      onClick={() => {
                        const payer = wallet ? payerFor(wallet, other) : null;
                        store.getState().selectMethod(other.id);
                        store.getState().setPayer(payer);
                        // A smart wallet confirms the invoice again on another network, before the price
                        void lockPrice();
                      }}
                      className={cn(
                        'novapay:flex novapay:cursor-pointer novapay:items-center novapay:justify-between novapay:gap-2 novapay:rounded-[var(--tuwa-rounded-corners)] novapay:border novapay:border-[var(--tuwa-border-primary)] novapay:bg-transparent novapay:px-2.5 novapay:py-1.5 novapay:text-left novapay:text-xs novapay:text-[var(--tuwa-text-primary)] novapay:hover:bg-[var(--tuwa-bg-muted)]',
                        focusRing,
                      )}
                    >
                      <span className="novapay:font-semibold">
                        {other.symbol} · {networkName(other.chainId)}
                      </span>
                      <span className={cn(mono, 'novapay:text-[var(--tuwa-text-secondary)]')}>
                        {formatLabel(labels.pay.youHave, {
                          amount: `${formatTokenAmount(String(owned), other.decimals, locale)} ${other.symbol}`,
                        })}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {fundingUrl && (
                <span>
                  {formatLabel(labels.pay.topUp, { symbol: quote.instructions.symbol })}{' '}
                  <a
                    href={fundingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn('novapay:text-[var(--tuwa-text-accent)] novapay:underline', focusRing)}
                  >
                    {formatLabel(labels.pay.getToken, { symbol: quote.instructions.symbol })} ↗
                  </a>
                </span>
              )}
            </div>
          )}

          <DetailsCard>
            {rate !== null && (
              <DetailRow name={labels.pay.rate}>
                {formatLabel(labels.pay.rateValue, {
                  symbol: quote.instructions.symbol,
                  price: formatRate(rate, locale),
                  currency: checkout.invoice.currency,
                })}
              </DetailRow>
            )}
            <DetailRow name={labels.pay.networkFee}>
              {/* A seller whose name is one long word breaks it here, or the two lines run past the card on a phone */}
              <span className="novapay:inline-flex novapay:flex-col novapay:items-end novapay:gap-0.5 novapay:[overflow-wrap:anywhere]">
                {path !== 'transfer' ? (
                  <span className="novapay:text-[var(--tuwa-success-text)]">
                    {formatLabel(labels.pay.merchantPaysGas, { merchant })}
                  </span>
                ) : feeAmount ? (
                  formatLabel(labels.pay.gasEstimate, { amount: `${feeAmount} ${fee?.symbol}` })
                ) : (
                  labels.pay.gasFromWallet
                )}
                {/* Who pays the gas is chosen where the fee shows */}
                {quote.gasless && (
                  <FooterAction onClick={() => setWithGas(!withGas)}>
                    {withGas ? formatLabel(labels.pay.payGasless, { merchant }) : labels.pay.payWithGas}
                  </FooterAction>
                )}
              </span>
            </DetailRow>
            <DetailRow name={labels.pay.to}>
              <ChainLink hash={quote.instructions.to} chainId={chainId} address />
              <span className="novapay:font-sans novapay:text-[var(--tuwa-text-secondary)]">{merchant}</span>
            </DetailRow>
          </DetailsCard>

          {confirmFirst && !expired && (
            <p className="novapay:m-0 novapay:text-xs novapay:text-[var(--tuwa-text-secondary)]">
              {labels.payerProof.payNote}
            </p>
          )}
          {proofError && <ScreenError hint={proofHint}>{proofError}</ScreenError>}
          {problem && <ScreenError hint={problemHint}>{problem}</ScreenError>}
          {/* What the wallet sent, to look at: the refusal of a payment names its transaction when the network has it */}
          {!payment.problem && <FailedTransaction error={shownError} />}
          {cannotConnect && <ScreenError>{labels.pay.connectUnavailable}</ScreenError>}
        </section>

        <ScreenFooter>
          <PrimaryButton busy={busy} disabled={action.disabled || held} onClick={held ? undefined : action.run}>
            {action.label}
          </PrimaryButton>
          {/* A new price is on its way and would open this step again a moment later */}
          <SecondaryButton disabled={quoting} onClick={backToMethods}>
            {rest ? labels.pay.backFromRest : labels.pay.back}
          </SecondaryButton>
          <FooterNote>
            {joinSentences(
              formatLabel(labels.pay.disclaimer, { merchant }),
              // Only a merchant that checks paying wallets says so (an older Quasar always did)
              ...(screensPayingWallets(checkout) ? [formatLabel(labels.pay.disclaimerScreening, { merchant })] : []),
            )}
          </FooterNote>
        </ScreenFooter>
      </div>

      {prompt === 'proof' && (
        <WalletPrompt
          kind="proof"
          walletName={asked?.name ?? ''}
          walletId={asked?.walletId ?? ''}
          walletIcon={asked?.icon}
          amount={askedAmount}
          merchant={merchant}
          network={network}
          to={shortAddress(quote.instructions.to)}
          priceTime={null}
          text={formatLabel(
            isSmartWallet(wallet) ? labels.payerProof.promptPasskey : labels.payerProof.promptText,
            proofValues,
          )}
          details={[
            ...(proof.request ? [{ name: labels.payerProof.site, value: proof.request.domain }] : []),
            { name: labels.payerProof.invoice, value: invoice },
            { name: labels.payerProof.merchant, value: merchant },
          ]}
          hint={
            proof.request
              ? formatLabel(labels.payerProof.signInRequest, { wallet: asked?.name ?? '', site: proof.request.domain })
              : undefined
          }
          onRetry={() => void proof.confirm()}
          onCancel={proof.dismiss}
          stepHeight={stepHeight}
        />
      )}
      {prompt && prompt !== 'proof' && (
        <WalletPrompt
          kind={prompt}
          walletName={asked?.name ?? ''}
          walletId={asked?.walletId ?? ''}
          walletIcon={asked?.icon}
          amount={askedAmount}
          merchant={merchant}
          network={network}
          to={shortAddress(quote.instructions.to)}
          priceTime={expired ? null : formatCountdown(left)}
          onRetry={path === 'relay' ? () => void payment.pay() : undefined}
          onCancel={proof.step === 'switching' ? proof.dismiss : payment.dismiss}
          stepHeight={stepHeight}
        />
      )}
    </div>
  );
}
