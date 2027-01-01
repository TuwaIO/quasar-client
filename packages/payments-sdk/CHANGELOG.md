# Changelog

## [0.4.0](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.3.0...payments-sdk-v0.4.0) (2027-01-01)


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


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.9.0
    * @tuwaio/quasar-sdk bumped to 0.20.0

## [0.3.0](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.2.6...payments-sdk-v0.3.0) (2026-11-26)


### Features

* the checkout of the Payments passes: several Solana RPC URLs, refunds, toasts and narrow phones ([#40](https://github.com/TuwaIO/quasar-client/issues/40)) ([1d6ccbd](https://github.com/TuwaIO/quasar-client/commit/1d6ccbd2e68566720f72da526219215c2123a46c))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.8.0
    * @tuwaio/quasar-sdk bumped to 0.19.0

## [0.2.6](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.2.5...payments-sdk-v0.2.6) (2026-11-21)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.7.4
    * @tuwaio/quasar-sdk bumped to 0.18.0

## [0.2.5](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.2.4...payments-sdk-v0.2.5) (2026-11-20)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.7.3
    * @tuwaio/quasar-sdk bumped to 0.17.1

## [0.2.4](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.2.3...payments-sdk-v0.2.4) (2026-11-20)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.7.2
    * @tuwaio/quasar-sdk bumped to 0.17.0

## [0.2.3](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.2.2...payments-sdk-v0.2.3) (2026-11-18)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.7.1
    * @tuwaio/quasar-sdk bumped to 0.16.0

## [0.2.2](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.2.1...payments-sdk-v0.2.2) (2026-11-18)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.7.0
    * @tuwaio/quasar-sdk bumped to 0.15.0

## [0.2.1](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.2.0...payments-sdk-v0.2.1) (2026-11-17)


### Bug Fixes

* **deps:** update Next.js to 16.4.6, @tuwaio/nova-* to 0.16.0, @tuwaio/sdk to 0.9.5, and share pixel flight helpers ([#27](https://github.com/TuwaIO/quasar-client/issues/27)) ([9e5e2e5](https://github.com/TuwaIO/quasar-client/commit/9e5e2e5da643e24dfc685189717d7a9e5145a45a))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.6.1
    * @tuwaio/quasar-sdk bumped to 0.14.1

## [0.2.0](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.1.5...payments-sdk-v0.2.0) (2026-11-15)


### Features

* **nova-payments:** an invoice's own address, checked in the buyer's browser ([#25](https://github.com/TuwaIO/quasar-client/issues/25)) ([cfe0d16](https://github.com/TuwaIO/quasar-client/commit/cfe0d162f30ebd3ee261851c835b163b8a6ea853))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.6.0
    * @tuwaio/quasar-sdk bumped to 0.14.0

## [0.1.5](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.1.4...payments-sdk-v0.1.5) (2026-11-15)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.5.1

## [0.1.4](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.1.3...payments-sdk-v0.1.4) (2026-11-15)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.5.0
    * @tuwaio/quasar-sdk bumped to 0.13.0

## [0.1.3](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.1.2...payments-sdk-v0.1.3) (2026-11-15)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.4.0
    * @tuwaio/quasar-sdk bumped to 0.12.0

## [0.1.2](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.1.1...payments-sdk-v0.1.2) (2026-11-14)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.3.0
    * @tuwaio/quasar-sdk bumped to 0.11.0

## [0.1.1](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.1.0...payments-sdk-v0.1.1) (2026-11-14)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.2.0
    * @tuwaio/quasar-sdk bumped to 0.10.0

## [0.1.0](https://github.com/TuwaIO/quasar-client/compare/payments-sdk-v0.0.1...payments-sdk-v0.1.0) (2026-11-13)


### Features

* **nova-payments:** the checkout in paper and ink, with a status that changes in place ([#12](https://github.com/TuwaIO/quasar-client/issues/12)) ([b9cda06](https://github.com/TuwaIO/quasar-client/commit/b9cda060ec2abbd2995b4f32fa51a0735b07ee5b))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.1.0
    * @tuwaio/quasar-sdk bumped to 0.9.0

## 0.0.1 (2026-11-07)


### Features

* stable TUWA packages and the audit fixes of the checkout and refunds ([6bfb6aa](https://github.com/TuwaIO/quasar-client/commit/6bfb6aadb80460d573522eec1dc35e05ba320d6f))
* stable TUWA packages and the audit fixes of the checkout and refunds ([6bfb6aa](https://github.com/TuwaIO/quasar-client/commit/6bfb6aadb80460d573522eec1dc35e05ba320d6f))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @tuwaio/nova-payments bumped to 0.0.1
    * @tuwaio/quasar-sdk bumped to 0.8.0
