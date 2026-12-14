import * as React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Label } from "@/components/ui/label";

/**
 * Regression for the confirmed app-wide defect: Label accepted children but
 * never spread them onto the <label>, so every label rendered empty.
 */
describe("Label", () => {
  it("renders its children", () => {
    render(<Label>Email address</Label>);
    const label = screen.getByText("Email address");
    expect(label.tagName).toBe("LABEL");
    expect(label.textContent).toBe("Email address");
  });

  it("forwards htmlFor and accessibility attributes", () => {
    render(
      <Label htmlFor="email" id="email-label" aria-describedby="email-hint" data-testid="lbl">
        Email
      </Label>
    );
    const label = screen.getByTestId("lbl");
    expect(label.getAttribute("for")).toBe("email");
    expect(label.id).toBe("email-label");
    expect(label.getAttribute("aria-describedby")).toBe("email-hint");
  });

  it("applies a custom className and keeps the base styling", () => {
    render(<Label className="mb-2 text-foreground">Name</Label>);
    const label = screen.getByText("Name");
    expect(label.className).toContain("mb-2");
    expect(label.className).toContain("text-foreground");
    expect(label.className).toContain("text-sm");
    expect(label.className).toContain("font-medium");
  });

  it("is not visually hidden by default", () => {
    render(<Label>Visible label</Label>);
    const label = screen.getByText("Visible label");
    expect(label.className).not.toContain("sr-only");
    expect(label.className).not.toContain("hidden");
    expect(label.className).not.toContain("opacity-0");
  });
});
