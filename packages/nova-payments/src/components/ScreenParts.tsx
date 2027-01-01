import { cn, CopyIcon, DrawnCheck, MorphText, QuasarLoader, WalletIcon } from '@tuwaio/nova-core';
import { HashLink } from '@tuwaio/nova-transactions';
import type { CheckoutError } from '@tuwaio/quasar-sdk/checkout';
import {
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';

import { useOptionalCheckoutContext } from '../hooks/useCheckoutContext';
import type { NovaPaymentsLabels } from '../i18n';
import { isWalletIconUrl } from '../utils/methods';
import { failedPaymentTx } from '../utils/outcome';
import { instructionsChainId } from '../utils/pay';
import { scrollAreaAround } from '../utils/scrollArea';
import { CapsLabel } from './CapsLabel';
import type { CheckoutContextValue } from './checkoutContext';
import {
  focusRing,
  iconButton,
  label,
  mono,
  primaryAction,
  screenHeading,
  screenTitle,
  secondaryAction,
} from './classes';
import { checkoutClassName, type CheckoutPrimaryButtonProps } from './customization';
import { TxLabels } from './TxLabels';

// A class of the checkout's customization; none outside a checkout (RefundButton)
const partClass = (
  context: CheckoutContextValue | null,
  part: Parameters<typeof checkoutClassName>[1],
): string | undefined => (context ? checkoutClassName(context, part) : undefined);

/**
 * The icon of the connected wallet: the icon the wallet gives itself (`icon` of `CheckoutWallet`), else, or
 * when that image does not load, the icon of its id from `WalletIcon` of `@tuwaio/nova-core`. Decorative: the name of
 * the wallet is written next to it.
 *
 * @internal
 */
export function CheckoutWalletIcon({ walletId, icon }: { walletId: string; icon?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (icon && icon !== failed && isWalletIconUrl(icon)) {
    return (
      <img
        src={icon}
        alt=""
        onError={() => setFailed(icon)}
        className="novapay:block novapay:h-full novapay:w-full novapay:object-contain"
      />
    );
  }
  return <WalletIcon walletName={walletId} />;
}

/**
 * An address or transaction in a row: short, in the same form everywhere, linked to the explorer and with a copy button, as the
 * hash of a transaction is. In a checkout the link of an address comes from the adapter of its chain.
 *
 * @param props - The address or hash; its chain, or its link when the caller has it; the labels outside a checkout;
 * whether it is an address, which its chain says (the copy button is named after it).
 * @returns The link.
 * @internal
 */
export function ChainLink({
  hash,
  chainId,
  explorerUrl,
  labels,
  address = chainId !== undefined,
}: {
  hash: string;
  chainId?: string | null;
  explorerUrl?: string;
  labels?: NovaPaymentsLabels;
  address?: boolean;
}) {
  const context = useOptionalCheckoutContext();
  const url =
    explorerUrl ??
    (chainId
      ? context
          ?.adapterFor(chainId.startsWith('solana:') ? 'solana' : 'eip155')
          ?.explorerAddressUrl?.({ chainId, address: hash })
      : undefined);
  return (
    <TxLabels labels={labels} address={address}>
      <HashLink
        hash={hash}
        explorerUrl={url}
        variant="compact"
        {...context?.customization.childCustomizations?.hashLink}
      />
    </TxLabels>
  );
}

/**
 * The wait for a wallet: a segment of the pending color runs round the square frame of its icon (`novapay-chase` of
 * `styles/app.css`), as on the connecting screen of Nova Connect. Without a wallet to show, the Quasar loader. Both in the
 * pending color: this is a wait for a person, not for the page.
 *
 * @internal
 */
export function WalletWait({ walletId, walletIcon }: { walletId?: string; walletIcon?: string }) {
  if (!walletId && !walletIcon) return <QuasarLoader size={48} accent="var(--tuwa-pending-icon)" />;
  return (
    <span className="novapay-chase novapay:relative novapay:flex novapay:h-20 novapay:w-20 novapay:items-center novapay:justify-center novapay:rounded-[var(--tuwa-rounded-full)] novapay:border-2 novapay:border-[color-mix(in_srgb,var(--tuwa-pending-text)_25%,transparent)]">
      <span className="novapay:block novapay:h-11 novapay:w-11">
        <CheckoutWalletIcon walletId={walletId ?? ''} icon={walletIcon} />
      </span>
    </span>
  );
}

/** The scrolling content of a screen, with its heading. @internal */
export function ScreenContent({
  title,
  subtitle,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  const context = useOptionalCheckoutContext();
  const page = context?.display === 'page';
  return (
    <section
      className={cn(
        'novapay:flex novapay:flex-1 novapay:flex-col novapay:gap-2.5 novapay:px-5 novapay:py-4',
        page && 'novapay-page-screen',
        partClass(context, 'screen'),
      )}
    >
      <div>
        <h2 {...screenHeading} className={screenTitle}>
          {typeof title === 'string' ? <MorphText wrap>{title}</MorphText> : title}
        </h2>
        {subtitle && (
          <p
            className={cn(
              'novapay:m-0 novapay:mt-1 novapay:text-xs novapay:text-[var(--tuwa-text-secondary)]',
              page && 'novapay-page-subtitle',
            )}
          >
            {subtitle}
          </p>
        )}
      </div>
      {children}
    </section>
  );
}

/**
 * The bottom of a screen: its main button, a second action under it and centered notes. It stays at the bottom of the
 * checkout while the screen scrolls; the scrolling area keeps a focused field clear of it (WCAG 2.4.11).
 *
 * @internal
 */
export function ScreenFooter({ children }: { children: ReactNode }) {
  // With nothing in it (children may all render nothing) neither its rule nor its padding shows: `empty:hidden`
  const context = useOptionalCheckoutContext();
  const ref = useRef<HTMLElement>(null);
  const page = context?.display === 'page';
  // The scrolling area keeps its bottom padding at the footer's height, so the browser scrolls a focused field above
  // the footer instead of under it, and not further. On its own page the window scrolls, and a footer a short window
  // does not keep in place covers nothing
  useEffect(() => {
    const footer = ref.current;
    const area = footer && (page ? footer.ownerDocument.documentElement : scrollAreaAround(footer));
    if (!footer || !area || typeof ResizeObserver === 'undefined') return;
    const update = () =>
      (area.style.scrollPaddingBottom =
        !page || getComputedStyle(footer).position === 'sticky' ? `${footer.offsetHeight + 8}px` : '');
    update();
    const observer = new ResizeObserver(update);
    observer.observe(footer);
    return () => {
      observer.disconnect();
      area.style.scrollPaddingBottom = '';
    };
  }, [page]);
  return (
    <footer
      ref={ref}
      className={cn(
        'tuwa-scanlines novapay:empty:hidden novapay:sticky novapay:bottom-0 novapay:z-10 novapay:flex novapay:flex-col novapay:gap-2 novapay:border-t novapay:border-[var(--tuwa-border-primary)] novapay:bg-[var(--tuwa-bg-primary)] novapay:px-5 novapay:pb-3.5 novapay:pt-3 novapay:text-center',
        page && 'novapay-page-footer',
        partClass(context, 'footer'),
      )}
    >
      {children}
    </footer>
  );
}

/** A small heading of a group of options. @internal */
export function GroupLabel({ children, id }: { children: ReactNode; id?: string }) {
  const page = useOptionalCheckoutContext()?.display === 'page';
  return (
    <span id={id} className={cn(label, page && 'novapay-page-group')}>
      {children}
    </span>
  );
}

/**
 * The main button of a screen, in the solid accent of the checkout; `busy` shows the Quasar loader with its text, and a
 * text that changes morphs. A
 * `customization.components.PrimaryButton` replaces it with the same props.
 *
 * @internal
 */
export function PrimaryButton({ busy, children, className, ...props }: CheckoutPrimaryButtonProps) {
  const context = useOptionalCheckoutContext();
  const extra = partClass(context, 'primaryButton');
  const Custom = context?.customization.components?.PrimaryButton;
  if (Custom) {
    return (
      <Custom busy={busy} className={cn(className, extra)} {...props}>
        {children}
      </Custom>
    );
  }
  return (
    <button
      type="button"
      aria-busy={busy || undefined}
      {...props}
      disabled={props.disabled || busy}
      className={cn(primaryAction, className, extra)}
    >
      {busy && <QuasarLoader size={16} accent="currentColor" />}
      {/* A plain label and a filled-in one (`CapsLabel`) are the same element: one morphs into the other */}
      {typeof children === 'string' ? <CapsLabel label={children} /> : children}
    </button>
  );
}

/** A second action under the main button (back, close, not now): the same size, with a border. @internal */
export function SecondaryButton({ children, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  const context = useOptionalCheckoutContext();
  return (
    <button type="button" {...props} className={cn(secondaryAction, className, partClass(context, 'secondaryButton'))}>
      {children}
    </button>
  );
}

/**
 * A checkbox of the checkout: square, as the marks of Nova that were circles (`--tuwa-rounded-full`), with a frame that
 * stands 3:1 apart from the surface (WCAG 1.4.11); ticked, it fills with the accent and shows the drawn check of Nova. It
 * is a real `<input type="checkbox">`, so its label, a form and the keyboard work as with any other; the check lies over
 * it and takes no pointer.
 *
 * @internal
 */
export function CheckBox({ className, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <span className={cn('novapay:relative novapay:inline-flex novapay:h-4 novapay:w-4 novapay:shrink-0', className)}>
      <input
        type="checkbox"
        {...props}
        className={cn(
          'novapay:peer novapay:m-0 novapay:box-border novapay:h-4 novapay:w-4 novapay:cursor-pointer novapay:appearance-none novapay:rounded-[var(--tuwa-rounded-full)] novapay:border novapay:border-[var(--tuwa-text-secondary)] novapay:bg-[var(--tuwa-bg-primary)] novapay:transition-colors novapay:checked:border-[var(--tuwa-text-accent)] novapay:checked:bg-[var(--tuwa-text-accent)]',
          focusRing,
        )}
      />
      <DrawnCheck className="novapay:pointer-events-none novapay:absolute novapay:inset-0 novapay:m-auto novapay:h-3 novapay:w-3 novapay:text-[var(--tuwa-bg-primary)] novapay:opacity-0 novapay:peer-checked:opacity-100" />
    </span>
  );
}

/** A centered note of a screen footer (what the payment means, how the wallet asks). @internal */
export function FooterNote({ children }: { children: ReactNode }) {
  return (
    <p className="novapay:m-0 novapay:text-center novapay:text-[11px] novapay:leading-snug novapay:text-[var(--tuwa-text-secondary)]">
      {children}
    </p>
  );
}

/**
 * Rows of facts grouped in a bordered card with a line between rows, as the transaction details of Nova Transactions
 * show them. Its children are {@link DetailRow}s.
 *
 * @internal
 */
export function DetailsCard({ children, className }: { children: ReactNode; className?: string }) {
  const context = useOptionalCheckoutContext();
  return (
    <dl
      className={cn(
        'tuwa-scanlines novapay:m-0 novapay:flex novapay:w-full novapay:flex-col novapay:divide-y novapay:divide-[var(--tuwa-border-primary)] novapay:rounded-[var(--tuwa-rounded-corners)] novapay:border novapay:border-[var(--tuwa-border-primary)] novapay:bg-[var(--tuwa-bg-primary)] novapay:px-3 novapay:text-left',
        className,
        partClass(context, 'detailsCard'),
      )}
    >
      {children}
    </dl>
  );
}

/**
 * A refusal of the engine, announced to screen readers, with what the buyer can do about it (`hint`) on a line of its
 * own under its words, read with them. @internal
 */
export function ScreenError({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  const context = useOptionalCheckoutContext();
  return (
    <p
      role="alert"
      className={cn(
        'novapay:m-0 novapay:rounded-[var(--tuwa-rounded-corners)] novapay:border novapay:border-[color-mix(in_srgb,var(--tuwa-error-icon)_35%,transparent)] novapay:bg-[var(--tuwa-error-bg)] novapay:px-3 novapay:py-2 novapay:text-xs novapay:text-[var(--tuwa-error-text)]',
        partClass(context, 'error'),
      )}
    >
      {children}
      {hint && <span className="novapay:mt-1 novapay:block">{hint}</span>}
    </p>
  );
}

/**
 * The transaction a failed payment is about, under what the screen says of it: its short hash with a copy button,
 * linked to the explorer of the network of the locked price when there is one. For a transaction the network has (it
 * reverted, or it succeeded and did not pay the invoice), so the buyer looks at what the wallet sent instead of taking
 * the page's word. Nothing for an error that names no transaction.
 *
 * @internal
 */
export function FailedTransaction({ error }: { error: CheckoutError | null | undefined }) {
  const context = useOptionalCheckoutContext();
  const txKey = failedPaymentTx(error);
  if (!context || !txKey) return null;
  // The price the payment was sent under names its network; without one the hash still shows, to copy
  const locked = context.state.quote ?? context.checkout?.quote;
  const chainId = locked ? instructionsChainId(locked.instructions) : null;
  const explorerUrl =
    locked && chainId ? context.adapterFor(locked.instructions.family)?.explorerUrl?.({ chainId, txKey }) : undefined;
  return (
    <TxLabels>
      <DetailsCard>
        <DetailRow name={context.labels.confirm.transaction}>
          <HashLink
            hash={txKey}
            explorerUrl={explorerUrl}
            variant="compact"
            {...context.customization.childCustomizations?.hashLink}
          />
        </DetailRow>
      </DetailsCard>
    </TxLabels>
  );
}

/** A button that copies a text; "Copied" is announced to screen readers (WCAG 4.1.3). @internal */
export function CopyButton({
  text,
  label,
  copiedLabel,
  children,
}: {
  text: string;
  label: string;
  copiedLabel: string;
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <>
      <button
        type="button"
        aria-label={children ? undefined : label}
        onClick={() => {
          // Clipboard access can be refused (no permission, insecure page): then nothing is copied and nothing said
          navigator.clipboard?.writeText(text).then(
            () => setCopied(true),
            () => undefined,
          );
        }}
        className={cn(iconButton, 'novapay:min-h-6 novapay:min-w-6 novapay:text-xs')}
      >
        <CopyIcon copied={copied} className="novapay:h-3.5 novapay:w-3.5" />
        {children}
      </button>
      <span role="status" className="novapay:sr-only">
        {copied ? copiedLabel : ''}
      </span>
    </>
  );
}

/**
 * A row of a {@link DetailsCard}: its name and its value. A name is a word or two and keeps its line, so a long address
 * wraps beside it. Some fill the row of a phone by themselves (`longName`: the name of a seller in it, or a long
 * language): a value with no room left beside such a name goes under it, whole.
 *
 * @internal
 */
export function DetailRow({ name, longName, children }: { name: ReactNode; longName?: boolean; children: ReactNode }) {
  const context = useOptionalCheckoutContext();
  return (
    <div
      className={cn(
        'novapay:flex novapay:items-baseline novapay:justify-between novapay:gap-3 novapay:py-2 novapay:text-xs',
        longName && 'novapay:flex-wrap novapay:gap-y-0.5',
        context?.display === 'page' && 'novapay-page-row',
        partClass(context, 'detailRow'),
      )}
    >
      <dt
        className={cn(
          'novapay:shrink-0 novapay:text-[var(--tuwa-text-secondary)]',
          longName && 'novapay:max-w-full novapay:break-words',
        )}
      >
        {name}
      </dt>
      <dd
        className={cn(
          mono,
          'novapay:m-0 novapay:min-w-0 novapay:text-right novapay:break-words',
          longName && 'novapay:ml-auto',
        )}
      >
        {children}
      </dd>
    </div>
  );
}

/** A link styled as a small secondary action in a screen footer. @internal */
export function FooterAction({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'novapay:disabled:cursor-default novapay:disabled:opacity-50 novapay:min-h-6 novapay:cursor-pointer novapay:border-0 novapay:bg-transparent novapay:p-0 novapay:text-xs novapay:text-[var(--tuwa-text-accent)] novapay:underline novapay:hover:no-underline',
        focusRing,
      )}
    >
      {children}
    </button>
  );
}
