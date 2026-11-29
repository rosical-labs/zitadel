import "server-only";

import { isClassifiedError } from "@/lib/grpc/interceptors/error-classification";
import { createLogger } from "@/lib/logger";
import { getAuthRequest, getSAMLRequest, ServiceConfig } from "@/lib/zitadel";
import { Code } from "@zitadel/client";
import { cache } from "react";

const logger = createLogger("request-lookup");

const OIDC_PREFIX = "oidc_";
const SAML_PREFIX = "saml_";

/**
 * The state of an OIDC or SAML request as ZITADEL reports it. "notFound" means the request is completed, failed or
 * expired (the projection drops it); "unreadable" is any other error, which must not change the flow.
 */
export type RequestLookup = { status: "found"; clientId?: string } | { status: "notFound" } | { status: "unreadable" };

function toServiceConfig(baseUrl: string, instanceHost?: string, publicHost?: string): ServiceConfig {
  return {
    baseUrl,
    ...(instanceHost && { instanceHost }),
    ...(publicHost && { publicHost }),
  };
}

function failedLookup(requestId: string, error: unknown): RequestLookup {
  if (isClassifiedError(error) && error.code === Code.NotFound) {
    logger.info("The request no longer exists", { requestId });
    return { status: "notFound" };
  }
  // The page renders as before; the failure is logged, not hidden.
  logger.warn("Could not read the request", {
    requestId,
    error: error instanceof Error ? error.message : String(error),
  });
  return { status: "unreadable" };
}

// cache() compares arguments by identity, so the key is primitives, not the serviceConfig object.
// The layout (digisat product) and the page share one GetAuthRequest call per render.
export const lookupOidcRequest = cache(
  async (authRequestId: string, baseUrl: string, instanceHost?: string, publicHost?: string): Promise<RequestLookup> => {
    try {
      const { authRequest } = await getAuthRequest({
        serviceConfig: toServiceConfig(baseUrl, instanceHost, publicHost),
        authRequestId,
      });
      return { status: "found", clientId: authRequest?.clientId };
    } catch (error) {
      return failedLookup(`${OIDC_PREFIX}${authRequestId}`, error);
    }
  },
);

const lookupSamlRequest = cache(
  async (samlRequestId: string, baseUrl: string, instanceHost?: string, publicHost?: string): Promise<RequestLookup> => {
    try {
      await getSAMLRequest({ serviceConfig: toServiceConfig(baseUrl, instanceHost, publicHost), samlRequestId });
      return { status: "found" };
    } catch (error) {
      return failedLookup(`${SAML_PREFIX}${samlRequestId}`, error);
    }
  },
);

/**
 * Whether the requestId names an OIDC or SAML request that ZITADEL no longer knows (already handled or expired).
 * Only a NotFound answer counts; device requests, a missing id and any other error return false.
 */
export async function isRequestGone(requestId: string | undefined, serviceConfig: ServiceConfig): Promise<boolean> {
  const { baseUrl, instanceHost, publicHost } = serviceConfig;
  let lookup: RequestLookup | undefined;
  if (requestId?.startsWith(OIDC_PREFIX)) {
    lookup = await lookupOidcRequest(requestId.slice(OIDC_PREFIX.length), baseUrl, instanceHost, publicHost);
  } else if (requestId?.startsWith(SAML_PREFIX)) {
    lookup = await lookupSamlRequest(requestId.slice(SAML_PREFIX.length), baseUrl, instanceHost, publicHost);
  }
  return lookup?.status === "notFound";
}
