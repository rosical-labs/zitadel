import { ClassifiedConnectError } from "@/lib/grpc/interceptors/error-classification";
import { Code, ConnectError } from "@connectrpc/connect";
import { beforeEach, describe, expect, test, vi } from "vitest";
import Page from "./page";

const { redirect } = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect }));

vi.mock("@/lib/zitadel", () => ({
  getAuthRequest: vi.fn(),
  getBrandingSettings: vi.fn(),
  getDefaultOrg: vi.fn(),
  getSAMLRequest: vi.fn(),
  listSessions: vi.fn(),
}));

vi.mock("@/lib/cookies", () => ({ getAllSessions: vi.fn() }));

vi.mock("@/lib/logger", () => ({ createLogger: () => ({ info: vi.fn(), warn: vi.fn() }) }));

vi.mock("@/lib/service-url", () => ({
  getServiceConfig: vi.fn(() => ({ serviceConfig: { baseUrl: "https://example.com" } })),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(() => new Headers()),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/components/dynamic-theme", () => ({ DynamicTheme: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/translated", () => ({ Translated: vi.fn(() => null) }));
vi.mock("@/components/sessions-list", () => ({ SessionsList: vi.fn(() => null) }));

function classified(message: string, code: Code): ClassifiedConnectError {
  return new ClassifiedConnectError(new ConnectError(message, code));
}

describe("accounts page", () => {
  let zitadel: any;
  let cookies: any;

  beforeEach(async () => {
    vi.clearAllMocks();
    zitadel = await import("@/lib/zitadel");
    cookies = await import("@/lib/cookies");
    vi.mocked(zitadel.getAuthRequest).mockResolvedValue({ authRequest: { clientId: "client-1" } } as any);
    vi.mocked(zitadel.getBrandingSettings).mockResolvedValue({} as any);
    vi.mocked(zitadel.getDefaultOrg).mockResolvedValue(null as any);
    vi.mocked(cookies.getAllSessions).mockResolvedValue([]);
  });

  test("sends an auth request that ZITADEL no longer knows to the expired page before the account list", async () => {
    vi.mocked(zitadel.getAuthRequest).mockRejectedValue(
      classified("Errors.AuthRequest.NotExisting (QUERY-Thee9)", Code.NotFound),
    );

    await expect(Page({ searchParams: Promise.resolve({ requestId: "oidc_V2_123" }) })).rejects.toThrow("NEXT_REDIRECT");

    expect(redirect).toHaveBeenCalledWith("/request-expired");
    expect(cookies.getAllSessions).not.toHaveBeenCalled();
  });

  test("sends a SAML request that ZITADEL no longer knows to the expired page", async () => {
    vi.mocked(zitadel.getSAMLRequest).mockRejectedValue(
      classified("Errors.SamlRequest.NotExisting (QUERY-Thee9)", Code.NotFound),
    );

    await expect(Page({ searchParams: Promise.resolve({ requestId: "saml_123" }) })).rejects.toThrow("NEXT_REDIRECT");

    expect(redirect).toHaveBeenCalledWith("/request-expired");
  });

  test("renders the account list when the auth request cannot be read for another reason", async () => {
    vi.mocked(zitadel.getAuthRequest).mockRejectedValue(classified("deadline exceeded", Code.DeadlineExceeded));

    const result = await Page({ searchParams: Promise.resolve({ requestId: "oidc_V2_123" }) });

    expect(result).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
    expect(cookies.getAllSessions).toHaveBeenCalled();
  });
});
