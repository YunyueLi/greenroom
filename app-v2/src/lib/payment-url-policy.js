/** @typedef {"creem"} PaymentChannel */
/** @typedef {"checkout" | "portal"} PaymentUrlPurpose */

function browserOrigin() {
  return typeof window !== "undefined" ? window.location.origin : "";
}

function exactPath(pathname, pattern) {
  return pattern.test(pathname);
}

/**
 * Payment redirects cross a high-trust boundary. Validate the provider, the
 * purpose, and the provider's documented URL shape after URL parsing; a broad
 * parent-domain allowlist is not enough for a payment or authenticated portal.
 *
 * @param {unknown} value
 * @param {PaymentChannel} channel
 * @param {PaymentUrlPurpose} purpose
 * @param {string} [ownOrigin]
 * @returns {string | null}
 */
export function trustedPaymentUrl(value, channel, purpose, ownOrigin = browserOrigin()) {
  /* TypeScript types disappear at runtime. Keep this boundary fail-closed even
     if a malformed backend payload or untyped caller reaches it. */
  if (channel !== "creem") return null;
  if (purpose !== "checkout" && purpose !== "portal") return null;

  let url;
  try {
    url = new URL(String(value || ""));
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.hash
  ) return null;

  const host = url.hostname.toLowerCase();
  const path = url.pathname;

  if (channel === "creem") {
    if (purpose === "checkout") {
      const themes = url.searchParams.getAll("theme");
      const queryKeys = [...url.searchParams.keys()];
      const validTheme = queryKeys.length === 0 ||
        (queryKeys.length === 1 && queryKeys[0] === "theme" && themes.length === 1 && themes[0] === "dark");
      /* Creem's live API emits this product-scoped URL. Do not accept the
         checkout.creem.io shape still shown in its documentation: that host is
         currently NXDOMAIN and caused a real production checkout outage. */
      const productScopedCheckout = host === "www.creem.io" &&
        exactPath(path, /^\/(?:test\/)?checkout\/prod_[A-Za-z0-9_]+\/ch_[A-Za-z0-9]+\/?$/);
      const valid = productScopedCheckout && validTheme;
      return valid ? url.toString() : null;
    }
    const valid = host === "creem.io" &&
      exactPath(path, /^\/my-orders\/login\/[A-Za-z0-9_-]+\/?$/) && !url.search;
    return valid ? url.toString() : null;
  }

  return null;
}
