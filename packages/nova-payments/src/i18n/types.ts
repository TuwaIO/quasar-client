/**
 * All texts of the Nova Payments checkout, screen readers' included. `{name}` placeholders are filled by the
 * checkout. Pass a partial object as `labels` of `NovaPaymentsProvider` to override some of them in every language.
 */
export type NovaPaymentsLabels = {
  /** Shared texts. */
  common: {
    /** Close buttons, and the accessible name of the close icon (default: `Close`) */
    close: string;
    /** Retry buttons (default: `Try again`) */
    retry: string;
    /** While the checkout loads (default: `Loading the checkout…`) */
    loading: string;
    /** Accessible title of the checkout dialog; `{merchant}` is the seller's name (default: `Pay {merchant}`) */
    dialogTitle: string;
  };
  /** The checkout cannot be opened. */
  error: {
    /** Heading (default: `The checkout can't be opened`) */
    title: string;
    /** The link is wrong or no longer works (`checkout_not_found`) */
    notFound: string;
    /** Any other failure */
    generic: string;
    /**
     * The shop starts no new payment now, on every step: the node has paused them (`checkout_paused`) or has no Payments,
     * the shop is turned off (`app_disabled`), or its organization may take none; `{merchant}` is the seller
     * (default: `This page cannot start a new payment right now. Try again later, or contact {merchant}.`)
     */
    checkoutPaused: string;
  };
  /** The stepper in the header. */
  steps: {
    /** Buyer details (default: `Details`) */
    details: string;
    /** Payment method (default: `Method`) */
    method: string;
    /** Payment (default: `Pay`) */
    pay: string;
    /** Confirmation on the network (default: `Confirm`) */
    confirm: string;
    /** Accessible name of the current step: `{current}`, `{total}`, `{name}` (default: `Step {current} of {total}: {name}`) */
    progress: string;
    /** Accessible name of the stepper (default: `Payment steps`) */
    label: string;
  };
  /** The language menu in the header. */
  language: {
    /** Accessible name of the button; `{language}` is the current language (default: `Language: {language}`) */
    button: string;
    /** Title of the menu (default: `Language`) */
    title: string;
    /** Under the list before payment (default: `Your invoice and receipt use this language too.`) */
    note: string;
    /** Under the list once the receipt is issued */
    noteAfterPaid: string;
  };
  /** The method step: the token, its network and how to pay. */
  method: {
    /** Heading (default: `Choose how to pay`) */
    title: string;
    /** Under the heading; `{minutes}` is how long a price holds (default: `The price locks for {minutes} minutes when you continue.`) */
    subtitle: string;
    /** Name of the token group (default: `Token`) */
    token: string;
    /** Under a token with several networks; `{count}` (default: `{count} networks`) */
    networks: string;
    /** Name of the network group; `{symbol}` (default: `{symbol} network`) */
    network: string;
    /** Badge of the connected wallet's network (default: `Your wallet`) */
    yourWallet: string;
    /** Badge of a method the merchant marks (default: `Popular`) */
    popular: string;
    /** A method whose gas the merchant may pay (default: `No gas fee`) */
    noGasFee: string;
    /** A method whose gas the buyer pays (default: `You pay the network fee`) */
    buyerPaysGas: string;
    /** Discount of a method; `{percent}` (default: `−{percent}%`) */
    discount: string;
    /** Markup of a method; `{percent}` (default: `+{percent}%`) */
    markup: string;
    /** Name of the payment way group (default: `Pay with`) */
    payWith: string;
    /** Pay from a wallet in this browser (default: `Wallet`) */
    wallet: string;
    /** Under "Wallet" without a connected wallet (default: `MetaMask, Rabby, Phantom…`) */
    walletHint: string;
    /** Pay by scanning a QR code (default: `QR code`) */
    qr: string;
    /** Under "QR code" (default: `Phone wallet`) */
    qrHint: string;
    /** Main button (default: `Continue`) */
    continue: string;
    /** While the price is being locked (default: `Getting the price…`) */
    quoting: string;
    /** Under the button with both policies; `{terms}`, `{refundPolicy}` are links (default: `By continuing you agree to the seller's {terms} and {refundPolicy}.`) */
    agreeBoth: string;
    /** Under the button with one policy; `{link}` (default: `By continuing you agree to the seller's {link}.`) */
    agreeOne: string;
    /** Under a consent of the seller the buyer must tick before continuing (default: `Required to continue.`) */
    consentRequired: string;
    /**
     * No method takes the invoice; also where the checkout did not open, as the shop starts no new payment, and the page
     * does not know the seller's name
     */
    noMethods: string;
    /**
     * The page can pay the chosen method neither from a wallet nor with a QR code, or the method is not offered until
     * the seller changes its settings (`no_rpc`, `price_no_rpc`, `payee_unsigned`…)
     */
    methodUnavailable: string;
    tooManyPayments: string;
    tooManyPayers: string;
    /** A smart wallet chose a native coin, whose transfer no receipt shows (`native_from_contract`). */
    nativeFromSmartWallet: string;
    /** The seller named the paying wallet, and it is another one (`payer_not_expected`) */
    payerNotExpected: string;
    /** The paying wallet is the wallet the invoice is paid to (`payer_is_recipient`) */
    payerIsRecipient: string;
    /**
     * Too many tries (`rate_limited`), on every step and where the checkout did not open (default: `Too many tries. Wait a
     * minute and try again.`)
     */
    rateLimited: string;
    paymentFailed: string;
    restSameMethod: string;
    /** Quasar cannot read the price of the method for a moment: its feed or network is down (`price_unavailable`) */
    priceUnavailable: string;
    /** Inline notice in a mobile browser with no injected wallet when a payment link can be copied (default: `No wallet is available in this browser. Copy the payment link and open it in the browser inside your wallet app.`) */
    noBrowserWallet: string;
    /** Inline notice in a mobile browser with no injected wallet when no payment link is available (default: `No wallet is available in this browser. Open this page in the browser inside your wallet app.`) */
    noBrowserWalletNoLink: string;
  };
  /** The buyer details step. */
  buyer: {
    /** Heading (default: `Your details`) */
    title: string;
    /** Under the heading (default: `The seller needs them for the invoice and the receipt.`) */
    subtitle: string;
    /** Email field (default: `Email`) */
    email: string;
    /** Name field of a person (default: `Name`) */
    name: string;
    /** Name field of a company (default: `Company`) */
    companyName: string;
    /** First address line (default: `Address`) */
    addressLine1: string;
    /** Second address line (default: `Address, line 2`) */
    addressLine2: string;
    /** Postal code (default: `Postal code`) */
    postalCode: string;
    /** City (default: `City`) */
    city: string;
    /** Country (default: `Country`) */
    country: string;
    /** Placeholder of the country list (default: `Choose a country`) */
    chooseCountry: string;
    /** Tax ID (default: `VAT or tax ID`) */
    taxId: string;
    /**
     * Under the tax ID of a company in the United States or its territories, which may leave it empty (default: `Your
     * EIN, if you have one. Never enter a Social Security number.`)
     */
    taxIdHintUs: string;
    /** Company registration number (default: `Company number`) */
    registrationNumber: string;
    /** Marks an optional field (default: `optional`) */
    optional: string;
    /** Checkbox for a company invoice (default: `I need an invoice for my company`) */
    companyInvoice: string;
    /** A required field is empty (default: `Required`) */
    required: string;
    /** The email is not one (default: `Enter an email like name@example.com`) */
    invalidEmail: string;
    /** The country is not on the list (default: `Choose a country from the list`) */
    invalidCountry: string;
    /** Quasar refused the details (default: `Your details could not be saved. Check them and try again.`) */
    refused: string;
    /** Main button (default: `Continue`) */
    continue: string;
  };
  /** The pay step: the wallet, the locked price, the network fee and the main action. */
  pay: {
    /** Heading, read by screen readers (default: `Pay`) */
    title: string;
    /** The connected wallet under its name: `{address}`, `{network}` (default: `{address} · {network}`) */
    walletLine: string;
    /** Button that changes the wallet (default: `Change`) */
    change: string;
    /** Accessible name of that button (default: `Change wallet`) */
    changeWallet: string;
    /** Above the amount (default: `You send`) */
    youSend: string;
    /** Instead of `youSend` on the quote of the rest of an underpaid invoice (default: `You send the rest`) */
    youSendRest: string;
    /** Accessible name of the copy button (default: `Copy amount`) */
    copyAmount: string;
    /** Accessible name of the copy button of an address (default: `Copy the address`) */
    copyAddress: string;
    /** After copying (default: `Copied`) */
    copied: string;
    /** Under the amount: `{network}` (default: `on {network}`) */
    onNetwork: string;
    /** The invoice value of the amount: `{amount}`, `{currency}` (default: `= {amount} {currency}`) */
    fiatValue: string;
    /** The price lock: `{time}` is a countdown (default: `Price locked for {time}`) */
    priceLocked: string;
    /** Button that locks a new price (default: `Refresh price`) */
    refreshPrice: string;
    /** In the last minute of the price: `{time}` (default: `This price ends in {time}. Keep it?`) */
    priceEnding: string;
    /** Button that locks the price again: `{minutes}` (default: `Keep this price · +{minutes} min`) */
    keepPrice: string;
    /** The price lock ran out (default: `The price lock ran out.`) */
    priceExpired: string;
    /** Button that locks a new price after it ran out (default: `Get a new price`) */
    newPrice: string;
    /** Row of the rate (default: `Rate`) */
    rate: string;
    /** The rate: `{symbol}`, `{price}`, `{currency}` (default: `1 {symbol} = {price} {currency}`) */
    rateValue: string;
    /** Row of the network fee (default: `Network fee`) */
    networkFee: string;
    /** The merchant pays the gas: `{merchant}` (default: `{merchant} pays · you only sign`) */
    merchantPaysGas: string;
    /** The buyer pays the gas: `{amount}` is the estimate (default: `≈ {amount} · from your wallet`) */
    gasEstimate: string;
    /** The buyer pays the gas, estimate unknown (default: `Paid from your wallet`) */
    gasFromWallet: string;
    /** Row of the recipient (default: `To`) */
    to: string;
    /** Row of the invoice total, with a token transfer fee (default: `Invoice total`) */
    invoiceTotal: string;
    /** Instead of the invoice total on the quote of a rest (default: `Rest of the invoice`) */
    invoiceRest: string;
    /** Button back to the underpaid invoice from the quote of its rest (default: `Back`) */
    backFromRest: string;
    /** While the receiving address of the price is checked, before the step shows it (default: `Checking the receiving address…`) */
    payeeChecking: string;
    /** Title of the step when the receiving address could not be confirmed as the merchant's (default: `Payment stopped`) */
    payeeRefusedTitle: string;
    /**
     * Under it: `{merchant}` (default: `The receiving address could not be confirmed as {merchant}'s, so this page does not
     * show it or ask your wallet to pay. Nothing was sent. Choose another method or contact {merchant}.`)
     */
    payeeRefused: string;
    /**
     * On a rest in an asset that moves against the invoice currency: `{time}`, `{merchant}` (default: `This rate applies
     * until {time}. A payment after that is recorded and waits for {merchant} to decide what happens to it.`)
     */
    restRateUntil: string;
    /**
     * The same, past that time: `{merchant}` (default: `This rate was locked earlier, so this payment is recorded and
     * waits for {merchant} to decide what happens to it.`)
     */
    restRateEnded: string;
    /** Instead of the price lock on a rest in such an asset: `{time}` (default: `Time left to send: {time}`) */
    restTimeLeft: string;
    /** Row of the token's transfer fee: `{percent}` (default: `Token transfer fee {percent}%`) */
    transferFee: string;
    /** Row of what the merchant receives: `{merchant}` (default: `{merchant} receives`) */
    merchantReceives: string;
    /** Why the buyer sends more with a transfer fee */
    transferFeeNote: string;
    /** Main button of a gasless payment: `{amount}` with its symbol (default: `Sign to pay {amount}`) */
    signToPay: string;
    /** Main button when the buyer pays the gas: `{amount}` (default: `Pay {amount}`) */
    payAmount: string;
    /** Main button on the wrong network: `{network}` (default: `Switch to {network}`) */
    switchTo: string;
    /** Main button without a wallet of the method's family (default: `Connect a wallet`) */
    connect: string;
    /** Link back to the method step (default: `Back to methods`) */
    back: string;
    /** Pays the gas instead of signing (default: `Pay with gas instead`) */
    payWithGas: string;
    /** Goes back to the gasless payment: `{merchant}` (default: `Let {merchant} pay the gas`) */
    payGasless: string;
    /** Under the button: `{merchant}` (default: `Payments go straight to {merchant} and can't be reversed; refunds come from the seller.`) */
    disclaimer: string;
    /** After it, only when the merchant checks paying wallets (`amlScreening` of the checkout): `{merchant}` (default: `{merchant} checks paying wallets against sanctions lists and, where available, other risk signals.`) */
    disclaimerScreening: string;
    /** Heading of the wrong network banner (default: `Wrong network`) */
    wrongNetwork: string;
    /** Text of the banner: `{current}`, `{network}` (default: `Your wallet is on {current}. This payment goes on {network}.`) */
    wrongNetworkText: string;
    /** Under the switch button (default: `Your wallet asks you to approve the switch.`) */
    switchHint: string;
    /** Heading of the reminder about the network of a Solana payment off mainnet: `{network}` (default: `Pay on {network}`) */
    solanaNetwork: string;
    /** Its text: `{network}` (default: `Solana wallets choose their network themselves: switch yours to {network} before you pay.`) */
    solanaNetworkText: string;
    /** The steps in Phantom: `{network}` (default: `In Phantom: Wallet Settings › Developer Settings › Testnet Mode, then turn on {network}.`) */
    solanaHintPhantom: string;
    /** The steps in Solflare: `{cluster}`, the cluster as Solflare names it (default: `In Solflare: Settings › General › Network › {cluster}.`) */
    solanaHintSolflare: string;
    /** In other Solana wallets: `{wallet}` (default: `Choose the network in the settings of {wallet}.`) */
    solanaHintOther: string;
    /** Under a switch Phantom did not make, on a network it has: where it turns the network on (default: `In Phantom, turn the network on in Wallet Settings › Active Networks. For a test network, also turn on Wallet Settings › Developer Settings › Testnet Mode and enable the test network there.`) */
    evmHintPhantom: string;
    /** Heading of a short balance (default: `Not enough`) */
    notEnough: string;
    /** The balance: `{amount}`, `{network}` (default: `Your wallet has {amount} on {network}`) */
    walletHas: string;
    /** The difference: `{short}`, `{need}` (default: `{short} short of {need}.`) */
    shortBy: string;
    /** Above the methods the wallet can pay (default: `Pay from what this wallet has`) */
    payFromBalance: string;
    /** Balance under such a method: `{amount}` (default: `You have {amount}`) */
    youHave: string;
    /** Before the seller's top-up link: `{symbol}` (default: `Or add {symbol} to this wallet and come back:`) */
    topUp: string;
    /** The seller's top-up link: `{symbol}` (default: `Get {symbol}`) */
    getToken: string;
    /** Without a way to connect a wallet in this app */
    connectUnavailable: string;
    switchFailed: string;
    notAuthorized: string;
    walletFailed: string;
    sentUnconfirmed: string;
    /** The buyer declined in the wallet: `{wallet}` (default: `You declined the request in {wallet}.`) */
    declined: string;
    /** Button after a declined request (default: `Try again`) */
    tryAgain: string;
    /** The transaction reverted on the network, so its fee was spent: `{network}` */
    failed: string;
    /**
     * After `failed`: the transaction ran out of gas, as its wallet set too low a gas limit, and the limit to set before
     * paying again, in digits: `{gas}` (default: `The transaction ran out of gas: the wallet set its gas limit too low.
     * Before you pay again, set the gas limit in the wallet to at least {gas}.`)
     */
    outOfGas: string;
    /**
     * The same when the page cannot tell the limit the transfer needs (default: `The transaction ran out of gas: the
     * wallet set its gas limit too low. Before you pay again, raise the gas limit in the wallet.`)
     */
    outOfGasUnknown: string;
    /**
     * The transaction never landed and its time ran out (a Solana blockhash expired), so nothing was sent and no fee was
     * spent (default: `The transaction was not confirmed in time and expired, so nothing was sent. The invoice is still open.`)
     */
    failedExpired: string;
    /** The buyer cancelled the transaction in the wallet (default: `The transaction was cancelled in the wallet. The invoice is still open.`) */
    failedCancelled: string;
    /**
     * The payment failed and Quasar names no cause the page can word, or none at all: no word about a fee, which a payment
     * that never reached the network did not spend (default: `The payment did not go through. The invoice is still open.`)
     */
    didNotGoThrough: string;
    /**
     * The transaction succeeded on chain but does not pay the invoice (a wrong amount, asset or recipient, no Solana Pay
     * reference, sent before the price was locked…): it may have moved money, so never say that it failed or that
     * nothing was charged. Also on the method step and on an expired or cancelled invoice: `{merchant}` (default: `This
     * transaction does not pay the invoice. If money left your wallet, contact {merchant}.`)
     */
    mismatch: string;
    /**
     * Instead of `mismatch` when Quasar credited the transaction to another invoice of the seller, the one whose quoted
     * wallet sent it (`tx_already_used`): `{merchant}` (default: `This transaction pays another invoice. If it was your
     * payment for this one, contact {merchant} with the transaction hash.`)
     */
    mismatchTakenElsewhere: string;
    /**
     * Instead of `mismatch` when the transaction is an unmatched transfer at another invoice of the seller, refunded
     * only (`tx_already_used` with `unmatched`): it pays neither invoice, so never say that it pays one: `{merchant}`
     * (default: `This transaction is tied to another invoice; Quasar records it for {merchant} as a transfer that did
     * not pay that invoice. It does not count for this invoice. To get it back, or if it was your payment for this one,
     * contact {merchant} with the transaction hash.`)
     */
    mismatchUnmatchedElsewhere: string;
    /**
     * Instead of `mismatch` for a transfer from a wallet that did not confirm the invoice (`payer_mismatch`,
     * `payer_unconfirmed`): it does not pay the invoice, and nothing promises a refund (an invoice under review shows
     * its own outcome): `{merchant}` (default: `This transfer came from a wallet that did not confirm this invoice, so it does
     * not pay it. If money left your wallet, contact {merchant}.`)
     */
    mismatchOtherWallet: string;
    /**
     * Instead of `mismatchOtherWallet` when Quasar recorded the transfer as an unmatched transfer: `{merchant}`
     * (default: `This transfer came from a wallet that did not confirm this invoice, so it does not pay it. Quasar
     * records it for {merchant} as a transfer that did not pay this invoice; to get it back, contact {merchant} with
     * the transaction hash. You can still pay this invoice from the wallet that confirmed it.`)
     */
    mismatchOtherWalletUnmatched: string;
    /** A payment sent under an earlier price of the invoice: `{merchant}`. */
    mismatchChargeUnmatched: string;
    /** A part past what the invoice takes: `{merchant}`. */
    mismatchTooManyParts: string;
    /**
     * Instead of `mismatch` for a Solana Pay transfer without the invoice's reference whose amount alone does not tie
     * it to the invoice, which Quasar records on this invoice as an unmatched transfer (`reference_missing` with
     * `unmatched`): never say that another invoice has it: `{merchant}` (default: `This transfer arrived without the
     * Solana Pay reference of this invoice, and its amount alone does not tie it to the invoice, so it does not pay it.
     * Quasar records it for {merchant} as a transfer that did not pay this invoice; to get it back, contact {merchant}
     * with the transaction hash. You can still pay the invoice.`)
     */
    mismatchNoReferenceUnmatched: string;
    /** Button after a failed transaction (default: `Pay again`) */
    payAgain: string;
    /** The wallet cannot pay this way: `{wallet}` (default: `{wallet} can't make this payment.`) */
    unsupported: string;
    /** The Solana wallet was on another network, so the payment did not go through: `{wallet}`, `{network}` (default: `{wallet} is on another network, so nothing was paid. Switch it to {network} and pay again.`) */
    wrongCluster: string;
    /** The wallet screening of Quasar is unavailable (default: `The wallet check is unavailable right now.`) */
    screeningUnavailable: string;
    /** Button then (default: `Try again in a minute`) */
    retryLater: string;
    /** No answer from Quasar */
    noAnswer: string;
    /**
     * Title of the payment's transfer in the app's transaction history and toasts once it went through: `{merchant}`
     * (default: `Transfer to {merchant} sent`). They tell the transfer, the page tells what it did to the invoice: a
     * transfer may go through and pay nothing (a wallet that did not confirm the invoice, a payment after its deadline).
     */
    txTitle: string;
    /** The same while the transfer is on its way: `{merchant}` (default: `Sending a transfer to {merchant}`) */
    txTitlePending: string;
    /** The same when the transfer failed: `{merchant}` (default: `Transfer to {merchant} failed`) */
    txTitleFailed: string;
    /** The same when the wallet replaced the transfer: `{merchant}` (default: `Transfer to {merchant} replaced`) */
    txTitleReplaced: string;
    /** Its description: `{amount}` with its symbol, `{invoice}` the invoice number (default: `{amount} · {invoice}`) */
    txDescription: string;
  };
  /** The window while the wallet asks the buyer. */
  walletPrompt: {
    /** Heading of a gasless signature: `{wallet}` (default: `Sign in {wallet}`) */
    signIn: string;
    /** Heading of a transaction: `{wallet}` (default: `Confirm in {wallet}`) */
    confirmIn: string;
    /** Heading while switching the network: `{wallet}` (default: `Approve the switch in {wallet}`) */
    switchIn: string;
    /** Text of a gasless signature: `{amount}`, `{merchant}`, `{network}` */
    signText: string;
    /** Text of a transaction: `{amount}`, `{merchant}`, `{network}` */
    confirmText: string;
    /** Above the things to check: `{wallet}` (default: `Check in {wallet} before signing`) */
    check: string;
    /** Row of the amount (default: `Amount`) */
    amount: string;
    /** Row of the recipient (default: `To`) */
    to: string;
    /** Row of the network (default: `Network`) */
    network: string;
    /** Row of the price lock (default: `Price locked`) */
    priceLocked: string;
    /** Before the retry button (default: `The wallet window didn't open?`) */
    notOpened: string;
    /** Retry button (default: `Try again`) */
    tryAgain: string;
    /** For a transaction that may still wait in the wallet: `{wallet}` */
    stillWaiting: string;
    /** Closes the window (default: `Cancel`) */
    cancel: string;
    /** While the page sends the transaction of the payment to Quasar (default: `Sending the transaction to Quasar…`) */
    submitting: string;
  };
  /**
   * The step that confirms the paying wallet: right after the wallet and the method, before the price, the wallet signs
   * Quasar's message (a free signature that moves no money) for an EVM payment it sends itself; one signature per
   * invoice and wallet.
   */
  payerProof: {
    /** Heading (default: `Confirm your wallet`) */
    title: string;
    /** The one sentence under it (default: `Confirm this wallet: it is free and moves no money.`) */
    text: string;
    /** Above the summary of the message (default: `What you sign`) */
    summary: string;
    /** Row of the invoice number (default: `Invoice`) */
    invoice: string;
    /** Row of the seller (default: `Seller`) */
    merchant: string;
    /** Row of the invoice total (default: `Amount`) */
    amount: string;
    /** Row of the wallet (default: `Wallet`) */
    wallet: string;
    /** Row of the site the message names, in the wallet's window (default: `Site`) */
    site: string;
    /** Another wallet already confirmed the invoice, and needs no new signature; `{wallet}` */
    alreadyConfirmed: string;
    /**
     * Why it is asked (default: `Payments from this wallet count for this invoice once it signs. Your wallet shows a
     * message to sign, not a payment: no fee, nothing leaves the wallet.`)
     */
    why: string;
    /** For a smart wallet: `{wallet}` (default: `{wallet} may ask for your passkey or fingerprint to sign.`) */
    passkey: string;
    /** The main button, which opens the wallet's signature request: `{wallet}` (default: `Confirm in {wallet}`) */
    confirm: string;
    /** The main button while the request waits in the wallet: `{wallet}` (default: `Waiting for {wallet}…`) */
    waiting: string;
    /**
     * Under the buttons (default: `One signature per wallet for this invoice: a new price, token or network needs no
     * new one.`)
     */
    note: string;
    /**
     * Instead of `note` for a smart wallet, whose signature counts on its network only (default: `One signature per
     * wallet for this invoice: a new price or token needs no new one; another network asks again.`)
     */
    noteSmart: string;
    /**
     * Text of the wallet window: `{invoice}`, `{merchant}` (default: `Sign the message that confirms this wallet pays
     * invoice {invoice} of {merchant}. It is free and moves no money.`)
     */
    promptText: string;
    /**
     * The same for a smart wallet: `{wallet}`, `{invoice}`, `{merchant}` (default: `Confirm with your passkey in
     * {wallet}. It signs the message that confirms this wallet pays invoice {invoice} of {merchant}; it is free and
     * moves no money.`)
     */
    promptPasskey: string;
    /**
     * The buyer refused the signature: `{wallet}` (default: `You declined the signature in {wallet}. It is free and
     * moves no money: sign it to pay from this wallet, or choose another wallet or method.`)
     */
    declined: string;
    /** The wallet cannot sign messages: `{wallet}` (default: `{wallet} can't sign this confirmation. Choose another wallet or method.`) */
    unsupported: string;
    /** The wallet failed to sign: `{wallet}` (default: `{wallet} did not sign the confirmation. Try again.`) */
    failed: string;
    /** Quasar could not verify the signature (`payer_proof_invalid`) */
    invalid: string;
    /** The network could not check a smart wallet's signature (`payer_proof_unavailable`) */
    unavailable: string;
    /** The wallet is on another network than the method's (`payer_chain_mismatch`): `{wallet}`, `{network}` */
    wrongNetwork: string;
    /** Too many wallets confirmed the invoice (`too_many_payers`): `{merchant}` */
    tooManyWallets: string;
    switchDeclined: string;
    /**
     * Under the card of an EVM wallet on another network than the method's: it moves to that network before it signs,
     * and some wallets ask first: `{current}`, `{network}`
     */
    willSwitch: string;
    /**
     * The main button of the pay step when the buyer pays the gas (or through the paymaster) of a method the gasless
     * relay could pay: the wallet confirms the invoice first (default: `Confirm this wallet to pay`)
     */
    confirmToPay: string;
    /** The note above it */
    payNote: string;
    /**
     * Line in the wallet window: the wallet may present the message as a sign-in: `{wallet}`, `{site}` (default:
     * `{wallet} may show it as a sign-in request for {site}.`)
     */
    signInRequest: string;
  };
  /** The QR code step: Solana Pay, or this checkout on a phone. */
  qr: {
    /** Heading of Solana Pay (default: `Scan with a Solana wallet`) */
    solanaTitle: string;
    /** Under it (default: `Open Phantom, Solflare or Backpack`) */
    solanaHint: string;
    /** Instead of it on the rest of an underpaid invoice: `{wallet}` (default: `Scan with the wallet that paid first, {wallet}.`) */
    restHint: string;
    /** First step (default: `Scan the code (Solana Pay)`) */
    scanStep: string;
    /** Second step (default: `Approve the amount below`) */
    approveStep: string;
    /** Text alternative of the Solana Pay code: `{amount}` (default: `QR code of a Solana Pay request for {amount}`) */
    solanaCode: string;
    /** While waiting (default: `Waiting for the payment…`) */
    waiting: string;
    /** Why not to pay from an exchange */
    exchangeWarning: string;
    /**
     * Under the code of a token on a test network of Solana: `{symbol}`, `{network}` (default: `Phantom's scanner may
     * not recognize {symbol} on {network}. To pay with Phantom, open the payment link in the browser inside its app.`)
     */
    phantomScanNote: string;
    /** Heading of the EIP-681 code of an invoice's own address (default: `Scan with your wallet app`) */
    evmTitle: string;
    /** Under it (default: `MetaMask, Trust Wallet, Rainbow or another wallet on your phone`) */
    evmHint: string;
    /** First step there (default: `Scan the code with your wallet app`) */
    evmScanStep: string;
    /** Text alternative of the EIP-681 code: `{amount}` (default: `QR code of a payment request for {amount}`) */
    evmCode: string;
    /** That an exchange may pay an invoice's own address, exactly as shown */
    exchangeAllowed: string;
    /** Link that opens the request in a wallet app (default: `Open in wallet app`) */
    openInWallet: string;
    /** Heading of the phone hand-off (default: `Pay on your phone`) */
    handoffTitle: string;
    /** Under it */
    handoffHint: string;
    /** Text alternative of the hand-off code (default: `QR code that opens this checkout on your phone`) */
    handoffCode: string;
    /** That this page follows the payment */
    handoffNote: string;
    /** Copies the link of the payment page (default: `Copy link`) */
    copyLink: string;
    /** Heading of the mobile hand-off when opened in a mobile browser without an injected wallet (default: `Open in your wallet app`) */
    handoffMobileTitle: string;
    /** Guidance under the mobile hand-off heading (default: `This browser has no wallet. Copy the payment link and open it in the browser inside your wallet app.`) */
    handoffMobileHint: string;
    /** Copies the payment link on the mobile hand-off (default: `Copy payment link`) */
    copyPaymentLink: string;
    /** Reveals the QR code on a phone for scanning from a second device (default: `Paying from another device? Show QR code`) */
    handoffShowQr: string;
    /** Hides the QR code on a phone (default: `Hide QR code`) */
    handoffHideQr: string;
    /** Link back to the method step (default: `Back to methods`) */
    back: string;
  };
  /** The confirm step: the transaction is on its way. */
  confirm: {
    /** Heading (default: `Confirming your payment`) */
    title: string;
    /** Under the heading: `{network}` (default: `Usually under two minutes on {network}.`) */
    hint: string;
    /** First step (default: `Sent`) */
    sent: string;
    /** Second step while it runs (default: `Confirming`) */
    confirming: string;
    /** Second step once the network confirmed the transaction (default: `Confirmed`) */
    confirmed: string;
    /** Last step (default: `Paid`) */
    paid: string;
    /** Last step when the transaction failed (default: `Failed`) */
    failed: string;
    /** Row of the network (default: `Network`) */
    network: string;
    /** Row of the transaction (default: `Transaction`) */
    transaction: string;
    /** The same row on an invoice paid in parts, where it names the last one, with a Quasar that does not list the transfers (default: `Last transfer`) */
    lastTransfer: string;
    /** Row of one transfer of an invoice paid in parts, on the paid step; `{index}` from 1, `{count}` of them (default: `Transfer {index} of {count}`) */
    transferOf: string;
    /** Row of the sender (default: `From`) */
    from: string;
    /** That the window may close */
    canClose: string;
    /**
     * Instead of `canClose` once the deadline passed while the payment this page handed over before the deadline is on
     * its way and the invoice is still `open` or `underpaid` (Quasar waits for a payment it learned of before the
     * deadline); `{merchant}` may be used (default: `Your payment was sent before the deadline and is being confirmed.`)
     */
    afterDeadline: string;
    /**
     * Instead of `canClose` once the deadline passed while a payment this page handed over at or after the deadline, or
     * at a time it does not know (it was reloaded), is on its way and the invoice is still `open` or `underpaid`:
     * `{merchant}` (default: `Your payment is being confirmed. If it arrives after the invoice closes, it is recorded
     * and shown to {merchant}, who decides what happens to it. For questions, contact {merchant} with the transaction
     * hash from your wallet.`)
     */
    pastDeadline: string;
    /**
     * Instead of `canClose` while a payment of the invoice that this page did not hand over is on its way (the page was
     * reopened or reloaded, another tab paid, Quasar found a Solana Pay transfer), before the deadline (default: `A
     * payment for this invoice is on its way. Wait until it is confirmed before paying again.`)
     */
    invoicePayment: string;
    /** Accessible name of the explorer link of the transaction (default: `View on the explorer`) */
    viewOnExplorer: string;
    /** Accessible name of the copy button of the transaction (default: `Copy the transaction`) */
    copyHash: string;
  };
  /** The chip over the heading of a status screen: one or two words that name the state of the payment. */
  status: {
    /** A payment on its way (default: `Pending`) */
    pending: string;
    /** The invoice is paid (default: `Paid`) */
    paid: string;
    /** The payment failed (default: `Failed`) */
    failed: string;
    /** A payment the seller looks at (default: `On review`) */
    review: string;
    /** A part of the invoice arrived (default: `Part paid`) */
    underpaid: string;
    /** The invoice expired (default: `Expired`) */
    expired: string;
    /** The invoice was cancelled (default: `Cancelled`) */
    cancelled: string;
    /** The payment was refunded (default: `Refunded`) */
    refunded: string;
    /** The seller corrected the invoice (default: `Corrected`) */
    replaced: string;
    /** The wallet may not pay the invoice (default: `Blocked`) */
    blocked: string;
    /** Quasar could not confirm the payment (default: `Unconfirmed`) */
    unconfirmed: string;
  };
  /** The step after a payment on its way failed for good: the buyer may pay again. */
  failed: {
    /** Heading (default: `Payment failed`) */
    title: string;
    /** Chip when the buyer cancelled the payment transaction in the wallet (default: `Cancelled`) */
    cancelledChip: string;
    /** Heading when the buyer cancelled the payment transaction in the wallet (default: `Payment cancelled in your wallet`) */
    cancelledTitle: string;
    /** Under the amount: `{network}` (default: `on {network} · the invoice is still open`) */
    summary: string;
  };
  /** The paid outcome. */
  paid: {
    /** Heading (default: `Payment received`) */
    title: string;
    /** Under the amount: `{network}`, `{date}` (default: `on {network} · {date}`) */
    summary: string;
    /** The receipt card (default: `Receipt`) */
    receipt: string;
    /** Under it (default: `PDF of the payment, also kept by the seller`) */
    receiptHint: string;
    /** Download link of the receipt (default: `Download`) */
    download: string;
    /** A part refunded later: `{amount}`, `{currency}` (default: `Refunded {amount} {currency}`) */
    refunded: string;
    /** Button back to the seller: `{merchant}` (default: `Back to {merchant}`) */
    back: string;
    /** Auto-return countdown: `{merchant}`, `{seconds}` (default: `Returning to {merchant} in {seconds} s`) */
    returning: string;
    /** Stops the auto-return (default: `Stay here`) */
    stay: string;
    /** Toggle to record another transfer sent to an already-paid invoice (default: `Sent another transfer by mistake?`) */
    extraTransferToggle: string;
    /** Instruction above the transaction hash field: `{merchant}` */
    extraTransferHint: string;
    /** Submit button for the extra transaction hash (default: `Record this transaction`) */
    extraTransferSend: string;
    /** Confirmation shown after Quasar accepts the extra transaction hash: `{merchant}` */
    extraTransferRecorded: string;
  };
  /** The outcomes other than paid. */
  outcome: {
    /** Heading of an underpaid invoice (default: `Part of the payment arrived`) */
    underpaidTitle: string;
    /** What arrived: `{received}`, `{total}` (default: `{received} of {total} received.`) */
    underpaidText: string;
    /** What is left: `{rest}`, `{network}` (default: `Send the rest, {rest}, from the same wallet on {network}.`) */
    underpaidRest: string;
    /** Until when: `{merchant}`, `{date}` */
    underpaidNote: string;
    /**
     * Instead of what is left and until when, once the rest can no longer be paid: its time is over, or the invoice
     * takes no more transactions (default: `The rest of this invoice can no longer be paid here.`)
     */
    underpaidClosed: string;
    /**
     * With it, from when to ask the merchant for what arrived: `{date}`, `{merchant}` (default: `To get back what
     * arrived, contact {merchant} after {date}, with the transaction hash from your wallet.`)
     */
    underpaidClosedRefund: string;
    /**
     * Instead of them, while the method of the rest is not offered, which the seller can change at any time:
     * `{merchant}` (default: `The rest of this invoice can't be paid here right now. To pay it later or to get back
     * what arrived, contact {merchant} with the transaction hash from your wallet.`)
     */
    underpaidNotNow: string;
    /**
     * In an asset that moves against the invoice currency, once the rate ended: `{merchant}` (default: `The rate of this
     * invoice has ended, so a rest paid now is recorded and waits for {merchant} to decide what happens to it.`)
     */
    underpaidRateEnded: string;
    /**
     * The first wallet failed the wallet check at the quote of the rest: `{merchant}` (default: `This wallet did not pass
     * the wallet check, so it cannot pay the rest. Contact {merchant}.`)
     */
    underpaidBlocked: string;
    /**
     * Instead of paying the rest when another wallet than the one that paid first is connected, or Quasar refused the
     * rest from it (`payer_mismatch`): `{wallet}`, the first wallet's short address (default: `Only the wallet that paid
     * first, {wallet}, can pay the rest. Connect that wallet to pay it.`)
     */
    payRestFirstWallet: string;
    /** Button that pays the rest (default: `Pay the rest`) */
    payRest: string;
    /** Heading of a payment under review: `{merchant}` (default: `Payment recorded, waiting for {merchant}`) */
    reviewTitle: string;
    /**
     * Reason `screening`, also while the reason is unknown or not read yet: `{merchant}` (default: `The payment is
     * recorded and waits for {merchant} to decide what happens to it.`)
     */
    reviewScreening: string;
    /** Reason `late`: `{merchant}` */
    reviewLate: string;
    /** Reason `overpaid`: `{merchant}` */
    reviewOverpaid: string;
    /**
     * Reason `quote_expired`: `{merchant}` (default: `The payment arrived after the price lock ran out. It is recorded
     * and waits for {merchant} to decide what happens to it.`)
     */
    reviewQuoteExpired: string;
    /**
     * Reason `unverified_arrival`, coin a contract sent to the invoice's own address inside its own call: `{merchant}`
     * (default: `The money reached the address of this invoice, but it cannot be confirmed automatically. It is
     * recorded and waits for {merchant} to check it.`)
     */
    reviewUnverifiedArrival: string;
    /** Under it (default: `For questions, contact the seller with the transaction hash from your wallet.`) */
    reviewNote: string;
    /** Heading of a refunded invoice (default: `Refunded`) */
    refundedTitle: string;
    /** Its text: `{merchant}`, `{amount}`, `{currency}` (default: `{merchant} refunded this invoice: {amount} {currency}.`) */
    refundedText: string;
    /** Heading of an expired invoice (default: `This invoice has expired`) */
    expiredTitle: string;
    /** Its text when nothing arrived: `{date}`, `{merchant}` */
    expiredText: string;
    /** Its text when part of the payment arrived before it expired: `{date}`, `{amount}` with its symbol (default: `It was payable until {date}. Part of the payment arrived: {amount}.`) */
    expiredPartText: string;
    /** The same without the amount, when no locked quote tells its token: `{date}` (default: `It was payable until {date}. Part of the payment arrived.`) */
    expiredPartNoAmount: string;
    /** The seller closed an invoice that received part of its payment: `{merchant}`, `{amount}`. */
    closedPartText: string;
    /**
     * Under it: `{merchant}` (default: `To get it back, contact {merchant} with the transaction hash from your
     * wallet.`)
     */
    expiredPartRefund: string;
    /** Under it */
    expiredNote: string;
    /**
     * Under a payment on its way to an invoice that has expired (the confirm step), and instead of `expiredText` and
     * `expiredNote` once this page no longer follows it: `{merchant}`. Quasar records a payment that arrives after the
     * invoice closed for the seller to review (default: `The invoice closed before your payment was confirmed. If it
     * arrives, it is recorded and shown to {merchant}, who decides what happens to it. For questions, contact
     * {merchant} with the transaction hash from your wallet.`)
     */
    expiredWhileConfirming: string;
    /**
     * Instead of `expiredText` and `expiredNote` when the invoice expired after the checkout showed a QR code, which
     * the buyer may have paid with from a phone: `{merchant}` (default: `If you paid with the QR code, the money went
     * to {merchant}, who decides what happens to it. For questions, contact {merchant} with the transaction hash from
     * your wallet.`)
     */
    expiredAfterQr: string;
    /**
     * Instead of `expiredText` and `expiredNote` when the invoice expired after Quasar could not confirm a payment it
     * still reads again (not found, no receipt in time, replaced: the checkout store's `error.rechecked`), or while it
     * reports a payment it reads again, which may still arrive: `{merchant}`. Quasar reads such a payment again for up
     * to 24 hours after it learned of it (default: `Your payment could not be confirmed yet. Check your wallet: if the
     * payment left it, Quasar checks it again for 24 hours. If it arrives, it is recorded and shown to {merchant}, who
     * decides what happens to it. For questions, contact {merchant} with the transaction hash from your wallet.`)
     */
    expiredUnconfirmed: string;
    /**
     * Heading when Quasar could not confirm the payment on a payable invoice: it may still arrive, so the checkout offers
     * no payment (default: `We could not confirm your payment`)
     */
    unconfirmedTitle: string;
    /** Its text (default: `Check your wallet before paying again: your payment may still be on its way.`) */
    unconfirmedText: string;
    /**
     * Under it while Quasar still reads the payment again (the checkout store's `error.rechecked`): `{merchant}`.
     * Quasar reads such a payment again for up to 24 hours after it learned of it (default: `Quasar checks your payment
     * again for 24 hours. If it arrives, it is recorded and shown to {merchant}.`)
     */
    unconfirmedNote: string;
    /**
     * Under it instead of `unconfirmedNote` when Quasar does not read the payment again (a relay operation lost,
     * `transaction_failed`, a Quasar that does not say), and on the expired and cancelled outcomes after such a
     * payment, next to its transaction: `{merchant}` (default: `Quasar does not check this payment again. If it left
     * your wallet, contact {merchant} with the transaction hash.`)
     */
    unconfirmedContact: string;
    /**
     * Instead of `unconfirmedContact` when the checkout gave up sending Quasar a transaction the wallet sent (an hour
     * without an answer): `{merchant}` (default: `Quasar has no record of this payment. If it left your wallet, contact
     * {merchant} with the transaction hash.`)
     */
    unconfirmedNotReceived: string;
    /**
     * Instead of `unconfirmedContact` when Quasar closed the payment with no result on chain within 24 hours
     * (`unresolved_after_24h`), also on the pay and method steps: `{merchant}` (default: `Quasar did not find this
     * payment on the network within 24 hours and no longer checks it. If it left your wallet, contact {merchant} with
     * the transaction hash.`)
     */
    unconfirmedClosed: string;
    /**
     * Under it instead of `unconfirmedNote` while the checkout sends again a transaction the wallet sent, which Quasar
     * has not recorded yet (default: `This page keeps sending the transaction of your payment to Quasar. Keep it open
     * until the payment shows here.`)
     */
    unconfirmedRetrying: string;
    /**
     * Instead of `unconfirmedText` and `unconfirmedNote`, and on the expired and cancelled outcomes, next to its
     * transaction, when the page of another invoice handed the transaction over first (EVM invoices share the seller's
     * address, so anyone who saw the hash may have done so): Quasar recorded this invoice's claim and credits the
     * transaction to the invoice that the wallet that sent it confirmed, and the checkout offers no payment meanwhile:
     * `{merchant}` (default: `This transaction was handed over for another invoice first. Quasar credits it to the
     * invoice the wallet that sent it confirmed, and this page shows the result while it follows the payment. Do not pay
     * again; if your payment does not show here, contact {merchant} with the transaction hash.`)
     */
    unconfirmedTakenElsewhere: string;
    unconfirmedInvoiceFull: string;
    /**
     * Instead of `unconfirmedText` and `unconfirmedNote`, and on the expired and cancelled outcomes, next to its
     * transaction, when the network confirmed the payment but Quasar could not record it (`settlement_failed`) and
     * does not say that it still tries: the money reached the seller's address, so the checkout offers no payment:
     * `{merchant}` (default: `The network confirmed your payment, but Quasar has not recorded it. Do not pay again;
     * contact {merchant} with the transaction hash.`)
     */
    /**
     * Coin reached the invoice's own address inside a contract's call, which Quasar cannot confirm: the money arrived,
     * is recorded and waits for the seller to check it, and the buyer does not pay again.
     */
    unconfirmedArrivedUnverified: string;
    unconfirmedSettlementFailed: string;
    /**
     * Instead of `unconfirmedText` and `unconfirmedNote`, when the wallet used the number of the transaction for another one
     * Quasar could not find (`nonce_spent_unexplained`): money may have left the wallet, so the checkout offers no payment.
     * `{merchant}` (default: `Your wallet used the number of this transaction for another one, which Quasar could not find,
     * so money may have left your wallet. Do not pay again yet. If you sped it up, name its hash below; otherwise contact
     * {merchant} with this transaction hash.`)
     */
    unconfirmedNonceSpent: string;
    /**
     * A payment a tracker saw on the network that was not mined for a day, which Quasar reads hourly for a week and records if
     * it lands: `{merchant}` (default: `Quasar reads this payment for a week after it learned of it, and records it if it goes
     * through. Check your wallet; if it left and you need help, contact {merchant} with this transaction hash.`)
     */
    unconfirmedUnmined: string;
    /**
     * Instead of `unconfirmedSettlementFailed` while Quasar still settles the payment again daily (`rechecked`, for 30
     * days after it learned of it): `{merchant}` (default: `The network confirmed your payment, but Quasar has not
     * recorded it yet. Quasar tries again daily, for 30 days after it learned of the payment. Do not pay again; contact
     * {merchant} with the transaction hash.`)
     */
    unconfirmedSettlementRetrying: string;
    /**
     * On the expired and cancelled outcomes while this page follows a payment on its way (`followingUntil` of the
     * checkout store): `{time}` (default: `This page follows the payment until {time}. Later, reload it to see the
     * outcome.`)
     */
    followingUntil: string;
    /** Opens the field for the hash the wallet shows (default: `Does your wallet show another transaction?`) */
    nameHash: string;
    /** The name of that field (default: `Transaction hash`) */
    nameHashField: string;
    /** Its button (default: `Check this transaction`) */
    nameHashSend: string;
    /** The text is no transaction of the network of the payment (default: `This is not a transaction of this network.`) */
    nameHashInvalid: string;
    /** Quasar did not record it (default: `Quasar could not record this transaction. Contact the seller with its hash.`) */
    nameHashRefused: string;
    /**
     * The button that goes back to the payment once the buyer checked the wallet (default: `The payment did not leave
     * my wallet`)
     */
    unconfirmedPayAgain: string;
    /** Heading of a cancelled invoice (default: `This invoice was cancelled`) */
    cancelledTitle: string;
    /** Its text: `{merchant}` (default: `{merchant} cancelled it; nothing was charged.`) */
    cancelledText: string;
    /**
     * Instead of `cancelledText` while a payment may still arrive (on its way, not confirmed yet, read again by
     * Quasar), which Quasar records for the seller to review: `{merchant}` (default: `{merchant} cancelled it. If your
     * payment arrives, it is recorded and shown to {merchant}, who decides what happens to it. For questions, contact
     * {merchant} with the transaction hash from your wallet.`)
     */
    cancelledWhilePaying: string;
    /**
     * Instead of `cancelledText` when the invoice was cancelled after the checkout showed a QR code, which the buyer
     * may have paid with from a phone: `{merchant}` (default: `{merchant} cancelled it. If you paid with the QR code,
     * the money went to {merchant}, who decides what happens to it. For questions, contact {merchant} with the
     * transaction hash from your wallet.`)
     */
    cancelledAfterQr: string;
    /**
     * On an expired or a cancelled invoice while the wallet still asks for its payment, and on a corrected one whose new
     * invoice takes no payment any more (default: `Your wallet still asks for the payment of this invoice. Reject that
     * request.`)
     */
    requestWaits: string;
    /** Heading of a corrected invoice: `{merchant}` (default: `{merchant} corrected this invoice`) */
    replacedTitle: string;
    /** Its text: `{number}` of the new invoice (default: `{number} replaces it. This invoice can no longer be paid.`) */
    replacedText: string;
    /**
     * Under it, for whoever paid the invoice while it was being corrected: `{merchant}`, `{number}` of the new invoice
     * (default: `Already paid? The payment did not move to {number}: {merchant} sees it and decides what happens to it.
     * Contact {merchant} before you pay again.`)
     */
    replacedPaid: string;
    /**
     * In its place once the new invoice is paid, for a buyer who opens the link of the old one: `{number}` of the new one
     * (default: `{number} is paid, so there is nothing left to pay.`)
     */
    replacedSettled: string;
    /**
     * On a corrected invoice while the wallet still asks for its payment and the new one can be paid: `{number}` of the
     * new one (default: `Your wallet still asks for the payment of this invoice. Reject that request before you pay
     * {number}.`)
     */
    replacedAsked: string;
    /**
     * Over every step of the new invoice, opened from the corrected one while the wallet still asks for the payment of that one:
     * `{number}` of the corrected one (default: `Your wallet still asks for the payment of {number}, which this invoice
     * replaces. Reject that request.`)
     */
    replacesAsked: string;
    /**
     * There too, for a payment of the corrected invoice that was sent, or that a phone may have made with its QR code: `{number}`
     * of the corrected one, `{merchant}` (default: `Already paid {number}? The payment did not move to this invoice: {merchant}
     * sees it and decides what happens to it.`)
     */
    replacesPaid: string;
    /** After it, while the new invoice can be paid: `{merchant}` (default: `Contact {merchant} before you pay again.`) */
    replacesPaidContact: string;
    /** Opens the new invoice: `{number}` (default: `Open {number}`) */
    openReplacement: string;
    /** Heading when the wallet check refused the payer (default: `This wallet can't pay this invoice`) */
    blockedTitle: string;
    /**
     * Its text: `{merchant}`, whom the buyer writes to for a person to look at the check. It says nothing of another
     * wallet: whoever a sanctions list names is told no way round it
     */
    blockedText: string;
    /**
     * Button that connects another wallet, where the seller named the wallet that pays and it is another one
     * (`payer_not_expected`); never after a check that did not pass (default: `Use another wallet`)
     */
    useAnotherWallet: string;
    /** Contacts the seller: `{merchant}` (default: `Contact {merchant}`) */
    contact: string;
    /** Subject of the email to the seller: `{number}` (default: `Invoice {number}`) */
    contactSubject: string;
  };
  /** The question when the buyer closes the checkout before a transaction is sent. */
  leave: {
    /** Heading (default: `Leave the checkout?`) */
    title: string;
    /** Its text: `{date}` */
    text: string;
    /** Its text without a deadline */
    textNoDate: string;
    /** About the locked price (default: `The locked price is not kept; you get a new one when you come back.`) */
    price: string;
    /** Keeps the checkout open (default: `Stay and pay`) */
    stay: string;
    /** Closes it (default: `Leave`) */
    leave: string;
  };
  /** The order panel: the seller, the deadline, the lines and the total. */
  summary: {
    /** Badge of a test invoice (default: `Test`) */
    test: string;
    /** Accessible description of the test badge */
    testHint: string;
    /** Button that shows the seller details (default: `Seller details`) */
    sellerDetails: string;
    /** Company number of the seller (default: `Company number`) */
    registration: string;
    /** Tax number of the seller (default: `VAT ID`) */
    taxId: string;
    /** Link to the merchant's terms (default: `Terms`) */
    terms: string;
    /** Link to the merchant's refund policy (default: `Refund policy`) */
    refundPolicy: string;
    /** Link to the merchant's privacy notice (default: `Privacy`) */
    privacy: string;
    /** Above the countdown, which also shows while the payment confirms (default: `Payment deadline`) */
    payWithin: string;
    /**
     * Instead of it once the rest of an underpaid invoice cannot be paid: the time still runs until the invoice closes
     * (default: `Invoice closes`)
     */
    refundAfter: string;
    /** Under the countdown; `{date}` is the deadline (default: `until {date}`) */
    until: string;
    /** Announced 10 and 5 minutes before the deadline; `{minutes}` (default: `{minutes} minutes left to pay`) */
    minutesLeft: string;
    /** Announced a minute before the deadline (default: `1 minute left to pay`) */
    oneMinuteLeft: string;
    /** Label of the invoice number (default: `Invoice`) */
    invoice: string;
    /** Quantity and unit price of a line: `{quantity}`, `{price}` (default: `{quantity} × {price}`) */
    quantity: string;
    /** Sum of the lines before tax (default: `Subtotal`) */
    subtotal: string;
    /** Tax row; `{rate}` is the rate when all lines share one (default: `VAT {rate}%`) */
    taxRate: string;
    /** Tax row when the lines have different rates (default: `VAT`) */
    tax: string;
    /** Total row (default: `Total`) */
    total: string;
    /** Under the order (default: `Powered by TUWA Quasar`) */
    poweredBy: string;
    /** Before the seller's support email (default: `Help`) */
    help: string;
    /**
     * On a phone: the number of lines and the tax; `{count}`, `{tax}` (default: `{count} items · incl. VAT {tax}`).
     * Used when the plural rule of the language does not pick `one` for the count.
     */
    compact: string;
    /**
     * On a phone, when the plural rule of the language picks `one` for the number of lines (1; in Ukrainian
     * also 21, 31…); `{count}`, `{tax}` (default: `{count} item · incl. VAT {tax}`)
     */
    compactOne: string;
    /** On a phone, for an invoice without tax; `{count}` (default: `{count} items`). Picked as `compact` is. */
    compactNoTax: string;
    /** On a phone, for an invoice without tax, as `compactOne` is picked; `{count}` (default: `{count} item`) */
    compactNoTaxOne: string;
    /** On a phone: button that shows the order (default: `Details`) */
    showOrder: string;
  };
  /** A refund the merchant sends from a wallet (`RefundButton`). */
  refund: {
    /** The button that opens the refund (default: `Refund`) */
    button: string;
    /** Title of the window; `{invoice}` is the invoice number (default: `Refund {invoice}`) */
    title: string;
    /** Heading of the amount step (default: `What to refund`) */
    amountTitle: string;
    /** Option: an amount of the invoice currency (default: `An amount`) */
    modeFiat: string;
    /** Under that option; `{currency}` (default: `In {currency}, converted at the rate of now`) */
    modeFiatText: string;
    /** Option: the tokens the payment brought (default: `Everything received`) */
    modeExact: string;
    /** Under that option (default: `The tokens the payment brought, as they are`) */
    modeExactText: string;
    /** Label of the amount; `{currency}` (default: `Amount, {currency}`) */
    amount: string;
    /** Under the amount; `{amount}` is what is left to refund (default: `Up to {amount}`) */
    amountHint: string;
    /** Label of the reason (default: `Reason (optional)`) */
    reason: string;
    /** Button of the amount step (default: `Continue`) */
    continue: string;
    /** Heading when the price moved since the payment (default: `The price has moved`) */
    movedTitle: string;
    /** Why this amount takes another number of tokens: `{symbol}` */
    movedText: string;
    /** Row of what the refund sends (default: `This refund sends`) */
    movedSend: string;
    /** Row of the amount at the rate of the payment (default: `At the rate of the payment`) */
    movedAtPayment: string;
    /** Row of what the payment brought (default: `The payment brought`) */
    movedReceived: string;
    /** How to return the tokens as they came: `{exact}`, the name of that choice */
    movedExact: string;
    /** Goes on with the amount (default: `Continue with this amount`) */
    movedContinue: string;
    /** Goes back to the amount (default: `Back`) */
    movedBack: string;
    /** Heading when Quasar asks where the refund goes before it prepares it (default: `Where the refund goes`) */
    askTitle: string;
    /**
     * Why it asks: `sender_is_contract` (default: `This payment came from a contract (a pool, a router or an exchange),
     * not from a wallet. A refund sent back to it may be lost: ask the buyer for an address and enter it.`)
     */
    askContract: string;
    /**
     * Why it asks: `several_senders` (default: `This payment came from several addresses, and Quasar cannot tell which
     * of them is the buyer's. A refund goes to one address only: ask the buyer where to send it.`)
     */
    askSeveral: string;
    /**
     * Under the list of those addresses, where a refund may be of a part (default: `If the buyer wants it back on several
     * addresses, send a separate refund to each.`)
     */
    askSplit: string;
    /** Under an address of the list; `{amount}`, such as `30.00 USDC` (default: `sent {amount}`) */
    askSent: string;
    /** Under a contract of the list, which cannot be chosen (default: `a contract: a refund sent back to it may be lost`) */
    askSentByContract: string;
    /** The choice of the list that opens the field for an address (default: `Another address`) */
    askAnother: string;
    /** After the list, when more addresses paid than Quasar names; `{count}` (default: `and {count} more`) */
    askMore: string;
    /**
     * Why it asks, for a reason this version of the package does not know (default: `Quasar needs to know where this
     * refund goes: ask the buyer for an address and enter it.`)
     */
    askUnknown: string;
    /** Row of the contract that sent the payment (default: `Sent from`) */
    askSender: string;
    /** Label of the address the merchant names (default: `Refund address`) */
    askAddress: string;
    /**
     * Why it asks: `special_measure`; `{institution}`, twice (default: `TUWA attributes this address to {institution},
     * which is under a FinCEN special measure. It is the institution's own wallet: a refund sent there may not reach
     * the buyer. Ask the buyer for another address, or confirm the refund to this one. The order bars a US financial
     * institution from sending funds to {institution} and from receiving funds from it. FinCEN has explained how such
     * an institution returns funds it has already received: if you are one, ask your lawyer before you send this
     * refund, to this address or to another.`)
     */
    askMeasure: string;
    /**
     * The same when Quasar names no institution (default: `TUWA attributes the refund address to an institution under a
     * FinCEN special measure: name another address, or confirm the refund to this one.`)
     */
    askMeasureUnnamed: string;
    /**
     * Why it asks: `merchant_list`, also beside a special measure (default: `This address is on your list of addresses
     * you do not accept money from. Name another address, or confirm the refund to this one.`)
     */
    askOwnList: string;
    /** The box that confirms the refund to the address Quasar asks about (default: `Refund to this address`) */
    askConfirm: string;
    /** Under that address; `{day}`, a date such as `Dec 1, 2026` (default: `on your list since {day}`) */
    askListedSince: string;
    /** While Quasar prepares the refund (default: `Asking Quasar to prepare the refund…`) */
    requesting: string;
    /** Heading of the wallet step (default: `Connect a wallet`) */
    connectTitle: string;
    /** Text of the wallet step; `{network}`, `{symbol}` (default: `The refund goes out on {network}, the network of the payment. Any wallet that holds {symbol} there can send it.`) */
    connectText: string;
    /** Text of the wallet step when this browser already sent a transfer for this refund that Quasar has not recorded yet (default: `A transfer for this refund was already sent from this browser, but Quasar has not recorded its transaction yet. Connect a wallet to send this transaction to Quasar: no second transfer is sent.`) */
    connectHandOverText: string;
    /** Button of the wallet step (default: `Connect wallet`) */
    connect: string;
    /** The page cannot connect a wallet (default: `This page can't connect a wallet. Send the refund from your wallet, then record it.`) */
    connectUnavailable: string;
    /** Heading of the confirm step (default: `Confirm the refund`) */
    confirmTitle: string;
    /** Row: what is sent (default: `Send`) */
    send: string;
    /** Its value; `{amount}`, `{network}` (default: `{amount} on {network}`) */
    /** Row: the recipient (default: `To`) */
    to: string;
    /** After the recipient (default: `the payer`) */
    thePayer: string;
    /** After the recipient of the refund of an unmatched transfer (default: `the sender of this transfer`) */
    theSender: string;
    /**
     * After a recipient the merchant named when Quasar asked where the refund goes (default: `the address you named`)
     */
    theNamed: string;
    /** Row: the sending wallet (default: `From`) */
    from: string;
    /** Under the sending wallet; `{amount}` (default: `Holds {amount}`) */
    balance: string;
    /** Row: the network fee (default: `Network fee`) */
    networkFee: string;
    /** Its value; `{amount}` (default: `≈ {amount} · from your wallet`) */
    feeEstimate: string;
    /** Button that sends the refund (default: `Send refund`) */
    sendRefund: string;
    /** Button when the wallet is on another network; `{network}` (default: `Switch to {network}`) */
    switchTo: string;
    /** While the wallet asks; `{wallet}` (default: `Confirm in {wallet}`) */
    walletTitle: string;
    /** Under it; `{amount}`, `{network}` (default: `Confirm the transfer of {amount} on {network}.`) */
    walletText: string;
    /** While the wallet switches network; `{wallet}` (default: `Approve the switch in {wallet}`) */
    switchTitle: string;
    /** While the window sends the transaction of the refund to Quasar (default: `Sending the transaction to Quasar…`) */
    submitting: string;
    /** Heading while the network confirms it (default: `On its way`) */
    onItsWay: string;
    /** Row: status (default: `Status`) */
    status: string;
    /** Status: pending (default: `Pending`) */
    pending: string;
    /** Row: the transaction (default: `Transaction`) */
    transaction: string;
    /** Row: the network (default: `Network`) */
    network: string;
    /** Its value; `{network}` (default: `{network} · waiting for confirmation`) */
    waiting: string;
    /** Note while it is confirmed (default: `You can close this window: the invoice shows how the refund goes.`) */
    canClose: string;
    /** Heading once confirmed (default: `Refunded`) */
    refunded: string;
    /** Row: the credit note (default: `Credit note`) */
    creditNote: string;
    /** Button that closes the window once refunded (default: `Done`) */
    done: string;
    /** Heading when the transaction failed (default: `The refund failed`) */
    /** Under the heading when part of the refund reached the buyer: asking again sends only what is missing. */
    failedShort: string;
    failedTitle: string;
    /** Heading when the merchant took the refund back before it was sent (default: `You took the refund back`). */
    failedWithdrawnTitle: string;
    /** Heading when the merchant cancelled the refund in the wallet (default: `You cancelled the refund`). */
    failedCancelledTitle: string;
    /** The refund's own transaction cannot settle it (`over_limit`, `tx_of_another_refund`). */
    failedByHand: string;
    /** Under it; `{network}` (default: `The transaction failed on {network}; only the network fee was spent. Send the refund again.`) */
    failedText: string;
    /** Why it failed: `refund_from_buyer` (the wallet it goes to, or one that paid, sent it). */
    failedFromBuyer: string;
    /** Why it failed: `transaction_failed` (not found in time, or replaced). */
    failedNotFound: string;
    /** Why it failed: `dropped` (not on the network). */
    failedDropped: string;
    /** Why it failed: `too_early` (older than the payment). */
    failedTooEarly: string;
    /** Why it failed: `no_matching_transfer` (it sent nothing to the recipient). */
    failedNoTransfer: string;
    /** Warning shown before retrying a failed refund whose earlier transaction may still have reached the buyer (default: `This refund may have reached the buyer. If the first refund did reach the buyer, a new one refunds them twice. Check your wallet before you confirm.`) */
    failedMayHaveLandedWarning: string;
    /** Under the heading of a refund taken back before it was sent: the status `withdrawn`, or the failure reason `withdrawn` of an engine without that status. */
    failedWithdrawn: string;
    /** Why it failed: `cancelled` (cancelled in the wallet, in a block not final yet: a reorganization may bring it back). */
    failedCancelling: string;
    /** Why it failed: `cancelled_final` (cancelled in the wallet, in a final block: nothing can arrive). */
    failedCancelled: string;
    /** Why it failed: `resend_confirmed` (the merchant confirmed that it did not leave the wallet). */
    failedResendConfirmed: string;
    /**
     * After the failure of an unmatched transfer's refund (default: `The transfer still waits for its refund. Close
     * this window: its row says what to do next.`)
     */
    failedUnmatchedNote: string;
    /** Heading of a refund the wallet did not send (default: `Not sent`) */
    notSent: string;
    /** The heading over `askedBefore`. */
    askedBeforeTitle: string;
    /** A wallet was asked by a tab that is gone, and nobody knows what came of it: under it stand `sendRefund` and `record`. */
    askedBefore: string;
    /** The heading over `found`. */
    foundTitle: string;
    /**
     * That wallet did send it: Quasar found the transfer on the network, which may be of this refund or of another one of the
     * invoice. Under it stand `record`, which records it at once, and `foundOther`.
     */
    found: string;
    /** The merchant's word that opens `sendRefund` again beside `found`. */
    foundOther: string;
    /**
     * On the refund that is on its way or done: a wallet was asked before to send one for the same invoice, nobody saw it
     * answer, and that request may be open still.
     */
    otherRequest: string;
    /** The wallet holds too little; `{symbol}`, `{address}`, `{balance}` (default: `Not enough {symbol} on {address}: it holds {balance}.`) */
    notEnough: string;
    /** The merchant declined in the wallet; `{wallet}` (default: `You declined the request in {wallet}.`) */
    declined: string;
    /** The wallet cannot send it; `{wallet}` (default: `{wallet} can't send this refund.`) */
    unsupported: string;
    /** The wallet sent it on another network; `{wallet}`, `{network}` (default: `{wallet} is on another network, so nothing was sent. Switch it to {network} and send again.`) */
    wrongNetwork: string;
    /** The wallet failed (default: `The wallet did not send the refund. Try again.`) */
    failed: string;
    /** Quasar does not know the payer (default: `The payer's wallet is not known, so this refund can't be sent from here.`) */
    noRecipient: string;
    /** Quasar did not answer: the window sent nothing (default: `Quasar does not answer, so nothing was sent. Try again in a moment.`) */
    unreachable: string;
    /** Refused: `amount_exceeds_refundable` (default: `The amount is more than what is left to refund.`) */
    refusedAmount: string;
    /** Refused: the payment cannot be refunded any more (default: `This payment cannot be refunded any more.`) */
    refusedNotRefundable: string;
    /** Refused: `review_refund_must_be_whole` (default: `A payment under review is refunded whole.`) */
    refusedWhole: string;
    /** Refused: `exact_refund_needs_whole_invoice` (default: `Part of this payment went back already, so the rest is refunded as an amount.`) */
    refusedExact: string;
    /** Refused: `sender_blocked` (default: `A compliance check blocks the wallet to refund. Nothing can be sent to it.`) */
    refusedBlocked: string;
    /** Refused: `sender_sanctioned`, a wallet that sent the money is on a sanctions list (default: `A wallet that sent this money is on a sanctions list. While it is on the list, no refund of this money goes through Quasar, to that wallet or to any other. If US sanctions bind you, for example as a US company or a US citizen, the law may require you to block these funds and report them to OFAC, the sanctions office of the US Treasury, within 10 business days. The 10 business days may have started before today. Ask your lawyer what to do with them.`) */
    refusedSanctioned: string;
    /** Refused: `screening_unavailable` (default: `The compliance check of the wallet did not answer. Nothing was sent. Try again in a moment.`) */
    refusedScreening: string;
    /** Refused: `refund_not_waiting` (default: `This refund no longer waits for a transaction. Nothing was sent.`) */
    refusedNotWaiting: string;
    /** Refused: `refund_may_have_landed` (default: `An earlier transaction of this refund may have gone through. Check it before asking again.`) */
    refusedMayHaveLanded: string;
    /** Refused: the price cannot be read now (default: `The price cannot be read right now. Try again in a moment.`) */
    refusedPrice: string;
    /**
     * Refused: nothing prices the payment method, or the app has no RPC of the network its price is read on, so another
     * try changes nothing (`method_not_priced`, `price_no_rpc`). `{exact}` is the choice that needs no price
     */
    refusedNoPrice: string;
    /** Refused: `mainnet_disabled_on_node` (default: `This node accepts test networks only.`) */
    refusedTestOnly: string;
    /** Refused: `refund_destination_invalid` (default: `This is not an address of the network of the payment.`) */
    refusedAddress: string;
    /** Refused: `chain_unavailable` (default: `The network could not be read. Try again later.`) */
    refusedNetwork: string;
    /** Refused for a reason this package does not name (default: `Quasar refused this refund. Nothing was sent.`) */
    refusedOther: string;
    /** A refund on its way for a while (default: `Quasar has not seen this transaction land yet. If your wallet shows another hash, because it was sped up or cancelled there, record that one.`) */
    slowNote: string;
    /** Under a refusal: nothing went out (default: `Nothing was sent: the refund waits for its transaction.`) */
    nothingSent: string;
    /**
     * The wallet sent it, and Quasar has not recorded its transaction yet (default: `The refund was sent, but Quasar has not
     * recorded its transaction yet. Send the transaction to Quasar again: the refund is not sent twice.`)
     */
    notHandedOver: string;
    /** Title of a refund its wallet sent and Quasar has not recorded yet, in any window that holds its transaction (default: `Refund sent`) */
    sentTitle: string;
    /** Under `sentTitle` and the hash of a refund transaction Quasar refused: the money left the wallet all the same. */
    sentRefused: string;
    /** Button that sends the transaction to Quasar again (default: `Send to Quasar again`) */
    handOver: string;
    /** Button of the other way: record a refund sent elsewhere (default: `Record refund`) */
    record: string;
    /** Note of that button (default: `Sent it another way? Record the refund with its transaction: Quasar checks it on-chain.`) */
    recordHint: string;
    /** Button on the failed step to record the transaction that paid this failed refund (default: `Record the transaction that paid it`) */
    recordFailed: string;
    /** Note under that button on the failed step (default: `Already reached the buyer or replaced in your wallet? Record the transaction on the invoice card.`) */
    recordFailedHint: string;
    /** Button that closes the window (default: `Close`) */
    close: string;
    /** Title of the transaction in Pulsar; `{invoice}` (default: `Refund of {invoice}`) */
    txTitle: string;
    /** Its description; `{amount}` (default: `{amount} to the payer`) */
    txDescription: string;
    /** Its description for the refund of an unmatched transfer; `{amount}` (default: `{amount} to the sender of the transfer`) */
    txDescriptionSender: string;
    /**
     * Its description for a refund to an address the merchant named; `{amount}` (default: `{amount} to the address you
     * named`)
     */
    txDescriptionNamed: string;
  };
};
