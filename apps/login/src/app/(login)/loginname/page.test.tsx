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
  getActiveIdentityProviders: vi.fn(),
  getAuthRequest: vi.fn(),
  getBrandingSettings: vi.fn(),
  getDefaultOrg: vi.fn(),
  getLoginSettings: vi.fn(),
  getSAMLRequest: vi.fn(),
}));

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
vi.mock("@/components/username-form", () => ({ UsernameForm: vi.fn(() => null) }));
vi.mock("@/components/sign-in-with-idp", () => ({ SignInWithIdp: vi.fn(() => null) }));
vi.mock("@/digisat/ui/context-label", () => ({ ContextLabel: vi.fn(() => null) }));

function classified(message: string, code: Code): ClassifiedConnectError {
  return new ClassifiedConnectError(new ConnectError(message, code));
}

describe("loginname page", () => {
  let zitadel: any;

  beforeEach(async () => {
    vi.clearAllMocks();
    zitadel = await import("@/lib/zitadel");
    vi.mocked(zitadel.getAuthRequest).mockResolvedValue({ authRequest: { clientId: "client-1" } } as any);
    vi.mocked(zitadel.getBrandingSettings).mockResolvedValue({} as any);
    vi.mocked(zitadel.getDefaultOrg).mockResolvedValue(null as any);
    vi.mocked(zitadel.getLoginSettings).mockResolvedValue({ allowLocalAuthentication: true } as any);
    vi.mocked(zitadel.getActiveIdentityProviders).mockResolvedValue({ identityProviders: [] } as any);
  });

  test("sends an auth request that ZITADEL no longer knows to the expired page before the form", async () => {
    vi.mocked(zitadel.getAuthRequest).mockRejectedValue(
      classified("Errors.AuthRequest.NotExisting (QUERY-Thee9)", Code.NotFound),
    );

    await expect(
      Page({ searchParams: Promise.resolve({ requestId: "oidc_V2_123", organization: "org-1" }) }),
    ).rejects.toThrow("NEXT_REDIRECT");

    // Root-relative: Next's redirect() adds the base path (/ui/v2/login) exactly once.
    expect(redirect).toHaveBeenCalledWith("/request-expired?organization=org-1");
    expect(zitadel.getLoginSettings).not.toHaveBeenCalled();
  });

  test("renders the form when the auth request cannot be read for another reason", async () => {
    vi.mocked(zitadel.getAuthRequest).mockRejectedValue(classified("connection refused", Code.Unavailable));

    const result = await Page({ searchParams: Promise.resolve({ requestId: "oidc_V2_123" }) });

    expect(result).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
    expect(zitadel.getLoginSettings).toHaveBeenCalled();
  });

  test("renders the form for a valid auth request", async () => {
    const result = await Page({ searchParams: Promise.resolve({ requestId: "oidc_V2_123" }) });

    expect(result).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });

  test("does not look up device requests", async () => {
    const result = await Page({ searchParams: Promise.resolve({ requestId: "device_ABCD-1234" }) });

    expect(result).toBeTruthy();
    expect(zitadel.getAuthRequest).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
});
