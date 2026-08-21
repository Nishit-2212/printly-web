/**
 * Base64-encode bytes for the JSON body.
 *
 * Chunked because `String.fromCharCode.apply` on a multi-megabyte PDF blows the argument
 * limit and throws RangeError — which showed up only on the largest invoices.
 */
export function toBase64(bytes) {
  if (typeof bytes === "string") {
    return bytes;
  }
  const view =
    bytes instanceof Uint8Array
      ? bytes
      : new Uint8Array(bytes instanceof ArrayBuffer ? bytes : bytes?.buffer ?? bytes);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < view.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, view.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}
