import { expect, it } from "vitest";
import type { UnifiedCoverage } from "@/lib/unifiedCoverage";
import { customerTransitions, opportunityParkSize, partsOpportunityBubbles } from "./opportunities";

const current: UnifiedCoverage = { version: 1, policy: "all_park_closed_or_completed_v2", from: "2026-01-01", to: "2026-06-30",
  owners: ["A", "B", "C", "D", "E"], parts: [["A", "2026-01-15", 300], ["A", "2026-02-15", 100],
    ["A", "2026-02-20", -100], ["A", "2026-04-15", 60], ["B", "2026-01-15", 100],
    ["C", "2026-01-15", 100], ["D", "2026-01-15", 120], ["D", "2026-06-01", -120], ["E", "2026-01-15", 50]],
  services: [["B", "2026-01-15", "OS1", "cierre"]], uncertainOwners: ["C"] };

it("compares consistent active owners and recognizes closed historical orders from the coverage source", () => {
  const before: UnifiedCoverage = { ...current, from: "2025-01-01", to: "2025-06-30",
    parts: [["A", "2025-02-01", 180]],
    services: [["A", "2025-01-01", "DOLPHIN", "apertura_historica"], ["C", "2025-01-01", "DOLPHIN2", "apertura_historica"]],
    uncertainOwners: [] };
  const result = customerTransitions(current, before, new Map([["A", 2], ["B", 1], ["C", 1], ["D", 1], ["E", 1], ["F", 3]]));
  expect(result).toMatchObject({ clients: 4, gained: 1, lost: 1, previousServices: 1 });
  expect(result.matrix[3][1]).toBe(1);
  expect(result.matrix[0][3]).toBe(1);
  expect(result.matrix.flat().reduce((sum, value) => sum + value, 0)).toBe(result.clients);
});

it("groups opportunities by park size and net purchase months and excludes uncertain or double-owned machines", () => {
  const row = (id: string, owner: string, serie: string) => ({ id, serie, cliente_id: owner });
  const park = opportunityParkSize([row("1", "A", "A-43001"), row("2", "A", "A43001"), row("3", "A", "A43002"),
    row("4", "A", "A43003"), row("5", "B", "A-43003"), row("6", "C", "A43004"), row("7", "D", "A43005"),
    row("8", "E", "A43006"), row("9", "B", "A43007")]);
  expect(park.get("A")).toBe(2);
  expect(partsOpportunityBubbles(current, park)).toEqual({
    clients: 2, repeat: 1, bubbles: [{ band: 1, months: 2, clients: 1 }, { band: 0, months: 1, clients: 1 }],
  });
});
