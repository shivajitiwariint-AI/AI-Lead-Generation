import { describe, expect, it } from "vitest";
import { findDuplicateGroups, planLeadMerge, reviewCompanyKey } from "@/lib/lead-merge";

const primary = {
  id: "p1",
  name: "Asha Rao",
  email: "asha@acme.example",
  phone: null,
  company: "Acme Technologies",
  website: "acme.example",
  status: "contacted",
  score: 60,
  dealValue: 10000,
};

describe("planLeadMerge", () => {
  it("keeps primary values and fills only empty fields", () => {
    const plan = planLeadMerge(primary, [
      {
        id: "d1",
        name: "Asha",
        email: "other@acme.example",
        phone: "+91 98765 43210",
        company: "Acme Tech",
        status: "proposal",
        score: 80,
        dealValue: "25000",
      },
    ]);
    expect(plan.fields.email).toBe("asha@acme.example");
    expect(plan.fields.phone).toBe("+91 98765 43210");
    expect(plan.filledFromDuplicates).toContain("phone from d1");
    expect(plan.fields.score).toBe(80);
    expect(plan.fields.dealValue).toBe(25000);
    expect(plan.fields.status).toBe("proposal");
  });

  it("reports disagreements instead of resolving them silently", () => {
    const plan = planLeadMerge(primary, [
      { id: "d1", name: "Asha Rao", email: "different@acme.example", company: "Acme Technologies" },
    ]);
    const fields = plan.conflicts.map((conflict) => conflict.field);
    expect(fields).toContain("email");
    expect(plan.conflicts.find((conflict) => conflict.field === "email")).toMatchObject({
      primary: "asha@acme.example",
      duplicate: "different@acme.example",
      duplicateId: "d1",
    });
    // A case-only difference is not a conflict.
    expect(fields).not.toContain("company");
  });

  it("never lets a duplicate's closed status override an active primary", () => {
    const plan = planLeadMerge(primary, [{ id: "d1", name: "Asha", status: "won" }]);
    expect(plan.fields.status).toBe("contacted");
  });

  it("does not mutate its inputs", () => {
    const snapshot = JSON.stringify(primary);
    planLeadMerge(primary, [{ id: "d1", name: "Asha", phone: "123456789" }]);
    expect(JSON.stringify(primary)).toBe(snapshot);
  });
});

describe("findDuplicateGroups", () => {
  it("groups only engine-confirmed duplicates with their reasons", () => {
    const groups = findDuplicateGroups([
      { id: "a", name: "Asha", email: "asha@acme.example", website: "acme.example" },
      { id: "b", name: "Asha Rao", email: "ASHA@acme.example" },
      { id: "c", name: "Ravi", company: "Globex" },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].leads.map((lead) => lead.id).sort()).toEqual(["a", "b"]);
    expect(groups[0].confidence).toBe(1);
    expect(groups[0].reasons).toContain("same email");
  });

  it("does not group merely similar names", () => {
    const groups = findDuplicateGroups([
      { id: "a", name: "Asha", company: "Acme Infotech" },
      { id: "b", name: "Asha", company: "Acme Infotech India" },
    ]);
    expect(groups).toHaveLength(0);
  });

  it("keeps unrelated organizations apart", () => {
    expect(reviewCompanyKey({ id: "x", name: "x", company: "Acme Pvt Ltd" })).toBe("acme");
    expect(reviewCompanyKey({ id: "y", name: "y", company: "Globex" })).toBe("globex");
  });
});
