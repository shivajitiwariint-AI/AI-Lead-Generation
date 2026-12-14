import { describe, expect, it } from "vitest";
import {
  classifyReply,
  inboundEventKey,
  normalizeEmailAddress,
  stripHtml,
  unquotedReplyText,
} from "@/lib/replies";

describe("normalizeEmailAddress", () => {
  it("extracts and lowercases bare and display-name addresses", () => {
    expect(normalizeEmailAddress("Buyer@Example.COM")).toBe("buyer@example.com");
    expect(normalizeEmailAddress("Asha Rao <asha@example.com>")).toBe("asha@example.com");
    expect(normalizeEmailAddress("  <sales@example.co.in> ")).toBe("sales@example.co.in");
  });

  it("rejects malformed addresses", () => {
    expect(normalizeEmailAddress("")).toBeNull();
    expect(normalizeEmailAddress("not-an-email")).toBeNull();
    expect(normalizeEmailAddress("a@b")).toBeNull();
  });
});

describe("stripHtml", () => {
  it("keeps readable text and drops markup/scripts", () => {
    const text = stripHtml("<p>Hello <b>there</b></p><script>alert(1)</script><br>Bye");
    expect(text).toContain("Hello");
    expect(text).toContain("there");
    expect(text).toContain("Bye");
    expect(text).not.toContain("alert");
    expect(text).not.toContain("<");
  });
});

describe("unquotedReplyText", () => {
  it("drops quoted history so original footers are ignored", () => {
    const body = "Yes please send pricing.\n\nOn Mon, Jan 1, 2026, Sales <sales@x.com> wrote:\n> Unsubscribe here";
    expect(unquotedReplyText(body)).toBe("Yes please send pricing.");
  });
});

describe("classifyReply", () => {
  it("classifies interested replies and suggests booking", () => {
    const c = classifyReply({ subject: "Re: Demo", body: "Sounds good — let's schedule a call this week." });
    expect(c.intent).toBe("interested");
    expect(c.sentiment).toBe("positive");
    expect(c.urgency).toBe("high");
    expect(c.suggestedAction).toBe("reply_with_times");
    expect(c.needsHumanReview).toBe(true);
    expect(c.source).toBe("rules");
  });

  it("classifies questions", () => {
    const c = classifyReply({ subject: "Re: Pricing", body: "What does the annual plan cost?" });
    expect(c.intent).toBe("question");
    expect(c.sentiment).toBe("neutral");
    expect(c.suggestedAction).toBe("answer_question");
    expect(c.needsHumanReview).toBe(true);
  });

  it("classifies not-interested replies before questions", () => {
    const c = classifyReply({ body: "Not interested, but thanks for asking?" });
    expect(c.intent).toBe("not_interested");
    expect(c.sentiment).toBe("negative");
    expect(c.suggestedAction).toBe("no_action");
    expect(c.needsHumanReview).toBe(false);
  });

  it("classifies unsubscribe and ignores quoted unsubscribe footers", () => {
    expect(classifyReply({ body: "Please unsubscribe me from this list." }).intent).toBe("unsubscribe");
    expect(classifyReply({ body: "Remove me" }).suggestedAction).toBe("mark_unsubscribed");

    const quoted = classifyReply({
      body: "Happy to talk next week.\n\nOn Mon, Sales wrote:\n> To unsubscribe, click here",
    });
    expect(quoted.intent).not.toBe("unsubscribe");
    expect(quoted.intent).toBe("interested");
  });

  it("classifies automatic out-of-office replies", () => {
    const c = classifyReply({
      subject: "Automatic reply: Quick question",
      body: "I am out of the office until Monday and will be back then.",
    });
    expect(c.intent).toBe("out_of_office");
    expect(c.urgency).toBe("low");
    expect(c.suggestedAction).toBe("nurture");
    expect(c.needsHumanReview).toBe(false);
  });

  it("falls back to other for neutral content", () => {
    const c = classifyReply({ body: "Received, thanks." });
    expect(c.intent).toBe("other");
    expect(c.sentiment).toBe("neutral");
    expect(c.needsHumanReview).toBe(true);
  });
});

describe("inboundEventKey", () => {
  it("is deterministic and tenant-scoped", () => {
    const base = { tenantId: "t1", from: "A@Example.com", subject: "Re: Hi", body: "hello", inReplyTo: null };
    expect(inboundEventKey(base)).toBe(inboundEventKey(base));
    expect(inboundEventKey(base)).not.toBe(inboundEventKey({ ...base, tenantId: "t2" }));
    expect(inboundEventKey(base)).not.toBe(inboundEventKey({ ...base, body: "different" }));
  });
});
