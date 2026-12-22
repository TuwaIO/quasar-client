/**
 * @file The check of an invoice's own address (ERC-5564, scheme 1, secp256k1) in the buyer's browser, so the checkout
 * shows Quasar's address only when the payout wallet's keys give it: the payout wallet signed the record with its
 * meta-address, and the address comes from that meta-address and the address's one-time key: `S = r·V`,
 * `s = keccak256(S)` of the compressed point, the address of `K + s·G`. Quasar derives it the same way
 * (`invoiceAddressOf` of `@tuwaio/shared/payments`). Made of `@noble/curves` and `@noble/hashes`, which `viem` uses too,
 * and of nothing of `viem` itself: it is an optional peer, which a page with QR codes only does not have.
 */

import { secp256k1 } from '@noble/curves/secp256k1';
import { keccak_256 } from '@noble/hashes/sha3';
import { bytesToHex, concatBytes, utf8ToBytes } from '@noble/hashes/utils';
import { type CheckoutInvoiceAddress, metaAddressRecordText } from '@tuwaio/quasar-sdk/checkout';

/** A meta-address: `st:eth:0x`, then the spending and the viewing public key, compressed (33 bytes each). */
const META_ADDRESS = /^st:eth:0x([0-9a-fA-F]{66})([0-9a-fA-F]{66})$/;
/** A private key: 32 bytes in `0x` hex. */
const PRIVATE_KEY = /^0x([0-9a-fA-F]{64})$/;
/** The signature of an ordinary wallet: `r` and `s`, then which of the two keys it recovers to, as 0 and 1 or 27 and 28. */
const SIGNATURE = /^0x([0-9a-fA-F]{128})(00|01|1[bB]|1[cC])$/;
const Point = secp256k1.ProjectivePoint;

/** The address of a public key, in lower case: the last 20 bytes of the hash of its point. */
const addressOf = (publicKey: { toRawBytes: (compressed: boolean) => Uint8Array }) =>
  `0x${bytesToHex(keccak_256(publicKey.toRawBytes(false).subarray(1)).subarray(12))}`;

/**
 * The ordinary wallet that signed a text with `personal_sign` (EIP-191).
 *
 * @param text - The text.
 * @param signature - The signature, 65 bytes in `0x` hex.
 * @returns The address in lower case, or `null` for a signature no ordinary wallet makes.
 */
function signerOf(text: string, signature: string): string | null {
  const parts = SIGNATURE.exec(signature);
  if (!parts) return null;
  const message = utf8ToBytes(text);
  const hash = keccak_256(concatBytes(utf8ToBytes(`\x19Ethereum Signed Message:\n${message.length}`), message));
  try {
    const recovery = Number.parseInt(parts[2], 16) % 27;
    return addressOf(secp256k1.Signature.fromCompact(parts[1]).addRecoveryBit(recovery).recoverPublicKey(hash));
  } catch {
    return null;
  }
}

/**
 * The address a one-time key gives under a meta-address.
 *
 * @param metaAddress - The meta-address of the payout wallet's signed record.
 * @param ephemeralPrivateKey - The address's one-time private key `r`, 32 bytes in `0x` hex, as the quote carries it.
 * @returns The address in lower case, or `null` for a meta-address or a key that cannot be one.
 */
export function invoiceAddressFrom(metaAddress: string, ephemeralPrivateKey: string): string | null {
  const keys = META_ADDRESS.exec(metaAddress);
  const key = PRIVATE_KEY.exec(ephemeralPrivateKey);
  if (!keys || !key) return null;
  try {
    const shared = secp256k1.getSharedSecret(key[1], keys[2], true);
    const secret = BigInt(`0x${bytesToHex(keccak_256(shared))}`);
    // Out of range with a chance below 2^-127: such a one-time key gives no address
    if (secret === 0n || secret >= secp256k1.CURVE.n) return null;
    return addressOf(Point.fromHex(keys[1]).add(Point.BASE.multiply(secret)));
  } catch {
    return null;
  }
}

/**
 * Whether an address is the invoice's own: the payout wallet named in the record signed it, and the address comes from
 * the record's meta-address and the one-time key. Reads nothing from the network: only an ordinary wallet makes such
 * keys, so a contract is never asked about the signature.
 *
 * @param invoiceAddress - The invoice's address as the quote carries it.
 * @param address - The address of the quote's instructions.
 * @returns Whether both hold.
 */
export function holdsInvoiceAddress(invoiceAddress: CheckoutInvoiceAddress, address: string): boolean {
  const { record, signature, ephemeralPrivateKey } = invoiceAddress;
  const signer = signerOf(metaAddressRecordText(record), signature);
  if (signer === null || signer !== record.address.toLowerCase()) return false;
  const derived = invoiceAddressFrom(record.metaAddress, ephemeralPrivateKey);
  return derived !== null && derived === address.toLowerCase();
}
