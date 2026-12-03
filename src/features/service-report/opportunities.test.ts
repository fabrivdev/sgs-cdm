import { expect, it } from "vitest";
import type { UnifiedCoverage } from "@/lib/unifiedCoverage";
import { coverageOrderNumbers, customerTransitions, opportunityParkSize, parkEquipmentCoverage, partsOpportunities } from "./opportunities";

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
  expect(result).toEqual({ clients: 4, stayed: 0, gained: 1, lost: 1, neither: 2, gains: undefined });
});

it("separates first-time, recovered and late previous-year customers at a partial cut", () => {
  const now: UnifiedCoverage = { ...current,
    services: current.owners.map(id => [id, "2026-05-10", `NOW-${id}`, "cierre"]) };
  const before: UnifiedCoverage = { ...current, from: "2025-01-01", to: "2025-06-30",
    services: [["E", "2025-02-01", "PREVIOUS", "cierre"]], parts: [], uncertainOwners: [] };
  const history = new Map([["A", "2020-12-31"], ["D", "2025-11-30"], ["E", "2025-02-01"]]);
  const park = new Map(current.owners.map(id => [id, 1]));
  expect(customerTransitions(now, before, park, history)).toMatchObject({
    clients: 4, stayed: 1, gained: 3, gains: { first: 1, recovered: 1, latePrevious: 1 },
  });
  expect(customerTransitions(now, { ...before, services: [] }, park, history).gains).toEqual({
    first: 1, recovered: 1, latePrevious: 2,
  });
});

it("counts active chassis by equipment type independently of parts purchases or client activity", () => {
  const row = (id: string, owner: string, serie: string, subgrupo = "TRACTORES") => ({ id, serie, subgrupo, cliente_id: owner, clientes: {
    sucursal: owner === "E" ? "Misiones" : owner === "F" ? "Loma Plata" : "Santa Rita",
  } });
  const equipment = [row("1", "A", "A-43001"), row("2", "A", "A43001"), row("3", "A", "A43002", "SEMBRADORAS"),
    row("4", "A", "A43003", "COSECHADORAS"), row("5", "B", "A-43003", "COSECHADORAS"),
    row("6", "C", "A43004", "PULVERIZADORAS"), row("7", "D", "A43005", "PULVERIZADORAS"),
    row("8", "E", "A43006", "PLANTADORA / SEMBRADORA"), row("9", "B", "A43007"), row("10", "F", "A43008"),
    row("11", "A", "A43009")];
  const park = opportunityParkSize(equipment);
  expect(park.get("A")).toBe(3);
  const coverage: UnifiedCoverage = {
    ...current,
    owners: [...current.owners, "F", "G"],
    parts: [...current.parts, ["G", "2026-01-01", 200]],
    services: [["B", "2026-02-10", "OS1", "cierre"]],
  };
  const result = partsOpportunities(coverage, park, equipment);
  expect(result).toMatchObject({ clients: 2, repeat: 1 });
  expect(parkEquipmentCoverage(coverage, equipment, new Set(["A43002", "A43007", "A43003"]))).toEqual([
    { label: "Tractores", machines: 4, open: 3 },
    { label: "Sembradoras", machines: 2, open: 1 },
    { label: "Pulverizadoras", machines: 1, open: 1 },
  ]);
  expect(result.trend.map(row => row.clients)).toEqual([4, 3, 3, 3, 3, 2]);
  expect(result.trend.map(row => row.buyers)).toEqual([4, 4, 4, 4, 4, 3]);
  expect(result.branches).toEqual([
    { label: "Misiones", parkClients: 1, buyers: 1, open: 1 },
    { label: "Santa Rita", parkClients: 4, buyers: 2, open: 1 },
    { label: "Loma Plata", parkClients: 1, buyers: 0, open: 0 },
  ]);
});

it("shows platforms, soil implements and configured equipment as distinct types", () => {
  const equipment = [
    { id: "1", cliente_id: "A", serie: "A43001", subgrupo: "PLATAFORMAS/CABEZALES" },
    { id: "2", cliente_id: "A", serie: "A43002", subgrupo: "SUELO" },
    { id: "3", cliente_id: "B", serie: "A43003", subgrupo: "OTRO", subgrupo_personalizado: "CARRO TOLVA" },
    { id: "4", cliente_id: "B", serie: "A43004", subgrupo: "OTRO" },
    { id: "5", cliente_id: "B", serie: "A43005", subgrupo: "TRACTORES" },
    { id: "6", cliente_id: "B", serie: "A-43005", subgrupo: "SEMBRADORAS" },
  ];
  expect(parkEquipmentCoverage(current, equipment, new Set(["A43001"]))).toEqual([
    { label: "Sin tipo confirmado", machines: 2, open: 2 },
    { label: "Carro tolva", machines: 1, open: 1 },
    { label: "Implementos de suelo", machines: 1, open: 1 },
    { label: "Plataformas y cabezales", machines: 1, open: 0 },
  ]);
});

it("resolves completed work evidence to its order without counting the same order twice", () => {
  expect(coverageOrderNumbers([
    ["A", "2026-01-14", "01-00004:jornada1", "jornada"],
    ["A", "2026-01-15", "01-00004:jornada2", "jornada"],
    ["B", "2026-01-15", "02-00009", "cierre"],
  ])).toEqual(["01-00004", "02-00009"]);
});
