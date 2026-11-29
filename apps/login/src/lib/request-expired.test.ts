import { Code, ConnectError } from "@connectrpc/connect";
import { describe, expect, it } from "vitest";
import { ClassifiedConnectError } from "./grpc/interceptors/error-classification";
import { isRequestGoneError, requestExpiredUrl } from "./request-expired";

function classified(message: string, code: Code): ClassifiedConnectError {
  return new ClassifiedConnectError(new ConnectError(message, code));
}

describe("isRequestGoneError", () => {
  it("matches an OIDC auth request that is already handled, by the error id in the translated message", () => {
    const error = classified("Kimlik Doğrulama İsteği zaten işlenmiş (COMMAND-Sx208nt)", Code.FailedPrecondition);
    expect(isRequestGoneError(error)).toBe(true);
  });

  it("matches a SAML request that is already handled", () => {
    const error = classified("Errors.SAMLRequest.AlreadyHandled (COMMAND-ttPKNdAIFT)", Code.FailedPrecondition);
    expect(isRequestGoneError(error)).toBe(true);
  });

  it("matches a request that does not exist", () => {
    const error = classified("Errors.AuthRequest.NotExisting (COMMAND-jae5P)", Code.NotFound);
    expect(isRequestGoneError(error)).toBe(true);
  });

  it.each([
    ["a user from another organization", "Errors.User.NotAllowedOrg (COMMAND-59ljd)"],
    ["a session that no longer exists", "Errors.Session.NotExisting (COMMAND-Flk38)"],
  ])("ignores other FailedPrecondition errors: %s", (_, message) => {
    expect(isRequestGoneError(classified(message, Code.FailedPrecondition))).toBe(false);
  });

  it("ignores the already-handled id with another code", () => {
    const error = classified("Errors.AuthRequest.AlreadyHandled (COMMAND-Sx208nt)", Code.Internal);
    expect(isRequestGoneError(error)).toBe(false);
  });

  it("ignores errors that are not classified API errors", () => {
    expect(isRequestGoneError(new Error("not found (COMMAND-Sx208nt)"))).toBe(false);
  });
});

describe("requestExpiredUrl", () => {
  it("is the root-relative page path, so the base path is added once by the router", () => {
    expect(requestExpiredUrl(undefined)).toBe("/request-expired");
  });

  it("keeps the organization", () => {
    expect(requestExpiredUrl("org-1")).toBe("/request-expired?organization=org-1");
  });
});
