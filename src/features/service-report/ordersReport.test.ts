import { describe, expect, it } from "vitest";
import { type OrderReportRow, prepareOrderReportRows, summarizeOrdersReport } from "./ordersReport";

const order = (os_numero: string, fecha_abierta_os: string | null, fields: Partial<OrderReportRow> = {}): OrderReportRow => ({
  os_numero, fecha_abierta_os, fecha_cierre_os: null, situacion_os: "Abierta", tipo_tiempo: null,
  servicios_cantidad: null, km_cantidad: null, marca: "CLAAS", cliente_nombre: null, nro_chasis: null,
  responsable: null, problema: null, ...fields,
});

describe("Informe operativo de órdenes", () => {
  it("separa aperturas, cierres del período, pendientes al corte y cierres sin fecha", () => {
    const rows = prepareOrderReportRows([
      order("01-00000001", "2025-12-10", { situacion_os: "Cerrada", fecha_cierre_os: "2026-01-05" }),
      order("01-00000002", "2026-01-23", { situacion_os: "Cerrada", fecha_cierre_os: "2026-05-04" }),
      order("02-00000003", "2026-03-12", { situacion_os: "Anulada" }),
      order("02-00000004", "2026-01-01", { situacion_os: "Cerrada" }),
      order("02-00000005", "2025-09-01"),
      order("02-00000006", null, { situacion_os: "Cerrada", fecha_cierre_os: "2026-04-01" }),
      order("02-00000007", "2026-04-16"),
    ]);
    const result = summarizeOrdersReport(rows, 2026, 4, 15);
    expect(result.closures.map(row => row.id)).toEqual(["01-00000001", "02-00000006"]);
    expect(result.admissions.map(row => row.id)).toEqual(["01-00000002", "02-00000003", "02-00000004"]);
    expect(result.pending.map(row => row.id)).toEqual(["02-00000005", "01-00000002"]);
    expect(result.undatedClosures).toBe(1);
    expect(result.median).toBe(26);
    expect(result.p90).toBe(26);
    expect(result.dated).toBe(1);
    expect(result.byBranch.find(row => row.name === "Katuete")?.bands[4]).toHaveLength(1);
  });

  it("preserva la mezcla de horas sin volver a sumar el total y compara con el mismo día del año anterior", () => {
    const rows = prepareOrderReportRows([
      order("01-001", "2025-01-02"),
      order("01-002", "2025-02-16"),
      order("01-003", "2026-01-28", { situacion_os: "Cerrada", fecha_cierre_os: "2026-02-06",
        servicios_cantidad: 12, km_cantidad: 25, totales: { Cliente: { horas: 8 }, Garantia: { horas: 4 } } }),
    ]);
    const result = summarizeOrdersReport(rows, 2026, 2, 15);
    expect(result.previousAdmissions.map(row => row.id)).toEqual(["01-001"]);
    expect(result.previousClosuresObserved).toBe(false);
    expect(result.history[0]).toEqual({ year: 2025, opened: 1, closed: null });
    expect(result.months[0].hours.Cliente).toBe(0);
    expect(result.months[1].hours).toMatchObject({ Cliente: 8, Garantia: 4 });
    expect(result.recordedHours).toBe(12);
    expect(result.recordedKm).toBe(25);
  });

  it("usa denominadores maduros por ventana y mantiene aparte los cierres de fecha desconocida", () => {
    const rows = prepareOrderReportRows([
      order("01-01", "2026-01-01", { situacion_os: "Cerrada", fecha_cierre_os: "2026-01-08" }),
      order("01-02", "2026-01-03", { situacion_os: "Cerrada", fecha_cierre_os: "2026-02-01" }),
      order("01-03", "2026-01-08"),
      order("01-04", "2026-01-10", { situacion_os: "Cerrada" }),
      order("01-05", "2026-01-30"),
      order("01-06", "2026-01-09", { situacion_os: "Cancelada" }),
    ]);
    const result = summarizeOrdersReport(rows, 2026, 2, 6);
    expect(result.months[0].cohort.map(({ count, resolved, percent }) => [count, resolved.length, percent]))
      .toEqual([[4, 1, 25], [2, 2, 100], [0, 0, null]]);
    expect(result.median).toBe(18);
    expect(result.p90).toBe(29);
  });
});
