import { isClassifiedError } from "@/lib/grpc/interceptors/error-classification";
import { Code } from "@zitadel/client";

// The page for an auth request that is already handled or no longer exists; root-relative, so the base path is added once.
export const REQUEST_EXPIRED_PATH = "/request-expired";

// ZITADEL ends every message with the error id, "<message> (<id>)", and translates the message, so only the id is stable.
// These are the "already handled" ids of LinkSessionToAuthRequest (OIDC) and LinkSessionToSAMLRequest (SAML).
const ALREADY_HANDLED_IDS = ["COMMAND-Sx208nt", "COMMAND-ttPKNdAIFT"];

// The organization is kept so the page can read that organization's login settings (the hub link).
export function requestExpiredUrl(organization: string | undefined): string {
  if (!organization) {
    return REQUEST_EXPIRED_PATH;
  }
  return `${REQUEST_EXPIRED_PATH}?` + new URLSearchParams({ organization });
}

/**
 * Whether createCallback / createResponse failed because the request is gone: it does not exist (NotFound) or it
 * was already handled. Other FailedPrecondition errors (e.g. a user from another organization) are not.
 */
export function isRequestGoneError(error: unknown): boolean {
  if (!isClassifiedError(error)) {
    return false;
  }
  if (error.code === Code.NotFound) {
    return true;
  }
  return error.code === Code.FailedPrecondition && ALREADY_HANDLED_IDS.some((id) => error.rawMessage.includes(`(${id})`));
}
