import { describe, expect, it } from "vitest";
import { FeedError, MAX_FEED_ENTRIES, parseRequirementFeed } from "@/lib/ai/requirement-feed";

const FEED_URL = "https://feed-buyer.com/requirements.xml";

const rss = `<?xml version="1.0"?>
<rss version="2.0"><channel><title>Buyer requirements</title>
<item>
  <title>ERP implementation RFP</title>
  <link>https://buyer-acme.com/rfp/1</link>
  <description><![CDATA[<p>Acme invites <strong>proposals</strong> for ERP implementation.</p><script>steal()</script>]]></description>
  <pubDate>Mon, 15 Dec 2026 10:00:00 GMT</pubDate>
  <guid>rfp-1</guid>
</item>
<item>
  <title>Insecure listing</title>
  <link>http://buyer-acme.com/rfp/2</link>
  <description>This link uses HTTP.</description>
</item>
<item>
  <title>Duplicate listing</title>
  <link>https://buyer-acme.com/rfp/1/</link>
  <description>Duplicate URL should be skipped.</description>
</item>
</channel></rss>`;

const atom = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Procurement notices</title>
  <entry>
    <id>urn:uuid:1</id>
    <title>Warehouse automation &amp; controls</title>
    <link rel="alternate" href="https://buyer-acme.com/notices/9" />
    <summary>Buyer seeks a warehouse automation partner.</summary>
    <updated>2026-12-10T08:00:00Z</updated>
  </entry>
</feed>`;

const jsonFeed = JSON.stringify({
  version: "https://jsonfeed.org/version/1.1",
  title: "RFQs",
  items: [
    {
      id: "rfq-1",
      title: "CRM replacement",
      url: "https://buyer-acme.com/rfq/1",
      content_html: "<p>Sales team requests a CRM proposal.</p>",
      date_published: "2026-12-01T00:00:00Z",
    },
    {
      id: "rfq-2",
      title: "Relative link",
      url: "/rfq/2",
      summary: "Should be skipped.",
    },
    {
      id: "https://buyer-acme.com/rfq/3",
      title: "Id as URL",
      summary: "The JSON Feed id can carry the link.",
    },
  ],
});

describe("authorized requirement feeds", () => {
  it("parses RSS, strips executable HTML and skips insecure or duplicate links", () => {
    const result = parseRequirementFeed(rss, "application/rss+xml", FEED_URL);
    expect(result.format).toBe("rss");
    expect(result.entries).toHaveLength(1);
    expect(result.skipped).toBe(2);
    expect(result.entries[0]).toMatchObject({
      title: "ERP implementation RFP",
      url: "https://buyer-acme.com/rfp/1",
      summary: "Acme invites proposals for ERP implementation.",
      published: "2026-12-15",
      feedUrl: FEED_URL,
    });
    expect(result.entries[0].summary).not.toContain("steal");
  });

  it("parses Atom entries with href links and decoded entities", () => {
    const result = parseRequirementFeed(atom, "application/atom+xml", FEED_URL);
    expect(result.format).toBe("atom");
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].title).toBe("Warehouse automation & controls");
    expect(result.entries[0].url).toBe("https://buyer-acme.com/notices/9");
    expect(result.entries[0].published).toBe("2026-12-10");
  });

  it("parses JSON Feed content and uses a URL-shaped id when url is absent", () => {
    const result = parseRequirementFeed(jsonFeed, "application/feed+json", FEED_URL);
    expect(result.format).toBe("json");
    expect(result.entries).toHaveLength(2);
    expect(result.skipped).toBe(1);
    expect(result.entries[0].summary).toContain("CRM proposal");
    expect(result.entries[1].url).toBe("https://buyer-acme.com/rfq/3");
  });

  it("caps the number of entries and reports skipped rows", () => {
    const items = Array.from({ length: MAX_FEED_ENTRIES + 5 }, (_, i) => ({
      id: `item-${i}`,
      title: `Requirement ${i}`,
      url: `https://buyer-acme.com/rfp/${i}`,
      summary: `Buyer requirement number ${i}.`,
    }));
    const result = parseRequirementFeed(JSON.stringify({ items }), "application/json", FEED_URL);
    expect(result.entries).toHaveLength(MAX_FEED_ENTRIES);
    expect(result.skipped).toBe(5);
  });

  it("rejects malformed, empty and unsupported content", () => {
    expect(() => parseRequirementFeed("", "text/xml", FEED_URL)).toThrow(FeedError);
    expect(() => parseRequirementFeed("plain text", "text/plain", FEED_URL)).toThrow(/Only RSS/);
    expect(() => parseRequirementFeed("{}", "application/json", FEED_URL)).toThrow(/items array/);
    expect(() => parseRequirementFeed("<rss><channel></channel></rss>", "application/rss+xml", FEED_URL)).toThrow(
      /No RSS or Atom entries/
    );
  });
});
