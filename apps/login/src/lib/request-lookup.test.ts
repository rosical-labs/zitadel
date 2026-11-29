import { Code, ConnectError } from "@connectrpc/connect";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ClassifiedConnectError } from "./grpc/interceptors/error-classification";
import { isRequestGone } from "./request-lookup";
import * as zitadelModule from "./zitadel";

vi.mock("@/lib/zitadel", () => ({ getAuthRequest: vi.fn(), getSAMLRequest: vi.fn() }));

const { info, warn } = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn() }));
vi.mock("@/lib/logger", () => ({ createLogger: () => ({ info, warn }) }));

const serviceConfig = { baseUrl: "https://zitadel.example.com" };

function classified(message: string, code: Code): ClassifiedConnectError {
  return new ClassifiedConnectError(new ConnectError(message, code));
}

describe("isRequestGone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("is true when ZITADEL no longer knows the OIDC auth request", async () => {
    vi.mocked(zitadelModule.getAuthRequest).mockRejectedValue(
      classified("Errors.AuthRequest.NotExisting (QUERY-Thee9)", Code.NotFound),
    );

    await expect(isRequestGone("oidc_V2_123", serviceConfig)).resolves.toBe(true);
    expect(zitadelModule.getAuthRequest).toHaveBeenCalledWith({ serviceConfig, authRequestId: "V2_123" });
    expect(warn).not.toHaveBeenCalled();
  });

  it("is true when ZITADEL no longer knows the SAML request", async () => {
    vi.mocked(zitadelModule.getSAMLRequest).mockRejectedValue(
      classified("Errors.SamlRequest.NotExisting (QUERY-Thee9)", Code.NotFound),
    );

    await expect(isRequestGone("saml_123", serviceConfig)).resolves.toBe(true);
    expect(zitadelModule.getSAMLRequest).toHaveBeenCalledWith({ serviceConfig, samlRequestId: "123" });
  });

  it("is false for an existing auth request", async () => {
    vi.mocked(zitadelModule.getAuthRequest).mockResolvedValue({ authRequest: { clientId: "client-1" } } as any);

    await expect(isRequestGone("oidc_V2_123", serviceConfig)).resolves.toBe(false);
  });

  it.each([
    ["the API is unavailable", classified("connection refused", Code.Unavailable)],
    ["the call times out", classified("deadline exceeded", Code.DeadlineExceeded)],
    ["the error is not an API error", new Error("boom")],
  ])("is false and logs a warning when %s", async (_, error) => {
    vi.mocked(zitadelModule.getAuthRequest).mockRejectedValue(error);

    await expect(isRequestGone("oidc_V2_123", serviceConfig)).resolves.toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.any(String), { requestId: "oidc_V2_123", error: expect.any(String) });
  });

  it.each([undefined, "device_ABCD-1234", "V2_123"])("is false without calling the API for %s", async (requestId) => {
    await expect(isRequestGone(requestId, serviceConfig)).resolves.toBe(false);
    expect(zitadelModule.getAuthRequest).not.toHaveBeenCalled();
    expect(zitadelModule.getSAMLRequest).not.toHaveBeenCalled();
  });
});
