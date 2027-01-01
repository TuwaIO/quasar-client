import type { NovaPaymentsLabels } from './types';

/**
 * The Italian labels of Nova Payments, loaded on demand by `loadLabels`; the terms follow the Quasar documents
 * (fattura, ricevuta, venditore). Native speakers review the translations before the stable release.
 */
export const itLabels: NovaPaymentsLabels = {
  common: {
    close: 'Chiudi',
    retry: 'Riprova',
    loading: 'Caricamento del pagamento…',
    dialogTitle: 'Paga {merchant}',
  },
  error: {
    title: 'Impossibile aprire il pagamento',
    notFound: 'Questo link di pagamento è errato o non funziona più. Chiedine uno nuovo al venditore.',
    generic: 'Qualcosa è andato storto. Riprova tra un momento.',
    checkoutPaused:
      'Al momento questa pagina non può avviare un nuovo pagamento. Riprova più tardi oppure contatta {merchant}.',
  },
  steps: {
    details: 'Dati',
    method: 'Metodo',
    pay: 'Pagamento',
    confirm: 'Conferma',
    progress: 'Passaggio {current} di {total}: {name}',
    label: 'Passaggi del pagamento',
  },
  language: {
    button: 'Lingua: {language}',
    title: 'Lingua',
    note: 'Anche la fattura e la ricevuta usano questa lingua.',
    noteAfterPaid: 'La ricevuta resta nella lingua in cui è stata emessa.',
  },
  method: {
    title: 'Scegli come pagare',
    subtitle: 'Quando continui, il prezzo resta bloccato per {minutes} minuti.',
    token: 'Token',
    networks: '{count} reti',
    network: 'Rete {symbol}',
    yourWallet: 'Il tuo wallet',
    popular: 'Popolare',
    noGasFee: 'Senza gas',
    buyerPaysGas: 'La commissione di rete la paghi tu',
    discount: 'Sconto {percent}%',
    markup: 'Maggiorazione {percent}%',
    payWith: 'Paga con',
    wallet: 'Wallet',
    walletHint: 'MetaMask, Rabby, Phantom…',
    qr: 'Codice QR',
    qrHint: 'Wallet sul telefono',
    continue: 'Continua',
    quoting: 'Calcolo del prezzo…',
    agreeBoth: 'Continuando accetti i {terms} e la {refundPolicy} del venditore.',
    agreeOne: 'Continuando accetti le condizioni del venditore: {link}.',
    consentRequired: 'Obbligatorio per continuare.',
    noMethods: 'Al momento questa fattura non si può pagare con nessun metodo. Contatta il venditore.',
    methodUnavailable: 'Questa pagina non accetta questo metodo. Scegline un altro.',
    tooManyPayers:
      'Troppi wallet hanno provato a pagare questa fattura. Chiedi a {merchant} un nuovo link di pagamento.',
    tooManyPayments: 'Questa fattura non può più ricevere un pagamento qui. Contatta {merchant}.',
    nativeFromSmartWallet: 'Uno smart wallet non può pagare con questa moneta: scegli un token.',
    payerNotExpected: 'Il venditore ha chiesto di pagare questa fattura da un altro wallet. Collega quel wallet.',
    payerIsRecipient: 'Questo wallet riceve il pagamento di questa fattura. Paga con un altro wallet.',
    rateLimited: 'Troppi tentativi. Attendi un minuto e riprova.',
    paymentFailed: 'Il pagamento non è riuscito. È stata spesa solo la commissione di rete; la fattura resta aperta.',
    restSameMethod: 'Il resto si paga con lo stesso token e sulla stessa rete della prima parte.',
    priceUnavailable:
      'Al momento non è possibile leggere il prezzo di questo metodo. Scegli un altro metodo o riprova tra un minuto.',
    noBrowserWallet:
      "Nessun wallet è disponibile in questo browser. Copia il link di pagamento e aprilo nel browser all'interno dell'app del tuo wallet.",
    noBrowserWalletNoLink:
      "Nessun wallet è disponibile in questo browser. Apri questa pagina nel browser all'interno dell'app del tuo wallet.",
  },
  buyer: {
    title: 'I tuoi dati',
    subtitle: 'Il venditore ne ha bisogno per la fattura e la ricevuta.',
    email: 'Email',
    name: 'Nome',
    companyName: 'Azienda',
    addressLine1: 'Indirizzo',
    addressLine2: 'Indirizzo, riga 2',
    postalCode: 'CAP',
    city: 'Città',
    country: 'Paese',
    chooseCountry: 'Scegli un paese',
    taxId: 'Partita IVA o codice fiscale',
    taxIdHintUs: 'Il tuo EIN, se ne hai uno. Non inserire mai un numero di previdenza sociale (SSN).',
    registrationNumber: 'Numero di registrazione',
    optional: 'facoltativo',
    companyInvoice: 'Mi serve una fattura intestata alla mia azienda',
    required: 'Obbligatorio',
    invalidEmail: 'Inserisci un indirizzo email come nome@esempio.com',
    invalidCountry: "Scegli un paese dall'elenco",
    refused: 'Non è stato possibile salvare i tuoi dati. Controllali e riprova.',
    continue: 'Continua',
  },
  pay: {
    title: 'Paga',
    walletLine: '{address} · {network}',
    change: 'Cambia',
    changeWallet: 'Cambia wallet',
    youSend: 'Invii',
    youSendRest: 'Invii il resto',
    copyAmount: "Copia l'importo",
    copyAddress: "Copia l'indirizzo",
    copied: 'Copiato',
    onNetwork: 'su {network}',
    fiatValue: '= {amount} {currency}',
    priceLocked: 'Prezzo bloccato per {time}',
    refreshPrice: 'Aggiorna il prezzo',
    priceEnding: 'Questo prezzo scade tra {time}. Vuoi mantenerlo?',
    keepPrice: 'Mantieni questo prezzo · +{minutes} min',
    priceExpired: 'Il blocco del prezzo è scaduto.',
    newPrice: 'Ottieni un nuovo prezzo',
    rate: 'Tasso di cambio',
    rateValue: '1 {symbol} = {price} {currency}',
    networkFee: 'Commissione di rete',
    merchantPaysGas: 'Paga {merchant} · tu firmi soltanto',
    gasEstimate: '≈ {amount} · dal tuo wallet',
    gasFromWallet: 'Pagata dal tuo wallet',
    to: 'A',
    invoiceTotal: 'Totale fattura',
    invoiceRest: 'Resto della fattura',
    backFromRest: 'Indietro',
    payeeChecking: "Verifica dell'indirizzo di destinazione…",
    payeeRefusedTitle: 'Pagamento interrotto',
    payeeRefused:
      "Non è stato possibile confermare che l'indirizzo di destinazione appartenga a {merchant}, quindi questa pagina non lo mostra e non chiede al tuo wallet di pagare. Non è stato inviato nulla. Scegli un altro metodo o contatta {merchant}.",
    restRateUntil:
      'Questo tasso vale fino a {time}. Un pagamento successivo viene registrato e attende che {merchant} decida cosa farne.',
    restRateEnded:
      'Questo tasso è stato bloccato in precedenza, quindi questo pagamento viene registrato e attende che {merchant} decida cosa farne.',
    restTimeLeft: "Tempo rimasto per l'invio: {time}",
    transferFee: 'Commissione di trasferimento del token {percent}%',
    merchantReceives: '{merchant} riceve',
    transferFeeNote:
      "Il contratto del token trattiene una commissione su ogni trasferimento, quindi invii un po' di più perché la fattura sia pagata per intero.",
    signToPay: 'Firma per pagare {amount}',
    payAmount: 'Paga {amount}',
    switchTo: 'Passa a {network}',
    connect: 'Collega un wallet',
    back: 'Torna ai metodi',
    payWithGas: 'Paga tu il gas',
    payGasless: 'Lascia che il gas lo paghi {merchant}',
    disclaimer:
      'I pagamenti vanno direttamente a {merchant} e non sono reversibili; i rimborsi li effettua il venditore.',
    disclaimerScreening:
      '{merchant} controlla i wallet che pagano nelle liste delle sanzioni e, dove disponibili, in base ad altri segnali di rischio.',
    wrongNetwork: 'Rete sbagliata',
    wrongNetworkText: 'Il tuo wallet è su {current}. Questo pagamento avviene su {network}.',
    switchHint: 'Il tuo wallet ti chiederà di approvare il cambio.',
    solanaNetwork: 'Paga su {network}',
    solanaNetworkText: 'I wallet Solana scelgono la rete da soli: passa il tuo a {network} prima di pagare.',
    solanaHintPhantom: 'In Phantom: «Wallet Settings › Developer Settings › Testnet Mode», poi attiva {network}.',
    solanaHintSolflare: 'In Solflare: Impostazioni › Generali › Rete › {cluster}.',
    solanaHintOther: 'Scegli la rete nelle impostazioni di {wallet}.',
    evmHintPhantom:
      'In Phantom, attiva la rete in «Wallet Settings › Active Networks». Per una rete di test, attiva anche «Wallet Settings › Developer Settings › Testnet Mode» e abilita lì la rete di test.',
    notEnough: 'Saldo insufficiente',
    walletHas: 'Il tuo wallet ha {amount} su {network}',
    shortBy: 'Mancano {short} per arrivare a {need}.',
    payFromBalance: 'Paga con ciò che ha questo wallet',
    youHave: 'Hai {amount}',
    topUp: 'Oppure aggiungi {symbol} a questo wallet e torna qui:',
    getToken: 'Ottieni {symbol}',
    connectUnavailable: 'Questa pagina non può collegare un wallet. Paga con un codice QR.',
    switchFailed: '{wallet} non è passato a {network}. Cambia rete nel wallet e riprova.',
    notAuthorized:
      '{wallet} non ha consentito questo account qui. Controlla in {wallet} che questo account sia collegato a questo sito e riprova.',
    walletFailed: '{wallet} non ha eseguito la richiesta e non è stato inviato nulla. Riprova.',
    sentUnconfirmed:
      '{wallet} ha inviato il pagamento, che non è ancora confermato. Non pagare di nuovo: questa pagina si aggiorna appena arriva.',
    declined: 'Hai rifiutato la richiesta in {wallet}.',
    tryAgain: 'Riprova',
    failed:
      'Il pagamento non è riuscito su {network}. È stata spesa solo la commissione di rete; la fattura è ancora aperta.',
    outOfGas:
      'La transazione ha esaurito il gas: il wallet ha impostato un limite di gas troppo basso. Prima di pagare di nuovo, imposta nel wallet un limite di gas di almeno {gas}.',
    outOfGasUnknown:
      'La transazione ha esaurito il gas: il wallet ha impostato un limite di gas troppo basso. Prima di pagare di nuovo, aumenta il limite di gas nel wallet.',
    failedExpired:
      'La transazione non è stata confermata in tempo ed è scaduta, quindi non è stato inviato nulla. La fattura è ancora aperta.',
    failedCancelled: 'La transazione è stata annullata nel wallet. La fattura è ancora aperta.',
    didNotGoThrough: 'Il pagamento non è andato a buon fine. La fattura è ancora aperta.',
    mismatch: 'Questa transazione non paga la fattura. Se dal tuo wallet sono usciti dei fondi, contatta {merchant}.',
    mismatchTakenElsewhere:
      "Questa transazione paga un'altra fattura. Se era il tuo pagamento per questa, contatta {merchant} indicando l'hash della transazione.",
    mismatchUnmatchedElsewhere:
      "Questa transazione è legata a un'altra fattura; Quasar la registra per {merchant} come un trasferimento che non ha pagato quella fattura. Non vale per questa fattura. Per riavere il denaro, o se era il tuo pagamento per questa, contatta {merchant} indicando l'hash della transazione.",
    mismatchOtherWallet:
      'Questo trasferimento è arrivato da un wallet che non ha confermato questa fattura, quindi non la paga. Se dal tuo wallet sono usciti dei fondi, contatta {merchant}.',
    mismatchOtherWalletUnmatched:
      "Questo trasferimento è arrivato da un wallet che non ha confermato questa fattura, quindi non la paga. Quasar lo registra per {merchant} come un trasferimento che non ha pagato questa fattura; per riavere il denaro, contatta {merchant} indicando l'hash della transazione. Puoi ancora pagare questa fattura dal wallet che l'ha confermata.",
    mismatchChargeUnmatched:
      "Questo pagamento è stato inviato a un prezzo precedente di questa fattura, quindi non la paga. Quasar lo registra per {merchant} come un trasferimento che non ha pagato questa fattura; per riavere il denaro, contatta {merchant} indicando l'hash della transazione. Puoi ancora pagare la fattura.",
    mismatchTooManyParts:
      "Questa fattura ha ricevuto tutti i pagamenti parziali che accetta, quindi questo trasferimento non la paga. Quasar lo registra per {merchant} come un trasferimento che non ha pagato questa fattura; per riavere il denaro, contatta {merchant} indicando l'hash della transazione. Invia tutto il resto in una volta.",
    mismatchNoReferenceUnmatched:
      "Questo trasferimento è arrivato senza il riferimento Solana Pay di questa fattura, e il suo importo da solo non lo collega alla fattura, quindi non la paga. Quasar lo registra per {merchant} come un trasferimento che non ha pagato questa fattura; per riavere il denaro, contatta {merchant} indicando l'hash della transazione. Puoi ancora pagare la fattura.",
    payAgain: 'Paga di nuovo',
    unsupported: '{wallet} non può effettuare questo pagamento.',
    wrongCluster: "{wallet} è su un'altra rete, quindi non è stato pagato nulla. Passalo a {network} e paga di nuovo.",
    screeningUnavailable: 'Il controllo del wallet non è disponibile al momento.',
    retryLater: 'Riprova tra un minuto',
    noAnswer: 'Il server dei pagamenti non ha risposto. Controlla la connessione e riprova.',
    txTitle: 'Trasferimento a {merchant} inviato',
    txTitlePending: 'Invio di un trasferimento a {merchant}',
    txTitleFailed: 'Trasferimento a {merchant} non riuscito',
    txTitleReplaced: 'Trasferimento a {merchant} sostituito',
    txDescription: '{amount} · {invoice}',
  },
  walletPrompt: {
    signIn: 'Firma in {wallet}',
    confirmIn: 'Conferma in {wallet}',
    switchIn: 'Approva il cambio in {wallet}',
    signText:
      'Firma il trasferimento di {amount} a {merchant} su {network}. Niente gas: la commissione di rete la paga {merchant}.',
    confirmText: 'Conferma il trasferimento di {amount} a {merchant} su {network}.',
    check: 'Controlla in {wallet} prima di firmare',
    amount: 'Importo',
    to: 'A',
    network: 'Rete',
    priceLocked: 'Prezzo bloccato',
    notOpened: 'La finestra del wallet non si è aperta?',
    tryAgain: 'Riprova',
    stillWaiting: 'Nessuna finestra? Apri {wallet}: la richiesta ti aspetta lì.',
    cancel: 'Annulla',
    submitting: 'Invio della transazione a Quasar…',
  },
  payerProof: {
    title: 'Conferma il tuo wallet',
    text: 'Conferma questo wallet: è gratuito e non sposta fondi.',
    summary: 'Cosa firmi',
    invoice: 'Fattura',
    merchant: 'Venditore',
    amount: 'Importo',
    wallet: 'Wallet',
    site: 'Sito',
    alreadyConfirmed:
      "Questa fattura è già confermata da {wallet}. Passa a quell'account nel tuo wallet per saltare la firma.",
    why: 'I pagamenti da questo wallet contano per questa fattura appena firma. Il wallet mostra un messaggio da firmare, non un pagamento: nessuna commissione, nulla esce dal wallet.',
    passkey: '{wallet} potrebbe chiederti la passkey o l’impronta per firmare.',
    confirm: 'Conferma in {wallet}',
    waiting: 'In attesa di {wallet}…',
    note: 'Una firma per wallet per questa fattura: un nuovo prezzo, token o rete non ne richiede un’altra.',
    noteSmart:
      'Una firma per wallet per questa fattura: un nuovo prezzo o token non ne richiede un’altra; un’altra rete la chiede di nuovo.',
    promptText:
      'Firma il messaggio che conferma che questo wallet paga la fattura {invoice} di {merchant}. È gratuito e non sposta fondi.',
    promptPasskey:
      'Conferma con la passkey in {wallet}. Così firmi il messaggio che conferma che questo wallet paga la fattura {invoice} di {merchant}; è gratuito e non sposta fondi.',
    declined:
      'Hai rifiutato la firma in {wallet}. È gratuita e non sposta fondi: firmala per pagare da questo wallet, oppure scegli un altro wallet o metodo.',
    unsupported: '{wallet} non può firmare questa conferma. Scegli un altro wallet o metodo.',
    failed: '{wallet} non ha firmato la conferma. Riprova.',
    invalid: 'Non è stato possibile verificare la firma. Riprova oppure paga da un altro wallet.',
    unavailable: 'Al momento la rete non può verificare la firma di questo wallet. Riprova tra un minuto.',
    wrongNetwork: 'Passa {wallet} a {network}, poi conferma di nuovo.',
    tooManyWallets:
      'Troppi wallet hanno confermato questa fattura. Paga da uno di questi oppure chiedi a {merchant} un nuovo link di pagamento.',
    switchDeclined:
      'Hai rifiutato il passaggio a {network} in {wallet}. Approvalo per confermare questo wallet o scegli un altro metodo.',
    willSwitch:
      'Il tuo wallet è su {current}: passerà a {network} prima di firmare, e alcuni wallet chiedono prima il consenso.',
    confirmToPay: 'Conferma questo wallet per pagare',
    payNote:
      'Per pagare da questo wallet serve prima una firma gratuita: conferma che il wallet paga questa fattura e non sposta fondi.',
    signInRequest: '{wallet} potrebbe mostrarla come una richiesta di accesso per {site}.',
  },
  qr: {
    solanaTitle: 'Scansiona con un wallet Solana',
    solanaHint: 'Apri Phantom, Solflare o Backpack',
    restHint: 'Scansiona con il wallet che ha pagato per primo, {wallet}.',
    scanStep: 'Scansiona il codice (Solana Pay)',
    approveStep: "Approva l'importo qui sotto",
    solanaCode: 'Codice QR di una richiesta Solana Pay per {amount}',
    waiting: 'In attesa del pagamento…',
    exchangeWarning:
      'Invia dal tuo wallet, non da un exchange: un exchange elimina il riferimento del pagamento, che resterebbe in attesa di un controllo manuale.',
    phantomScanNote:
      "Lo scanner di Phantom potrebbe non riconoscere {symbol} su {network}. Per pagare con Phantom, apri il link di pagamento nel browser all'interno della sua app.",
    openInWallet: "Apri nell'app del wallet",
    evmTitle: "Scansiona con l'app del wallet",
    evmHint: 'MetaMask, Trust Wallet, Rainbow o un altro wallet sul telefono',
    evmScanStep: "Scansiona il codice con l'app del wallet",
    evmCode: 'Codice QR di una richiesta di pagamento di {amount}',
    exchangeAllowed:
      "Questa fattura ha un indirizzo proprio: puoi inviare anche da un exchange, esattamente l'importo qui sopra, in questo token e su questa rete.",
    handoffTitle: 'Paga sul telefono',
    handoffHint:
      'Scansiona con la fotocamera del telefono: questo pagamento si apre lì e paghi con il wallet del telefono.',
    handoffCode: 'Codice QR che apre questo pagamento sul telefono',
    handoffNote: 'Questa pagina segue il pagamento e mostra la ricevuta quando arriva.',
    copyLink: 'Copia il link',
    handoffMobileTitle: "Aprilo nell'app del wallet",
    handoffMobileHint:
      "Questo browser non ha un wallet. Copia il link di pagamento e aprilo nel browser all'interno dell'app del tuo wallet.",
    copyPaymentLink: 'Copia il link di pagamento',
    handoffShowQr: 'Paghi da un altro dispositivo? Mostra codice QR',
    handoffHideQr: 'Nascondi codice QR',
    back: 'Torna ai metodi',
  },
  confirm: {
    title: 'Conferma del pagamento in corso',
    hint: 'Di solito meno di due minuti su {network}.',
    sent: 'Inviato',
    confirming: 'In conferma',
    confirmed: 'Confermato',
    paid: 'Pagato',
    failed: 'Non riuscito',
    network: 'Rete',
    transaction: 'Transazione',
    lastTransfer: 'Ultimo trasferimento',
    transferOf: 'Trasferimento {index} di {count}',
    from: 'Da',
    canClose:
      'Puoi chiudere questa finestra: il pagamento prosegue. Per tornare, apri lo stesso link: quando la fattura sarà pagata, questa pagina mostrerà la ricevuta.',
    afterDeadline: 'Il pagamento è stato inviato prima del termine ed è in fase di conferma.',
    pastDeadline:
      "Il pagamento è in fase di conferma. Se arriva dopo la chiusura della fattura, viene registrato e mostrato a {merchant}, che decide cosa farne. Per domande, contatta {merchant} indicando l'hash della transazione che trovi nel tuo wallet.",
    invoicePayment:
      'Un pagamento di questa fattura è già in arrivo. Attendi che venga confermato prima di pagare di nuovo.',
    viewOnExplorer: "Vedi nell'explorer",
    copyHash: 'Copia la transazione',
  },
  status: {
    pending: 'In attesa',
    paid: 'Pagato',
    failed: 'Non riuscito',
    review: 'In verifica',
    underpaid: 'Pagato in parte',
    expired: 'Scaduta',
    cancelled: 'Annullata',
    refunded: 'Rimborsato',
    replaced: 'Corretta',
    blocked: 'Bloccato',
    unconfirmed: 'Non confermato',
  },
  failed: {
    title: 'Pagamento non riuscito',
    cancelledChip: 'Annullato',
    cancelledTitle: 'Pagamento annullato nel wallet',
    summary: 'su {network} · la fattura è ancora aperta',
  },
  paid: {
    title: 'Pagamento ricevuto',
    summary: 'su {network} · {date}',
    receipt: 'Ricevuta',
    receiptHint: 'PDF del pagamento, conservato anche dal venditore',
    download: 'Scarica',
    refunded: 'Rimborsati {amount} {currency}',
    back: 'Torna a {merchant}',
    returning: 'Ritorno a {merchant} tra {seconds} s',
    stay: 'Resta qui',
    extraTransferToggle: 'Hai inviato un altro trasferimento per errore?',
    extraTransferHint: "Inserisci l'hash di quella transazione affinché Quasar la registri per {merchant}.",
    extraTransferSend: 'Registra questa transazione',
    extraTransferRecorded:
      "Questa transazione è stata registrata per {merchant}. {merchant} decide cosa farne. Se hai domande, contatta {merchant} indicando l'hash della transazione.",
  },
  outcome: {
    underpaidTitle: 'È arrivata una parte del pagamento',
    underpaidText: 'Ricevuti {received} su {total}.',
    underpaidRest: 'Invia il resto, {rest}, dallo stesso wallet su {network}.',
    underpaidNote:
      'Finché non arriva il resto, {merchant} vede la fattura come pagata in parte. Si può pagare fino al {date}.',
    underpaidClosed: 'Il resto di questa fattura non può più essere pagato qui.',
    underpaidClosedRefund:
      "Per riavere quanto ricevuto, contatta {merchant} dopo il {date} indicando l'hash della transazione che trovi nel tuo wallet.",
    underpaidNotNow:
      "Al momento il resto di questa fattura non può essere pagato qui. Per pagarlo più tardi o riavere quanto ricevuto, contatta {merchant} indicando l'hash della transazione che trovi nel tuo wallet.",
    underpaidRateEnded:
      'Il tasso di questa fattura è terminato, quindi il resto pagato ora viene registrato e attende che {merchant} decida cosa farne.',
    underpaidBlocked:
      'Questo wallet non ha superato il controllo, quindi non può pagare il resto. Contatta {merchant}.',
    payRestFirstWallet:
      'Solo il wallet che ha pagato per primo, {wallet}, può pagare il resto. Collega quel wallet per pagarlo.',
    payRest: 'Paga il resto',
    reviewTitle: 'Pagamento registrato, in attesa di {merchant}',
    reviewScreening: 'Il pagamento è registrato e attende che {merchant} decida cosa farne.',
    reviewLate:
      'Il pagamento è arrivato dopo la chiusura della fattura. È registrato e attende che {merchant} decida cosa farne.',
    reviewOverpaid:
      "Hai inviato più dell'importo della fattura. Il pagamento è registrato e attende che {merchant} decida cosa farne.",
    reviewQuoteExpired:
      'Il pagamento è arrivato dopo la scadenza del blocco del prezzo. È registrato e attende che {merchant} decida cosa farne.',
    reviewUnverifiedArrival:
      "Il denaro è arrivato all'indirizzo di questa fattura, ma non si può confermare automaticamente. È registrato e attende che {merchant} lo verifichi.",
    reviewNote: "Per domande, contatta il venditore indicando l'hash della transazione che trovi nel tuo wallet.",
    refundedTitle: 'Rimborsato',
    refundedText: '{merchant} ha rimborsato questa fattura: {amount} {currency}.',
    expiredTitle: 'Questa fattura è scaduta',
    expiredText: 'Si poteva pagare fino al {date}. Chiedine una nuova a {merchant}; non ti è stato addebitato nulla.',
    expiredPartText: 'Si poteva pagare fino al {date}. È arrivata una parte del pagamento: {amount}.',
    expiredPartNoAmount: 'Si poteva pagare fino al {date}. È arrivata una parte del pagamento.',
    closedPartText: '{merchant} ha chiuso questa fattura. Sono arrivati {amount} del pagamento.',
    expiredPartRefund:
      "Per riavere il denaro, contatta {merchant} indicando l'hash della transazione che trovi nel tuo wallet.",
    expiredNote:
      'Un pagamento inviato dopo la scadenza arriva comunque al venditore, e solo il venditore può restituirlo: Quasar non trattiene fondi.',
    expiredWhileConfirming:
      "La fattura si è chiusa prima che il pagamento fosse confermato. Se arriva, viene registrato e mostrato a {merchant}, che decide cosa farne. Per domande, contatta {merchant} indicando l'hash della transazione che trovi nel tuo wallet.",
    expiredAfterQr:
      "Se hai pagato con il codice QR, il denaro è stato inviato a {merchant}, che decide cosa farne. Per domande, contatta {merchant} indicando l'hash della transazione che trovi nel tuo wallet.",
    expiredUnconfirmed:
      "Non è stato ancora possibile confermare il pagamento. Controlla il wallet: se il pagamento è partito, Quasar lo ricontrolla per 24 ore. Se arriva, viene registrato e mostrato a {merchant}, che decide cosa farne. Per domande, contatta {merchant} indicando l'hash della transazione che trovi nel tuo wallet.",
    unconfirmedTitle: 'Non è stato possibile confermare il pagamento',
    unconfirmedText: 'Controlla il wallet prima di pagare di nuovo: il pagamento potrebbe essere ancora in arrivo.',
    unconfirmedNote:
      'Quasar ricontrolla il tuo pagamento per 24 ore. Se arriva, viene registrato e mostrato a {merchant}.',
    unconfirmedContact:
      "Quasar non ricontrolla più questo pagamento. Se è partito dal tuo wallet, contatta {merchant} indicando l'hash della transazione.",
    unconfirmedNotReceived:
      "Quasar non ha alcuna registrazione di questo pagamento. Se è partito dal tuo wallet, contatta {merchant} indicando l'hash della transazione.",
    unconfirmedClosed:
      "Quasar non ha trovato questo pagamento sulla rete entro 24 ore e non lo controlla più. Se è partito dal tuo wallet, contatta {merchant} indicando l'hash della transazione.",
    unconfirmedRetrying:
      'Questa pagina continua a inviare a Quasar la transazione del tuo pagamento. Tienila aperta finché il pagamento non compare qui.',
    unconfirmedInvoiceFull:
      "Questa fattura non accetta altri pagamenti e Quasar non segue questo pagamento. Non pagare di nuovo; se è uscito dal tuo wallet, contatta {merchant} con l'hash della transazione.",
    unconfirmedTakenElsewhere:
      "Questa transazione è stata consegnata prima per un'altra fattura. Quasar la accredita alla fattura confermata dal wallet che l'ha inviata, e questa pagina mostra il risultato finché segue il pagamento. Non pagare di nuovo; se il tuo pagamento non compare qui, contatta {merchant} indicando l'hash della transazione.",
    unconfirmedUnmined:
      'Quasar legge questo pagamento per una settimana da quando ne è venuto a conoscenza e lo registra se va a buon fine. Controlla il tuo wallet; se è uscito e hai bisogno di aiuto, contatta {merchant} indicando l’hash di questa transazione.',
    unconfirmedNonceSpent:
      'Il tuo wallet ha usato il numero di questa transazione per un’altra che Quasar non è riuscito a trovare, quindi potrebbe essere uscito denaro dal wallet. Per ora non pagare di nuovo. Se l’hai accelerata, indica il suo hash qui sotto; altrimenti contatta {merchant} con questo hash di transazione.',
    unconfirmedArrivedUnverified:
      "Il denaro è arrivato all'indirizzo di questa fattura, ma non si può confermare automaticamente. È registrato e attende che il venditore lo verifichi. Non pagare di nuovo finché il venditore non risponde.",
    unconfirmedSettlementFailed:
      "La rete ha confermato il tuo pagamento, ma Quasar non l'ha registrato. Non pagare di nuovo; contatta {merchant} indicando l'hash della transazione.",
    unconfirmedSettlementRetrying:
      "La rete ha confermato il tuo pagamento, ma Quasar non l'ha ancora registrato. Quasar riprova ogni giorno per 30 giorni da quando ha saputo del pagamento. Non pagare di nuovo; contatta {merchant} indicando l'hash della transazione.",
    followingUntil: 'Questa pagina segue il pagamento fino a {time}. Più tardi, ricaricala per vedere l’esito.',
    nameHash: "Il tuo wallet mostra un'altra transazione?",
    nameHashField: 'Hash della transazione',
    nameHashSend: 'Controlla questa transazione',
    nameHashInvalid: 'Questa non è una transazione di questa rete.',
    nameHashRefused: 'Quasar non ha potuto registrare questa transazione. Contatta il venditore con il suo hash.',
    unconfirmedPayAgain: 'Il pagamento non è partito dal mio wallet',
    cancelledTitle: 'Questa fattura è stata annullata',
    cancelledText: "{merchant} l'ha annullata; non ti è stato addebitato nulla.",
    cancelledWhilePaying:
      "{merchant} l'ha annullata. Se il tuo pagamento arriva, viene registrato e mostrato a {merchant}, che decide cosa farne. Per domande, contatta {merchant} indicando l'hash della transazione che trovi nel tuo wallet.",
    cancelledAfterQr:
      "{merchant} l'ha annullata. Se hai pagato con il codice QR, il denaro è stato inviato a {merchant}, che decide cosa farne. Per domande, contatta {merchant} indicando l'hash della transazione che trovi nel tuo wallet.",
    requestWaits: 'Il tuo wallet chiede ancora il pagamento di questa fattura. Rifiuta quella richiesta.',
    replacedTitle: '{merchant} ha corretto questa fattura',
    replacedText: 'La sostituisce {number}. Questa fattura non si può più pagare.',
    replacedPaid:
      'Hai già pagato? Il pagamento non è passato a {number}: {merchant} lo vede e decide cosa farne. Prima di pagare di nuovo, contatta {merchant}.',
    replacedSettled: '{number} è già pagata: non resta nulla da pagare.',
    replacedAsked:
      'Il tuo wallet chiede ancora il pagamento di questa fattura. Rifiuta quella richiesta prima di pagare {number}.',
    replacesAsked:
      'Il tuo wallet chiede ancora il pagamento di {number}, sostituita da questa fattura. Rifiuta quella richiesta.',
    replacesPaid:
      'Hai già pagato {number}? Il pagamento non è passato a questa fattura: {merchant} lo vede e decide cosa farne.',
    replacesPaidContact: 'Prima di pagare di nuovo, contatta {merchant}.',
    openReplacement: 'Apri {number}',
    blockedTitle: 'Questo wallet non può pagare questa fattura',
    blockedText:
      'Questo wallet non ha superato il controllo, quindi non può pagare questa fattura. Non è stato inviato nulla. Se pensi che sia un errore, scrivi a {merchant} e chiedi che una persona riveda il controllo.',
    useAnotherWallet: 'Usa un altro wallet',
    contact: 'Contatta {merchant}',
    contactSubject: 'Fattura {number}',
  },
  leave: {
    title: 'Uscire dal pagamento?',
    text: 'Non è ancora stato inviato nulla. La fattura resta aperta fino al {date}: riaprila dallo stesso link o dal sito del venditore.',
    textNoDate:
      'Non è ancora stato inviato nulla. La fattura resta aperta: riaprila dallo stesso link o dal sito del venditore.',
    price: 'Il prezzo bloccato non viene conservato; al ritorno ne ottieni uno nuovo.',
    stay: 'Resta e paga',
    leave: 'Esci',
  },
  summary: {
    test: 'Test',
    testHint: 'Fattura di test: si paga su una rete di test.',
    sellerDetails: 'Dati del venditore',
    registration: 'Numero di registrazione',
    taxId: 'Partita IVA',
    terms: 'Termini',
    refundPolicy: 'Politica di rimborso',
    privacy: 'Privacy',
    payWithin: 'Termine di pagamento',
    refundAfter: 'Chiusura della fattura',
    until: 'fino al {date}',
    minutesLeft: 'Restano {minutes} minuti per pagare',
    oneMinuteLeft: 'Resta 1 minuto per pagare',
    invoice: 'Fattura',
    quantity: '{quantity} × {price}',
    subtotal: 'Imponibile',
    taxRate: 'IVA {rate}%',
    tax: 'IVA',
    total: 'Totale',
    poweredBy: 'Con tecnologia TUWA Quasar',
    help: 'Aiuto',
    compact: '{count} articoli · IVA incl. {tax}',
    compactOne: '{count} articolo · IVA incl. {tax}',
    compactNoTax: '{count} articoli',
    compactNoTaxOne: '{count} articolo',
    showOrder: 'Dettagli',
  },
  refund: {
    button: 'Rimborsa',
    title: 'Rimborso di {invoice}',
    amountTitle: 'Cosa rimborsare',
    modeFiat: 'Un importo',
    modeFiatText: 'In {currency}, convertito al cambio attuale',
    modeExact: 'Tutto quanto ricevuto',
    modeExactText: 'I token arrivati con il pagamento, così come sono',
    amount: 'Importo, {currency}',
    amountHint: 'Fino a {amount}',
    reason: 'Motivo (facoltativo)',
    continue: 'Continua',
    movedTitle: 'Il prezzo è cambiato',
    movedText:
      'Il prezzo di {symbol} è cambiato dopo il pagamento, quindi questo importo richiede un numero diverso di token.',
    movedSend: 'Questo rimborso invia',
    movedAtPayment: 'Al tasso del pagamento',
    movedReceived: 'Il pagamento ha portato',
    movedExact: 'Per restituire i token così come sono arrivati, torna indietro e scegli «{exact}».',
    movedContinue: 'Continua con questo importo',
    movedBack: 'Indietro',
    askTitle: 'Dove va il rimborso',
    askContract:
      "Questo pagamento è arrivato da un contratto (un pool, un router o un exchange), non da un wallet. Un rimborso rimandato a quel contratto potrebbe andare perso: chiedi un indirizzo all'acquirente e inseriscilo.",
    askSeveral:
      "Questo pagamento è arrivato da più indirizzi e Quasar non può stabilire quale sia dell'acquirente. Un rimborso va a un solo indirizzo: chiedi all'acquirente dove inviarlo.",
    askSplit: "Se l'acquirente vuole ricevere il denaro su più indirizzi, invia a ciascuno un rimborso separato.",
    askSent: 'ha inviato {amount}',
    askSentByContract: 'un contratto: un rimborso rimandato a quel contratto potrebbe andare perso',
    askAnother: 'Altro indirizzo',
    askMore: 'altri indirizzi: {count}',
    askUnknown: "Quasar deve sapere dove va questo rimborso: chiedi un indirizzo all'acquirente e inseriscilo.",
    askSender: 'Inviato da',
    askAddress: 'Indirizzo di rimborso',
    askMeasure:
      "TUWA attribuisce questo indirizzo all'istituto {institution}, a cui si applica una misura speciale FinCEN. È un wallet dell'istituto stesso: un rimborso inviato lì potrebbe non arrivare all'acquirente. Chiedi all'acquirente un altro indirizzo oppure conferma il rimborso a questo. Il provvedimento vieta agli istituti finanziari statunitensi di inviare fondi a {institution} e di ricevere fondi da questo istituto. FinCEN ha spiegato come un istituto finanziario statunitense restituisce i fondi già ricevuti: se sei un istituto di questo tipo, chiedi al tuo avvocato prima di inviare questo rimborso, a questo indirizzo o a un altro.",
    askMeasureUnnamed:
      "TUWA attribuisce l'indirizzo di rimborso a un istituto a cui si applica una misura speciale FinCEN: indica un altro indirizzo oppure conferma il rimborso a questo.",
    askOwnList:
      'Questo indirizzo è nella tua lista di indirizzi da cui non accetti denaro. Indica un altro indirizzo oppure conferma il rimborso a questo.',
    askConfirm: 'Rimborsa a questo indirizzo',
    askListedSince: 'nella tua lista dal giorno {day}',
    requesting: 'Richiesta a Quasar di preparare il rimborso…',
    connectTitle: 'Collega un wallet',
    connectText:
      'Il rimborso parte su {network}, la rete del pagamento. Qualsiasi wallet con {symbol} su quella rete può inviarlo.',
    connectHandOverText:
      'Un trasferimento per questo rimborso è già stato inviato da questo browser, ma Quasar non ha ancora registrato la sua transazione. Collega un wallet per inviare questa transazione a Quasar: non viene inviato un secondo trasferimento.',
    connect: 'Collega wallet',
    connectUnavailable: 'Questa pagina non può collegare un wallet. Invia il rimborso dal tuo wallet, poi registralo.',
    confirmTitle: 'Conferma il rimborso',
    send: 'Invia',
    to: 'A',
    thePayer: 'chi ha pagato',
    theSender: 'chi ha inviato questo trasferimento',
    theNamed: "l'indirizzo che hai indicato",
    from: 'Da',
    balance: 'Contiene {amount}',
    networkFee: 'Commissione di rete',
    feeEstimate: '≈ {amount} · dal tuo wallet',
    sendRefund: 'Invia rimborso',
    switchTo: 'Passa a {network}',
    walletTitle: 'Conferma in {wallet}',
    walletText: 'Conferma il trasferimento di {amount} su {network}.',
    switchTitle: 'Approva il cambio in {wallet}',
    submitting: 'Invio della transazione a Quasar…',
    onItsWay: 'In arrivo',
    status: 'Stato',
    pending: 'In attesa',
    transaction: 'Transazione',
    network: 'Rete',
    waiting: '{network} · in attesa di conferma',
    canClose: 'Puoi chiudere questa finestra: la fattura mostra come procede il rimborso.',
    refunded: 'Rimborsato',
    creditNote: 'Nota di credito',
    done: 'Fatto',
    failedShort: "Parte del rimborso è arrivata all'acquirente. Invia di nuovo il rimborso: parte solo ciò che manca.",
    failedTitle: 'Il rimborso non è riuscito',
    failedWithdrawnTitle: 'Hai ritirato il rimborso',
    failedCancelledTitle: 'Hai annullato il rimborso',
    failedByHand:
      'La transazione di questo rimborso non può chiuderlo: verificala a mano con i rimborsi della fattura.',
    failedText:
      'La transazione non è riuscita su {network}; è stata spesa solo la commissione di rete. Invia di nuovo il rimborso.',
    failedFromBuyer:
      'È stato inviato dal wallet a cui doveva tornare o da un wallet che ha pagato la fattura, quindi non è stato restituito nulla. Invialo di nuovo da un altro wallet.',
    failedNotFound:
      'La sua transazione non è stata trovata in tempo o è stata sostituita: potrebbe comunque essere arrivata.',
    failedDropped: 'La sua transazione non è stata trovata sulla rete: potrebbe comunque essere arrivata.',
    failedTooEarly: 'La sua transazione è precedente al pagamento: non è questo rimborso.',
    failedNoTransfer: 'La sua transazione non ha inviato nulla che Quasar possa vedere al wallet di destinazione.',
    failedMayHaveLandedWarning:
      "Questo rimborso potrebbe aver raggiunto l'acquirente. Se il primo rimborso ha raggiunto l'acquirente, uno nuovo lo rimborsa due volte. Controlla il tuo wallet prima di confermare.",
    failedWithdrawn: "L'hai ritirato prima dell'invio.",
    failedCancelling:
      "L'hai annullato nel tuo wallet. Potrai inviarlo di nuovo quando l'annullamento sarà definitivo, di solito in pochi minuti.",
    failedCancelled: "L'hai annullato nel tuo wallet, quindi non è stato inviato nulla. Puoi inviarlo di nuovo.",
    failedResendConfirmed: 'Hai confermato che non è uscito dal tuo wallet: può essere inviato di nuovo.',
    failedUnmatchedNote:
      'Il trasferimento attende ancora il rimborso. Chiudi questa finestra: la sua riga indica cosa fare dopo.',
    notSent: 'Non inviato',
    askedBeforeTitle: 'Controlla prima il wallet',
    askedBefore:
      "A un wallet è già stato chiesto di inviare un rimborso per questa fattura, ma questa pagina non sa com'è andata a finire. Se il wallet ha inviato il rimborso, registra la transazione. In caso contrario, rifiuta lì le richieste ancora aperte e invia il rimborso.",
    foundTitle: 'Trovato un trasferimento sulla rete',
    found:
      "A un wallet è già stato chiesto di inviare un rimborso per questa fattura, e la rete mostra questo trasferimento: molto probabilmente il denaro è già partito. Registralo e Quasar lo verificherà on-chain. Se invii di nuovo il rimborso, l'acquirente potrebbe ricevere il denaro due volte.",
    foundOther: 'Ho verificato: questo trasferimento è un altro pagamento, non un rimborso per questa fattura.',
    otherRequest:
      "Nel tuo wallet o in un altro potrebbe essere ancora aperta un'altra richiesta di inviare un rimborso per questa fattura. Rifiutala lì: se viene confermata anche quella, l'acquirente potrebbe ricevere il denaro due volte.",
    notEnough: '{symbol} insufficienti su {address}: contiene {balance}.',
    declined: 'Hai rifiutato la richiesta in {wallet}.',
    unsupported: '{wallet} non può inviare questo rimborso.',
    wrongNetwork: "{wallet} è su un'altra rete, quindi non è stato inviato nulla. Passa a {network} e invia di nuovo.",
    failed: 'Il wallet non ha inviato il rimborso. Riprova.',
    noRecipient: 'Il wallet di chi ha pagato non è noto, quindi questo rimborso non può essere inviato da qui.',
    unreachable: 'Quasar non risponde, quindi non è stato inviato nulla. Riprova tra poco.',
    refusedAmount: "L'importo supera quanto resta da rimborsare.",
    refusedNotRefundable: 'Questo pagamento non può più essere rimborsato.',
    refusedWhole: 'Un pagamento in revisione si rimborsa per intero.',
    refusedExact: 'Una parte di questo pagamento è già stata restituita: il resto si rimborsa indicando un importo.',
    refusedBlocked: 'Un controllo di conformità blocca il wallet da rimborsare. Non è possibile inviargli nulla.',
    refusedSanctioned:
      'Almeno uno dei wallet che hanno inviato questo denaro è in una lista delle sanzioni. Finché è nella lista, questo denaro non può essere rimborsato tramite Quasar, né a quel wallet né a nessun altro. Se le sanzioni statunitensi si applicano a te (ad esempio perché sei un’azienda o un cittadino degli Stati Uniti), la legge può importi di bloccare questi fondi e di segnalarli all’OFAC, l’ufficio sanzioni del Dipartimento del Tesoro degli Stati Uniti, entro 10 giorni lavorativi. Il termine di 10 giorni lavorativi potrebbe essere iniziato prima di oggi. Chiedi al tuo avvocato cosa farne.',
    refusedScreening:
      'Il controllo di conformità del wallet non ha risposto. Non è stato inviato nulla. Riprova tra poco.',
    refusedNotWaiting: 'Questo rimborso non attende più una transazione. Non è stato inviato nulla.',
    refusedMayHaveLanded:
      'Una transazione precedente di questo rimborso potrebbe essere andata a buon fine. Controllala prima di richiederlo di nuovo.',
    refusedPrice: 'Al momento non è possibile leggere il prezzo. Riprova tra poco.',
    refusedNoPrice:
      "Quasar non ha un prezzo per questo metodo di pagamento, quindi non può calcolare l'importo. Se puoi ancora scegliere «{exact}», il prezzo non serve. Se l'app non ha un endpoint RPC per la rete del feed dei prezzi, aggiungine uno nelle impostazioni dell'app.",
    refusedTestOnly: 'Questo nodo accetta solo reti di test.',
    refusedAddress: 'Questo non è un indirizzo della rete del pagamento.',
    refusedNetwork: 'Non è stato possibile leggere la rete. Riprova più tardi.',
    refusedOther: 'Quasar ha rifiutato questo rimborso. Non è stato inviato nulla.',
    slowNote:
      'Quasar non vede ancora questa transazione in rete. Se il wallet mostra un altro hash, perché è stata accelerata o annullata lì, registralo.',
    nothingSent: 'Non è stato inviato nulla: il rimborso attende la sua transazione.',
    notHandedOver:
      'Il rimborso è stato inviato, ma Quasar non ha ancora registrato la sua transazione. Invia di nuovo la transazione a Quasar: il rimborso non viene inviato due volte.',
    sentTitle: 'Rimborso inviato',
    sentRefused:
      "Il tuo wallet ha inviato questa transazione, ma Quasar non l'ha conteggiata per questo rimborso. Il denaro potrebbe aver raggiunto l'acquirente: controlla la transazione prima di inviare altro.",
    handOver: 'Invia di nuovo a Quasar',
    record: 'Registra rimborso',
    recordHint:
      "L'hai inviato in un altro modo? Registra il rimborso con la sua transazione: Quasar la verifica on-chain.",
    recordFailed: 'Registra la transazione che lo ha pagato',
    recordFailedHint:
      "Il rimborso ha già raggiunto l'acquirente o la transazione è stata sostituita nel wallet? Registra la transazione nella scheda della fattura.",
    close: 'Chiudi',
    txTitle: 'Rimborso di {invoice}',
    txDescription: '{amount} a chi ha pagato',
    txDescriptionSender: '{amount} a chi ha inviato il trasferimento',
    txDescriptionNamed: "{amount} all'indirizzo che hai indicato",
  },
};
