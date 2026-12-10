import { reviewCatalogLine, type MachineCatalog } from "./machineOrderValidation";
import { matchesMulti } from "@/components/filters/FilterMultiSelect";

type MachineRow = {
  marca: string | null;
  modelo: string | null;
  producto: string | null;
  modelo_original?: string | null;
  linea_id?: string | null;
};

export function normalizeOperationModel<T extends MachineRow>(row: T, catalog?: MachineCatalog) {
  const match = catalog ? reviewCatalogLine({ marca: row.marca ?? "", modelo: row.modelo ?? "", subgrupo: row.producto ?? "OTRO" }, catalog).match : undefined;
  return { ...row, modelo_original: row.modelo_original ?? row.modelo, ...(match ? { modelo: match.nombre, producto: match.subgrupo } : {}) };
}

export function operationModelOptions(rows: MachineRow[], marca: string[], tipo: string[]) {
  return Array.from(new Set(rows.filter(row =>
    matchesMulti(marca, row.marca) && matchesMulti(tipo, row.producto)
  ).map(row => row.modelo).filter((value): value is string => Boolean(value)))).sort();
}

export function matchesOperationFilters(row: MachineRow, filters: { marca: string[]; modelo: string[]; tipo: string[]; vinculoNp: string[] }) {
  return matchesMulti(filters.marca, row.marca)
    && matchesMulti(filters.modelo, row.modelo)
    && matchesMulti(filters.tipo, row.producto)
    && matchesMulti(filters.vinculoNp, row.linea_id ? "VINCULADA" : "SIN_NP");
}
