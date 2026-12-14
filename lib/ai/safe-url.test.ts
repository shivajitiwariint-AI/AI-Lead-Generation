import { describe, expect, it, vi } from "vitest";
import {
  SafeUrlError,
  assertPublicHost,
  fetchAuthorizedSource,
  htmlToText,
  isPrivateIp,
  validateHttpsUrl,
} from "@/lib/ai/safe-url";

const publicResolver = async () => [{ address: "93.184.216.34", family: 4 as const }];

describe("SSRF protections for URL import", () => {
  it("blocks non-HTTPS, credentials, IP literals and local hosts", () => {
    for (const url of [
      "http://buyer-acme.com/rfp",
      "https://user:pass@buyer-acme.com/rfp",
      "https://127.0.0.1/rfp",
      "https://localhost/rfp",
      "https://buyer.local/rfp",
      "https://buyer-acme.com:8443/rfp",
    ]) {
      expect(() => validateHttpsUrl(url)).toThrow(SafeUrlError);
    }
    expect(validateHttpsUrl("https://buyer-acme.com/rfp/1").hostname).toBe("buyer-acme.com");
  });

  it("classifies private and reserved addresses", () => {
    for (const ip of ["10.1.2.3", "172.16.0.1", "192.168.1.1", "127.0.0.1", "169.254.1.1", "::1", "fd00::1", "fe80::1"]) {
      expect(isPrivateIp(ip)).toBe(true);
    }
    expect(isPrivateIp("93.184.216.34")).toBe(false);
    expect(isPrivateIp("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
  });

  it("refuses a hostname resolving to a private address before any fetch", async () => {
    const fetchImpl = vi.fn();
    await expect(
      fetchAuthorizedSource({
        url: "https://buyer-acme.com/rfp",
        authorized: true,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        resolver: async () => [{ address: "10.0.0.5", family: 4 as const }],
      })
    ).rejects.toMatchObject({ code: "PRIVATE_ADDRESS" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("re-validates redirects and blocks a redirect to a private host", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: "https://127.0.0.1/secret" } })
      );
    await expect(
      fetchAuthorizedSource({
        url: "https://buyer-acme.com/rfp",
        authorized: true,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        resolver: publicResolver,
      })
    ).rejects.toMatchObject({ code: "HOST_BLOCKED" });
  });

  it("retrieves public HTML as text and strips scripts", async () => {
    const result = await fetchAuthorizedSource({
      url: "https://buyer-acme.com/rfp",
      authorized: true,
      fetchImpl: (async () =>
        new Response(
          "<html><head><script>steal()</script></head><body><h1>ERP RFP</h1><p>Acme invites proposals.</p></body></html>",
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }
        )) as typeof fetch,
      resolver: publicResolver,
    });
    expect(result.text).toContain("ERP RFP");
    expect(result.text).toContain("Acme invites proposals");
    expect(result.text).not.toContain("steal");
    expect(result.finalUrl).toBe("https://buyer-acme.com/rfp");
  });

  it("rejects oversized and unsupported responses", async () => {
    await expect(
      fetchAuthorizedSource({
        url: "https://buyer-acme.com/big",
        authorized: true,
        maxBytes: 1024,
        fetchImpl: (async () =>
          new Response("x", { status: 200, headers: { "content-type": "text/plain", "content-length": "999999" } })) as typeof fetch,
        resolver: publicResolver,
      })
    ).rejects.toMatchObject({ code: "TOO_LARGE" });

    await expect(
      fetchAuthorizedSource({
        url: "https://buyer-acme.com/image",
        authorized: true,
        fetchImpl: (async () =>
          new Response("binary", { status: 200, headers: { "content-type": "image/png" } })) as typeof fetch,
        resolver: publicResolver,
      })
    ).rejects.toMatchObject({ code: "UNSUPPORTED_TYPE" });
  });

  it("retrieves structured feeds and keeps the raw XML for the feed parser", async () => {
    const result = await fetchAuthorizedSource({
      url: "https://buyer-acme.com/feed",
      authorized: true,
      fetchImpl: (async () =>
        new Response("<rss><channel><item><title>ERP RFP</title></item></channel></rss>", {
          status: 200,
          headers: { "content-type": "application/rss+xml" },
        })) as typeof fetch,
      resolver: publicResolver,
    });
    expect(result.raw).toContain("<item>");
    expect(result.text).not.toContain("<item>");
    expect(result.contentType).toBe("application/rss+xml");
  });

  it("requires explicit authorization", async () => {
    await expect(
      fetchAuthorizedSource({ url: "https://buyer-acme.com/rfp", authorized: false as true })
    ).rejects.toMatchObject({ code: "AUTHORIZATION_REQUIRED" });
  });

  it("accepts only public DNS answers", async () => {
    const addresses = await assertPublicHost("buyer-acme.com", publicResolver);
    expect(addresses).toEqual(["93.184.216.34"]);
  });

  it("decodes common HTML entities and keeps paragraph breaks", () => {
    expect(htmlToText("<p>A &amp; B</p><p>C &#8377; 10</p>")).toContain("A & B");
    expect(htmlToText("<p>A &amp; B</p><p>C &#8377; 10</p>")).toContain(String.fromCodePoint(0x20b9));
  });
});
