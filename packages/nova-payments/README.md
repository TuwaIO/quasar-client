# @tuwaio/nova-payments

[![NPM Version](https://img.shields.io/npm/v/@tuwaio/nova-payments.svg)](https://www.npmjs.com/package/@tuwaio/nova-payments)
[![License](https://img.shields.io/npm/l/@tuwaio/nova-payments.svg)](https://github.com/TuwaIO/quasar-client/blob/main/packages/nova-payments/LICENSE)

`@tuwaio/nova-payments` is the checkout of **TUWA Quasar Client**, built on [Nova UI Kit](https://stories.tuwa.io/). It renders the checkout of a [Quasar Payments](https://docs.tuwa.io/quasar) invoice from its checkout token: the order with its lines, tax and deadline, the steps of the payment and its outcome, in a modal (a sheet from the bottom on a phone), in the page, or on a page of its own. It keeps no payment state of its own: the checkout store of [`@tuwaio/quasar-sdk/checkout`](https://payments.docs.tuwa.io/?path=/docs/packages-quasar-sdk-overview--docs) reads the invoice and follows it, and no secret key reaches the browser.

> [!IMPORTANT]
> Quasar Payments needs a Quasar node that runs it. What TUWA Quasar offers today is on [tuwa.io/quasar](https://tuwa.io/quasar).

---

## 💾 Installation

```bash
pnpm add @tuwaio/nova-payments @tuwaio/quasar-sdk @tuwaio/nova-core @tuwaio/nova-connect @tuwaio/nova-transactions @tuwaio/satellite-react @tuwaio/satellite-core @tuwaio/pulsar-core @tuwaio/orbit-core zustand react framer-motion @radix-ui/react-dialog clsx tailwind-merge

# Payments from an EVM wallet in the browser
pnpm add @wagmi/core viem @tuwaio/orbit-evm @tuwaio/satellite-evm

# Payments from a Solana wallet in the browser
pnpm add @solana/kit @solana-program/system @solana-program/token @tuwaio/orbit-solana @tuwaio/satellite-solana @wallet-standard/react @wallet-standard/app @wallet-standard/base @wallet-standard/features @wallet-standard/ui @wallet-standard/ui-core @wallet-standard/ui-registry
```

The checkout connects wallets through Nova Connect (`NovaConnectProvider` of `@tuwaio/nova-connect`, with its own peers): the app's, or Nova's own when the app has no wallet connection (see "Wallet connection" below). Apps that connect wallets differently pass `onConnectWallet`, and without either the buyer pays with a QR code.

Import the stylesheets of `@tuwaio/nova-core` (theme variables), of `@tuwaio/nova-transactions` (the confirm and paid steps reuse its progress) and of this package (Tailwind CSS v4 utilities prefixed with `novapay:`):

```css
@import '@tuwaio/nova-core/dist/index.css';
@import '@tuwaio/nova-transactions/dist/index.css';
@import '@tuwaio/nova-payments/dist/index.css';
```

With Nova's own connection, also import `@tuwaio/nova-connect/dist/index.css` for its connect modal.

The checkout is drawn in the look of Nova UI Kit 0.15: paper and ink, square, with the pixel icons of `@tuwaio/nova-icons` (installed with this package). Its icons come from the icon set of `NovaIconsProvider` of `@tuwaio/nova-core`, so an app that gave Nova another set (`heroicons` of `@tuwaio/nova-core/heroicons`) gets it in the checkout too. The icons only the checkout draws (a lock, a QR code, a download and others) are optional in a set: the Heroicons set has them from `@tuwaio/nova-core` 0.15.1, and with a set that has none, or an older `@tuwaio/nova-core`, they stay the pixel ones. The names of a seller, a wallet and a network keep their own letters inside the buttons, whose words are in capitals.

---

## 🚀 Usage

Issue the invoice on your server with `@tuwaio/quasar-sdk` and pass its `checkoutToken` to the checkout:

```tsx
'use client';

import { PaymentCheckout } from '@tuwaio/nova-payments';
import { useState } from 'react';

export function Checkout({ token }: { token: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Pay
      </button>
      <PaymentCheckout token={token} open={open} onOpenChange={setOpen} />
    </>
  );
}
```

`display="inline"` renders it in the page. `display="page"` is the whole page, as the Quasar payment page shows it: a sheet 880 px wide, centered in the window (`min-height: 100svh`; a page with a header of its own sets `--novapay-page-height` on an ancestor, for example `calc(100svh - 64px)`), that grows downward with its step and scrolls nothing inside, full-bleed under 640 px. `NovaPaymentsProvider` sets the Quasar API for a Community Edition node (`baseUrl`) and replaces labels.

To pay from a wallet in the browser, give the provider the chain adapters of your app (`@tuwaio/nova-payments/evm` needs `@wagmi/core` and `viem`; `@tuwaio/nova-payments/solana` needs `@solana/kit`, `@solana-program/system`, `@solana-program/token` and `@tuwaio/orbit-solana`) and, optionally, your Pulsar store (`injectExternalPendingTxs` and `updateTxParams` of its state): every payment of a checkout goes to it, and Nova Transactions shows its toast (one the wallet sends at once, one paid with a QR code or a relayed signature once Quasar records it). The checkout ends a payment there by what Quasar knows of it, also while the page's own nodes do not answer.

```tsx
'use client';

import { NovaPaymentsProvider, type PaymentsPulsar } from '@tuwaio/nova-payments';
import { paymentsEVMAdapter } from '@tuwaio/nova-payments/evm';
import { paymentsSolanaAdapter } from '@tuwaio/nova-payments/solana';
import type { Config } from '@wagmi/core';
import type { ReactNode } from 'react';

export function Payments({
  wagmiConfig,
  pulsar,
  children,
}: {
  wagmiConfig: Config;
  // injectExternalPendingTxs and updateTxParams of your store's state
  pulsar: PaymentsPulsar;
  children: ReactNode;
}) {
  return (
    <NovaPaymentsProvider
      adapters={[
        paymentsEVMAdapter(wagmiConfig),
        paymentsSolanaAdapter({ rpcUrls: { devnet: 'https://api.devnet.solana.com' } }),
      ]}
      pulsar={pulsar}
    >
      {children}
    </NovaPaymentsProvider>
  );
}
```

### Wallet connection: the app's or Nova's own

Nova Payments brings its own wallet connection only when the app has none. `NovaPaymentsProvider` decides once, on its first render, and `usePaymentsConnection` tells which:

| Above `NovaPaymentsProvider`                                   | Wallet, network and connect modal                                                             | Payment adapters         |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------ |
| The app's `SatelliteConnectProvider` and `NovaConnectProvider` | The app's (`app`), with its SIWX; Nova mounts nothing of its own                              | `adapters`               |
| The app's `SatelliteConnectProvider` only                      | The app's wallet (`appStore`); "Connect wallet" calls `onConnectWallet`; never a second store | `adapters`               |
| Nothing, and `ownConnection` is given                          | Nova's own (`own`): a Satellite store, the watchers and a Nova Connect modal, never with SIWX | `ownConnection.adapters` |
| Nothing                                                        | None (`none`): QR codes, and `onConnectWallet`                                                | `adapters`               |

Inside an app with Satellite Connect and Nova Connect, add only `NovaPaymentsProvider` with `adapters` on the wagmi config of the app's Satellite EVM adapter (as above): the checkout and the refunds show the app's wallet, "Connect wallet" opens the app's modal, and a payment on another network switches that wallet. If the app signs in with SIWX through Nova Connect, set `siwx.sessionScope: 'account'` there when its server binds a session to the address only, so a network switch made by the checkout does not ask the wallet to sign in again (see [`@tuwaio/nova-connect`](https://stories.tuwa.io/?path=/docs/packages-nova-connect-overview--docs)). A `NovaPaymentsProvider` inside another one's own connection uses that connection, so two stores never stack, and without `adapters` it pays with those of the provider above.

A page without a wallet connection (a payment page, an admin page) gives `ownConnection`, created once at module level. Nova's store runs Satellite's start-up only with `autoConnect`, so it never drops the wallet of another tab or of the host page. It lives as long as the page, one per Satellite adapter, as the wagmi config does: a checkout closed and opened again, another page or a second provider on the same adapters shows the wallet still connected. `autoConnect: true` reconnects the last wallet once per page load, with Satellite's start-up (with `@tuwaio/satellite-core` 0.11.1 or later, without a permission prompt and without disconnecting wallets this page did not connect; earlier versions disconnect every wallet of the adapters first); without it, the connect modal hides "Remember this wallet", since nothing would reconnect the wallet. Nova's own connection and its Nova Connect modal load on demand, so an app that does not use them does not download them.

```tsx
'use client';

import { EVMConnectorsWatcher } from '@tuwaio/nova-connect/evm';
import { SolanaConnectorsWatcher } from '@tuwaio/nova-connect/solana';
import { type NovaPaymentsOwnConnection, NovaPaymentsProvider, PaymentCheckout } from '@tuwaio/nova-payments';
import { paymentsEVMAdapter } from '@tuwaio/nova-payments/evm';
import { paymentsSolanaAdapter } from '@tuwaio/nova-payments/solana';
import { createDefaultTransports, satelliteEVMAdapter } from '@tuwaio/satellite-evm';
import { satelliteSolanaAdapter } from '@tuwaio/satellite-solana';
import { createConfig, createStorage, injected, noopStorage } from '@wagmi/core';
import { base, type Chain, mainnet } from 'viem/chains';

const chains = [mainnet, base] as readonly [Chain, ...Chain[]];
// A URL of your own provider: the public RPC of Solana mainnet refuses requests from browsers
const solanaRPCUrls = { mainnet: 'https://your-solana-rpc.example' };
const wagmiConfig = createConfig({
  chains,
  connectors: [injected()],
  transports: createDefaultTransports(chains),
  ssr: true,
  storage: createStorage({ storage: noopStorage }),
});

const ownConnection: NovaPaymentsOwnConnection = {
  adapter: [satelliteEVMAdapter(wagmiConfig, chains), satelliteSolanaAdapter({ rpcUrls: solanaRPCUrls })],
  watchers: (
    <>
      <EVMConnectorsWatcher wagmiConfig={wagmiConfig} />
      <SolanaConnectorsWatcher />
    </>
  ),
  adapters: [paymentsEVMAdapter(wagmiConfig), paymentsSolanaAdapter({ rpcUrls: solanaRPCUrls })],
  novaConnect: { appChains: chains, solanaRPCUrls, withBalance: true, withChain: true },
};

export function PayPage({ token }: { token: string }) {
  return (
    <NovaPaymentsProvider ownConnection={ownConnection}>
      <PaymentCheckout token={token} display="page" />
    </NovaPaymentsProvider>
  );
}
```

The full integration with Satellite Connect, SIWX and Pulsar is in the **[Full-Stack React guide](https://docs.tuwa.io/guides/full-stack-react)**.

Before an EVM payment the buyer's wallet sends itself (paying the gas, or a smart wallet with or without the merchant's paymaster), the wallet confirms the invoice: right after the wallet and the method are chosen, before the price, a step says that it is free and moves no money, sums up what the wallet signs (the invoice, the seller, the amount and the wallet) and opens the wallet's signature request (an EIP-4361 message from Quasar, signed with `personal_sign`; a smart wallet may ask for its passkey). Quasar credits the wallet's transfers to this invoice only once it signed; one signature per invoice and wallet, so a new price, token or network needs none. A refusal keeps the buyer on the step with the reason and the same button; "Back to methods" returns. A gasless USDC or EURC payment needs no extra window (the signed authorization confirms the wallet), and when the buyer pays the gas of such a method instead, the pay step asks for the confirmation first. The EVM adapter sends a gasless payment itself, from a one-time account: a key it makes in memory for the payment, delegated (EIP-7702) to `Simple7702Account`, whose one call is the transfer Quasar authorized for the signature, sponsored by the merchant's paymaster; the wallet signs only the authorization, and Quasar signs nothing. Solana payments are unchanged. A chain adapter of your own adds `signMessage` for it.

The checkout shows a price's receiving address or QR code, and asks the wallet to pay, only once the payee of the price is verified: every place of the address in the quote (the instructions, the EIP-3009 authorization of a gasless payment, the paymaster calls, the Solana Pay link) names one address, the payout record Quasar sends with the quote covers its network and address and is signed by that address's own wallet, and the address is one of your `payoutAddresses` when you pin them. The chain adapters check the signature in the page: an ordinary EVM wallet's by recovery, a smart wallet's through its contract on the quote's network (ERC-1271, ERC-6492) over the RPC of your wagmi config, a Solana wallet's Ed25519. An invoice with an EVM address of its own is checked in the page itself, with or without an adapter: the payout wallet signed the public keys the address comes from. A price that fails is never shown: the step says that the payment is stopped and that nothing was sent (`data-payee-refusal` names the reason). The signature shows that the receiving wallet agreed, not that it is yours: a swap in Quasar's database could carry a record its own wallet signed. Pin your receiving addresses, from your own configuration, to stop that:

```tsx
<PaymentCheckout
  token={checkoutToken}
  payoutAddresses={['0x52908400098527886E0F7030069857D2E4169EE7', '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU']}
/>
```

The hosted payment page reads them from the `#payout=` fragment of its link, which `payoutAddresses` of the `Quasar` client of `@tuwaio/quasar-sdk` adds; against a compromise of Quasar's servers themselves, only a checkout in your own page with the pins holds. A chain adapter of your own adds `verifyPayoutRecord`; without it the checkout matches the record but leaves its signature unchecked.

After the payment the checkout shows its outcome: confirming, paid with the receipt and the way back to the invoice's `successUrl` (a visible countdown with "Stay here"; `autoReturnSeconds`, `0` for none). A payment that fails for good while the buyer watches (reverted, cancelled in the wallet, an expired Solana transaction) stays on the same screen as the `failed` step, with its transaction, the reason and "Pay again". Underpaid, refunded, expired, cancelled and corrected invoices, and those whose payment needs the seller's review, get their own outcome with a "Contact" link to the seller (`onContact` replaces it). An invoice opened from the corrected one it replaced says over every step while the wallet still asks for the payment of that one, and asks that wallet for nothing else until the buyer answers there; a payment already sent stays with the old invoice, and the note says to contact the seller before paying again. A wallet that does not pass the check of the seller's app gets no price: the checkout tells the buyer to write to the seller for a person to look at it and offers no other wallet; "Use another wallet" is there only where the seller named the wallet that pays the invoice (`payer_not_expected`). Every status screen has the same head in the same place (the mark, a chip that names the state, the heading and the amount), so one goes on into the next: the pixels of the Quasar loader fly into the check mark or the cross, the chip changes its color and word, the heading morphs, the steps run on, the fill of the main button comes in over "Close" and the receipt opens. On a phone, where the checkout is as tall as its step, its height glides from one status screen to the next instead of jumping. With `prefers-reduced-motion`, or `config.animation.disabled`, the screens just change. `onPaid` tells the page once the invoice is paid; fulfil orders from the `invoice.paid` webhook on your server. Closing the checkout before anything is sent asks first. The countdown to the invoice's deadline stays in the order through every step, also while the wallet signs and the payment confirms, and goes once the payment succeeded or the invoice has another outcome; when the deadline passes while the payment confirms, it stays at 00:00 and the confirm step says that a payment sent in time is being confirmed (from Quasar's word on that payment, else its `paymentCountsUntil`, else the page's clock), or that a payment arriving after the invoice closes waits for the seller to accept or return it. The buyer is never invited to pay twice: a page reopened while a payment of the invoice is on its way shows that payment confirming, and a payment Quasar could not confirm asks the buyer to check the wallet before paying again instead of offering the payment. The checkout says that Quasar checks the payment again for 24 hours and records it for the seller only while Quasar still reads it again (not found, no receipt in time, replaced); for a payment Quasar does not read again (a relay operation lost, an unknown failure, no result on chain within 24 hours, a hand-over the page gave up after an hour) it asks the buyer to contact the seller with the transaction hash, which it shows. A payment counts as sent once the wallet returned its hash: an invoice that expires or is cancelled while a payment may still arrive never says that nothing was charged, and a transaction that does not pay the invoice (a wrong amount or recipient) is named as such, with the seller to contact if money left the wallet. A QR code the checkout showed may have been paid from a phone, so an invoice that expires or is cancelled after it never says that nothing was charged either. A transaction the page of another invoice handed over first (EVM invoices share the seller's address) is credited by Quasar to the invoice the wallet that sent it confirmed: the checkout follows it, offers no payment meanwhile and shows its hash for the seller, and says that it pays another invoice if Quasar credits it there. A transfer from a wallet that did not confirm the invoice pays no invoice and does not change the invoice: the checkout says that Quasar records it for the seller as a transfer that did not pay the invoice (while open, the invoice can still be paid from the wallet that confirmed it), never that the seller checks it. A payment the network confirmed that Quasar has not recorded yet is named with its hash for the seller, never as a failure, and no payment is offered; the checkout says that Quasar tries again daily (for 30 days) only while Quasar says it does. On an expired or cancelled invoice the checkout says until when the page follows a payment on its way; later, a reload shows the outcome.

### Customization

Besides the `--tuwa-*` theme variables of `@tuwaio/nova-core` and the labels, `customization` of `PaymentCheckout` adds classes to its parts from the state of the checkout (`classNames`) and replaces parts (`components`): the header, the order, the steps, the token and network options, the main button, the QR code, the outcome icon, the status chip (`classNames.statusChip`), or whole screens by name (`failed` among them). A replacement reads the checkout with `useCheckoutContext`. A replaced screen that shows `WalletPrompt` while the wallet asks puts it in place of its step: it hides the step meanwhile (`display: none` and `inert`, so the step keeps its state) and passes the step's height as `stepHeight`, so the checkout keeps its height on a phone. Classes are added after the default ones; change a color a part already sets with the theme variables or by replacing the part. `handlers` wrap the actions of the buyer (`onMethodSelect`, `onQuote`, `onSubmit`, `onLocaleChange`: call `proceed()` to go on, or do something else) and tell what happened (`onStatusChange`, `onError`, `onExpire`); `config` turns off animations, the steps or the balance check and sets the minutes of the deadline announcements; `childCustomizations` styles the Nova Transactions parts of the confirm and paid steps.

Two lines stand under every step in words of the package that no label, class or part replaces: who sells and what Quasar is, and how the seller uses the data of the buyer, with the privacy notice the seller linked in the checkout settings of its app (no line without one).

```tsx
'use client';

import { type CheckoutPrimaryButtonProps, PaymentCheckout } from '@tuwaio/nova-payments';

function ShopButton({ busy, children, className, ...props }: CheckoutPrimaryButtonProps) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || busy}
      aria-busy={busy || undefined}
      className={`shop-button ${className ?? ''}`}
    >
      {children}
    </button>
  );
}

export function BrandedCheckout({ token }: { token: string }) {
  return (
    <PaymentCheckout
      token={token}
      display="inline"
      customization={{
        classNames: { tokenOption: ({ selected }) => (selected ? 'shop-selected' : undefined) },
        components: { PrimaryButton: ShopButton },
      }}
    />
  );
}
```

### Refunds

`RefundButton` refunds a paid invoice from the merchant's connected wallet: what to refund (an amount of the invoice currency or everything received), a wallet of the payment's network, the confirmation with the wallet's balance and the network fee, the wallet's prompt, then Quasar follows the transaction and issues the credit note. A refund gets none when it sends the overpaid excess alone (`params` with `mode: 'excess'`) or when a correction replaced the invoice: the credit note of the correction credited all of that invoice. It takes a refund store of `@tuwaio/quasar-sdk/checkout` whose three calls run on your server with the secret key (Server Actions calling `quasar.payments.refund`, `submitRefund` and `getRefund`). With a fourth one, `withdraw` (`quasar.payments.withdrawRefund`), the window has a way back: a refund asked for keeps its amount until it is sent, and "Back" takes it back and returns to what to refund while nothing was sent for it. Put it inside `NovaPaymentsProvider`: it uses the provider's wallet connection (the app's, or Nova's own) and its adapters; without Nova Connect, `onConnectWallet` connects the wallet. A wallet on another network is asked to switch first; one that holds too little is asked nothing; a refund the wallet sent but Quasar did not record is handed over again, never sent twice. Of the tabs of a browser one at a time asks the wallet for a refund (Web Locks, where the page has them). A wallet asked from a page that is gone may still send the refund: the window sends the merchant to look there before it asks a wallet again, and to refuse the other request once the refund is sent. Only the browser that asked knows of it: the same refund opened on another device does not warn. A transfer that left the wallet and Quasar did not count for the refund stays on the screen with its hash until the window is closed. `RefundDialog` is the same window opened by your own button, `params` skips the amount step, and `onRecord` offers your form for a refund sent another way.

Sometimes Quasar asks where a refund goes before it prepares it (`refund_destination_required`), and the window puts the question to the merchant. For a payment a contract sent (a pool, a router, an exchange) it takes the address the buyer gave the merchant; for a payment that came from several addresses it lists them with what each sent, and the merchant chooses the one the buyer names or enters another; for an address that a FinCEN special measure or your app's own list of addresses names, the merchant confirms the refund to it or names another one. For this the refusal has to reach the browser with its details: wrap your Server Actions in `refundAction` of `@tuwaio/quasar-sdk/checkout`, or throw from your own route an `Error` with the `code`, `status` and `details` of the refusal. The answer comes in the params of `request` and `preview` (`to`, `confirmReasons`), so pass the params to Quasar whole.

```tsx
'use client';

import { RefundButton } from '@tuwaio/nova-payments';
import { createRefundStore, type RefundStoreOptions } from '@tuwaio/quasar-sdk/checkout';
import { useState } from 'react';

export function Refund({ invoiceId, number, calls }: { invoiceId: string; number: string; calls: RefundStoreOptions }) {
  // One store per invoice: the refund goes on while the window is closed
  const [store] = useState(() => createRefundStore(calls));
  return <RefundButton store={store} invoiceId={invoiceId} invoice={number} currency="USD" />;
}
```

---

## 🌍 Languages and accessibility

The checkout speaks the six languages of Quasar invoices: English, Ukrainian, Simplified Chinese, Spanish, Italian and German. It follows the language of the invoice, or the language of the page around it when the app gives one (`locale` of `PaymentCheckout`, a BCP 47 tag such as the `lang` of `<html>`: `uk-UA` opens the checkout in Ukrainian; a language the checkout does not have is left to the invoice). The buyer changes it in the menu next to the close button, which also sets the language of the documents still to be issued; their pick wins over the page until the page changes its language. `customization.handlers.onLocaleShown` tells the app the language the checkout shows, for its own `<html lang>` or the labels of Nova around the checkout. Each language but English is a file of its own that the page downloads the first time it shows that language, so a checkout in one language does not carry the other five; the first screen waits for it, so it never flashes in English. A language the package does not have can be added with `customization.labels.transform` of `NovaPaymentsProvider`. The checkout aims at WCAG 2.2 AA: the steps are an ordered list with the current one marked, the deadline is announced 10, 5 and 1 minutes before it ends while the buyer can still pay, and animations follow `prefers-reduced-motion`. Everything works from the keyboard: Tab moves between groups, the arrow keys between options, Enter continues, and Escape closes (asking first while nothing is sent; Escape on that question stays). Each new step takes the focus on its heading, so screen readers read it; the focus stays in the modal and returns to the element that opened it. Every Storybook story of the checkout is checked with axe (WCAG 2.2 AA rules, also at 320 px wide) and the keyboard scenarios run as tests on every change; a screen reader pass with VoiceOver and NVDA comes before the first stable release.

---

## 🗄️ Browser Storage

The checkout and the refund window set no cookies, and keep in `localStorage` only what the transaction of a payment or a refund the wallet sent needs until Quasar has recorded it, and that a wallet was asked to send a refund until it answers. Until Quasar has recorded (or refused) the transaction of a payment the wallet sent, the checkout store of `@tuwaio/quasar-sdk` keeps its hand-over in `localStorage` under `quasar-sdk:checkoutHandOvers:<hash>` (a truncated SHA-256 hash of the checkout token so enumerating storage never exposes the raw token): the transaction hash, the sending wallet, the wallet connector, the payment method and when it was sent, so a page closed or reloaded before Quasar answered hands the transaction of the payment over to Quasar again, also when the link is opened again in another tab (for 30 days at most; nothing is kept with your own `api`). A sponsored batch the wallet took has no hash yet: it is kept in `localStorage` under `nova-payments:sponsoredBatches` for 35 minutes or until its hash comes (the invoice ID, the batch ID, the wallet, the wallet connector, the method and what it pays), so a reload, or the link opened again in another tab, follows it instead of offering to pay next to it; an older one is removed the next time a checkout reads it. Until Quasar has recorded it (or refused it for good), a refund transaction the wallet sent is kept by the refund store of `@tuwaio/quasar-sdk` in `localStorage` under `quasar-sdk:refundHandOvers`: the refund and invoice IDs, the refund's instructions, the transaction hash and the sending wallet, so a reload, or the refund window opened again in another tab, hands it over to Quasar again instead of having the wallet send the refund again. A request to the wallet to send a refund is kept by the same store under `quasar-sdk:refundRequests` until the wallet answers the request or Quasar has the transaction that answers it, for 30 days at most: the IDs of the request, the refund and the invoice, and when the wallet was asked. A tab closed meanwhile takes along the hash the wallet gives later, so the next one sends the merchant to look into the wallet before it asks again. The transaction of a payment it hands over to your Pulsar store is kept by that store (`createPulsarStore` persists its pool under its own name). The key of the one-time account that sends a gasless payment stays in memory: it is never saved or sent.

Nova's own connection (`ownConnection`) keeps the connected wallet in `sessionStorage` until the tab closes (`orbit-core:lastConnectedConnector` and `orbit-core:recentlyConnectedConnectorsListHelpers`, see [`@tuwaio/satellite-core`](https://satellite.docs.tuwa.io/packages/satellite-core)), and in `localStorage` with `rememberWallet: true` or, with `autoConnect`, when the buyer ticks "Remember this wallet" in its connect modal. Every Satellite store of the site shares these keys: connecting a wallet there that is not remembered moves `orbit-core:lastConnectedConnector` and that wallet's entry of the list out of `localStorage`, and disconnecting removes the last connection, so another Satellite app on the same origin forgets the wallet it remembered. wagmi keeps its own `wagmi.*` keys in `localStorage` unless the wagmi config uses `createStorage({ storage: noopStorage })`, as in the example above. Inside the app's connection, the app's stores keep them.

## 🌐 External Services

The checkout routes of the Quasar API (`baseUrl`, Quasar Cloud by default): `GET /v1/payments/checkout/{token}`, its event stream and logo, and the `POST` routes of the steps (`buyer`, `locale`, `payer-proof/message`, `payer-proof`, `quote`, `submit`, `relay/authorize`; the wallet calls the `paymaster` route for sponsored calls, and so does the page's one-time account of a gasless payment). The EVM adapter reads balances and fee estimates through the RPC transports of your wagmi config (and the nonce and code of a one-time account; after a payment that reverted, its transaction and receipt, to tell whether its wallet set too low a gas limit), the Solana adapter through its `rpcUrls`, one URL or several a cluster, the next one when one does not answer (else the public endpoint of the cluster); links to transactions open the chain's block explorer (the explorer of the wagmi chain, the Solana Explorer). A refund calls only your server (the calls of its store); the adapters read the merchant wallet's balance and the fee the same way. Nova's own connection loads what its Satellite adapters and its Nova Connect modal load (see [`@tuwaio/nova-connect`](https://stories.tuwa.io/?path=/docs/packages-nova-connect-overview--docs)) through the RPC of its wagmi config and `rpcUrls`. The wallet asks the buyer, or the merchant for a refund, before every signature or transaction.

While an EVM payment waits for its block, your Pulsar store (`pulsar`) keeps asking the network through the RPC of the wagmi config it was given, and your RPC plan pays for it; without `pulsar`, the page does not follow the payment there. How often is up to that config. By default viem asks every half a block, from twice a second to once in four seconds: on networks with fast blocks, such as Base and Arbitrum, that is several reads a second for each waiting buyer. Two settings bring it to less than one a second on any network:

```ts
const wagmiConfig = createConfig({
  // ...your chains, connectors and transports
  pollingInterval: 4_000,
  cacheTime: 4_000,
});
```

Set both: with `pollingInterval` alone it is about one a second. The buyer waits no longer for it, as the page learns from Quasar that the invoice is paid. Only a transaction the wallet replaced (a speed-up, a cancellation) is noticed up to four seconds later.

---

## 🤝 Contributing & Support

Contributions are welcome! Please read our main **[Contribution Guidelines](https://github.com/TuwaIO/workflows/blob/main/CONTRIBUTING.md)**.

## 📄 License

This project is licensed under the **Apache-2.0 License** - see the [LICENSE](https://github.com/TuwaIO/quasar-client/blob/main/packages/nova-payments/LICENSE) file for details.
