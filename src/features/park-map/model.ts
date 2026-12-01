import type { Tables } from "@/integrations/supabase/types";
import { canonicalClientOptions } from "@/lib/clientIdentity";
import { machineSubgroupLabel } from "@/lib/machineModels";
import geography from "./paraguay.json";

export const { departments, districts } = geography;
export const UNKNOWN_ZONE = "unknown";
export const ALL = "all";
export const ageOptions = [
  { value: ALL, label: "Todas las edades" },
  { value: "0-5", label: "0–5 años", min: 0, max: 5 },
  { value: "6-10", label: "6–10 años", min: 6, max: 10 },
  { value: "11-15", label: "11–15 años", min: 11, max: 15 },
  { value: "16+", label: "Más de 15 años", min: 16, max: Infinity },
  { value: "unknown", label: "Sin año" },
];

type Machine = Tables<"parque_maquinas">;
type Client = Tables<"clientes">;
export type ParkMapMachine = Pick<Machine, "id" | "cliente_id" | "marca" | "marca_nombre" | "subgrupo" | "subgrupo_personalizado" | "modelo_tipo" | "serie" | "anio" | "localidad" | "activo">;
export type ParkMapClient = Pick<Client, "id" | "nombre" | "ruc" | "cod_entidad" | "localidad" | "region">;
export type MapMetric = "clients" | "machines";
export type MapLocation = { departmentId: string; districtId?: string; source: "machine" | "client" };

function placeKey(value: string | null | undefined) {
  return (value ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ").trim()
    .replace(/^\d{1,2}\s+(?=[A-Z])/, "")
    .replace(/^(?:DEPARTAMENTO(?: DE)?|DPTO|DTO)\s+/, "")
    .replace(/\bGRAL\b/g, "GENERAL").replace(/\bCNEL\b/g, "CORONEL")
    .replace(/\bPDTE\b/g, "PRESIDENTE").replace(/\bMCAL\b/g, "MARISCAL")
    .replace(/\bSTA\b/g, "SANTA").replace(/\bSTO\b/g, "SANTO");
}

const departmentIds = new Map(departments.map(row => [placeKey(row.name), row.id]));
const districtsByName = new Map<string, typeof districts>();
for (const district of districts) {
  const key = placeKey(district.name);
  const rows = districtsByName.get(key) ?? [];
  rows.push(district);
  districtsByName.set(key, rows);
}
districtsByName.set("SANTA ROSA", districts.filter(row => placeKey(row.name).startsWith("SANTA ROSA")));
districtsByName.set("CAMPO 9", districts.filter(row => row.id === "0512"));
districtsByName.set("DR JUAN EULOGIO ESTIGARRIBIA", districts.filter(row => row.id === "0512"));

function locate(locality: string | null, region?: string | null): Pick<MapLocation, "departmentId" | "districtId"> | null {
  const parts = (locality ?? "").split(/\s+[-–—/]\s+|[,;]/).map(placeKey).filter(Boolean);
  const mentionedDepartments = new Set(parts.flatMap(part => departmentIds.has(part) ? [departmentIds.get(part)!] : []));
  if (mentionedDepartments.size > 1) return null;
  const department = [...mentionedDepartments][0] ?? departmentIds.get(placeKey(region));
  const values = new Set(parts.flatMap(part => districtsByName.get(part) ?? []));
  const matches = [...values].filter(district => !department || district.departmentId === department);
  if (values.size && !matches.length) return null;
  if (matches.length === 1 && (parts.length <= 1 || parts.every(part => departmentIds.has(part) || districtsByName.has(part)))) {
    return { departmentId: matches[0].departmentId, districtId: matches[0].id };
  }
  return department ? { departmentId: department } : null;
}

export function parkMapLocation(machineLocality: string | null, customer?: ParkMapClient): MapLocation | null {
  const machinePlace = (machineLocality ?? "").trim();
  if (placeKey(machinePlace) && !/^(?:SIN (?:DATOS?|LOCALIDAD|UBICACION)|N A|NO INFORMAD[OA])$/.test(placeKey(machinePlace))) {
    const location = locate(machinePlace);
    return location ? { ...location, source: "machine" } : null;
  }
  if (!customer) return null;
  const location = locate(customer.localidad, customer.region);
  return location ? { ...location, source: "client" } : null;
}

export function prepareParkMap(machines: ParkMapMachine[], clients: ParkMapClient[], year: number) {
  const clientById = new Map(clients.map(row => [row.id, row]));
  const identityById = new Map(canonicalClientOptions(clients).flatMap(client =>
    client.sourceIds.map(id => [id, { id: client.id, name: client.nombre }] as const)));
  return machines.filter(machine => machine.activo).map(machine => {
    const sourceClient = machine.cliente_id ? clientById.get(machine.cliente_id) : undefined;
    const client = machine.cliente_id ? identityById.get(machine.cliente_id) : undefined;
    const age = machine.anio !== null && machine.anio > 0 && machine.anio <= year ? year - machine.anio : null;
    return {
      id: machine.id, client, brand: machine.marca_nombre?.trim() || (machine.marca === "OTROS" ? "Sin marca" : machine.marca),
      type: machineSubgroupLabel(machine.subgrupo, machine.subgrupo_personalizado),
      model: machine.modelo_tipo, serial: machine.serie, age,
      location: parkMapLocation(machine.localidad, sourceClient),
    };
  });
}

export type MappedMachine = ReturnType<typeof prepareParkMap>[number];

export function filterParkMap(rows: MappedMachine[], brand: string, type: string, age: string) {
  const range = ageOptions.find(option => option.value === age);
  return rows.filter(row =>
    (brand === ALL || row.brand === brand) && (type === ALL || row.type === type)
    && (age === ALL || (age === "unknown" ? row.age === null
      : row.age !== null && range?.min !== undefined && row.age >= range.min && row.age <= range.max)));
}

export function zoneId(row: MappedMachine, department: string | null) {
  return (department ? row.location?.districtId : row.location?.departmentId) ?? UNKNOWN_ZONE;
}

export function parkMapTotals(rows: MappedMachine[]) {
  const clients = new Set(rows.flatMap(row => row.client ? [row.client.id] : []));
  return { machines: rows.length, clients: clients.size };
}

export function groupParkMap(rows: MappedMachine[], department: string | null) {
  const groups = new Map<string, MappedMachine[]>();
  for (const row of rows) {
    const id = zoneId(row, department);
    const group = groups.get(id) ?? [];
    group.push(row);
    groups.set(id, group);
  }
  return groups;
}
