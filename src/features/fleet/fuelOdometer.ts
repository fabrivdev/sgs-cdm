import type { FuelEntry } from "./managementModel";

const MAX_CONTINUOUS_KMH = 250;
const MIN_JUMP_TO_REVIEW_KM = 1000;

/** Diagnosis only: retain source values and never interpolate a replacement. */
export function fuelOdometerIssues(
  rows: readonly FuelEntry[],
  groupKey: (row: FuelEntry) => string | null = (row) => row.vehicle_id,
) {
  const issues = new Map<FuelEntry, string>();
  const groups = new Map<string, FuelEntry[]>();
  for (const row of rows) {
    const key = groupKey(row);
    if (
      !key ||
      row.liters <= 0 ||
      row.net_amount < 0 ||
      /aceite|lubricante/i.test(row.product) ||
      !/diesel|nafta|gasolina|gasoil/i.test(row.product)
    )
      continue;
    if (row.odometer_km == null) continue;
    if (!Number.isFinite(row.odometer_km) || row.odometer_km < 0) {
      issues.set(row, "Kilometraje inválido");
      continue;
    }
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
    // An isolated low reading must not invalidate the entire earlier history.
    for (let i = 1; i < group.length - 1; i++) {
      const previous = group[i - 1],
        current = group[i],
        next = group[i + 1];
      if (
        previous.occurred_at < current.occurred_at &&
        current.occurred_at < next.occurred_at &&
        current.odometer_km! < previous.odometer_km! &&
        next.odometer_km! >= previous.odometer_km!
      ) {
        issues.set(
          current,
          "Retroceso aislado; la siguiente carga recupera la secuencia",
        );
      }
    }
    // Compare with the last plausible reading so a bad value copied to
    // subsequent receipts cannot turn into a new baseline.
    let anchor: FuelEntry | undefined;
    for (const current of group) {
      if (issues.has(current)) continue;
      if (anchor) {
        const hours =
          (Date.parse(current.occurred_at) - Date.parse(anchor.occurred_at)) /
          3_600_000;
        const km = current.odometer_km! - anchor.odometer_km!;
        if (
          hours >= 0 &&
          km > Math.max(MIN_JUMP_TO_REVIEW_KM, hours * MAX_CONTINUOUS_KMH)
        ) {
          issues.set(current, "Salto de kilometraje incompatible con el tiempo entre cargas");
          continue;
        }
      }
      anchor = current;
    }
    let laterMinimum = Infinity;
    for (let i = group.length - 1; i >= 0; i--) {
      const current = group[i];
      if (issues.has(current)) continue;
      if (current.odometer_km! > laterMinimum) {
        issues.set(
          current,
          "Lectura superior a una lectura posterior; revisar tramo",
        );
      } else {
        laterMinimum = current.odometer_km!;
      }
    }
  }
  return issues;
}
