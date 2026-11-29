import "server-only";

import { lookupOidcRequest } from "@/lib/request-lookup";
import { ServiceConfig } from "@/lib/zitadel";
import { getProductClients, Product } from "./products";

const OIDC_PREFIX = "oidc_";

/**
 * The digisat product for the current auth request, for display only: it must never change methods,
 * policies or redirects. Only OIDC requests are mapped (by client id, from DIGISAT_PRODUCT_CLIENTS);
 * SAML, device and missing requests resolve to no product (the hub).
 */
export async function getProductForRequest(
  requestId: string | undefined,
  serviceConfig: ServiceConfig,
): Promise<Product | undefined> {
  // Validated at boot (digisat/startup.ts), so this cannot throw on a server that started.
  const clients = getProductClients();
  if (!requestId?.startsWith(OIDC_PREFIX)) {
    return undefined;
  }

  // Shared with the page's expired-request check (one cached read per render). An auth request that is already
  // completed or expired, or cannot be read, must not break the page; it just shows the hub.
  const lookup = await lookupOidcRequest(
    requestId.slice(OIDC_PREFIX.length),
    serviceConfig.baseUrl,
    serviceConfig.instanceHost,
    serviceConfig.publicHost,
  );
  const clientId = lookup.status === "found" ? lookup.clientId : undefined;
  return clientId ? clients[clientId] : undefined;
}
