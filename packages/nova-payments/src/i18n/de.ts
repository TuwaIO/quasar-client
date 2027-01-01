import type { NovaPaymentsLabels } from './types';

/**
 * The German labels of Nova Payments, loaded on demand by `loadLabels`; the terms follow the Quasar documents
 * (Rechnung, Quittung, Verkäufer). Native speakers review the translations before the stable release.
 */
export const deLabels: NovaPaymentsLabels = {
  common: {
    close: 'Schließen',
    retry: 'Erneut versuchen',
    loading: 'Der Checkout wird geladen…',
    dialogTitle: 'An {merchant} zahlen',
  },
  error: {
    title: 'Der Checkout kann nicht geöffnet werden',
    notFound: 'Dieser Zahlungslink ist falsch oder funktioniert nicht mehr. Bitten Sie den Verkäufer um einen neuen.',
    generic: 'Etwas ist schiefgelaufen. Versuchen Sie es gleich noch einmal.',
    checkoutPaused:
      'Diese Seite kann gerade keine neue Zahlung starten. Versuchen Sie es später erneut oder wenden Sie sich an {merchant}.',
  },
  steps: {
    details: 'Angaben',
    method: 'Methode',
    pay: 'Zahlen',
    confirm: 'Bestätigung',
    progress: 'Schritt {current} von {total}: {name}',
    label: 'Zahlungsschritte',
  },
  language: {
    button: 'Sprache: {language}',
    title: 'Sprache',
    note: 'Auch Ihre Rechnung und Quittung erscheinen in dieser Sprache.',
    noteAfterPaid: 'Ihre Quittung bleibt in der Sprache, in der sie ausgestellt wurde.',
  },
  method: {
    title: 'Zahlungsart wählen',
    subtitle: 'Wenn Sie fortfahren, wird der Preis für {minutes} Minuten festgelegt.',
    token: 'Token',
    networks: '{count} Netzwerke',
    network: '{symbol}-Netzwerk',
    yourWallet: 'Ihr Wallet',
    popular: 'Beliebt',
    noGasFee: 'Keine Gasgebühr',
    buyerPaysGas: 'Sie zahlen die Netzwerkgebühr',
    discount: '−{percent} %',
    markup: '+{percent} %',
    payWith: 'Zahlen mit',
    wallet: 'Wallet',
    walletHint: 'MetaMask, Rabby, Phantom…',
    qr: 'QR-Code',
    qrHint: 'Wallet auf dem Smartphone',
    continue: 'Weiter',
    quoting: 'Preis wird ermittelt…',
    agreeBoth: 'Wenn Sie fortfahren, stimmen Sie den {terms} und der {refundPolicy} des Verkäufers zu.',
    agreeOne: 'Wenn Sie fortfahren, stimmen Sie den Bedingungen des Verkäufers zu: {link}.',
    consentRequired: 'Zum Fortfahren erforderlich.',
    noMethods: 'Diese Rechnung kann derzeit mit keiner Methode bezahlt werden. Wenden Sie sich an den Verkäufer.',
    methodUnavailable: 'Diese Seite kann diese Methode nicht annehmen. Wählen Sie eine andere.',
    tooManyPayers:
      'Zu viele Wallets haben versucht, diese Rechnung zu bezahlen. Bitten Sie {merchant} um einen neuen Zahlungslink.',
    tooManyPayments: 'Diese Rechnung kann hier keine Zahlung mehr annehmen. Wenden Sie sich an {merchant}.',
    nativeFromSmartWallet: 'Eine Smart Wallet kann nicht mit diesem Coin bezahlen: Wählen Sie einen Token.',
    payerNotExpected:
      'Der Verkäufer möchte, dass diese Rechnung von einem anderen Wallet bezahlt wird. Verbinden Sie das gewünschte Wallet.',
    payerIsRecipient: 'Dieses Wallet empfängt die Zahlung für diese Rechnung. Zahlen Sie mit einem anderen Wallet.',
    rateLimited: 'Zu viele Versuche. Warten Sie eine Minute und versuchen Sie es erneut.',
    paymentFailed:
      'Die Zahlung ist fehlgeschlagen. Nur die Netzwerkgebühr wurde verbraucht; die Rechnung bleibt offen.',
    restSameMethod: 'Der Rest wird im selben Token und im selben Netzwerk bezahlt wie der erste Teil.',
    priceUnavailable:
      'Der Preis dieser Methode kann gerade nicht ermittelt werden. Wählen Sie eine andere Methode oder versuchen Sie es in einer Minute erneut.',
    noBrowserWallet:
      'In diesem Browser ist kein Wallet verfügbar. Kopieren Sie den Zahlungslink und öffnen Sie ihn im Browser Ihrer Wallet-App.',
    noBrowserWalletNoLink:
      'In diesem Browser ist kein Wallet verfügbar. Öffnen Sie diese Seite im Browser Ihrer Wallet-App.',
  },
  buyer: {
    title: 'Ihre Angaben',
    subtitle: 'Der Verkäufer benötigt sie für die Rechnung und die Quittung.',
    email: 'E-Mail',
    name: 'Name',
    companyName: 'Unternehmen',
    addressLine1: 'Adresse',
    addressLine2: 'Adresse, Zeile 2',
    postalCode: 'Postleitzahl',
    city: 'Stadt',
    country: 'Land',
    chooseCountry: 'Land wählen',
    taxId: 'USt-IdNr. oder Steuernummer',
    taxIdHintUs: 'Ihre EIN, falls vorhanden. Geben Sie nie eine Sozialversicherungsnummer (SSN) ein.',
    registrationNumber: 'Registernummer',
    optional: 'optional',
    companyInvoice: 'Ich benötige eine Rechnung für mein Unternehmen',
    required: 'Pflichtfeld',
    invalidEmail: 'Geben Sie eine E-Mail-Adresse wie name@example.com ein',
    invalidCountry: 'Wählen Sie ein Land aus der Liste',
    refused: 'Ihre Angaben konnten nicht gespeichert werden. Prüfen Sie sie und versuchen Sie es erneut.',
    continue: 'Weiter',
  },
  pay: {
    title: 'Zahlen',
    walletLine: '{address} · {network}',
    change: 'Wechseln',
    changeWallet: 'Wallet wechseln',
    youSend: 'Sie senden',
    youSendRest: 'Sie senden den Restbetrag',
    copyAmount: 'Betrag kopieren',
    copyAddress: 'Adresse kopieren',
    copied: 'Kopiert',
    onNetwork: 'im Netzwerk {network}',
    fiatValue: '= {amount} {currency}',
    priceLocked: 'Preis festgelegt für {time}',
    refreshPrice: 'Preis aktualisieren',
    priceEnding: 'Dieser Preis läuft in {time} ab. Beibehalten?',
    keepPrice: 'Preis beibehalten · +{minutes} Min.',
    priceExpired: 'Die Preisbindung ist abgelaufen.',
    newPrice: 'Neuen Preis abrufen',
    rate: 'Kurs',
    rateValue: '1 {symbol} = {price} {currency}',
    networkFee: 'Netzwerkgebühr',
    merchantPaysGas: '{merchant} zahlt · Sie signieren nur',
    gasEstimate: '≈ {amount} · aus Ihrem Wallet',
    gasFromWallet: 'Wird aus Ihrem Wallet bezahlt',
    to: 'An',
    invoiceTotal: 'Rechnungsbetrag',
    invoiceRest: 'Restbetrag der Rechnung',
    backFromRest: 'Zurück',
    payeeChecking: 'Empfangsadresse wird geprüft…',
    payeeRefusedTitle: 'Zahlung gestoppt',
    payeeRefused:
      'Die Empfangsadresse konnte nicht als Adresse von {merchant} bestätigt werden. Diese Seite zeigt sie deshalb nicht an und fordert Ihr Wallet nicht zur Zahlung auf. Es wurde nichts gesendet. Wählen Sie eine andere Methode oder wenden Sie sich an {merchant}.',
    restRateUntil:
      'Dieser Kurs gilt bis {time}. Eine spätere Zahlung wird erfasst und wartet darauf, dass {merchant} entscheidet, was damit geschieht.',
    restRateEnded:
      'Dieser Kurs wurde früher festgelegt, daher wird diese Zahlung erfasst; sie wartet darauf, dass {merchant} entscheidet, was damit geschieht.',
    restTimeLeft: 'Verbleibende Zeit zum Senden: {time}',
    transferFee: 'Token-Transfergebühr {percent} %',
    merchantReceives: '{merchant} erhält',
    transferFeeNote:
      'Der Smart Contract des Tokens behält bei jedem Transfer eine Gebühr ein. Deshalb senden Sie etwas mehr, damit die Rechnung vollständig bezahlt ist.',
    signToPay: 'Signieren und {amount} zahlen',
    payAmount: '{amount} zahlen',
    switchTo: 'Zu {network} wechseln',
    connect: 'Wallet verbinden',
    back: 'Zurück zu den Methoden',
    payWithGas: 'Stattdessen mit Gas zahlen',
    payGasless: '{merchant} das Gas zahlen lassen',
    disclaimer:
      'Zahlungen gehen direkt an {merchant} und können nicht rückgängig gemacht werden; Erstattungen kommen vom Verkäufer.',
    disclaimerScreening:
      '{merchant} prüft zahlende Wallets anhand von Sanktionslisten und, soweit verfügbar, anderen Risikosignalen.',
    wrongNetwork: 'Falsches Netzwerk',
    wrongNetworkText: 'Ihr Wallet ist im Netzwerk {current}. Diese Zahlung läuft über {network}.',
    switchHint: 'Ihr Wallet bittet Sie, den Wechsel zu bestätigen.',
    solanaNetwork: 'Über {network} zahlen',
    solanaNetworkText:
      'Solana-Wallets wählen ihr Netzwerk selbst: Stellen Sie Ihr Wallet vor der Zahlung auf {network} um.',
    solanaHintPhantom: 'In Phantom: „Wallet Settings › Developer Settings › Testnet Mode“, dann {network} einschalten.',
    solanaHintSolflare: 'In Solflare: Einstellungen › Allgemein › Netzwerk › {cluster}.',
    solanaHintOther: 'Wählen Sie das Netzwerk in den Einstellungen von {wallet}.',
    evmHintPhantom:
      'Schalten Sie in Phantom das Netzwerk unter „Wallet Settings › Active Networks“ ein. Für ein Testnetzwerk schalten Sie zusätzlich „Wallet Settings › Developer Settings › Testnet Mode“ ein und aktivieren Sie dort das Testnetzwerk.',
    notEnough: 'Nicht genug',
    walletHas: 'Ihr Wallet enthält {amount} im Netzwerk {network}',
    shortBy: 'Es fehlen {short} von {need}.',
    payFromBalance: 'Mit dem Guthaben dieses Wallets zahlen',
    youHave: 'Sie haben {amount}',
    topUp: 'Oder laden Sie {symbol} auf dieses Wallet und kommen Sie zurück:',
    getToken: '{symbol} besorgen',
    connectUnavailable: 'Diese Seite hat keine Wallet-Verbindung. Zahlen Sie stattdessen per QR-Code.',
    switchFailed: '{wallet} hat nicht zu {network} gewechselt. Wechseln Sie in der Wallet und versuchen Sie es erneut.',
    notAuthorized:
      '{wallet} hat dieses Konto hier nicht zugelassen. Prüfen Sie in {wallet}, ob dieses Konto mit dieser Website verbunden ist, und versuchen Sie es erneut.',
    walletFailed: '{wallet} hat die Anfrage nicht ausgeführt, und es wurde nichts gesendet. Versuchen Sie es erneut.',
    sentUnconfirmed:
      '{wallet} hat die Zahlung gesendet, sie ist aber noch nicht bestätigt. Zahlen Sie nicht erneut: Diese Seite aktualisiert sich, sobald sie eingeht.',
    declined: 'Sie haben die Anfrage in {wallet} abgelehnt.',
    tryAgain: 'Erneut versuchen',
    failed:
      'Die Zahlung ist im Netzwerk {network} fehlgeschlagen. Es wurde nur die Netzwerkgebühr verbraucht; die Rechnung bleibt offen.',
    outOfGas:
      'Der Transaktion ist das Gas ausgegangen: Das Wallet hat das Gaslimit zu niedrig angesetzt. Setzen Sie das Gaslimit im Wallet vor der nächsten Zahlung auf mindestens {gas}.',
    outOfGasUnknown:
      'Der Transaktion ist das Gas ausgegangen: Das Wallet hat das Gaslimit zu niedrig angesetzt. Erhöhen Sie das Gaslimit im Wallet vor der nächsten Zahlung.',
    failedExpired:
      'Die Transaktion wurde nicht rechtzeitig bestätigt und ist abgelaufen; es wurde nichts gesendet. Die Rechnung bleibt offen.',
    failedCancelled: 'Die Transaktion wurde im Wallet abgebrochen. Die Rechnung bleibt offen.',
    didNotGoThrough: 'Die Zahlung ist nicht durchgegangen. Die Rechnung bleibt offen.',
    mismatch:
      'Diese Transaktion bezahlt die Rechnung nicht. Wenn Geld Ihr Wallet verlassen hat, wenden Sie sich an {merchant}.',
    mismatchTakenElsewhere:
      'Diese Transaktion bezahlt eine andere Rechnung. Wenn es Ihre Zahlung für diese Rechnung war, wenden Sie sich mit dem Transaktions-Hash an {merchant}.',
    mismatchUnmatchedElsewhere:
      'Diese Transaktion ist einer anderen Rechnung zugeordnet; Quasar erfasst sie für {merchant} als Transfer, der die andere Rechnung nicht bezahlt hat. Für diese Rechnung zählt sie nicht. Um das Geld zurückzubekommen, oder wenn es Ihre Zahlung für diese Rechnung war, wenden Sie sich mit dem Transaktions-Hash an {merchant}.',
    mismatchOtherWallet:
      'Dieser Transfer kam von einem Wallet, das diese Rechnung nicht bestätigt hat, und bezahlt sie daher nicht. Wenn Geld Ihr Wallet verlassen hat, wenden Sie sich an {merchant}.',
    mismatchOtherWalletUnmatched:
      'Dieser Transfer kam von einem Wallet, das diese Rechnung nicht bestätigt hat, und bezahlt sie daher nicht. Quasar erfasst ihn für {merchant} als Transfer, der diese Rechnung nicht bezahlt hat; um das Geld zurückzubekommen, wenden Sie sich mit dem Transaktions-Hash an {merchant}. Sie können diese Rechnung weiterhin mit dem Wallet bezahlen, das sie bestätigt hat.',
    mismatchChargeUnmatched:
      'Diese Zahlung wurde zu einem früheren Preis dieser Rechnung gesendet und bezahlt sie daher nicht. Quasar erfasst die Zahlung für {merchant} als Transfer, der diese Rechnung nicht bezahlt hat; um das Geld zurückzubekommen, wenden Sie sich mit dem Transaktions-Hash an {merchant}. Sie können die Rechnung weiterhin bezahlen.',
    mismatchTooManyParts:
      'Diese Rechnung hat so viele Teilzahlungen erhalten, wie sie annimmt, daher bezahlt diese Überweisung sie nicht. Quasar erfasst die Überweisung für {merchant} als Transfer, der diese Rechnung nicht bezahlt hat; um das Geld zurückzubekommen, wenden Sie sich mit dem Transaktions-Hash an {merchant}. Senden Sie den gesamten Rest auf einmal.',
    mismatchNoReferenceUnmatched:
      'Diese Überweisung kam ohne die Solana-Pay-Referenz dieser Rechnung an, und ihr Betrag allein ordnet sie der Rechnung nicht zu, daher bezahlt sie die Rechnung nicht. Quasar erfasst die Überweisung für {merchant} als Transfer, der diese Rechnung nicht bezahlt hat; um das Geld zurückzubekommen, wenden Sie sich mit dem Transaktions-Hash an {merchant}. Sie können die Rechnung weiterhin bezahlen.',
    payAgain: 'Erneut zahlen',
    unsupported: '{wallet} kann diese Zahlung nicht ausführen.',
    wrongCluster:
      '{wallet} ist in einem anderen Netzwerk, daher wurde nichts bezahlt. Wechseln Sie zu {network} und zahlen Sie erneut.',
    screeningUnavailable: 'Die Wallet-Prüfung ist derzeit nicht verfügbar.',
    retryLater: 'In einer Minute erneut versuchen',
    noAnswer: 'Der Zahlungsserver hat nicht geantwortet. Prüfen Sie Ihre Verbindung und versuchen Sie es erneut.',
    txTitle: 'Überweisung an {merchant} gesendet',
    txTitlePending: 'Überweisung an {merchant} wird gesendet',
    txTitleFailed: 'Überweisung an {merchant} fehlgeschlagen',
    txTitleReplaced: 'Überweisung an {merchant} ersetzt',
    txDescription: '{amount} · {invoice}',
  },
  walletPrompt: {
    signIn: 'In {wallet} signieren',
    confirmIn: 'In {wallet} bestätigen',
    switchIn: 'Wechsel in {wallet} bestätigen',
    signText:
      'Signieren Sie den Transfer von {amount} an {merchant} im Netzwerk {network}. Kein Gas: {merchant} zahlt die Netzwerkgebühr.',
    confirmText: 'Bestätigen Sie den Transfer von {amount} an {merchant} im Netzwerk {network}.',
    check: 'Vor dem Signieren in {wallet} prüfen',
    amount: 'Betrag',
    to: 'An',
    network: 'Netzwerk',
    priceLocked: 'Preis festgelegt',
    notOpened: 'Das Wallet-Fenster hat sich nicht geöffnet?',
    tryAgain: 'Erneut versuchen',
    stillWaiting: 'Kein Fenster? Öffnen Sie {wallet}: Die Anfrage wartet dort.',
    cancel: 'Abbrechen',
    submitting: 'Transaktion wird an Quasar gesendet…',
  },
  payerProof: {
    title: 'Wallet bestätigen',
    text: 'Bestätigen Sie dieses Wallet: Das ist kostenlos und bewegt kein Geld.',
    summary: 'Was Sie signieren',
    invoice: 'Rechnung',
    merchant: 'Verkäufer',
    amount: 'Betrag',
    wallet: 'Wallet',
    site: 'Website',
    alreadyConfirmed:
      'Diese Rechnung wurde bereits von {wallet} bestätigt. Wechseln Sie in Ihrem Wallet zu diesem Konto, dann entfällt die Signatur.',
    why: 'Zahlungen von diesem Wallet zählen für diese Rechnung, sobald es signiert hat. Ihr Wallet zeigt eine Nachricht zum Signieren, keine Zahlung: keine Gebühr, nichts verlässt das Wallet.',
    passkey: '{wallet} fragt zum Signieren eventuell nach Ihrem Passkey oder Fingerabdruck.',
    confirm: 'In {wallet} bestätigen',
    waiting: 'Warten auf {wallet}…',
    note: 'Eine Signatur pro Wallet für diese Rechnung: Ein neuer Preis, Token oder ein neues Netzwerk braucht keine weitere.',
    noteSmart:
      'Eine Signatur pro Wallet für diese Rechnung: Ein neuer Preis oder Token braucht keine weitere; ein anderes Netzwerk braucht eine neue.',
    promptText:
      'Signieren Sie die Nachricht, die bestätigt, dass dieses Wallet die Rechnung {invoice} von {merchant} bezahlt. Das ist kostenlos und bewegt kein Geld.',
    promptPasskey:
      'Bestätigen Sie mit Ihrem Passkey in {wallet}. Damit wird die Nachricht signiert, die bestätigt, dass dieses Wallet die Rechnung {invoice} von {merchant} bezahlt; das ist kostenlos und bewegt kein Geld.',
    declined:
      'Sie haben die Signatur in {wallet} abgelehnt. Sie ist kostenlos und bewegt kein Geld: Signieren Sie, um mit diesem Wallet zu zahlen, oder wählen Sie ein anderes Wallet oder eine andere Methode.',
    unsupported:
      '{wallet} kann diese Bestätigung nicht signieren. Wählen Sie ein anderes Wallet oder eine andere Methode.',
    failed: '{wallet} hat die Bestätigung nicht signiert. Versuchen Sie es erneut.',
    invalid:
      'Die Signatur konnte nicht geprüft werden. Versuchen Sie es erneut oder zahlen Sie mit einem anderen Wallet.',
    unavailable:
      'Das Netzwerk kann die Signatur dieses Wallets gerade nicht prüfen. Versuchen Sie es in einer Minute erneut.',
    wrongNetwork: 'Wechseln Sie in {wallet} zu {network} und bestätigen Sie dann erneut.',
    tooManyWallets:
      'Zu viele Wallets haben diese Rechnung bestätigt. Zahlen Sie mit einem davon oder bitten Sie {merchant} um einen neuen Zahlungslink.',
    switchDeclined:
      'Sie haben den Wechsel zu {network} in {wallet} abgelehnt. Stimmen Sie zu, um diese Wallet zu bestätigen, oder wählen Sie eine andere Methode.',
    willSwitch:
      'Ihr Wallet ist auf {current}: Vor dem Signieren wechselt es zu {network}, und manche Wallets fragen zuerst um Erlaubnis.',
    confirmToPay: 'Wallet bestätigen, um zu zahlen',
    payNote:
      'Für die Zahlung mit diesem Wallet ist zuerst eine kostenlose Signatur nötig: Sie bestätigt, dass das Wallet diese Rechnung bezahlt, und bewegt kein Geld.',
    signInRequest: '{wallet} zeigt dies möglicherweise als Anmeldeanfrage für {site} an.',
  },
  qr: {
    solanaTitle: 'Mit einem Solana-Wallet scannen',
    solanaHint: 'Öffnen Sie Phantom, Solflare oder Backpack',
    restHint: 'Scannen Sie mit dem Wallet, das zuerst bezahlt hat: {wallet}.',
    scanStep: 'Code scannen (Solana Pay)',
    approveStep: 'Den unten stehenden Betrag bestätigen',
    solanaCode: 'QR-Code einer Solana-Pay-Anfrage über {amount}',
    waiting: 'Warten auf die Zahlung…',
    exchangeWarning:
      'Senden Sie von Ihrem eigenen Wallet, nicht von einer Börse: Eine Börse entfernt die Zahlungsreferenz, und die Zahlung würde auf eine manuelle Prüfung warten.',
    phantomScanNote:
      'Der Scanner von Phantom erkennt {symbol} auf {network} möglicherweise nicht. Um mit Phantom zu zahlen, öffnen Sie den Zahlungslink im Browser der Phantom-App.',
    openInWallet: 'In der Wallet-App öffnen',
    evmTitle: 'Mit der Wallet-App scannen',
    evmHint: 'MetaMask, Trust Wallet, Rainbow oder ein anderes Wallet auf Ihrem Telefon',
    evmScanStep: 'Scannen Sie den Code mit Ihrer Wallet-App',
    evmCode: 'QR-Code einer Zahlungsanforderung über {amount}',
    exchangeAllowed:
      'Diese Rechnung hat eine eigene Adresse: Sie können auch von einer Börse senden, genau den Betrag oben, in diesem Token, in diesem Netzwerk.',
    handoffTitle: 'Auf dem Smartphone zahlen',
    handoffHint:
      'Scannen Sie mit der Smartphone-Kamera: Dieser Checkout öffnet sich dort, und Sie zahlen mit Ihrem mobilen Wallet.',
    handoffCode: 'QR-Code, der diesen Checkout auf Ihrem Smartphone öffnet',
    handoffNote: 'Diese Seite verfolgt die Zahlung und zeigt die Quittung an, sobald sie eingeht.',
    copyLink: 'Link kopieren',
    handoffMobileTitle: 'In Ihrer Wallet-App öffnen',
    handoffMobileHint:
      'Dieser Browser hat kein Wallet. Kopieren Sie den Zahlungslink und öffnen Sie ihn im Browser Ihrer Wallet-App.',
    copyPaymentLink: 'Zahlungslink kopieren',
    handoffShowQr: 'Zahlen Sie von einem anderen Gerät? QR-Code anzeigen',
    handoffHideQr: 'QR-Code ausblenden',
    back: 'Zurück zu den Methoden',
  },
  confirm: {
    title: 'Ihre Zahlung wird bestätigt',
    hint: 'Im Netzwerk {network} meist in unter zwei Minuten.',
    sent: 'Gesendet',
    confirming: 'Wird bestätigt',
    confirmed: 'Bestätigt',
    paid: 'Bezahlt',
    failed: 'Fehlgeschlagen',
    network: 'Netzwerk',
    transaction: 'Transaktion',
    lastTransfer: 'Letzte Überweisung',
    transferOf: 'Überweisung {index} von {count}',
    from: 'Von',
    canClose:
      'Sie können dieses Fenster schließen: Die Zahlung läuft weiter. Um zurückzukehren, öffnen Sie denselben Link: Sobald die Rechnung bezahlt ist, zeigt diese Seite die Quittung.',
    afterDeadline: 'Ihre Zahlung wurde vor Fristende gesendet und wird bestätigt.',
    pastDeadline:
      'Ihre Zahlung wird bestätigt. Wenn sie nach Schließung der Rechnung eingeht, wird sie erfasst und {merchant} angezeigt, der entscheidet, was damit geschieht. Bei Fragen wenden Sie sich mit dem Transaktions-Hash aus Ihrem Wallet an {merchant}.',
    invoicePayment:
      'Eine Zahlung für diese Rechnung ist unterwegs. Warten Sie die Bestätigung ab, bevor Sie erneut zahlen.',
    viewOnExplorer: 'Im Explorer ansehen',
    copyHash: 'Transaktion kopieren',
  },
  status: {
    pending: 'Ausstehend',
    paid: 'Bezahlt',
    failed: 'Fehlgeschlagen',
    review: 'In Prüfung',
    underpaid: 'Teilweise bezahlt',
    expired: 'Abgelaufen',
    cancelled: 'Storniert',
    refunded: 'Erstattet',
    replaced: 'Korrigiert',
    blocked: 'Blockiert',
    unconfirmed: 'Unbestätigt',
  },
  failed: {
    title: 'Zahlung fehlgeschlagen',
    cancelledChip: 'Abgebrochen',
    cancelledTitle: 'Zahlung im Wallet abgebrochen',
    summary: 'im Netzwerk {network} · die Rechnung ist weiterhin offen',
  },
  paid: {
    title: 'Zahlung eingegangen',
    summary: 'im Netzwerk {network} · {date}',
    receipt: 'Quittung',
    receiptHint: 'PDF der Zahlung, auch beim Verkäufer gespeichert',
    download: 'Herunterladen',
    refunded: 'Erstattet: {amount} {currency}',
    back: 'Zurück zu {merchant}',
    returning: 'Zurück zu {merchant} in {seconds} s',
    stay: 'Hier bleiben',
    extraTransferToggle: 'Versehentlich eine weitere Überweisung gesendet?',
    extraTransferHint:
      'Geben Sie den Transaktions-Hash ein, damit Quasar die Transaktion für {merchant} erfassen kann.',
    extraTransferSend: 'Diese Transaktion erfassen',
    extraTransferRecorded:
      'Diese Transaktion wurde für {merchant} erfasst. {merchant} entscheidet, was damit geschieht. Bei Fragen wenden Sie sich mit dem Transaktions-Hash an {merchant}.',
  },
  outcome: {
    underpaidTitle: 'Ein Teil der Zahlung ist eingegangen',
    underpaidText: '{received} von {total} eingegangen.',
    underpaidRest: 'Senden Sie den Rest, {rest}, vom selben Wallet im Netzwerk {network}.',
    underpaidNote:
      'Bis der Rest eingeht, gilt die Rechnung für {merchant} als nicht vollständig bezahlt. Sie kann bis {date} bezahlt werden.',
    underpaidClosed: 'Der Rest dieser Rechnung kann hier nicht mehr bezahlt werden.',
    underpaidClosedRefund:
      'Um den eingegangenen Betrag zurückzubekommen, wenden Sie sich nach {date} mit dem Transaktions-Hash aus Ihrem Wallet an {merchant}.',
    underpaidNotNow:
      'Der Rest dieser Rechnung kann hier im Moment nicht bezahlt werden. Um ihn später zu bezahlen oder den eingegangenen Betrag zurückzubekommen, wenden Sie sich mit dem Transaktions-Hash aus Ihrem Wallet an {merchant}.',
    underpaidRateEnded:
      'Der Kurs dieser Rechnung ist abgelaufen, daher wird ein jetzt gezahlter Rest erfasst; er wartet darauf, dass {merchant} entscheidet, was damit geschieht.',
    underpaidBlocked:
      'Dieses Wallet hat die Wallet-Prüfung nicht bestanden und kann den Rest daher nicht bezahlen. Wenden Sie sich an {merchant}.',
    payRestFirstWallet:
      'Nur das Wallet, das zuerst bezahlt hat ({wallet}), kann den Rest bezahlen. Verbinden Sie dieses Wallet, um zu zahlen.',
    payRest: 'Rest bezahlen',
    reviewTitle: 'Zahlung erfasst, wartet auf {merchant}',
    reviewScreening: 'Die Zahlung ist erfasst und wartet darauf, dass {merchant} entscheidet, was damit geschieht.',
    reviewLate:
      'Die Zahlung ging nach Schließung der Rechnung ein. Sie ist erfasst und wartet darauf, dass {merchant} entscheidet, was damit geschieht.',
    reviewOverpaid:
      'Sie haben mehr als den Rechnungsbetrag gesendet. Die Zahlung ist erfasst und wartet darauf, dass {merchant} entscheidet, was damit geschieht.',
    reviewQuoteExpired:
      'Die Zahlung ging nach Ablauf der Preisbindung ein. Sie ist erfasst und wartet darauf, dass {merchant} entscheidet, was damit geschieht.',
    reviewUnverifiedArrival:
      'Das Geld ist an der Adresse dieser Rechnung eingegangen, lässt sich aber nicht automatisch bestätigen. Es ist erfasst und wartet darauf, dass {merchant} es prüft.',
    reviewNote: 'Bei Fragen wenden Sie sich mit dem Transaktions-Hash aus Ihrem Wallet an den Verkäufer.',
    refundedTitle: 'Erstattet',
    refundedText: '{merchant} hat für diese Rechnung {amount} {currency} erstattet.',
    expiredTitle: 'Diese Rechnung ist abgelaufen',
    expiredText: 'Sie konnte bis {date} bezahlt werden. Bitten Sie {merchant} um eine neue; es wurde nichts berechnet.',
    expiredPartText: 'Sie konnte bis {date} bezahlt werden. Ein Teil der Zahlung ist eingegangen: {amount}.',
    expiredPartNoAmount: 'Sie konnte bis {date} bezahlt werden. Ein Teil der Zahlung ist eingegangen.',
    closedPartText: '{merchant} hat diese Rechnung geschlossen. {amount} der Zahlung sind eingegangen.',
    expiredPartRefund:
      'Um das Geld zurückzubekommen, wenden Sie sich mit dem Transaktions-Hash aus Ihrem Wallet an {merchant}.',
    expiredNote:
      'Eine nach Fristende gesendete Zahlung erreicht den Verkäufer trotzdem, und nur der Verkäufer kann sie erstatten: Quasar verwahrt kein Geld.',
    expiredWhileConfirming:
      'Die Rechnung wurde geschlossen, bevor Ihre Zahlung bestätigt war. Wenn sie eingeht, wird sie erfasst und {merchant} angezeigt, der entscheidet, was damit geschieht. Bei Fragen wenden Sie sich mit dem Transaktions-Hash aus Ihrem Wallet an {merchant}.',
    expiredAfterQr:
      'Wenn Sie per QR-Code bezahlt haben, ging das Geld an {merchant}, der entscheidet, was damit geschieht. Bei Fragen wenden Sie sich mit dem Transaktions-Hash aus Ihrem Wallet an {merchant}.',
    expiredUnconfirmed:
      'Ihre Zahlung konnte noch nicht bestätigt werden. Prüfen Sie Ihr Wallet: Wenn die Zahlung es verlassen hat, prüft Quasar sie 24 Stunden lang erneut. Wenn sie eingeht, wird sie erfasst und {merchant} angezeigt, der entscheidet, was damit geschieht. Bei Fragen wenden Sie sich mit dem Transaktions-Hash aus Ihrem Wallet an {merchant}.',
    unconfirmedTitle: 'Wir konnten Ihre Zahlung nicht bestätigen',
    unconfirmedText: 'Prüfen Sie Ihr Wallet, bevor Sie erneut zahlen: Ihre Zahlung könnte noch unterwegs sein.',
    unconfirmedNote:
      'Quasar prüft Ihre Zahlung 24 Stunden lang erneut. Wenn sie eingeht, wird sie erfasst und {merchant} angezeigt.',
    unconfirmedContact:
      'Quasar prüft diese Zahlung nicht erneut. Wenn sie Ihr Wallet verlassen hat, wenden Sie sich mit dem Transaktions-Hash an {merchant}.',
    unconfirmedNotReceived:
      'Quasar hat keinen Eintrag zu dieser Zahlung. Wenn sie Ihr Wallet verlassen hat, wenden Sie sich mit dem Transaktions-Hash an {merchant}.',
    unconfirmedClosed:
      'Quasar hat diese Zahlung innerhalb von 24 Stunden nicht im Netzwerk gefunden und prüft sie nicht mehr. Wenn sie Ihr Wallet verlassen hat, wenden Sie sich mit dem Transaktions-Hash an {merchant}.',
    unconfirmedRetrying:
      'Diese Seite sendet die Transaktion Ihrer Zahlung weiterhin an Quasar. Lassen Sie sie geöffnet, bis die Zahlung hier erscheint.',
    unconfirmedInvoiceFull:
      'Diese Rechnung nimmt keine weiteren Zahlungen an, und Quasar verfolgt diese Zahlung nicht. Zahlen Sie nicht erneut; wenn sie Ihr Wallet verlassen hat, wenden Sie sich mit dem Transaktions-Hash an {merchant}.',
    unconfirmedTakenElsewhere:
      'Diese Transaktion wurde zuerst für eine andere Rechnung übergeben. Quasar schreibt sie der Rechnung gut, die das sendende Wallet bestätigt hat, und diese Seite zeigt das Ergebnis, während sie die Zahlung verfolgt. Zahlen Sie nicht erneut; wenn Ihre Zahlung hier nicht erscheint, wenden Sie sich mit dem Transaktions-Hash an {merchant}.',
    unconfirmedUnmined:
      'Quasar liest diese Zahlung eine Woche lang, nachdem es von ihr erfahren hat, und erfasst sie, wenn sie durchgeht. Prüfen Sie Ihre Wallet; wenn sie abgegangen ist und Sie Hilfe brauchen, wenden Sie sich mit diesem Transaktions-Hash an {merchant}.',
    unconfirmedNonceSpent:
      'Ihre Wallet hat die Nummer dieser Transaktion für eine andere verwendet, die Quasar nicht finden konnte. Es kann also Geld aus Ihrer Wallet abgeflossen sein. Zahlen Sie vorerst nicht erneut. Wenn Sie sie beschleunigt haben, geben Sie unten ihren Hash an, sonst wenden Sie sich mit diesem Transaktions-Hash an {merchant}.',
    unconfirmedArrivedUnverified:
      'Das Geld ist an der Adresse dieser Rechnung eingegangen, lässt sich aber nicht automatisch bestätigen. Es ist erfasst und wartet darauf, dass der Verkäufer es prüft. Bitte nicht erneut zahlen, bevor der Verkäufer antwortet.',
    unconfirmedSettlementFailed:
      'Das Netzwerk hat Ihre Zahlung bestätigt, aber Quasar hat sie nicht erfasst. Zahlen Sie nicht erneut; wenden Sie sich mit dem Transaktions-Hash an {merchant}.',
    unconfirmedSettlementRetrying:
      'Das Netzwerk hat Ihre Zahlung bestätigt, aber Quasar hat sie noch nicht erfasst. Quasar versucht es täglich erneut, 30 Tage lang ab Kenntnis der Zahlung. Zahlen Sie nicht erneut; wenden Sie sich mit dem Transaktions-Hash an {merchant}.',
    followingUntil: 'Diese Seite verfolgt die Zahlung bis {time}. Laden Sie sie danach neu, um das Ergebnis zu sehen.',
    nameHash: 'Zeigt Ihr Wallet eine andere Transaktion?',
    nameHashField: 'Transaktions-Hash',
    nameHashSend: 'Diese Transaktion prüfen',
    nameHashInvalid: 'Das ist keine Transaktion dieses Netzwerks.',
    nameHashRefused: 'Quasar konnte diese Transaktion nicht erfassen. Wenden Sie sich mit ihrem Hash an den Verkäufer.',
    unconfirmedPayAgain: 'Die Zahlung hat mein Wallet nicht verlassen',
    cancelledTitle: 'Diese Rechnung wurde storniert',
    cancelledText: '{merchant} hat sie storniert; es wurde nichts berechnet.',
    cancelledWhilePaying:
      '{merchant} hat sie storniert. Wenn Ihre Zahlung eingeht, wird sie erfasst und {merchant} angezeigt, der entscheidet, was damit geschieht. Bei Fragen wenden Sie sich mit dem Transaktions-Hash aus Ihrem Wallet an {merchant}.',
    cancelledAfterQr:
      '{merchant} hat sie storniert. Wenn Sie per QR-Code bezahlt haben, ging das Geld an {merchant}, der entscheidet, was damit geschieht. Bei Fragen wenden Sie sich mit dem Transaktions-Hash aus Ihrem Wallet an {merchant}.',
    requestWaits: 'Ihr Wallet fragt noch nach der Zahlung dieser Rechnung. Lehnen Sie diese Anfrage ab.',
    replacedTitle: '{merchant} hat diese Rechnung korrigiert',
    replacedText: '{number} ersetzt sie. Diese Rechnung kann nicht mehr bezahlt werden.',
    replacedPaid:
      'Bereits bezahlt? Die Zahlung ging nicht auf {number} über: {merchant} sieht sie und entscheidet, was damit geschieht. Wenden Sie sich an {merchant}, bevor Sie noch einmal bezahlen.',
    replacedSettled: '{number} ist bezahlt, es ist nichts mehr zu bezahlen.',
    replacedAsked:
      'Ihr Wallet fragt noch nach der Zahlung dieser Rechnung. Lehnen Sie diese Anfrage ab, bevor Sie {number} bezahlen.',
    replacesAsked:
      'Ihr Wallet fragt noch nach der Zahlung der Rechnung {number}, die durch diese ersetzt wurde. Lehnen Sie diese Anfrage ab.',
    replacesPaid:
      '{number} bereits bezahlt? Die Zahlung ging nicht auf diese Rechnung über: {merchant} sieht sie und entscheidet, was damit geschieht.',
    replacesPaidContact: 'Wenden Sie sich an {merchant}, bevor Sie noch einmal bezahlen.',
    openReplacement: '{number} öffnen',
    blockedTitle: 'Dieses Wallet kann diese Rechnung nicht bezahlen',
    blockedText:
      'Dieses Wallet hat die Prüfung nicht bestanden und kann diese Rechnung daher nicht bezahlen. Es wurde nichts gesendet. Wenn Sie das für einen Fehler halten, schreiben Sie an {merchant} und bitten Sie um eine Prüfung durch einen Menschen.',
    useAnotherWallet: 'Anderes Wallet verwenden',
    contact: '{merchant} kontaktieren',
    contactSubject: 'Rechnung {number}',
  },
  leave: {
    title: 'Checkout verlassen?',
    text: 'Es wurde noch nichts gesendet. Die Rechnung bleibt bis {date} offen: Öffnen Sie sie über denselben Link oder auf der Website des Verkäufers erneut.',
    textNoDate:
      'Es wurde noch nichts gesendet. Die Rechnung bleibt offen: Öffnen Sie sie über denselben Link oder auf der Website des Verkäufers erneut.',
    price: 'Der festgelegte Preis bleibt nicht erhalten; wenn Sie zurückkehren, erhalten Sie einen neuen.',
    stay: 'Bleiben und zahlen',
    leave: 'Verlassen',
  },
  summary: {
    test: 'Test',
    testHint: 'Testrechnung: Sie wird in einem Testnetzwerk bezahlt.',
    sellerDetails: 'Angaben zum Verkäufer',
    registration: 'Registernummer',
    taxId: 'USt-IdNr. / Steuernummer',
    terms: 'AGB',
    refundPolicy: 'Erstattungsrichtlinie',
    privacy: 'Datenschutz',
    payWithin: 'Zahlungsfrist',
    refundAfter: 'Schließung der Rechnung',
    until: 'bis {date}',
    minutesLeft: 'Noch {minutes} Minuten zum Bezahlen',
    oneMinuteLeft: 'Noch 1 Minute zum Bezahlen',
    invoice: 'Rechnung',
    quantity: '{quantity} × {price}',
    subtotal: 'Zwischensumme',
    taxRate: 'USt. {rate} %',
    tax: 'USt.',
    total: 'Gesamt',
    poweredBy: 'Powered by TUWA Quasar',
    help: 'Hilfe',
    compact: '{count} Positionen · inkl. USt. {tax}',
    compactOne: '{count} Position · inkl. USt. {tax}',
    compactNoTax: '{count} Positionen',
    compactNoTaxOne: '{count} Position',
    showOrder: 'Details',
  },
  refund: {
    button: 'Erstatten',
    title: 'Erstattung für {invoice}',
    amountTitle: 'Was erstattet werden soll',
    modeFiat: 'Ein Betrag',
    modeFiatText: 'In {currency}, zum aktuellen Kurs umgerechnet',
    modeExact: 'Alles Erhaltene',
    modeExactText: 'Die Token der Zahlung, so wie sie sind',
    amount: 'Betrag, {currency}',
    amountHint: 'Bis zu {amount}',
    reason: 'Grund (optional)',
    continue: 'Weiter',
    movedTitle: 'Der Preis hat sich geändert',
    movedText:
      'Der Preis von {symbol} hat sich seit der Zahlung geändert, daher erfordert dieser Betrag eine andere Anzahl Token.',
    movedSend: 'Diese Erstattung sendet',
    movedAtPayment: 'Zum Kurs der Zahlung',
    movedReceived: 'Die Zahlung brachte',
    movedExact: 'Um die Token so zurückzugeben, wie sie eingegangen sind, gehen Sie zurück und wählen Sie „{exact}“.',
    movedContinue: 'Mit diesem Betrag fortfahren',
    movedBack: 'Zurück',
    askTitle: 'Wohin die Erstattung geht',
    askContract:
      'Diese Zahlung kam von einem Smart Contract (einem Pool, einem Router oder einer Börse), nicht von einem Wallet. Eine dorthin zurückgesendete Erstattung kann verloren gehen: Bitten Sie den Käufer um eine Adresse und geben Sie sie ein.',
    askSeveral:
      'Diese Zahlung kam von mehreren Adressen, und Quasar kann nicht feststellen, welche davon dem Käufer gehört. Eine Erstattung geht nur an eine Adresse: Fragen Sie den Käufer, wohin Sie sie senden sollen.',
    askSplit:
      'Wenn der Käufer das Geld auf mehreren Adressen zurückhaben möchte, senden Sie an jede eine eigene Erstattung.',
    askSent: 'hat {amount} gesendet',
    askSentByContract: 'ein Smart Contract: Eine dorthin zurückgesendete Erstattung kann verloren gehen',
    askAnother: 'Andere Adresse',
    askMore: 'und {count} weitere',
    askUnknown:
      'Quasar muss wissen, wohin diese Erstattung geht: Bitten Sie den Käufer um eine Adresse und geben Sie sie ein.',
    askSender: 'Gesendet von',
    askAddress: 'Erstattungsadresse',
    askMeasure:
      'TUWA ordnet diese Adresse dem Institut {institution} zu, gegen das sich eine Sondermaßnahme von FinCEN richtet. Es ist ein eigenes Wallet des Instituts: Eine dorthin gesendete Erstattung erreicht den Käufer möglicherweise nicht. Bitten Sie den Käufer um eine andere Adresse oder bestätigen Sie die Erstattung an diese. Die Anordnung verbietet es US-Finanzinstituten, Gelder an {institution} zu senden und von dort zu empfangen. FinCEN hat erklärt, wie ein US-Finanzinstitut bereits erhaltene Gelder zurückgibt: Wenn Sie ein solches Institut sind, fragen Sie Ihren Anwalt, bevor Sie diese Erstattung senden, an diese oder an eine andere Adresse.',
    askMeasureUnnamed:
      'TUWA ordnet die Erstattungsadresse einem Institut zu, gegen das sich eine Sondermaßnahme von FinCEN richtet: Geben Sie eine andere Adresse an oder bestätigen Sie die Erstattung an diese.',
    askOwnList:
      'Diese Adresse steht auf Ihrer Liste der Adressen, von denen Sie kein Geld annehmen. Geben Sie eine andere Adresse an oder bestätigen Sie die Erstattung an diese.',
    askConfirm: 'An diese Adresse erstatten',
    askListedSince: 'auf Ihrer Liste seit dem {day}',
    requesting: 'Quasar wird gebeten, die Erstattung vorzubereiten…',
    connectTitle: 'Wallet verbinden',
    connectText:
      'Die Erstattung läuft über {network}, das Netzwerk der Zahlung. Jedes Wallet, das dort {symbol} hält, kann sie senden.',
    connectHandOverText:
      'Für diese Erstattung wurde bereits ein Transfer aus diesem Browser gesendet, aber Quasar hat die Transaktion noch nicht erfasst. Verbinden Sie ein Wallet, um diese Transaktion an Quasar zu senden: Es wird kein zweiter Transfer gesendet.',
    connect: 'Wallet verbinden',
    connectUnavailable:
      'Diese Seite kann kein Wallet verbinden. Senden Sie die Erstattung aus Ihrem Wallet und erfassen Sie sie anschließend.',
    confirmTitle: 'Erstattung bestätigen',
    send: 'Senden',
    to: 'An',
    thePayer: 'den Zahler',
    theSender: 'den Absender dieses Transfers',
    theNamed: 'die von Ihnen angegebene Adresse',
    from: 'Von',
    balance: 'Enthält {amount}',
    networkFee: 'Netzwerkgebühr',
    feeEstimate: '≈ {amount} · aus Ihrem Wallet',
    sendRefund: 'Erstattung senden',
    switchTo: 'Zu {network} wechseln',
    walletTitle: 'In {wallet} bestätigen',
    walletText: 'Bestätigen Sie den Transfer von {amount} im Netzwerk {network}.',
    switchTitle: 'Wechsel in {wallet} bestätigen',
    submitting: 'Transaktion wird an Quasar gesendet…',
    onItsWay: 'Unterwegs',
    status: 'Status',
    pending: 'Ausstehend',
    transaction: 'Transaktion',
    network: 'Netzwerk',
    waiting: '{network} · Warten auf Bestätigung',
    canClose: 'Sie können dieses Fenster schließen: Die Rechnung zeigt, wie die Erstattung verläuft.',
    refunded: 'Erstattet',
    creditNote: 'Rechnungskorrektur',
    done: 'Fertig',
    failedShort:
      'Ein Teil der Erstattung hat den Käufer erreicht. Senden Sie sie erneut: Es geht nur der fehlende Betrag.',
    failedTitle: 'Die Erstattung ist fehlgeschlagen',
    failedWithdrawnTitle: 'Sie haben die Erstattung zurückgezogen',
    failedCancelledTitle: 'Sie haben die Erstattung abgebrochen',
    failedByHand:
      'Die Transaktion dieser Erstattung kann sie nicht abschließen: Prüfen Sie sie von Hand anhand der Erstattungen der Rechnung.',
    failedText:
      'Die Transaktion ist im Netzwerk {network} fehlgeschlagen; es wurde nur die Netzwerkgebühr verbraucht. Senden Sie die Erstattung erneut.',
    failedFromBuyer:
      'Sie wurde von dem Wallet gesendet, an das sie zurückgehen sollte, oder von einem Wallet, das die Rechnung bezahlt hat, daher ging nichts zurück. Senden Sie sie erneut von einem anderen Wallet.',
    failedNotFound:
      'Die Transaktion wurde nicht rechtzeitig gefunden oder wurde ersetzt: Sie kann trotzdem angekommen sein.',
    failedDropped: 'Die Transaktion wurde im Netzwerk nicht gefunden: Sie kann trotzdem angekommen sein.',
    failedTooEarly: 'Die Transaktion ist älter als die Zahlung und gehört nicht zu dieser Erstattung.',
    failedNoTransfer: 'Die Transaktion hat nichts an das Ziel-Wallet gesendet, was Quasar sehen könnte.',
    failedMayHaveLandedWarning:
      'Diese Erstattung hat den Käufer möglicherweise erreicht. Wenn die erste Erstattung den Käufer erreicht hat, erstattet eine neue doppelt. Prüfen Sie Ihr Wallet, bevor Sie bestätigen.',
    failedWithdrawn: 'Sie haben sie vor dem Senden zurückgezogen.',
    failedCancelling:
      'Sie haben sie in Ihrer Wallet abgebrochen. Sie kann erneut gesendet werden, sobald der Abbruch endgültig ist, meist nach wenigen Minuten.',
    failedCancelled:
      'Sie haben sie in Ihrer Wallet abgebrochen, es wurde also nichts gesendet. Sie können sie erneut senden.',
    failedResendConfirmed:
      'Sie haben bestätigt, dass sie Ihr Wallet nicht verlassen hat: Sie kann erneut gesendet werden.',
    failedUnmatchedNote:
      'Der Transfer wartet weiter auf seine Erstattung. Schließen Sie dieses Fenster: In seiner Zeile steht, wie es weitergeht.',
    notSent: 'Nicht gesendet',
    askedBeforeTitle: 'Prüfen Sie zuerst Ihr Wallet',
    askedBefore:
      'Ein Wallet wurde bereits gebeten, eine Erstattung für diese Rechnung zu senden, aber diese Seite weiß nicht, was daraus geworden ist. Wenn das Wallet die Erstattung gesendet hat, erfassen Sie die Transaktion. Wenn nicht, lehnen Sie dort noch offene Anfragen ab und senden Sie die Erstattung.',
    foundTitle: 'Im Netzwerk wurde ein Transfer gefunden',
    found:
      'Ein Wallet wurde bereits gebeten, eine Erstattung für diese Rechnung zu senden, und das Netzwerk zeigt diesen Transfer: Das Geld wurde höchstwahrscheinlich schon gesendet. Erfassen Sie ihn, dann prüft Quasar ihn on-chain. Wenn Sie die Erstattung erneut senden, erhält der Käufer das Geld möglicherweise doppelt.',
    foundOther: 'Ich habe es geprüft: Dieser Transfer ist eine andere Zahlung, keine Erstattung für diese Rechnung.',
    otherRequest:
      'In Ihrem oder einem anderen Wallet ist möglicherweise noch eine weitere Anfrage offen, eine Erstattung für diese Rechnung zu senden. Lehnen Sie sie dort ab: Wird auch sie bestätigt, erhält der Käufer das Geld möglicherweise doppelt.',
    notEnough: 'Nicht genug {symbol} auf {address}: Das Guthaben beträgt {balance}.',
    declined: 'Sie haben die Anfrage in {wallet} abgelehnt.',
    unsupported: '{wallet} kann diese Erstattung nicht senden.',
    wrongNetwork:
      '{wallet} ist in einem anderen Netzwerk, daher wurde nichts gesendet. Wechseln Sie zu {network} und senden Sie erneut.',
    failed: 'Das Wallet hat die Erstattung nicht gesendet. Versuchen Sie es erneut.',
    noRecipient:
      'Das Wallet des Zahlers ist nicht bekannt, daher kann diese Erstattung nicht von hier gesendet werden.',
    unreachable: 'Quasar antwortet nicht, daher wurde nichts gesendet. Versuchen Sie es gleich noch einmal.',
    refusedAmount: 'Der Betrag ist höher als das, was noch zu erstatten ist.',
    refusedNotRefundable: 'Diese Zahlung kann nicht mehr erstattet werden.',
    refusedWhole: 'Eine Zahlung in Prüfung wird nur vollständig erstattet.',
    refusedExact: 'Ein Teil dieser Zahlung ging bereits zurück, daher wird der Rest als Betrag erstattet.',
    refusedBlocked:
      'Eine Compliance-Prüfung sperrt das Wallet für die Erstattung. Es kann nichts dorthin gesendet werden.',
    refusedSanctioned:
      'Mindestens eines der Wallets, von denen dieses Geld gesendet wurde, steht auf einer Sanktionsliste. Solange es auf der Liste steht, läuft keine Erstattung dieses Geldes über Quasar, weder an dieses Wallet noch an ein anderes. Wenn US-Sanktionen für Sie gelten (zum Beispiel weil Sie ein US-Unternehmen oder US-Bürger sind), kann Sie das Gesetz verpflichten, diese Gelder zu sperren und sie innerhalb von 10 Geschäftstagen dem OFAC, der Sanktionsbehörde des US-Finanzministeriums, zu melden. Die Frist von 10 Geschäftstagen kann schon vor heute begonnen haben. Fragen Sie Ihren Anwalt, was mit ihnen geschehen soll.',
    refusedScreening:
      'Die Compliance-Prüfung des Wallets hat nicht geantwortet. Es wurde nichts gesendet. Versuchen Sie es gleich noch einmal.',
    refusedNotWaiting: 'Diese Erstattung wartet nicht mehr auf eine Transaktion. Es wurde nichts gesendet.',
    refusedMayHaveLanded:
      'Eine frühere Transaktion dieser Erstattung könnte durchgegangen sein. Prüfen Sie sie, bevor Sie erneut anfragen.',
    refusedPrice: 'Der Preis kann gerade nicht gelesen werden. Versuchen Sie es gleich noch einmal.',
    refusedNoPrice:
      'Quasar hat keinen Preis für diese Zahlungsmethode und kann den Betrag daher nicht berechnen. Wenn Sie noch „{exact}“ wählen können, ist dafür kein Preis nötig. Wenn die App keinen RPC-Endpunkt für das Netzwerk des Preis-Feeds hat, fügen Sie einen in den Einstellungen der App hinzu.',
    refusedTestOnly: 'Dieser Knoten akzeptiert nur Testnetze.',
    refusedAddress: 'Dies ist keine Adresse im Netzwerk der Zahlung.',
    refusedNetwork: 'Das Netzwerk konnte nicht gelesen werden. Versuchen Sie es später erneut.',
    refusedOther: 'Quasar hat diese Erstattung abgelehnt. Es wurde nichts gesendet.',
    slowNote:
      'Quasar sieht diese Transaktion noch nicht im Netzwerk. Wenn Ihr Wallet einen anderen Hash zeigt, weil sie dort beschleunigt oder abgebrochen wurde, erfassen Sie diesen.',
    nothingSent: 'Es wurde nichts gesendet: Die Erstattung wartet auf ihre Transaktion.',
    notHandedOver:
      'Die Erstattung wurde gesendet, aber Quasar hat ihre Transaktion noch nicht erfasst. Senden Sie die Transaktion erneut an Quasar: Die Erstattung wird nicht doppelt gesendet.',
    sentTitle: 'Erstattung gesendet',
    sentRefused:
      'Ihr Wallet hat diese Transaktion gesendet, aber Quasar hat sie dieser Erstattung nicht zugeordnet. Das Geld kann den Käufer erreicht haben: Prüfen Sie die Transaktion, bevor Sie noch etwas senden.',
    handOver: 'Erneut an Quasar senden',
    record: 'Erstattung erfassen',
    recordHint:
      'Auf anderem Weg gesendet? Erfassen Sie die Erstattung mit ihrer Transaktion: Quasar prüft sie on-chain.',
    recordFailed: 'Transaktion erfassen, die sie bezahlt hat',
    recordFailedHint:
      'Hat die Erstattung den Käufer bereits erreicht oder wurde sie im Wallet ersetzt? Erfassen Sie die Transaktion auf der Rechnungskarte.',
    close: 'Schließen',
    txTitle: 'Erstattung für {invoice}',
    txDescription: '{amount} an den Zahler',
    txDescriptionSender: '{amount} an den Absender des Transfers',
    txDescriptionNamed: '{amount} an die von Ihnen angegebene Adresse',
  },
};
