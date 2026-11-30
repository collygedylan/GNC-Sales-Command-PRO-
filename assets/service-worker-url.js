/** @param {Request|string|URL} requestOrUrl Worker request or address. @returns {URL|null} Resolved URL. */
function getRequestUrl(requestOrUrl) {
  try {
    const value = typeof requestOrUrl === 'string' ? requestOrUrl : requestOrUrl && (requestOrUrl.url || requestOrUrl.href);
    return value ? new URL(value, self.location.href) : null;
  } catch {
    return null;
  }
}

/** @param {Request|string|URL} value Shell address. @returns {boolean} Whether this registration owns the document. */
function isProductionShellUrl(value) {
  const url = getRequestUrl(value);
  const scope = getRequestUrl(self.registration.scope);
  if (!url || !scope || url.origin !== scope.origin) return false;
  return url.pathname === scope.pathname || url.pathname === new URL('index.html', scope).pathname;
}

/** @param {string} clientId Initiating browser client. @returns {Promise<boolean>} Whether its request may use the shell cache. */
async function belongsToProductionShell(clientId) {
  if (!clientId) return true;
  try {
    const client = await self.clients.get(clientId);
    return Boolean(client && isProductionShellUrl(client.url));
  } catch {
    return false;
  }
}
