import { describe, expect, it } from "vitest";
import {
  ALL, UNKNOWN_ZONE, departments, districts, filterParkMap, groupParkMap, parkMapLocation, parkMapTotals, prepareParkMap,
  type ParkMapClient, type ParkMapMachine,
} from "./model";

const client = (id: string, localidad: string | null, region: string | null = null): ParkMapClient =>
  ({ id, nombre: "Cliente " + id, localidad, region, cod_entidad: null, ruc: null });
const machine = (id: string, fields: Partial<ParkMapMachine> = {}): ParkMapMachine => ({
  id, activo: true, cliente_id: "a", anio: 2015, marca: "CLAAS", marca_nombre: null, subgrupo: "COSECHADORAS",
  subgrupo_personalizado: null, modelo_tipo: "LEXION", serie: id, localidad: "Santa Rita", ...fields,
});

describe("mapa del parque", () => {
  it("conserva los códigos y la relación departamental de la cartografía", () => {
    expect(departments).toHaveLength(18);
    expect(new Set(districts.map(row => row.id)).size).toBe(263);
    expect(districts.every(row => row.path.startsWith("M") && departments.some(department => department.id === row.departmentId))).toBe(true);
  });

  it("prioriza la localidad de la máquina y usa la del cliente como estimación", () => {
    const owner = client("a", "Santa Rita", "Alto Paraná");
    expect(parkMapLocation("Campo 9", owner)).toEqual({ departmentId: "05", districtId: "0512", source: "machine" });
    expect(parkMapLocation(null, owner)).toEqual({ departmentId: "10", districtId: "1013", source: "client" });
    expect(parkMapLocation("Santa Rosa", owner)).toBeNull();
    expect(parkMapLocation(null, client("a", "Santa Rosa", "San Pedro")))
      .toEqual({ departmentId: "02", districtId: "0218", source: "client" });
    expect(parkMapLocation("Santa Rita, Misiones", owner)).toBeNull();
    expect(parkMapLocation(null, client("a", null, "Caaguazú"))).toEqual({ departmentId: "05", source: "client" });
  });

  it("cruza marca, tipo y antigüedad antes de contar clientes y máquinas", () => {
    const rows = prepareParkMap([
      machine("1"), machine("2", { cliente_id: "b", localidad: null }),
      machine("3", { anio: null, localidad: "Sin datos", cliente_id: null }),
      machine("4", { marca: "HORSCH" }), machine("5", { subgrupo: "TRACTORES" }),
      machine("6", { activo: false }),
    ], [
      { ...client("a", "Santa Rita"), ruc: "123456-7" },
      { ...client("b", "Katueté"), ruc: "123456-7" },
    ], 2026);
    const results = filterParkMap(rows, "CLAAS", "COSECHADORAS", "11-15");
    expect(parkMapTotals(results)).toEqual({ machines: 2, clients: 1 });
    const departments = groupParkMap(results, null);
    expect(departments.get("10")).toHaveLength(1);
    expect(departments.get("14")?.[0].location?.source).toBe("client");
    expect(groupParkMap(filterParkMap(rows, ALL, ALL, "unknown"), null).get(UNKNOWN_ZONE)).toHaveLength(1);
  });
});
