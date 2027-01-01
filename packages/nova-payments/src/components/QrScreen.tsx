import { cn, QuasarLoader } from '@tuwaio/nova-core';
import { useState } from 'react';

import { useCheckoutContext } from '../hooks/useCheckoutContext';
import { useOutOfGas } from '../hooks/useOutOfGas';
import { formatLabel } from '../i18n';
import { eip681Of } from '../utils/eip681';
import { baseUnitsToDecimal, formatCountdown, formatTokenAmount, shortAddress } from '../utils/format';
import { networkName } from '../utils/methods';
import { isMobileBrowser } from '../utils/mobileWallet';
import { addressOfWallet, failedPaymentTx, restRateText } from '../utils/outcome';
import { instructionsChainId } from '../utils/pay';
import { payeeStatus } from '../utils/payee';
import { problemText } from '../utils/problemText';
import { safeHttpUrl } from '../utils/safeHttpUrl';
import { phantomScanNote } from '../utils/solanaNetwork';
import { mono, pendingNote, primaryAction } from './classes';
import { checkoutClassName } from './customization';
import { ExclamationTriangleIcon, InformationCircleIcon } from './icons';
import { PayeeScreen } from './PayeeScreen';
import { QrCode } from './QrCode';
import {
  ChainLink,
  CopyButton,
  FailedTransaction,
  FooterAction,
  PrimaryButton,
  ScreenContent,
  ScreenError,
  ScreenFooter,
  SecondaryButton,
} from './ScreenParts';

/** A part of the line under the amount, with its "·" in the space before it. */
const qrPart =
  "novapay:relative novapay:pl-4 novapay:whitespace-nowrap novapay:before:absolute novapay:before:left-1 novapay:before:content-['·']";

/**
 * The phone hand-off of an EVM method: on desktop, the QR code of the payment page; on a mobile browser, copy-link
 * guidance for opening the page in a wallet app's built-in browser with an optional QR toggle for a second device.
 *
 * @internal
 */
export function HandoffQr({ payUrl }: { payUrl: string }) {
  const { labels, backToMethods, display } = useCheckoutContext();
  const mobile = isMobileBrowser();
  const [showQr, setShowQr] = useState(false);
  // Enforce http(s) at the hand-off boundary too so direct renders cannot encode payment URIs into the hand-off QR
  const safeUrl = safeHttpUrl(payUrl);
  if (!safeUrl) return null;
  return (
    <>
      <ScreenContent
        title={mobile ? labels.qr.handoffMobileTitle : labels.qr.handoffTitle}
        subtitle={mobile ? labels.qr.handoffMobileHint : labels.qr.handoffHint}
      >
        <div className="novapay:flex novapay:flex-col novapay:items-center novapay:gap-3 novapay:py-2">
          {(!mobile || showQr) && (
            <QrCode
              value={safeUrl}
              label={labels.qr.handoffCode}
              className={cn('novapay:h-48 novapay:w-48', display === 'page' && 'novapay-page-qr-handoff')}
            />
          )}
          <CopyButton
            text={safeUrl}
            label={mobile ? labels.qr.copyPaymentLink : labels.qr.copyLink}
            copiedLabel={labels.pay.copied}
          >
            {mobile ? labels.qr.copyPaymentLink : labels.qr.copyLink}
          </CopyButton>
          {mobile && (
            <FooterAction onClick={() => setShowQr((open) => !open)}>
              {showQr ? labels.qr.handoffHideQr : labels.qr.handoffShowQr}
            </FooterAction>
          )}
          <p className="novapay:m-0 novapay:max-w-xs novapay:text-center novapay:text-xs novapay:text-[var(--tuwa-text-secondary)]">
            {labels.qr.handoffNote}
          </p>
        </div>
      </ScreenContent>
      <ScreenFooter>
        <SecondaryButton onClick={backToMethods}>{labels.qr.back}</SecondaryButton>
      </ScreenFooter>
    </>
  );
}

/**
 * The QR code step. For Solana, a Solana Pay transfer request a phone wallet scans (or opens with "Open in wallet
 * app"), with the exact amount, the recipient, the price lock and a warning against paying from an exchange; the page
 * waits for the payment, which Quasar finds by the reference key. For a token on a test network it also says that the
 * scanner of Phantom may not read the code, with the link to open in the browser of that app. For an EVM quote to an invoice's own address, an
 * EIP-681 request of the same kind, which an exchange may pay too: Quasar finds the payment by the address. For another
 * EVM method, the QR code of the payment page opens this checkout on the phone, before any price. After a transfer
 * whose transaction ran out of the gas the phone's wallet gave it, the error says what gas limit to set.
 *
 * Side effects: the chain adapter's reads of a transaction that reverted (`outOfGas`), once per transaction.
 *
 * @returns The QR code step.
 */
export function QrScreen() {
  const context = useCheckoutContext();
  const { checkout, state, store, labels, locale, now, payUrl, backToMethods } = context;
  const quote = state.quote;
  // A transfer by code that reverted may have run out of the gas the phone's wallet gave it: the step then says what
  // limit to set, or the buyer pays with the same limit again
  const outOfGas = useOutOfGas(state.error, failedPaymentTx(state.error));
  if (!checkout) return null;
  // A price of an invoice's own address is paid by its EIP-681 request; another EVM method on the phone's checkout
  const ownAddress = quote?.instructions.family === 'eip155' && Boolean(quote.invoiceAddress);
  const safePayUrl = safeHttpUrl(payUrl);
  if (!quote || (quote.instructions.family !== 'solana' && !ownAddress)) {
    return safePayUrl ? <HandoffQr payUrl={safePayUrl} /> : null;
  }
  // Neither the code nor the address of a price whose payee is not verified shows
  const payee = payeeStatus(state);
  if (payee.status !== 'verified' && state.phase !== 'submitting') return <PayeeScreen payee={payee} />;

  const { instructions } = quote;
  const solana = instructions.family === 'solana';
  // What the code holds and the wallet app opens: the Solana Pay request, else the EIP-681 one
  const request = solana ? instructions.solanaPayUrl : eip681Of(instructions, quote.amountToSend);
  const network = networkName(instructionsChainId(instructions));
  const amount = `${formatTokenAmount(quote.amountToSend, quote.decimals, locale)} ${instructions.symbol}`;
  const left = quote.expiresAt ? Date.parse(quote.expiresAt) - now : Number.POSITIVE_INFINITY;
  const expired = left <= 0;
  const quoting = state.phase === 'quoting';
  // The rest of an underpaid invoice: what is sent is not the total of the invoice
  const rest = (state.invoiceStatus ?? checkout.invoice.status) === 'underpaid';
  const restRate = rest ? restRateText(quote, now, labels, checkout.merchant.name, locale) : null;
  // What became of the last transfer, or of a new price: sent by hand without the reference, a transfer is held for the
  // seller to return, and the step went on waiting for the payment with no word of it
  const shownError = state.phase === 'awaitingPayment' ? state.error : undefined;
  const problem = problemText(
    labels,
    { wallet: '', network, merchant: checkout.merchant.name },
    null,
    shownError,
    outOfGas,
  );
  // Another sender's transfer is an unmatched transfer, refunded only, so the hint names the wallet that paid first
  const firstWallet = rest ? checkout.invoice.originWallet : null;
  const scanNote = solana && !expired ? phantomScanNote(instructions, labels) : null;
  const hint = firstWallet
    ? formatLabel(labels.qr.restHint, { wallet: shortAddress(addressOfWallet(firstWallet)) })
    : solana
      ? labels.qr.solanaHint
      : labels.qr.evmHint;

  return (
    <>
      <ScreenContent title={solana ? labels.qr.solanaTitle : labels.qr.evmTitle} subtitle={hint}>
        {/* Side by side when the screen area has the room (from 440 px), not by the width of the window */}
        <div className="novapay:flex novapay:flex-col novapay:items-center novapay:gap-4 novapay:@min-[440px]:flex-row novapay:@min-[440px]:items-start">
          <QrCode
            value={request}
            label={formatLabel(solana ? labels.qr.solanaCode : labels.qr.evmCode, { amount })}
            className={cn(
              'novapay:h-44 novapay:w-44 novapay:shrink-0',
              context.display === 'page' && 'novapay-page-qr',
              expired && 'novapay:opacity-30',
            )}
          />
          {/* On a phone the facts take the width of the screen under the code, aligned with the rest of it */}
          <div className="novapay:flex novapay:min-w-0 novapay:flex-col novapay:gap-2 novapay:self-stretch novapay:text-xs novapay:@min-[440px]:self-auto">
            <ol className="novapay:m-0 novapay:flex novapay:list-decimal novapay:flex-col novapay:gap-1 novapay:pl-4">
              <li>{solana ? labels.qr.scanStep : labels.qr.evmScanStep}</li>
              <li>{labels.qr.approveStep}</li>
            </ol>
            {rest && <span className="novapay:text-[var(--tuwa-text-secondary)]">{labels.pay.youSendRest}</span>}
            {/* An amount of ETH to 18 decimals pushed its copy button out of the card: the row wraps, the amount breaks
                anywhere when even alone it is too wide, and the button keeps its size */}
            <div
              data-amount-row
              className="novapay:flex novapay:flex-wrap novapay:items-baseline novapay:gap-x-2 novapay:gap-y-1"
            >
              <span
                className={cn(
                  mono,
                  'novapay:min-w-0 novapay:text-2xl novapay:font-bold novapay:[overflow-wrap:anywhere]',
                )}
              >
                {formatTokenAmount(quote.amountToSend, quote.decimals, locale)}
              </span>
              <span className="novapay:inline-flex novapay:shrink-0">
                <CopyButton
                  text={baseUnitsToDecimal(quote.amountToSend, quote.decimals)}
                  label={labels.pay.copyAmount}
                  copiedLabel={labels.pay.copied}
                />
              </span>
            </div>
            {/* Each part in one piece, wrapping only between them. The "·" stands in the gap before a part, and the clip
                takes that of the first part of each row: no row begins or ends with one */}
            <div
              data-qr-line
              className={cn(
                mono,
                'novapay:-ml-4 novapay:flex novapay:flex-wrap novapay:items-center novapay:gap-y-0.5 novapay:text-[var(--tuwa-text-secondary)] novapay:[clip-path:inset(-4px_-4px_-4px_13px)]',
              )}
            >
              <span data-qr-part className={qrPart}>
                {instructions.symbol}
              </span>
              <span data-qr-part className={qrPart}>
                {network}
              </span>
              <span data-qr-part className={qrPart}>
                <ChainLink hash={instructions.to} chainId={instructionsChainId(instructions)} address />
              </span>
            </div>
            {!expired && (
              <>
                <span role="status" className="novapay:flex novapay:items-center novapay:gap-1.5">
                  <QuasarLoader size={14} accent="var(--tuwa-pending-icon)" />
                  {labels.qr.waiting}
                </span>
                <span role="timer" aria-live="off" className="novapay:text-[var(--tuwa-text-secondary)]">
                  {formatLabel(restRate ? labels.pay.restTimeLeft : labels.pay.priceLocked, {
                    time: formatCountdown(left),
                  })}
                </span>
              </>
            )}
          </div>
        </div>
        {expired && <ScreenError>{labels.pay.priceExpired}</ScreenError>}
        {problem && <ScreenError>{problem}</ScreenError>}
        <FailedTransaction error={shownError} />
        {restRate && (
          <p className="novapay:m-0 novapay:text-xs novapay:text-[var(--tuwa-text-secondary)]">{restRate}</p>
        )}
        {scanNote && (
          <div className="novapay:flex novapay:gap-2 novapay:rounded-[var(--tuwa-rounded-corners)] novapay:border novapay:border-[var(--tuwa-border-primary)] novapay:px-3 novapay:py-2 novapay:text-xs">
            <InformationCircleIcon
              aria-hidden
              className="novapay:h-4 novapay:w-4 novapay:shrink-0 novapay:text-[var(--tuwa-text-secondary)]"
            />
            <span className="novapay:flex novapay:min-w-0 novapay:flex-col novapay:items-start novapay:gap-1">
              <span>{scanNote}</span>
              {safePayUrl && (
                <CopyButton text={safePayUrl} label={labels.qr.copyPaymentLink} copiedLabel={labels.pay.copied}>
                  {labels.qr.copyPaymentLink}
                </CopyButton>
              )}
            </span>
          </div>
        )}
        {solana ? (
          <p
            className={cn(
              pendingNote,
              'novapay:m-0 novapay:flex novapay:gap-2 novapay:px-3 novapay:py-2 novapay:text-xs',
            )}
          >
            <ExclamationTriangleIcon aria-hidden className="novapay:h-4 novapay:w-4 novapay:shrink-0" />
            {labels.qr.exchangeWarning}
          </p>
        ) : (
          // The address is this invoice's alone: a transfer from an exchange pays it as well
          <p className="novapay:m-0 novapay:text-xs novapay:text-[var(--tuwa-text-secondary)]">
            {labels.qr.exchangeAllowed}
          </p>
        )}
      </ScreenContent>
      <ScreenFooter>
        {expired ? (
          <PrimaryButton busy={quoting} onClick={() => void store.getState().requestQuote()}>
            {rest ? labels.outcome.payRest : labels.pay.newPrice}
          </PrimaryButton>
        ) : (
          <a href={request} className={cn(primaryAction, checkoutClassName(context, 'primaryButton'))}>
            {labels.qr.openInWallet}
          </a>
        )}
        <SecondaryButton onClick={backToMethods}>{rest ? labels.pay.backFromRest : labels.qr.back}</SecondaryButton>
      </ScreenFooter>
    </>
  );
}
