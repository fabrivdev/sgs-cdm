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
export type ParkMapClient = Pick<Client, "id" | "nombre" | "ruc" | "cod_entidad" | "localidad" | "region" | "direccion">;
export type MapLocation = { departmentId: string; districtId?: string; source: "machine" | "client" };
type ZoneLocation = Omit<MapLocation, "source">;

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

const splitPlace = (value: string | null) => (value ?? "").split(/\s+[-–—/]\s+|[,;|\n]/);
const knownPlace = (part: string) => departmentIds.has(part) || districtsByName.has(part);

function locate(parts: string[], region?: string | null): ZoneLocation | null {
  const mentionedDepartments = new Set([...parts,placeKey(region)].flatMap(part => {
    const id = departmentIds.get(part);
    return id ? [id] : [];
  }));
  if (mentionedDepartments.size > 1) return null;
  const department = [...mentionedDepartments][0];
  const values = new Set(parts.flatMap(part => districtsByName.get(part) ?? []));
  const matches = [...values].filter(district => !department || district.departmentId === department);
  if (values.size && !matches.length) return null;
  if (matches.length === 1 && parts.every(knownPlace)) {
    return { departmentId: matches[0].departmentId, districtId: matches[0].id };
  }
  return department ? { departmentId: department } : null;
}

function addressLocation(address: string | null, region: string | null): ZoneLocation | null {
  const parts = splitPlace(address).map(part => /^\s*\d/.test(part) ? "" : placeKey(part));
  if (parts.at(-1) === "PARAGUAY") parts.pop();
  const suffix: string[] = [];
  for (let i=parts.length-1; i>=0; i--) {
    const part = parts[i].replace(/^(?:DISTRITO|MUNICIPIO|LOCALIDAD|CIUDAD)(?: DE)?\s+/, "");
    if (!knownPlace(part)) break;
    suffix.unshift(part);
  }
  return locate(suffix,region);
}

function customerLocation(customer: ParkMapClient): ZoneLocation | null {
  const parts = splitPlace(customer.localidad).map(placeKey).filter(Boolean);
  const region = placeKey(customer.region);
  // TOTVS also stores district names in DISTRI, which SIG imports as region.
  const official = locate(parts,customer.region)
    ?? (!parts.some(knownPlace) && districtsByName.has(region) ? locate([region]) : null);
  if (official?.districtId || (!official && parts.some(knownPlace))) return official;
  const fromAddress = addressLocation(customer.direccion,customer.region);
  return fromAddress && (!official || official.departmentId === fromAddress.departmentId)
    ? fromAddress : official;
}

function strongClientKeys(client: ParkMapClient) {
  const ruc = (client.ruc ?? "").trim();
  const digits = /^\d[\d .-]*$/.test(ruc) ? ruc.replace(/\D/g,"") : "";
  const entity = (client.cod_entidad ?? "").trim().toUpperCase();
  return [digits.length >= 5 && /[1-9]/.test(digits) ? `ruc:${digits}` : null,
    /^[A-Z0-9][A-Z0-9.-]{4,}$/.test(entity) && /[1-9]/.test(entity) ? `code:${entity}` : null];
}

function consensus(locations: ZoneLocation[]): ZoneLocation | null {
  const departmentsFound = new Set(locations.map(location=>location.departmentId));
  if (departmentsFound.size !== 1) return null;
  const districtsFound = new Set(locations.flatMap(location=>location.districtId ? [location.districtId] : []));
  const [departmentId] = departmentsFound;
  if (districtsFound.size !== 1) return {departmentId};
  return {departmentId,districtId:[...districtsFound][0]};
}

function machineLocation(machineLocality: string | null, estimate?: ZoneLocation | null): MapLocation | null {
  const parts = splitPlace(machineLocality).map(placeKey).filter(Boolean);
  const machine = locate(parts);
  if (machine?.districtId) return {...machine,source:"machine"};
  if (!machine && parts.some(knownPlace)) return null;
  if (machine && (!estimate?.districtId || estimate.departmentId !== machine.departmentId)) {
    return {...machine,source:"machine"};
  }
  return estimate ? { ...estimate, source: "client" } : null;
}

export function parkMapLocation(machineLocality: string | null, customer?: ParkMapClient): MapLocation | null {
  return machineLocation(machineLocality,customer && customerLocation(customer));
}

export function prepareParkMap(machines: ParkMapMachine[], clients: ParkMapClient[], year: number) {
  const keysByClient = new Map(clients.map(row=>[row.id,strongClientKeys(row)]));
  const recordsByKey = new Map<string,ParkMapClient[]>();
  const locationByClient = new Map(clients.map(row=>[row.id,customerLocation(row)]));
  for (const client of clients) {
    for (const key of keysByClient.get(client.id) ?? []) {
      if (!key) continue;
      const records = recordsByKey.get(key) ?? [];
      records.push(client);
      recordsByKey.set(key,records);
    }
  }
  const estimateByClient = new Map<string,ZoneLocation | null>();
  for (const client of clients) {
    const own = locationByClient.get(client.id) ?? null;
    if (own?.districtId || (!own && splitPlace(client.localidad).map(placeKey).some(knownPlace))) {
      estimateByClient.set(client.id,own);
      continue;
    }
    const keys = keysByClient.get(client.id) ?? [];
    const candidates = new Set(keys.flatMap(key=>key ? recordsByKey.get(key) ?? [] : []));
    const [ruc] = keys;
    const locations = [...candidates].flatMap(candidate=>{
      const [candidateRuc] = keysByClient.get(candidate.id) ?? [];
      const location = locationByClient.get(candidate.id);
      return candidate.id !== client.id && location && (!ruc || !candidateRuc || ruc === candidateRuc) ? [location] : [];
    });
    const peer = consensus(locations);
    estimateByClient.set(client.id,!own || own.departmentId === peer?.departmentId ? peer : own);
  }
  const identityById = new Map(canonicalClientOptions(clients).flatMap(client =>
    client.sourceIds.map(id => [id, { id: client.id, name: client.nombre }] as const)));
  return machines.filter(machine => machine.activo).map(machine => {
    const client = machine.cliente_id ? identityById.get(machine.cliente_id) : undefined;
    const age = machine.anio !== null && machine.anio > 0 && machine.anio <= year ? year - machine.anio : null;
    return {
      id: machine.id, client,
      brand: machine.marca_nombre?.trim() || (machine.marca === "OTROS" ? "Sin marca" : machine.marca),
      type: machineSubgroupLabel(machine.subgrupo, machine.subgrupo_personalizado),
      model: machine.modelo_tipo, serial: machine.serie, age,
      location: machineLocation(machine.localidad, machine.cliente_id ? estimateByClient.get(machine.cliente_id) : undefined),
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
