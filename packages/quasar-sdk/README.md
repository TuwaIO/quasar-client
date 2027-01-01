# @tuwaio/quasar-sdk

[![NPM Version](https://img.shields.io/npm/v/@tuwaio/quasar-sdk.svg)](https://www.npmjs.com/package/@tuwaio/quasar-sdk)
[![License](https://img.shields.io/npm/l/@tuwaio/quasar-sdk.svg)](https://github.com/TuwaIO/quasar-client/blob/main/packages/quasar-sdk/LICENSE)

`@tuwaio/quasar-sdk` is the client of the API of **TUWA Quasar**, the backend that tracks the transactions of your app on the server, keeps their history and, for a Payments app, issues invoices paid in crypto straight to your wallets. It works with Quasar Cloud (`https://api.tuwa.io`) and with a self-hosted Quasar server. On a server of your own, Payments needs no approval; in Quasar Cloud it opens one country at a time, on a request that TUWA does not promise to approve, and in some countries it is not available ([Terms of Service](https://tuwa.io/terms)). It has four parts: the `Quasar` client for your server (with webhook verification), the headless checkout for the browser (`@tuwaio/quasar-sdk/checkout`), a check for the browser (`@tuwaio/quasar-sdk/react`), and the `quasar-sdk` CLI that relays webhooks to `localhost`.

---

## 🏛️ Core Capabilities

- **Transaction sync:** `quasar.pulsar.syncCreate` sends a transaction created by Pulsar to Quasar, which tracks it until it reaches a final status (so the status survives a closed tab) and sends your webhooks.
- **History:** `quasar.pulsar.getHistory` returns the transactions of your app, newest first, filtered by wallet address, chain, status, transaction key or application name.
- **EIP-5792 batches:** a batch sent with `wallet_sendCalls` is synced by its batch ID; `watchBatchHashes` reads the hash of its transaction from the Pulsar store in the browser, and `quasar.pulsar.syncHash` sends it to Quasar from the server.
- **Payments:** `quasar.payments` issues invoices (with their PDF and e-invoice documents and a payment page), lists and reads them with their hash-chained ledger, cancels and corrects them, accepts payments that need review, refunds payments and prices amounts.
- **Headless checkout:** `createCheckoutStore` from `@tuwaio/quasar-sdk/checkout` follows the payment of one invoice in the buyer's browser (methods, the quote, AML-screened when the merchant checks paying wallets, buyer details, language, the transaction or gasless signature, live status) with its checkout token and no key; `createRefundStore` refunds a payment from the merchant's wallet through calls the app runs on its server. Neither sends a transaction: Pulsar or the wallet does.
- **Webhook verification:** `verifyWebhook` checks the signature of a webhook and the time it was sent (`sentAt`, or `timestamp` for a transaction webhook of an older engine), and returns its typed body.
- **Errors:** every failed request throws a `QuasarSDKError` with the HTTP `status` and, from the Payments API, a stable `code` and the fields at fault (`issues`). A 404 without a `code` does not mean that there is no such invoice (`invoice_not_found` does): a proxy in front of Quasar answers so while it restarts, and an older Quasar to a route it does not have. A read that gets it, or that finds the server not ready (a 502, for example), is asked for once more after half a second, within `timeout`; a refusal is not (a 429 among them: wait a minute), and a call that writes is sent once.
- **Pre-flight check:** `preFlightTxCheck` from `@tuwaio/quasar-sdk/react` stops a Pulsar transaction in the browser when the user is not signed in with SIWX or the Quasar API does not respond.
- **Webhook relay:** `npx @tuwaio/quasar-sdk listen` receives the deliveries of a webhook endpoint with a `localhost` URL and posts them to your local app, without a tunnel.

---

## 💾 Installation

```bash
pnpm add @tuwaio/quasar-sdk
# To sync Pulsar transactions:
pnpm add @tuwaio/pulsar-core @tuwaio/orbit-core zustand immer dayjs
# For the headless checkout:
pnpm add zustand
```

| Import path                   | Provides                                                                                                        | Peer dependencies                                                   |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `@tuwaio/quasar-sdk`          | `Quasar`, `PulsarModule`, `PaymentsModule`, `verifyWebhook`, `QuasarSDKError`, the endpoint constants and types | `@tuwaio/pulsar-core` (^1.0.0, optional), for the transaction types |
| `@tuwaio/quasar-sdk/pulsar`   | `TransactionStatus`, `TransactionTracker`, `watchBatchHashes`                                                   | `@tuwaio/pulsar-core` (^1.0.0)                                      |
| `@tuwaio/quasar-sdk/checkout` | `createCheckoutStore`, `createRefundStore` and their types                                                      | Also `zustand` (5.x, optional for the other entries)                |
| `@tuwaio/quasar-sdk/react`    | `preFlightTxCheck`                                                                                              | Also `@tuwaio/siwx-react` (^1.0.0, optional for the root)            |

The root entry point imports neither React, SIWX, Pulsar nor `zustand`, so it runs in Node.js, Next.js Server Actions and route handlers, and Edge runtimes. Its HTTP client, `ofetch`, is a dependency.

---

## 🚀 Usage

Create the client on the server with the secret key of your Quasar app (`sk_live_...` or `sk_test_...`, from the dashboard). Never create it in the browser: the key authorizes writes to your app.

```ts
'use server';

import { Quasar, type Transaction } from '@tuwaio/quasar-sdk';

const quasar = new Quasar({ secretKey: process.env.QUASAR_SECRET_KEY ?? '' });

export async function syncTransaction(tx: Transaction) {
  const { txKey } = await quasar.pulsar.syncCreate(tx, 'my-app');
  return txKey;
}

export async function getHistory(walletAddress: string, page = 1) {
  return quasar.pulsar.getHistory({ walletAddress, page, limit: 10, appName: 'my-app' });
}
```

Before calling Quasar for a user, check on the server that the user owns the wallet (for example with `getSiwxServerSession` and `isSessionMatchingTarget` from `@tuwaio/siwx-server`), so nobody can sync or read the transactions of another address. The complete flow — SIWX sessions, the Pulsar callbacks `onRemoteCreate` and `beforeTxProcess`, the history in Nova Transactions — is the **[Quasar transaction sync guide](https://docs.tuwa.io/guides/quasar-transaction-sync)**; Quasar itself (apps and keys, quotas, webhooks, self-hosting) is described in the **[Quasar docs](https://docs.tuwa.io/quasar)**.

### EIP-5792 batches

A batch of calls sent with `wallet_sendCalls` (`TransactionTracker.EIP5792`) is synced by its batch ID; Quasar tracks it on-chain once it gets the hash of the transaction that executed the batch, and marks it `Failed` an hour after the sync if the hash never arrives. Pulsar learns the hash in the browser, so watch the store there and send each hash through a Server Action:

```ts
'use server';

import { Quasar } from '@tuwaio/quasar-sdk';

const quasar = new Quasar({ secretKey: process.env.QUASAR_SECRET_KEY ?? '' });

export async function syncBatchHash(txKey: string, hash: `0x${string}`) {
  await quasar.pulsar.syncHash(txKey, hash);
}
```

```ts
import { watchBatchHashes } from '@tuwaio/quasar-sdk/pulsar';

import { syncBatchHash } from '@/app/actions'; // the Server Action above
import { pulsarStore } from '@/hooks/pulsarStore'; // your own store

// In the browser, next to the Pulsar store
const stop = watchBatchHashes(pulsarStore, (tx) => syncBatchHash(tx.txKey, tx.hash));
```

### Payments

> [!IMPORTANT]
> Quasar Payments needs a Quasar node that runs it. What TUWA Quasar offers today is on [tuwa.io/quasar](https://tuwa.io/quasar).

A Payments app (chosen when the app is created, on a node that runs Payments) issues invoices that buyers pay in crypto on its payment page; Quasar checks the payment on-chain, issues the receipt and sends `payments.v1` webhooks.

```ts
import { Quasar } from '@tuwaio/quasar-sdk';

import { saveOrder } from '@/lib/orders'; // your own code

const quasar = new Quasar({ secretKey: process.env.QUASAR_SECRET_KEY ?? '' });

export async function checkout(orderId: string, email: string) {
  const { invoice, payUrl } = await quasar.payments.createInvoice(
    {
      currency: 'EUR',
      lineItems: [{ name: 'Pro plan, October', quantity: '1', unitPrice: '49.00' }],
      buyer: { email },
      metadata: { orderId },
    },
    { idempotencyKey: `order_${orderId}` },
  );
  // The webhook compares the paid invoice with this before the order is shipped
  await saveOrder({
    id: orderId,
    total: invoice.total,
    currency: invoice.currency,
    environment: invoice.environment,
  });
  return payUrl;
}
```

The wallet of each receiving address signs its payout record once, in the dashboard: until it does, Quasar neither offers nor quotes the methods paid to it. The signature shows that the receiving wallet agreed to receive the app's payments, not that it is yours: a swap in Quasar's database could carry a record its own wallet signed. Pin your own receiving addresses, from your own configuration, to stop that: the client puts them in every payment link it returns, in the `#payout=` fragment, which browsers send to no server, and the payment page refuses a payment to any other address.

```ts
import { Quasar } from '@tuwaio/quasar-sdk';

const pinned = new Quasar({
  secretKey: process.env.QUASAR_SECRET_KEY ?? '',
  payoutAddresses: ['0x52908400098527886E0F7030069857D2E4169EE7', '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'],
});
```

A link Quasar sends by itself (the invoice email) carries no pins. The payment page is Quasar's code: against a compromise of Quasar's servers themselves, not only of its database, only a checkout in your own page with the pins holds (`payoutAddresses` of `PaymentCheckout` in `@tuwaio/nova-payments`).

An app can also give each invoice an EVM address of its own (ERC-5564), from keys its payout wallet makes with a password in the dashboard, or in the admin panel of a self-hosted node. Quasar does not keep your merchant spending or viewing keys for these addresses: your browser derives them from your payout wallet and your password, and the server keeps only an encrypted ephemeral seed used to derive each invoice's one-time address. Such an invoice carries `receivingAddress` once it has one: the address is given at the invoice's first quote on a network the keys name, and it stays the invoice's. A transfer to it is tied to the invoice by the address, so the buyer may pay from any wallet or from an exchange without confirming a wallet first (a method with `ownAddress` offers a QR code with no payer). The quote carries the payout wallet's signed meta-address record and the one-time key of the address (`quote.invoiceAddress`): `checkQuotePayee` derives the address from them and checks the record's signature in the buyer's browser before the page shows the address, and the pins name the payout wallet, not each new address. What the addresses give, and what they do not: a payment goes to the address of its invoice and does not show the merchant's wallet or its other payments. The funds stay on the invoice addresses until the merchant collects them, and collecting several of them into one wallet or in one transaction, or topping up their gas from one wallet, links them on the chain for anyone who follows the transfers. Collecting each into a fresh wallet of its own links them less, but a shared paymaster and transactions in adjacent blocks can still tie them together: the addresses keep the merchant's wallet out of each payment, they do not make its money untraceable.

Verify every webhook before acting on it, with the raw body as received. The signature says that Quasar sent the event, and `metadata.orderId` which order the invoice names; neither says what the order costs. So compare the `total`, the `currency` and the `environment` with what `createInvoice` returned for the order, and ship it only if they match. `issuedBy` says beside them where the invoice was issued: `api` with the secret key of your app, `dashboard` by a person in the dashboard or the admin panel, and of a corrected invoice where the first one of its chain was. No `issuedBy` means that Quasar does not know, never `api`:

```ts
import { isPaymentWebhookEvent, isWebhookTestEvent, verifyWebhook } from '@tuwaio/quasar-sdk';

import { findOrder, shipOrder } from '@/lib/orders'; // your own code

export async function POST(request: Request) {
  try {
    const event = await verifyWebhook({
      body: await request.text(),
      signature: request.headers.get('x-quasar-signature'),
      secret: process.env.QUASAR_WEBHOOK_SECRET ?? '',
    });
    if (isWebhookTestEvent(event)) return new Response(null, { status: 204 }); // Send test event of the dashboard
    if (isPaymentWebhookEvent(event) && event.type === 'invoice.paid') {
      const { invoice } = event.data;
      const order = await findOrder(String(invoice?.metadata?.orderId));
      // An order ID says nothing of the amount: another invoice can carry the same ID, with another amount
      if (
        order &&
        invoice?.total === order.total && // '49.00'
        invoice.currency === order.currency && // 'EUR'
        event.environment === order.environment && // 'live' or 'test'
        invoice.issuedBy !== 'dashboard' // your server issued it; missing when Quasar does not know
      ) {
        await shipOrder(order.id); // once: the same event can come again
      } else {
        console.warn('No order was shipped, look at the invoice', invoice?.number);
      }
    }
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 400 });
  }
}
```

Send test event on an endpoint's page in the Quasar dashboard delivers a `webhook.test` event (`WebhookTestEvent`), signed and sent like a real one, so a receiver being set up can be checked at once. It costs no quota and is not sent again: answer it with 2xx and act on nothing, and tell it apart with `isWebhookTestEvent` before reading a body as a payment event or a transaction webhook.

`verifyWebhook` refuses a delivery sent further from now than `toleranceSeconds` (default 300) as `stale`, so a captured webhook cannot be replayed later. It reads `sentAt`, set on every delivery attempt; a transaction webhook from an engine that does not send `sentAt` yet is checked by its `timestamp`, the time it was created, which its retries reuse: raise `toleranceSeconds` (1200 covers the retries) until the engine is updated. `toleranceSeconds: false` turns the check off.

`invoice.needs_review` carries `data.review`: why (`reason`: `late`, `aml`, `quote_expired`, `unverified_arrival`) and its `txHash`. The wallets that sent the money are in `data.payments`, with every transfer credited so far (`senders`). The money is already in your wallet: the status does not mean that TUWA has it. Accept the payment with `acceptPayment(id, { reason, reviewVersion })`, where `reviewVersion` is the one of the invoice you checked (`getInvoice`): accepting takes all that is on review, so Quasar refuses an acceptance made on a review that changed since (`review_changed`: read the invoice again). Or refund it; `invoice.payment_accepted` follows. An `aml` review with `data.review.screeningIncomplete` (`accounts`, `limit`) is of a payment that came from more wallets than Quasar screens: the others were not screened, so check them yourself (`senders` of `data.payments`) first; `aml.screeningIncomplete` of the invoice says the same. `unverified_arrival` is coin that reached the invoice's own address or your payout wallet inside a contract call, which names no sender: `data.review.transactionAddresses` names the addresses its transaction shows, each with its roles and what its screening found, and the acceptance is refused while a sanctions list names one of them (`arrival_sanctioned`; with AML off, by the screening made when the coin was held) or, in an AML mode that screens, when the transaction holds user operations of more smart accounts than Quasar screens (`arrival_screening_incomplete`; `data.review.screeningIncomplete`). More such coin that comes at the same address, in the same asset, while the invoice waits for you is added to what is on review, each with its own `invoice.needs_review`, and the acceptance screens the transactions of all of it. Accepted, each coin is a part of the invoice's `payments` (and of `data.payments` on the money webhooks) with `acceptedArrival`: the address the coin reached and when the merchant accepted it. It has no `senders`, and its `txHash` is `null` when only the balance of the address showed it, as no transaction names it. If the coin is not the buyer's payment, mark it as not a payment for the invoice in the dashboard (in the admin panel of a self-hosted node; the API has no route for it): Quasar credits nothing and moves nothing, the coin stays where it arrived, and the ledger records the decision (`invoice.arrival_dismissed`, which sends no webhook). The invoice is open again, with no webhook of its own; when its due date has passed it expires at once with `invoice.expired`, and when it was cancelled before the coin came it is cancelled again with a second `invoice.cancelled`. Both carry `data.notAPayment: true`. A transfer that reached an invoice without being tied to it by proof never puts the invoice under review: Quasar records it as an unmatched transfer of its own and sends `invoice.transfer_unmatched` (`data.unmatchedTransfer`: its `id`, `txHash`, `amount` in base units, `senders`, `reason`: `payer_mismatch`, `payer_unconfirmed`, `reference_missing` (a Solana Pay transfer without the invoice's reference whose amount alone does not tie it to the invoice), `already_paid`, `quote_changed` or `too_many_parts`). List them with `listUnmatchedTransfers` (`{ status: 'awaiting_refund' }` for those still to refund, `{ invoice }` for one invoice) and refund one as a whole to the wallet that sent it with `refundUnmatchedTransfer(id)`, then `submitRefund` like any refund; the refund's `unmatchedTransfer` names it. `invoice.transfer_unmatched_voided` tells you that the same transaction was proven to pay another invoice of yours since (`data.unmatchedTransfer.paidInvoice`): nothing to refund. `payment.unverified` tells you that a smart wallet sent a native coin inside its own call, which no receipt shows: nothing was credited, so check the transaction yourself; a smart wallet is offered tokens only. When the event names the coin, `data.arrival` carries it as the invoice lists it among its `unverifiedArrivals`: the address it reached, the `amount`, the block, the transaction that names the address, `dust: true` on coin under 1% of what the quote asked for, which does not change the invoice, and `otherAsset` on coin of another asset or network than the quote asked for, which pays nothing whatever its amount: its asset (`assetId`, with `symbol` and `decimals` where Quasar knows them; without them `amount` is in base units of the token at that address) and what the quote asked for when it was told (`quoted`). Both come with the addresses of that transaction and what their screening found (`transactionAddresses`).

A transaction webhook with `status: 'Failed'` and `mightHaveLanded: true` does not say that the transaction failed: Quasar stopped following it without an answer of the network, for example because the RPC provider of your app did not let the network be read, or because no node showed the transaction for a day. It may have gone through, or still may, so look it up in a block explorer before it is sent again. The history (`quasar.pulsar.getHistory`) marks it the same way. A transaction that reverted, or whose Solana blockhash expired, comes without the mark: it cannot have gone through.

Payment events are delivered at least once and in no order of their own: deduplicate them by `id` and order the events of an invoice by `seq`, its number in the invoice's ledger. `data.mightHaveLanded: true` means that nothing proves the money stayed: on `invoice.expired` of an invoice whose payment was still on its way or lost sight of, or whose network could not be read, and on `refund.failed` of a refund whose transaction may still land; check before selling the goods on or paying again. `refund.reverted` tells you that a confirmed refund is gone from the chain (`data.refund`, `data.transaction`): the refund stays and Quasar takes no second refund for it, so send the money again outside it. A refund of the invoice's payment keeps its credit note, if it has one, and the invoice waits for review (`reviewReason: 'refund_reverted'`); a refund of an unmatched transfer (`data.refund.unmatchedTransfer`) has no credit note and marks no invoice. A refund of mode `excess` (`refund(id, { mode: 'excess' })`, the base units left in `refundExcess` of `getInvoice`) sends back the overpaid excess alone: its `refund.confirmed` brings no `invoice.refunded`, `invoice.partially_refunded` or credit note. A refund in the network's coin sent from an invoice address without sponsored gas is less what the address sets aside for its network fee, the most that fee can cost; the refund preview says how much. Pass the most the address can send, what it holds less what it sets aside, as `sendAtMost` to `previewRefund`, `refund` and `refundUnmatchedTransfer`: the refund sends no more, and `networkFee` of the answer says what was set aside. Where a law requires that the buyer bears no fees for a refund (for example a consumer's withdrawal in the EU), return the full amount: send it from your payout wallet, or first send the address the gas it needs.

### Checkout in the browser

The payment page of an invoice is its `payUrl`; to embed the checkout in your own page instead, pass its `checkoutToken` to the checkout store. The store keeps where the payment stands; the wallet sends the transaction (with Pulsar, or `@tuwaio/nova-payments`, which renders the store).

```ts
import { checkQuotePayee, createCheckoutStore, type PayeeVerifier } from '@tuwaio/quasar-sdk/checkout';

export async function pay(
  checkoutToken: string,
  // Checks that the receiving address signed the merchant's payout record (see below). With `@tuwaio/nova-payments`:
  // (params) => verifyPayeeWith([paymentsEVMAdapter(wagmiConfig)], params)
  verify: PayeeVerifier,
  signMessage: (message: string) => Promise<string>, // by the buyer's wallet
) {
  const checkout = createCheckoutStore({ token: checkoutToken, payee: { verify } });
  await checkout.getState().load();
  checkout.subscribe(({ phase }) => console.log(phase)); // confirming, then paid

  const payer = 'eip155:8453:0x1111111111111111111111111111111111111111';
  checkout.getState().selectMethod(checkout.getState().checkout?.methods[0]?.id ?? '');
  checkout.getState().setPayer(payer);
  // An EVM payment the buyer's wallet sends and pays the gas of: the wallet first confirms the invoice with a free
  // signature
  if (['required', 'unless_relayed'].includes(checkout.getState().payerProof)) {
    await checkout.getState().confirmPayer((message) => signMessage(message));
  }
  const quote = await checkout.getState().requestQuote();
  // Pay only an address that passed the check
  if (quote && (await checkQuotePayee(quote, { verify })).status === 'verified') {
    // Send quote.instructions (the amount in base units to `to`) with the wallet, then hand over its hash and the wallet:
    await checkout.getState().submit({ txKey: '0x…', from: payer });
  }
}
```

The page's origin must be one of the domains of your Quasar app, when the app lists any.

`checkout.methods` is empty when no new payment can start now, for example while the seller takes none. Tell the buyer that the invoice cannot be paid now, instead of showing an empty choice. A buyer who may have paid already still gets the method of their price.

The store checks the payee of each quote before a page shows its address or asks the wallet for anything (`payeeCheck`: `checking`, then `verified` or `refused` with a `reason`): every place of the address (the instructions, the EIP-3009 authorization, the paymaster calls, the Solana Pay link) names one address, the payout record Quasar sends with the quote (`quote.payee`) covers its network and address and is signed by it, and the address is among your pinned addresses when you pass them. Pass `payee: { verify, addresses }` to `createCheckoutStore`: `verify` checks the record's signature (the chain adapters of `@tuwaio/nova-payments` do), `addresses` are your own receiving addresses (`payoutAddressesOf(location.hash)` reads those of a payment link). Show the address, and pay, only while `payeeCheck.quote` is the current quote and its `status` is `verified`; `checkQuotePayee` runs the same check on one quote.

Quasar credits a transfer only to an invoice it is tied to by proof. On Solana the quote's reference is the proof; a gasless payment (`relayFromPage` or `relay`) is proven by the EIP-3009 authorization the wallet signs. For an EVM payment the buyer's wallet sends (paying the gas, or a smart wallet with or without the merchant's paymaster), the wallet confirms the invoice first, right after the wallet and the method are chosen and before the price: `payerProof` is `required`, `requestQuote()` refuses with `payer_proof_required` until then, and `confirmPayer(sign)` asks Quasar for the exact Sign-In with Ethereum message (it names the page's site, the invoice number, the seller and the total), has `sign` sign it with the wallet (`personal_sign`: free, it moves no funds) and sends the signature. Quasar checks it, a smart wallet's through its contract at a block Quasar records. It keeps the signature of a wallet's own key whole; of a smart wallet's signature it keeps only the SHA-256 of its bytes (not of its hex text) and its length. `payerProof` is then `confirmed`. One confirmation per invoice and wallet: a new quote, another token or network needs none (a smart wallet's counts on its network only), also on a reopened page. For a method the gasless relay may pay, `payerProof` is `unless_relayed`: the price comes first, and only a transfer or a paymaster payment needs `confirmPayer` before the wallet sends it. A transfer from a wallet that did not confirm the invoice, or from another wallet than the quoted one, pays no invoice: Quasar records it as an unmatched transfer, which the merchant can refund to the wallet that sent it, and it does not change the invoice (the rejected payment carries `unmatched`, and so does the store's `payment_mismatch` error): say that Quasar records it for the merchant as a transfer that did not pay the invoice and that, while open, the invoice can still be paid from the confirmed wallet, never that the merchant checks the payment.

For a gasless quote (`quote.gasless.relay`), `relayFromPage(signature, send)` takes the wallet's signature to Quasar (`relay/authorize`), which answers the one call to make, `transferWithAuthorization` with that signature, and `send` makes it from a one-time account through `paymasterUrl`, where the merchant's paymaster sponsors exactly that call and the merchant's bundler takes it (the EVM adapter of `@tuwaio/nova-payments` makes such an account with a key it creates in memory for the payment); Quasar signs nothing for it. Asked again before anything was sent, Quasar answers the same call; an engine without the route relays the signature itself (`relay`).

`paymentOnTheWay` is `true` from a successful `submit`, `relayFromPage` or `relay` until the payment settles or fails: use it, not `txKey`, to tell the buyer a payment is on its way (a relay sent from the page, or one Quasar answers with `sending`, has no `txKey` yet). When Quasar rejects that payment for good, the store goes back to the payment, even though the invoice stays `open` (to the methods when the locked price expired meanwhile), with `error` `payment_failed` when the transaction did not go through (reverted, cancelled) or `payment_mismatch` when it went through without paying the invoice (a wrong amount or recipient, sent before the quote, already used): it may have moved money, so tell the buyer that this transaction does not pay the invoice and to contact the merchant if money left the wallet, never that nothing was charged. When Quasar could not confirm it but the money may still have left the wallet (the network never returned the transaction, no receipt in time), `phase` becomes `unconfirmed` with `error` `payment_unconfirmed`: ask the buyer to check the wallet and offer no payment; `payAgain()` goes back to it once they did. Promise that Quasar checks the payment again (for up to 24 hours) only when `error.rechecked` is `true`; otherwise (a relay operation lost, `transaction_failed`) Quasar never reads it again, so ask the buyer to contact the merchant with the transaction hash if money left the wallet. A transaction that moved money without paying the invoice is `payment_mismatch` whether or not Quasar calls it final; when it is not final, `phase` stays `unconfirmed` too. A transaction sped up in the wallet is followed by Quasar under its new hash and is not rejected. When `submit` gets no answer (the network, a busy or failing server), the wallet has sent the transaction all the same: `submit` returns `false`, `phase` is `unconfirmed` with `error.reason` `submit_retrying`, and the store hands the same transaction over again with a growing pause (up to an hour, until `destroy`), then follows it; after the hour `error.reason` is `submit_failed` (contact the merchant with the transaction hash). Until Quasar takes or refuses it, the hand-over is kept in the browser (see 🗄️ Browser Storage below), and the next `load()` of the same checkout (a reload, the link opened again in any tab) hands it over again. When the page never got the hash (the browser unloaded the tab before the wallet answered), Quasar searches the chain for an EVM payment of the quote from the wallet that confirmed the invoice, for a day after the quote ended; once found, it is on its way as if the page had handed it over. When another invoice's page handed the same transaction over first (anyone who saw the hash can), Quasar answers `409 tx_already_used`, records this invoice's claim and credits the transaction to the invoice the wallet that sent it confirmed: `phase` is `unconfirmed` with `error.reason` `tx_already_used`, the store follows the transaction and `payAgain()` does nothing until Quasar decides (the invoice then becomes `processing` or `paid`, or the transaction is rejected here with `tx_already_used` as `payment_mismatch`). Never offer a second payment for it. Coin that reached the invoice's own address inside a contract's call, which Quasar cannot confirm (`invoice.unverifiedArrivals`), is `unconfirmed` with `error.reason` `payment_unverified`: the money arrived and the merchant checks it, so offer no payment and never say that nothing was charged. A payment the network confirmed that Quasar has not recorded yet (`error.reason` `settlement_failed`) is `unconfirmed` too, with no second payment: ask the buyer to contact the merchant with the transaction hash, never say that it does not pay the invoice; say that Quasar tries again daily only while `error.rechecked` is `true` (for 30 days after it learned of the payment).

`invoicePaymentOnTheWay` is `true` while Quasar reports a payment of the invoice on its way that this page may not have handed over (the page was reloaded or opened again, or Quasar found a Solana Pay transfer): the store then starts in, or moves to, `confirming` instead of offering to pay, and follows that payment as its own. `paymentCountsUntil` is Quasar's word that a payment sent before `dueAt` is on its way, and until when the invoice waits for it: `paymentSentInTime` says it for the payment this page handed over (`true` once Quasar lists it among the payments sent in time, `false` when Quasar counts it as handed over after `dueAt`): use them, not the browser's clock, to say that the payment was sent in time. `invoicePaymentUnresolved` is `true` while Quasar reports a payment of the invoice that may still arrive, with no time limit (one stuck or one Quasar reads again for 24 hours): never say that nothing was charged then; a reopened page that finds no payment on its way but the latest one unconfirmed or unresolved starts in `unconfirmed` (an expired invoice stays `expired` with `error` `payment_unconfirmed`).

The deadline is Quasar's: the store never ends a confirming payment by the clock. When the invoice expires while `paymentOnTheWay` (or `invoicePaymentOnTheWay`), `phase` becomes `expired` and the store keeps following the invoice: the payment may still make it `paid` (Quasar waits up to 30 minutes for a payment it learned of before `dueAt`) or `needs_review` (a late payment the merchant accepts or returns), so tell the buyer their payment may still arrive rather than that nothing was charged. It keeps the event stream while Quasar keeps it open for that payment, and otherwise reads the invoice every 20 seconds; it stops at `followingUntil` (35 minutes past the later of `dueAt` and the latest hand-over, or the time a reopened page found the payment on its way), or once Quasar reports no payment on its way, and `paymentOnTheWay` is then `false`. A cancelled invoice is followed the same way while a payment is on its way (Quasar records it for the merchant to review), for 35 minutes after the later of when the store found it cancelled and the latest hand-over. Past `followingUntil` the page learns nothing more until it is reloaded: tell the buyer until when this page follows the payment, not that it shows the outcome whenever it comes. An invoice in `needs_review` is followed with no end of its own, until the merchant accepts the payment (`paid`) or returns it (`refunded`): on the event stream, or every 20 seconds where the stream ends.

### Webhook relay

Add a webhook endpoint with a `localhost` URL in the Quasar dashboard, put its signing secret in `.env.local` and start the relay next to your dev server:

```bash
# .env.local: QUASAR_WEBHOOK_SECRET=whsec_...
npx @tuwaio/quasar-sdk listen --forward-to http://localhost:3000/api/webhooks/quasar
```

| Flag           | Short | Default                                                                           |
| -------------- | ----- | --------------------------------------------------------------------------------- |
| `--secret`     | `-s`  | `QUASAR_WEBHOOK_SECRET` from the environment or the `.env` file                   |
| `--forward-to` | `-f`  | `QUASAR_WEBHOOK_FORWARD_TO`, else `http://localhost:3000/api/webhooks/quasar`     |
| `--api-url`    | `-a`  | `NEXT_PUBLIC_QUASAR_BASE_URL` or `QUASAR_BASE_URL`, else `https://api.tuwa.io`    |
| `--env-file`   | `-e`  | The first of `.env.local`, `.env.development` and `.env` in the working directory |
| `--help`       | `-h`  |                                                                                   |
| `--version`    | `-v`  |                                                                                   |

The relay posts each delivery with the `x-quasar-signature`, `x-quasar-event` and `x-quasar-delivery-id` headers and the same body as a direct delivery, so your endpoint verifies the signature the same way. It reconnects with a backoff of up to 15 seconds and stops on a `401` (wrong secret) or `404` (no endpoint with that secret).

---

## 🗄️ Browser Storage

The checkout store keeps the transaction of a payment the wallet sent until Quasar has recorded it (or refused it), so that a page closed or reloaded before Quasar answered hands it over to Quasar again on its next `load()`, also when the link is opened again in another tab: in `localStorage` under `quasar-sdk:checkoutHandOvers:<hash>` (a truncated SHA-256 hash of the checkout token so enumerating storage never exposes the raw token), a JSON array of `{ txKey, from?, connectorType?, methodId?, at }` (the transaction hash or signature, the sending wallet, the wallet connector and the payment method as passed to `submit`, and when the store first got it, in milliseconds). The entry is removed once Quasar has recorded or refused the transaction, and a transaction kept for 30 days is dropped on the next `load()` without being handed over; pass `handOverStorage: null` to `createCheckoutStore` to keep nothing, or `handOverStorage: sessionStorage` to keep it in the tab only (the store keeps nothing either when you pass your own `api`). The refund store keeps a transaction the wallet sent the same way, in `localStorage` under `quasar-sdk:refundHandOvers` (so the refund window opened again in another tab hands it over to Quasar again instead of having the wallet send the refund again), a JSON array of `{ refundId, invoiceId, instructions, txHash, from }`, until Quasar has recorded it (or refused it for good); entries that are not such transactions are skipped. It also notes that a wallet is asked to send a refund (`walletAsked`), in `localStorage` under `quasar-sdk:refundRequests`: a tab closed while its wallet asked takes along the hash the wallet gives later, and the next one (`unansweredRequests`) has the merchant look into the wallet before it asks again, and refuse a request still open there once the refund is sent. It is a JSON array of `{ id, refundId, invoiceId, at }` (the IDs of the request, the refund and the invoice, and when the wallet was asked, in milliseconds), kept until the wallet answers the request or Quasar has the transaction that answers it, for 30 days at most: an older entry is removed the next time a refund store is created or reads it. Only this browser knows of the request: the same refund opened on another device does not warn of it. The Quasar dashboard has calls that tell Quasar of each request (the options `askWallet` and `walletAnswered`), so a refund there warns everywhere; the merchant API has none yet. With them the browser keeps a request only to name it with the transaction of a page that was closed or reloaded: until the wallet refuses it or Quasar has recorded the transaction of the refund (or refused it for good), for 30 days at most. Pass `handOverStorage: null` to `createRefundStore` to keep both in memory only, or `handOverStorage: sessionStorage` to keep them in the tab only. Everything else of the checkout and refund stores stays in memory. `preFlightTxCheck` reads the SIWX session from the store of `@tuwaio/siwx-react`, which keeps it in `localStorage` under `siwx-react:session`.

## 🌐 External Services

| Part                | Host                                                             | Request                                                                                                                                                                                                    |
| ------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Quasar` client     | `baseUrl` (default `https://api.tuwa.io`)                        | `POST /v1/engine/pulsar/sync`, `POST /v1/engine/pulsar/sync/:txKey/hash`, `GET /v1/engine/pulsar/history` and the Payments API under `/v1/payments`, with the secret key in the `x-tuwa-secret-key` header |
| Checkout stores     | `baseUrl` (default `https://api.tuwa.io`)                        | The checkout routes `/v1/payments/checkout/:token` and their `events` stream, with the token in the path and no key; the refund store calls only the functions you pass                                    |
| `preFlightTxCheck`  | Its `customApiUrl` (default `https://api.tuwa.io`)               | `GET /v1/engine/monitoring/health`, without credentials                                                                                                                                                    |
| `quasar-sdk listen` | `--api-url` (default `https://api.tuwa.io`), then `--forward-to` | A Server-Sent Events stream from `/v1/engine/webhooks/listen` with the signing secret in the `x-webhook-secret` header; a `POST` to the local URL for each delivery                                        |

The transactions you sync, with their `payload`, are stored by Quasar, and so are the invoices you issue with their buyer details. `verifyWebhook` and `watchBatchHashes` send no requests.

---

## 📚 API Reference

Every export, with signatures and types generated from the source, is documented at **[payments.docs.tuwa.io](https://payments.docs.tuwa.io/?path=/docs/packages-quasar-sdk-overview--docs)**. The HTTP API is described in the **[Quasar API reference](https://docs.tuwa.io/quasar/api)**.

## 📄 License

Licensed under the **Apache-2.0 License**. See the [LICENSE](https://github.com/TuwaIO/quasar-client/blob/main/packages/quasar-sdk/LICENSE) file for details.
