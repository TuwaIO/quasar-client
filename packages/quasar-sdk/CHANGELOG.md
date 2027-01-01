# Changelog

## [0.20.0](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.19.0...quasar-sdk-v0.20.0) (2027-01-01)


### Features

* **nova-payments:** ask the merchant where a refund goes ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **nova-payments:** guide phone browsers without a wallet to a wallet app ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **nova-payments:** let a company in the United States leave the tax ID empty ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **nova-payments:** say how to pay with Phantom on a test network of Solana ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **nova-payments:** show a hint of the app under the reason of a refund with reasonHint ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **payments-sdk:** build on the stable 1.0 packages of the TUWA SDK ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **quasar-sdk:** accept a payment on the review it was checked on, with reviewVersion ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **quasar-sdk:** close a refund that arrived short with closeShortRefund ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **quasar-sdk:** repeat a read once when the server is not ready, within one timeout ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **quasar-sdk:** return the test event of the dashboard from verifyWebhook with its own type ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **quasar-sdk:** tell with issuedBy where an invoice was issued ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **quasar-sdk:** tell with mightHaveLanded when a failed transaction may have gone through ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))


### Bug Fixes

* a CommonJS project gets types of its own for every entry ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **nova-payments:** follow a payment whose answer was lost, and offer no second one ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **nova-payments:** keep a long name of a seller inside the buttons and rows of a small phone ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **nova-payments:** tell the buyer of a corrected invoice what is still open of the old one ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **nova-payments:** tell what gas limit to set when a payment ran out of gas ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))
* **quasar-sdk:** the client talks to the address of baseUrl alone ([2c35ef6](https://github.com/TuwaIO/quasar-client/commit/2c35ef603b83a606a1e0d6da8f102999cc1d4064))

## [0.19.0](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.18.0...quasar-sdk-v0.19.0) (2026-11-26)


### Features

* the checkout of the Payments passes: several Solana RPC URLs, refunds, toasts and narrow phones ([#40](https://github.com/TuwaIO/quasar-client/issues/40)) ([1d6ccbd](https://github.com/TuwaIO/quasar-client/commit/1d6ccbd2e68566720f72da526219215c2123a46c))

## [0.18.0](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.17.1...quasar-sdk-v0.18.0) (2026-11-21)


### Features

* **quasar-sdk:** the test event of an endpoint (webhook.test) ([#38](https://github.com/TuwaIO/quasar-client/issues/38)) ([7d5654a](https://github.com/TuwaIO/quasar-client/commit/7d5654a016cde46c650d8e996b41161609152973))

## [0.17.1](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.17.0...quasar-sdk-v0.17.1) (2026-11-20)


### Bug Fixes

* **quasar-sdk:** the refusals of refund() and acceptPayment(), and what refund.reverted keeps ([#36](https://github.com/TuwaIO/quasar-client/issues/36)) ([689b21e](https://github.com/TuwaIO/quasar-client/commit/689b21eaffdb40d4efdb26a3053127dc5a65d5f3))

## [0.17.0](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.16.0...quasar-sdk-v0.17.0) (2026-11-20)


### Features

* **quasar-sdk:** the Payments API answers of 3.1a in the SDK and the OpenAPI description ([387a282](https://github.com/TuwaIO/quasar-client/commit/387a28282d085d85352827ab2ccdc4fb030d706e))

## [0.16.0](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.15.0...quasar-sdk-v0.16.0) (2026-11-18)


### Features

* **quasar-sdk:** a credited transfer the network took back carries revertedAt ([#32](https://github.com/TuwaIO/quasar-client/issues/32)) ([58fee75](https://github.com/TuwaIO/quasar-client/commit/58fee7563799da518e5c4e46b65fae93cc4015cf))

## [0.15.0](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.14.1...quasar-sdk-v0.15.0) (2026-11-18)


### Features

* **payments:** a refund taken back has a status of its own, withdrawn ([#30](https://github.com/TuwaIO/quasar-client/issues/30)) ([9d3582f](https://github.com/TuwaIO/quasar-client/commit/9d3582f627f0a8a9055445303e90a20bda07d644))

## [0.14.1](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.14.0...quasar-sdk-v0.14.1) (2026-11-17)


### Bug Fixes

* **deps:** update Next.js to 16.4.6, @tuwaio/nova-* to 0.16.0, @tuwaio/sdk to 0.9.5, and share pixel flight helpers ([#27](https://github.com/TuwaIO/quasar-client/issues/27)) ([9e5e2e5](https://github.com/TuwaIO/quasar-client/commit/9e5e2e5da643e24dfc685189717d7a9e5145a45a))

## [0.14.0](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.13.0...quasar-sdk-v0.14.0) (2026-11-15)


### Features

* **nova-payments:** an invoice's own address, checked in the buyer's browser ([#25](https://github.com/TuwaIO/quasar-client/issues/25)) ([cfe0d16](https://github.com/TuwaIO/quasar-client/commit/cfe0d162f30ebd3ee261851c835b163b8a6ea853))

## [0.13.0](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.12.0...quasar-sdk-v0.13.0) (2026-11-15)


### Features

* **payments:** check the payee of every quote before the checkout shows or pays it, and pin payout addresses ([#21](https://github.com/TuwaIO/quasar-client/issues/21)) ([c5bfa00](https://github.com/TuwaIO/quasar-client/commit/c5bfa009d8e7e5c7257ae9dad9b01f6e28cf112b))

## [0.12.0](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.11.0...quasar-sdk-v0.12.0) (2026-11-15)


### Features

* **payments:** names that never read as escrow: needs review, accept payment, unmatched transfers ([#19](https://github.com/TuwaIO/quasar-client/issues/19)) ([a0897fd](https://github.com/TuwaIO/quasar-client/commit/a0897fd77f0289dbf3835d811b73f642371121db))

## [0.11.0](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.10.0...quasar-sdk-v0.11.0) (2026-11-14)


### Features

* **payments:** a gasless payment sent from the page's one-time account ([#17](https://github.com/TuwaIO/quasar-client/issues/17)) ([afdfcab](https://github.com/TuwaIO/quasar-client/commit/afdfcabab5a09da90496f44a32c22f6cdd140e3c))

## [0.10.0](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.9.0...quasar-sdk-v0.10.0) (2026-11-14)


### Features

* **payments:** the checkout names a payer that receives the payment ([35a8d6a](https://github.com/TuwaIO/quasar-client/commit/35a8d6a979f88fe0e7d20142986d1c6c9f135a50))
* **payments:** the SDK and the checkout without subscriptions ([35a8d6a](https://github.com/TuwaIO/quasar-client/commit/35a8d6a979f88fe0e7d20142986d1c6c9f135a50))

## [0.9.0](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.8.0...quasar-sdk-v0.9.0) (2026-11-13)


### Features

* **nova-payments:** the checkout in paper and ink, with a status that changes in place ([#12](https://github.com/TuwaIO/quasar-client/issues/12)) ([b9cda06](https://github.com/TuwaIO/quasar-client/commit/b9cda060ec2abbd2995b4f32fa51a0735b07ee5b))

## [0.8.0](https://github.com/TuwaIO/quasar-client/compare/quasar-sdk-v0.7.3...quasar-sdk-v0.8.0) (2026-11-07)


### Features

* stable TUWA packages and the audit fixes of the checkout and refunds ([6bfb6aa](https://github.com/TuwaIO/quasar-client/commit/6bfb6aadb80460d573522eec1dc35e05ba320d6f))
* stable TUWA packages and the audit fixes of the checkout and refunds ([6bfb6aa](https://github.com/TuwaIO/quasar-client/commit/6bfb6aadb80460d573522eec1dc35e05ba320d6f))

## [0.7.3](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.7.2...quasar-sdk-v0.7.3) (2026-10-28)


### Bug Fixes

* **deps:** Nova 0.10.7, Satellite Connect 0.11.2, SIWX, Pulsar 0.11.1 and Orbit 0.7.2 — wallet lists update live ([ed3e152](https://github.com/TuwaIO/sdk/commit/ed3e152bb4e468e36a3321052b2490f1f461380a))

## [0.7.2](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.7.1...quasar-sdk-v0.7.2) (2026-10-20)


### Bug Fixes

* updated packages ([b41d71b](https://github.com/TuwaIO/sdk/commit/b41d71b2d75a8fc6797a4b41c5abcc71bfedee46))

## [0.7.1](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.7.0...quasar-sdk-v0.7.1) (2026-10-16)


### Bug Fixes

* updated packages ([03c3c9b](https://github.com/TuwaIO/sdk/commit/03c3c9bcc3f0c315ed9dd5e45d070aa4a512aa8a))

## [0.7.0](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.6.0...quasar-sdk-v0.7.0) (2026-10-15)


### Features

* updated packages ([5e4fc8f](https://github.com/TuwaIO/sdk/commit/5e4fc8f3c5768cfd431bd2da1d1017069bf2dd3c))

## [0.6.0](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.5.0...quasar-sdk-v0.6.0) (2026-10-14)


### Features

* EIP-5792 batch hashes ([0426cb4](https://github.com/TuwaIO/sdk/commit/0426cb4f1661941d11d4c4abaf01a41f2d8537f5))

## [0.5.0](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.4.1...quasar-sdk-v0.5.0) (2026-10-10)


### Features

* update to the latest TUWA packages and shorten the Solana install command ([9865af2](https://github.com/TuwaIO/sdk/commit/9865af20e4cfb578fcff8179e275b0661f7b8991))

## [0.4.1](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.4.0...quasar-sdk-v0.4.1) (2026-10-08)


### Bug Fixes

* packages description ([38a7b0f](https://github.com/TuwaIO/sdk/commit/38a7b0f2f399681f5836e0fc43acf64e9a30dfa5))

## [0.4.0](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.3.0...quasar-sdk-v0.4.0) (2026-10-07)


### Features

* TUWA packages from the orbit 0.5 and SIWX 0.6 wave ([aaec6af](https://github.com/TuwaIO/sdk/commit/aaec6afb2c77bb5ea96032a6e3b9cb6cb8db7f78))

## [0.3.0](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.2.1...quasar-sdk-v0.3.0) (2026-10-03)


### Features

* move to the genesis-hash Solana chain ID releases ([71f83c2](https://github.com/TuwaIO/sdk/commit/71f83c272dcc79d9b5d3b9d72617a96c822c661b))

## [0.2.1](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.2.0...quasar-sdk-v0.2.1) (2026-10-02)


### Bug Fixes

* updated packages ([289e751](https://github.com/TuwaIO/sdk/commit/289e7516240f94af774cde95a20214032f0067a7))

## [0.2.0](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.1.12...quasar-sdk-v0.2.0) (2026-09-30)


### Features

* packages docs layout and minor code fixes ([df3e083](https://github.com/TuwaIO/sdk/commit/df3e0832a38465f8a1bff104e6af626bd3f81e66))


### Bug Fixes

* updated packages ([d72f8e7](https://github.com/TuwaIO/sdk/commit/d72f8e773eb96b75740fcc711cfbb1f45e5091d8))

## [0.1.12](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.1.11...quasar-sdk-v0.1.12) (2026-09-10)


### Bug Fixes

* quasar cli reconnect logic ([4d4cdf7](https://github.com/TuwaIO/sdk/commit/4d4cdf7c1330aaf1c32ed2bdbe56a5e77db10ab4))

## [0.1.11](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.1.10...quasar-sdk-v0.1.11) (2026-09-10)


### Bug Fixes

* quasar sdk cli ([1fc118a](https://github.com/TuwaIO/sdk/commit/1fc118a5a9fe5e5f03fcf558164e865ca1f5f45e))

## [0.1.10](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.1.9...quasar-sdk-v0.1.10) (2026-09-10)


### Bug Fixes

* updated cli ([c403061](https://github.com/TuwaIO/sdk/commit/c403061581d981d8435b59ef0f245a59437327f2))

## [0.1.9](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.1.8...quasar-sdk-v0.1.9) (2026-09-10)


### Bug Fixes

* added quasar sdk listen script ([fe7ae98](https://github.com/TuwaIO/sdk/commit/fe7ae98bcf85a80c2c26817955bae140648ca6d1))

## [0.1.8](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.1.7...quasar-sdk-v0.1.8) (2026-09-08)


### Bug Fixes

* updated packages & tests & docs ([b43101a](https://github.com/TuwaIO/sdk/commit/b43101a72629bbc2bc76bacc3f7a05fe3d028670))

## [0.1.7](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.1.6...quasar-sdk-v0.1.7) (2026-08-15)

### Bug Fixes

- updated packages ([0828c1f](https://github.com/TuwaIO/sdk/commit/0828c1fce0f691f4fdb5eed9ae763911f03fc2e5))

## [0.1.6](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.1.5...quasar-sdk-v0.1.6) (2026-08-14)

### Bug Fixes

- updated packages ([796e25d](https://github.com/TuwaIO/sdk/commit/796e25d37adb6790cba5c62fd4c78fa232fa90a8))

## [0.1.5](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.1.4...quasar-sdk-v0.1.5) (2026-08-14)

### Bug Fixes

- updated packages and added exports test ([c6d3577](https://github.com/TuwaIO/sdk/commit/c6d35771b1b2a04b57a3b5c28563feecd2b9abe7))

## [0.1.4](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.1.3...quasar-sdk-v0.1.4) (2026-08-14)

### Bug Fixes

- updated packages & docs & added tests ([b80dfe9](https://github.com/TuwaIO/sdk/commit/b80dfe9cba49e49c1ba917a2cd745090411e4964))

## [0.1.3](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.1.2...quasar-sdk-v0.1.3) (2026-08-09)

### Bug Fixes

- updated packages ([a347c2b](https://github.com/TuwaIO/sdk/commit/a347c2bce72bd3873bf195b72fb18f646b44bc25))

## [0.1.2](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.1.1...quasar-sdk-v0.1.2) (2026-08-08)

### Bug Fixes

- updated packages ([d1df225](https://github.com/TuwaIO/sdk/commit/d1df225326f3f534cb4c50aed292d186e9f79737))

## [0.1.1](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.1.0...quasar-sdk-v0.1.1) (2026-08-08)

### Bug Fixes

- exports ([4e80215](https://github.com/TuwaIO/sdk/commit/4e802150a93f2783a193f749ed5aec08d853762d))

## [0.1.0](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.18...quasar-sdk-v0.1.0) (2026-08-08)

### Features

- SIWX integration; docs and packages updated ([#26](https://github.com/TuwaIO/sdk/issues/26)) ([0f11378](https://github.com/TuwaIO/sdk/commit/0f11378465b18854b404105cc5275b1c80cc5250))

## [0.0.18](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.17...quasar-sdk-v0.0.18) (2026-08-03)

### Bug Fixes

- updated preFlightTxCheck request link ([a65e810](https://github.com/TuwaIO/sdk/commit/a65e81034146ddabbc8d36b424e56adddc0c4f27))

## [0.0.17](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.16...quasar-sdk-v0.0.17) (2026-08-02)

### Bug Fixes

- updated packages and fix docs ([ba2e03d](https://github.com/TuwaIO/sdk/commit/ba2e03dca558ec1b06c49b4773377e03f6a5a8c2))

## [0.0.16](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.15...quasar-sdk-v0.0.16) (2026-08-02)

### Bug Fixes

- updated shared react imports ([3959828](https://github.com/TuwaIO/sdk/commit/3959828a1442f72e5488e7afae933536ba1256af))

## [0.0.15](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.14...quasar-sdk-v0.0.15) (2026-08-02)

### Bug Fixes

- health check url ([ce77223](https://github.com/TuwaIO/sdk/commit/ce7722372111f89b443e3f7c52ae1ea55eec61fe))

## [0.0.14](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.13...quasar-sdk-v0.0.14) (2026-08-02)

### Bug Fixes

- updated packages and added preFlightTxCheck utility ([11560fe](https://github.com/TuwaIO/sdk/commit/11560fe42c2f6ec85c9300d3261a289cc863a57b))

## [0.0.13](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.12...quasar-sdk-v0.0.13) (2026-07-31)

### Bug Fixes

- updated packages ([27562fc](https://github.com/TuwaIO/sdk/commit/27562fc33690e573117c4036dd7518a0cc660bde))

## [0.0.12](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.11...quasar-sdk-v0.0.12) (2026-07-24)

### Bug Fixes

- updated packages and added socket.json ([832f393](https://github.com/TuwaIO/sdk/commit/832f393485b36ddf74f1dd91c87a5642e009c9a0))

## [0.0.11](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.10...quasar-sdk-v0.0.11) (2026-07-24)

### Bug Fixes

- initialize TUWA sdk and docs update ([#13](https://github.com/TuwaIO/sdk/issues/13)) ([535f6aa](https://github.com/TuwaIO/sdk/commit/535f6aaf3e8111546de34a3efddfc0d9b38c7cb7))

## [0.0.10](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.9...quasar-sdk-v0.0.10) (2026-05-28)

### Bug Fixes

- updated packages ([3fed4a0](https://github.com/TuwaIO/sdk/commit/3fed4a0a3768a84650f1f3185b528a90d66abd49))

## [0.0.9](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.8...quasar-sdk-v0.0.9) (2026-05-21)

### Bug Fixes

- quasar-sdk react & WIP: docs ([b05fae9](https://github.com/TuwaIO/sdk/commit/b05fae9136e7293e95d99f17db87708078a6e480))

## [0.0.8](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.7...quasar-sdk-v0.0.8) (2026-05-15)

### Bug Fixes

- auth max age ([e0ea6d4](https://github.com/TuwaIO/sdk/commit/e0ea6d481944a34ec9055065e956b50d06b8c4dd))

## [0.0.7](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.6...quasar-sdk-v0.0.7) (2026-05-15)

### Bug Fixes

- updated auth logic ([074a887](https://github.com/TuwaIO/sdk/commit/074a887cb6f4ce0fff3acdd5a1d1af68622b32ae))

## [0.0.6](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.5...quasar-sdk-v0.0.6) (2026-05-14)

### Bug Fixes

- updated packages ([726fd50](https://github.com/TuwaIO/sdk/commit/726fd5024ca2c817e3a198037a64992a0902c9a5))

## [0.0.5](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.4...quasar-sdk-v0.0.5) (2026-05-13)

### Bug Fixes

- added auth provider and a little fix docs ([#6](https://github.com/TuwaIO/sdk/issues/6)) ([6fb6b88](https://github.com/TuwaIO/sdk/commit/6fb6b887ab9c11b83f9bd1a51a50f78d38460b5b))

## [0.0.4](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.3...quasar-sdk-v0.0.4) (2026-05-09)

### Bug Fixes

- updated packages ([62fcf81](https://github.com/TuwaIO/sdk/commit/62fcf811fe75b7cd67fb6a98be4dcfacd3576377))

## [0.0.3](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.2...quasar-sdk-v0.0.3) (2026-05-09)

### Bug Fixes

- updated packages ([dd36ab2](https://github.com/TuwaIO/sdk/commit/dd36ab2a9733cf7683f73f5f93c09058ed4115b0))

## [0.0.2](https://github.com/TuwaIO/sdk/compare/quasar-sdk-v0.0.1...quasar-sdk-v0.0.2) (2026-04-28)

### Bug Fixes

- added docs and initial pulsar module logic ([#2](https://github.com/TuwaIO/sdk/issues/2)) ([5ed07f3](https://github.com/TuwaIO/sdk/commit/5ed07f334259ccb97210b2c584d5a01387f5eb66))
- initial release ([#3](https://github.com/TuwaIO/sdk/issues/3)) ([827a9ea](https://github.com/TuwaIO/sdk/commit/827a9eaa25dc84d31a723923a99af052d2772ee1))
- initialize ([a302c14](https://github.com/TuwaIO/sdk/commit/a302c1462dc9468a2f33f7e1c21bc4ff873d2ff5))
- updated docs generation ([3213815](https://github.com/TuwaIO/sdk/commit/32138154b3282b03f5cfe2de623cd732cd3ee087))
