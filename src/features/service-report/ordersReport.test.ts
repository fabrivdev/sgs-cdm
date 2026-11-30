import { describe, expect, it } from "vitest";
import { type OrderReportRow, prepareOrderReportRows, summarizeOrderHours, summarizeOrdersReport } from "./ordersReport";

const order = (os_numero: string, fecha_abierta_os: string | null, fields: Partial<OrderReportRow> = {}): OrderReportRow => ({
  os_numero, fecha_abierta_os, fecha_cierre_os: null, situacion_os: "Abierta", tipo_tiempo: null,
  servicios_cantidad: null, marca: "CLAAS", cliente_nombre: null,
  nro_chasis: null, problema: null, ...fields,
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
    expect(result.median).toBe(26);
    expect(result.p90).toBe(26);
    expect(result.dated).toBe(1);
    expect(result.durationBands).toEqual([0, 1, 0, 0, 0]);
    expect(result.closedShare).toBe(0);
    expect(result.pendingShare).toBe(50);
    expect(result.previousBacklog).toBeNull();
    expect(result.byBranch.find(row => row.name === "Santa Rita")?.closureBands).toEqual([0, 1, 0, 0, 0]);
    expect(result.byBranch.find(row => row.name === "Katuete")).toMatchObject({ dated: 0, opened: 1, closureShare: 0 });
    expect(result.byBranch.find(row => row.name === "Loma Plata")).toMatchObject({ dated: 0, opened: 0, closureShare: null });
    expect(result.byBranch).toHaveLength(6);
  });

  it("compara la mediana y el saldo pendiente con el mismo día del año anterior", () => {
    const rows = prepareOrderReportRows([
      order("01-001", "2025-01-01", { situacion_os: "Cerrada", fecha_cierre_os: "2025-01-20" }),
      order("01-002", "2025-02-10", { situacion_os: "Cerrada", fecha_cierre_os: "2025-02-20" }),
      order("01-003", "2025-02-16"),
      order("01-004", "2026-01-02", { situacion_os: "Cerrada", fecha_cierre_os: "2026-01-12" }),
      order("01-005", "2026-01-20"),
    ]);
    const result = summarizeOrdersReport(rows, 2026, 2, 15);
    expect(result.previousMedian).toBe(19);
    expect(result.previousBacklog).toBe(1);
    expect(result.closedShare).toBe(50);
    expect(result.pendingShare).toBe(50);
    const undated = prepareOrderReportRows([order("01-006", "2025-01-01", { situacion_os: "Cerrada" })]);
    expect(summarizeOrdersReport([...rows, ...undated], 2026, 2, 15).previousBacklog).toBeNull();
  });

  it("preserva la mezcla de horas sin volver a sumar el total y compara con el mismo día del año anterior", () => {
    const rows = prepareOrderReportRows([
      order("01-001", "2025-01-02"),
      order("01-002", "2025-02-16"),
      order("01-003", "2026-01-28", { situacion_os: "Cerrada", fecha_cierre_os: "2026-02-06",
        servicios_cantidad: 12, totales: { Cliente: { horas: 8 }, Garantia: { horas: 4 } } }),
    ]);
    const result = summarizeOrdersReport(rows, 2026, 2, 15);
    expect(result.previousAdmissions.map(row => row.id)).toEqual(["01-001"]);
    expect(result.previousClosuresObserved).toBe(false);
    expect(result.months[0].hours.Cliente).toBe(0);
    expect(result.months[1].hours).toMatchObject({ Cliente: 8, Garantia: 4 });
    expect(result.hoursByType).toMatchObject({ Cliente: 8, Garantia: 4 });
  });

  it("calcula la tasa de cierre sobre las aperturas válidas al corte y mantiene separado el plazo", () => {
    const rows = prepareOrderReportRows([
      order("01-01", "2026-01-01", { situacion_os: "Cerrada", fecha_cierre_os: "2026-01-08" }),
      order("01-02", "2026-01-03", { situacion_os: "Cerrada", fecha_cierre_os: "2026-02-01" }),
      order("01-03", "2026-01-08"),
      order("01-04", "2026-01-10", { situacion_os: "Cerrada" }),
      order("01-05", "2026-01-30"),
      order("01-06", "2026-01-09", { situacion_os: "Cancelada" }),
    ]);
    const result = summarizeOrdersReport(rows, 2026, 2, 6);
    expect(result.byBranch.find(row => row.name === "Santa Rita"))
      .toMatchObject({ closedAtCutoff: 2, opened: 5, closureShare: 40, dated: 2 });
    expect(result.median).toBe(18);
    expect(result.p90).toBe(29);
  });

  it("separa los cierres a los 15 y 16 días para filtrar sus horas", () => {
    const rows = prepareOrderReportRows([
      order("01-01", "2026-01-01", { situacion_os: "Cerrada", fecha_cierre_os: "2026-01-16", tipo_tiempo: "Garantía", servicios_cantidad: 3 }),
      order("01-02", "2026-01-01", { situacion_os: "Cerrada", fecha_cierre_os: "2026-01-17", tipo_tiempo: "Cliente", servicios_cantidad: 8 }),
    ]);
    const branch = summarizeOrdersReport(rows, 2026, 1).byBranch.find(row => row.name === "Santa Rita")!;
    expect(branch.closureBands).toEqual([1, 1, 0, 0, 0]);
    expect(summarizeOrderHours(branch.closureOrders[0], 1, "closed").hoursByType).toMatchObject({ Garantia: 3, Cliente: 0 });
  });

  it("recupera la sucursal del trabajo vinculado y diferencia los códigos de Dolphin", () => {
    const rows = prepareOrderReportRows([
      order("100001", "2026-01-01", { sucursal: "CENTRAL", dolphinBranch: "1", job: { sucursal: "Loma Plata" } }),
      order("100002", "2026-01-01", { dolphinBranch: "02" }),
      order("100003", "2026-01-01", { dolphinBranch: "7" }),
      order("100004", "2026-01-01", { sucursal: "CENTRAL", dolphinBranch: "1" }),
    ]);
    expect(rows.map(row => row.branch)).toEqual(["Loma Plata", "Katuete", "Santa Rosa", "Sin sucursal"]);
  });

  it("mide una vez por chasis el regreso en 90 días incluso cuando la nueva OS se registra en otra sucursal", () => {
    const rows = prepareOrderReportRows([
      order("01-01", "2026-01-01", { nro_chasis: "AX-10001", canonical_model: "AXION 870",
        situacion_os: "Cerrada", fecha_cierre_os: "2026-01-10" }),
      order("02-01", "2026-04-10", { nro_chasis: "AX10001", canonical_model: "AXION 870", situacion_os: "Cerrada",
        fecha_cierre_os: "2026-05-02", tipo_tiempo: "Garantía", servicios_cantidad: 8 }),
      order("01-02", "2026-04-15", { nro_chasis: "AX10001", canonical_model: "AXION 870",
        situacion_os: "Cerrada", fecha_cierre_os: "2026-04-18" }),
      order("01-03", "2026-01-02", { nro_chasis: "AX10002", canonical_model: "AXION 950",
        situacion_os: "Cerrada", fecha_cierre_os: "2026-01-10" }),
      order("02-02", "2026-02-02", { nro_chasis: "AX10002", problema: "Pre-entrega" }),
      order("02-03", "2026-03-01", { nro_chasis: "AX10002", situacion_os: "Anulada" }),
      order("01-04", "2026-06-01", { nro_chasis: "AX10003", canonical_model: "AXION 950",
        situacion_os: "Cerrada", fecha_cierre_os: "2026-06-10" }),
      order("02-04", "2026-06-30"),
    ]);
    const result = summarizeOrdersReport(rows.filter(row => row.branch === "Santa Rita"), 2026, 6, undefined, rows);
    expect(result.returns).toMatchObject([{ name: "AXION", total: 2, returned: 1, share: 50 }]);
    expect(result.returns[0].orders.map(row => row.id)).toEqual(["02-01"]);
    const returnHours = summarizeOrderHours(result.returns[0].orders, 6, "opened");
    expect(returnHours.months[3].hours.Garantia).toBe(8);
    expect(returnHours.months[4].hours.Garantia).toBe(0);
  });

  it("compara horas y chasis distintos por cliente externo sobre el total del período", () => {
    const closed = { situacion_os: "Cerrada", fecha_cierre_os: "2026-01-30" };
    const rows = prepareOrderReportRows([
      order("01-01", "2026-01-01", { ...closed, nro_chasis: "LX10001", owner: "Agro SA - Santa Rita", servicios_cantidad: 60 }),
      order("01-02", "2026-01-02", { ...closed, nro_chasis: "LX-10001", owner: "AGRO S.A.", servicios_cantidad: 20 }),
      order("01-03", "2026-01-03", { ...closed, nro_chasis: "LX10002", owner: "Rural", servicios_cantidad: 20 }),
      order("01-04", "2026-01-04", { ...closed, nro_chasis: "LX10003", owner: "Campos del Mañana", servicios_cantidad: 500 }),
      order("01-05", "2026-01-05", { ...closed, nro_chasis: "LX10004", cliente_nombre: "Pagador", payer: "P22", servicios_cantidad: 300 }),
    ]);
    expect(summarizeOrdersReport(rows, 2026, 1).customers.top).toMatchObject([
      { name: "Agro SA", hours: 80, machines: 1, hoursShare: 80, machineShare: 50 },
      { name: "Rural", hours: 20, machines: 1, hoursShare: 20, machineShare: 50 },
    ]);
    expect(summarizeOrdersReport(rows, 2026, 1).customers.others).toBeNull();
  });

  it("agrupa el resto de los clientes sin cambiar los denominadores de horas ni de máquinas", () => {
    const rows = prepareOrderReportRows(Array.from({ length: 10 }, (_, index) =>
      order("01-" + index, "2026-01-01", { situacion_os: "Cerrada", fecha_cierre_os: "2026-01-20",
        owner: "Cliente " + index, nro_chasis: "TEST" + (10000 + index), servicios_cantidad: 9 - index })));
    const { top, others } = summarizeOrdersReport(rows, 2026, 1).customers;
    expect(top.length).toBe(8);
    expect(top[0]).toMatchObject({ name: "Cliente 0", hoursShare: 20, machineShare: 10 });
    expect(others?.hoursShare).toBeCloseTo(100 / 45);
    expect(others?.machineShare).toBe(20);
    expect(others?.orders.map(row => row.id)).toEqual(["01-8", "01-9"]);
  });
});
