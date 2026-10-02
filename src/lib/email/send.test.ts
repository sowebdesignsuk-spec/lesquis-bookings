import { afterEach, describe, expect, it, vi } from "vitest";
import { sendEmail } from "./send";

describe("staging email guard", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("on staging, every email goes to the admin with the real recipient in the subject", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("ADMIN_EMAILS", "tom@example.com, other@example.com");
    const fetchMock = vi.fn(async () => Response.json({ id: "e1" }));
    vi.stubGlobal("fetch", fetchMock);
    await sendEmail({ to: "customer@example.com", subject: "Your deposit", html: "<p>x</p>", text: "x" });
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.to).toEqual(["tom@example.com"]);
    expect(body.subject).toBe("[STAGING → customer@example.com] Your deposit");
  });

  it("on production, emails go to the customer", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const fetchMock = vi.fn(async () => Response.json({ id: "e1" }));
    vi.stubGlobal("fetch", fetchMock);
    await sendEmail({ to: "customer@example.com", subject: "Your deposit", html: "<p>x</p>", text: "x" });
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.to).toEqual(["customer@example.com"]);
  });
});
