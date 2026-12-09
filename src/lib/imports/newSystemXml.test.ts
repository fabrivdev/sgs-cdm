import { describe, expect, it } from "vitest";
import {
  aggregateNewSystemServiceOrders,
  buildProductLookup,
  buildServiceOrderLookup,
  crosswalkBillingRow,
  mapCanonicalOsToImportRow,
  mapCanonicalPedidoCompraToRow,
  mapCanonicalProductToRow,
  mapCanonicalSolicitudCompraToRow,
  mapCanonicalStockToRow,
  mapClienteSheet,
  mapFacturaVentasSheet,
  mapOrdenesServicioSheet,
  mapPedidoCompraSheet,
  mapProductosSheet,
  mapSolicitudCompraSheet,
  mapStockSheet,
  reconcileCanonicalClientes,
} from "@/lib/imports";

const sheet = {
  name: "Ordenes de Servicio",
  headers: [],
  rows: [
    {
      Sucursal: "01",
      "Nº OS": "00000021",
      ESTADO: "Cerrada",
      "Fc Abiert OS": "2026-06-24T00:00:00.000",
      Nombre: "SILONORTE E.A.S",
      MARCA: "CLA - CLAAS",
      TIPTEM: "CS - CLIENTE SERVICIOS",
      PRODUCTO: "MA01",
      TECNICO: "ME0017 - JUAN PATINO",
      CANTIDAD: "2:00 Hs.",
      DOCUMENTO: "0010010004798",
      TOTAL: "140",
    },
    {
      Sucursal: "01",
      "Nº OS": "00000021",
      ESTADO: "Cerrada",
      "Fc Abiert OS": "2026-06-24T00:00:00.000",
      Nombre: "SILONORTE E.A.S",
      MARCA: "CLA - CLAAS",
      TIPTEM: "GR - GARANTIA REPUESTOS",
      PRODUCTO: "SENSOR",
      TECNICO: "ME0016 - GUSTAVO ARCE",
      CANTIDAD: "1",
      DOCUMENTO: "0010010004797",
      TOTAL: "316.11",
    },
    {
      Sucursal: "02",
      "Nº OS": "00000021",
      ESTADO: "Abierta",
      "Fc Abiert OS": "2026-07-10T00:00:00.000",
      Nombre: "OTRO CLIENTE",
      MARCA: "HOR - HORSCH",
      TIPTEM: "IS - INTERNO SERVICIOS",
      PRODUCTO: "MA01",
      CANTIDAD: "5:00 Hs.",
      DOCUMENTO: "0010000000013",
      TOTAL: "350",
    },
  ],
};

describe("importacion XML de ordenes de servicio", () => {
  const updatedRow = {
    FILIAL: "01 - Santa Rita",
    NROOS: "00000021",
    ESTADOOS: "Cerrada",
    ESTADO: "USADO",
    FCHAPER: "20261114",
    FCHCIERRE: "20261115",
    CHASIS: "CHASIS-1",
    CODCLI: "000123",
    CLIENTE: "Dueño del equipo",
    CODCLIFAC: "000456",
    CLIFAC: "Pagador",
    TIPTEM: "IS - INTERNO SERVICIOS",
    OBSERVA: "Revisión hidráulica",
  };

  it("importa el formato actualizado con el mismo número de OS, trabajo real y facturación separados", () => {
    const { rows } = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [
        {
          ...updatedRow,
          TIPO: "TRACTOR",
          MOVIMIENTO: "Servicio Finalizado",
          PRODUCTO: "Servicio de mano de obra",
          TECNICO: "Técnico principal",
          TECAUX1: "Técnico auxiliar",
          FCHINI: "20261114",
          HORINI: "0800",
          FCHFIN: "20261114",
          HORFIN: "1030",
          HORASTRA: "2.5",
          HORASCOB: "27",
          PRECIO: "50",
          CANTIDAD: "3",
          TOTAL: "125",
          VALTOT: "150",
        },
        { ...updatedRow, MOVIMIENTO: "Kilometros", PRODUCTO: "Kilometraje", KILOMETROS: "12", TOTAL: "18" },
        { ...updatedRow, MOVIMIENTO: "Servicio Tercero", PRODUCTO: "SE01", CANTIDAD: "2", TOTAL: "70" },
        { ...updatedRow, MOVIMIENTO: "Piezas Devueltas", CODPRO: "REP123", REPUESTOS: "-1", TOTAL: "-20" },
        { ...updatedRow, FILIAL: "02 - Katuete", ESTADOOS: "Abierta" },
      ],
    });

    expect(rows[0]).toMatchObject({
      serviceOrderNumber: "01-00000021",
      branch: "Santa Rita",
      status: "Cerrada",
      openDate: "2026-11-14",
      closeDate: "2026-11-15",
      ownerCode: "000123",
      ownerName: "Dueño del equipo",
      billedClientCode: "000456",
      billedClientName: "Pagador",
      chassis: "CHASIS-1",
      timeType: "Interno",
      productCode: "MA01",
      serviceHours: 2.5,
      raw: {
        Nombre: "Dueño del equipo",
        canonical_machine_condition: "USADO",
        canonical_service_hours_source: "RELOJ",
        canonical_invoice_item_billed_hours: 27,
        canonical_labor_billed_quantity: 3,
        canonical_labor_billed_amount: 150,
      },
    });
    expect(rows[0].auxiliaryTechnicians).toHaveLength(1);
    expect(rows[3].quantity).toBe(-1);

    const [santaRita, katuete] = aggregateNewSystemServiceOrders(rows.map(mapCanonicalOsToImportRow));
    expect(santaRita).toMatchObject({
      os_numero: "01-00000021",
      problema: "Revisión hidráulica",
      servicios_cantidad: 2.5,
      servicios_valor: 125,
      km_cantidad: 12,
      kilometro_valor: 18,
      terceros_valor: 70,
      repuesto_valor: -20,
    });
    expect(katuete).toMatchObject({ os_numero: "02-00000021", situacion_os: "Abierta" });
  });

  it("concilia horas de OS, tipo de tiempo y técnico cuando TOTVS mezcla filas individuales y auxiliares", () => {
    const detail = {
      ...updatedRow,
      PRODUCTO: "Servicio de mano de obra",
      FCHINI: "20261114", FCHFIN: "20261114",
      HORINI: "0800", HORFIN: "0930", HORASTRA: "1.5",
      DOCUMENTO: "0010010000100", ITEM: "01", HORASCOB: "1.5",
      CANTIDAD: "1.5", PRECIO: "50", VALTOT: "75",
    };
    const { rows } = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio", headers: [],
      rows: [
        { ...detail, TECNICO: "ME0001 - TECNICO UNO", TECAUX1: "ME0002 - TECNICO DOS" },
        { ...detail, TECNICO: "ME0002 - TECNICO DOS", HORINI: "08:00", HORFIN: "09:30" },
        { ...detail, TECNICO: "ME0001 - TECNICO UNO", HORINI: "1000", HORFIN: "1130",
          TIPTEM: "CS - CLIENTE SERVICIOS", DOCUMENTO: "0010010000101" },
      ],
    });
    const [order] = aggregateNewSystemServiceOrders(rows.map(mapCanonicalOsToImportRow));
    expect(order).toMatchObject({
      servicios_cantidad: 3,
      raw_data: {
        totales_por_tipo: { Interno: { horas: 1.5 }, Cliente: { horas: 1.5 } },
        totales_por_tecnico: {
          "ME0001 - TECNICO UNO": { horas: 3 },
          "ME0002 - TECNICO DOS": { horas: 1.5 },
        },
        facturas_por_tipo: { Interno: ["0010010000100"], Cliente: ["0010010000101"] },
      },
    });
    expect((order.raw_data as { canonical_labor_rates: unknown[] }).canonical_labor_rates).toHaveLength(2);
  });

  it("avisa cuando el reporte actualizado omite la columna de tipo de tiempo", () => {
    const { TIPTEM: _timeType, ...withoutTimeType } = updatedRow;
    expect(() => mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [withoutTimeType],
    })).toThrow("TIPTEM");
  });

  it("usa sucursal como prefijo y reconoce el nuevo tipo Interno", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", sheet);

    expect(result.rows.map((row) => row.serviceOrderNumber)).toEqual([
      "01-00000021",
      "01-00000021",
      "02-00000021",
    ]);
    expect(result.rows.map((row) => row.branch)).toEqual([
      "Santa Rita",
      "Santa Rita",
      "Katuete",
    ]);
    expect(result.rows[2].timeType).toBe("Interno");
    expect(result.rows[2].serviceHours).toBe(5);
  });

  it("importa una OS anulada y conserva el estado explicito de la fuente", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [{ Sucursal: "01", "NRO OS": "00000034", ESTADO: "Anulada" }],
    });
    const aggregated = aggregateNewSystemServiceOrders(result.rows.map(mapCanonicalOsToImportRow));

    expect(aggregated).toHaveLength(1);
    expect(aggregated[0]).toMatchObject({ os_numero: "01-00000034", situacion_os: "Anulada" });
  });

  it("prioriza el chasis real del vehiculo sobre el identificador interno", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [{
        Sucursal: "01",
        "Nº OS": "00000142",
        "Chasis Inter": "000021",
        "Chasis Vehic": "C7601234",
      }],
    });

    expect(result.rows[0].chassis).toBe("C7601234");
  });

  it("prioriza las horas de reloj sobre una CANTIDAD reportada incorrecta", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [{
        Sucursal: "01",
        "Nº OS": "00000129",
        ESTADO: "Cerrada",
        PRODUCTO: "MA01",
        TECNICO: "ME0017 - JUAN PATINO",
        CANTIDAD: "3,27",
        "Fch. Inicial": "2026-08-20T00:00:00.000",
        "Hora Inicial": "1200",
        "Fch. Final": "2026-08-20T00:00:00.000",
        "Hora Final": "1600",
      }],
    });

    expect(result.rows[0].serviceHours).toBe(4);
    expect(result.rows[0].raw).toMatchObject({
      canonical_reported_service_hours: 3.27,
      canonical_clock_service_hours: 4,
      canonical_service_hours_source: "RELOJ",
      canonical_duration_status: "REVISAR",
      canonical_duration_reasons: ["DIFERENCIA_MAYOR_A_15_MINUTOS"],
    });

    const aggregated = aggregateNewSystemServiceOrders(result.rows.map(mapCanonicalOsToImportRow));
    expect(aggregated[0].servicios_cantidad).toBe(4);
    const technicianTotals = Object.values(
      (aggregated[0].raw_data as any).totales_por_tecnico,
    ) as Array<{ horas: number }>;
    expect(technicianTotals).toHaveLength(1);
    expect(technicianTotals[0].horas).toBe(4);
  });

  it("usa CANTIDAD cuando las marcas de tiempo estan incompletas", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [{
        Sucursal: "01",
        "Nº OS": "00000130",
        PRODUCTO: "MA01",
        TECNICO: "ME0017 - JUAN PATINO",
        CANTIDAD: "3:30 Hs.",
        "Fch. Inicial": "2026-08-20T00:00:00.000",
        "Hora Inicial": "0800",
        "Fch. Final": "2026-08-20T00:00:00.000",
        "Hora Final": "",
      }],
    });

    expect(result.rows[0].serviceHours).toBe(3.5);
    expect(result.rows[0].raw).toMatchObject({
      canonical_reported_service_hours: 3.5,
      canonical_clock_service_hours: null,
      canonical_service_hours_source: "CANTIDAD",
      canonical_duration_status: "INVALIDA",
      canonical_duration_reasons: ["MARCAS_DE_TIEMPO_INCOMPLETAS"],
    });
  });

  it("usa la numeracion de sucursales del sistema nuevo sin inferir el codigo legacy", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [
        { Sucursal: "02", "Nº OS": "1" },
        { Sucursal: "06", "Nº OS": "2" },
        { Sucursal: "07", "Nº OS": "3" },
      ],
    });

    expect(result.rows.map((row) => row.branch)).toEqual([
      "Katuete",
      "Santa Rosa",
      null,
    ]);
  });

  it("normaliza una OS liberada como abierta y conserva sus nuevos metadatos", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [{
        Sucursal: "01",
        "Nº OS": "00000055",
        ESTADO: "Liberada",
        "Nro. Interno": "INT-55",
        "Fch. Inicial": "2026-07-20T00:00:00.000",
        "Hora Inicial": "08:30",
        "Fch. Final": "2026-07-20T00:00:00.000",
        "Hora Final": "10:15",
        PIEZAS: "Piezas Pendientes",
        ORIGEN: "Presupuesto",
      }],
    });

    expect(result.rows[0].serviceOrderNumber).toBe("01-00000055");
    expect(result.rows[0].status).toBe("Abierta");
    expect(result.rows[0].raw).toMatchObject({
      canonical_internal_number: "INT-55",
      canonical_start_date: "2026-07-20",
      canonical_start_time: "08:30",
      canonical_end_date: "2026-07-20",
      canonical_end_time: "10:15",
      canonical_parts_status: "Piezas Pendientes",
      canonical_origin: "Presupuesto",
    });
  });

  it("parsea FCHCIERRE en formato compacto yyyymmdd, distinto del ISO de Fc Abiert OS", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [{
        Sucursal: "01",
        "Nº OS": "00000001",
        ESTADO: "Cerrada",
        "Fc Abiert OS": "2026-06-22T00:00:00.000",
        FCHCIERRE: "20260708",
        Propietario: "SILONORTE E.A.S",
      }],
    });

    expect(result.rows[0].openDate).toBe("2026-06-22");
    expect(result.rows[0].closeDate).toBe("2026-07-08");
  });

  it("deja closeDate en null cuando FCHCIERRE viene vacio (OS todavia abierta)", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [{
        Sucursal: "02",
        "Nº OS": "00000021",
        ESTADO: "Abierta",
        "Fc Abiert OS": "2026-07-10T00:00:00.000",
        FCHCIERRE: "",
      }],
    });

    expect(result.rows[0].closeDate).toBeNull();
  });

  it("deduplica FCHCIERRE por numero de OS al agregar varias lineas: se queda con el primer valor no nulo", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [
        {
          Sucursal: "01",
          "Nº OS": "00000030",
          ESTADO: "Cerrada",
          "Fc Abiert OS": "2026-06-01T00:00:00.000",
          FCHCIERRE: "",
          PRODUCTO: "MA01",
          TOTAL: "10",
        },
        {
          Sucursal: "01",
          "Nº OS": "00000030",
          ESTADO: "Cerrada",
          "Fc Abiert OS": "2026-06-01T00:00:00.000",
          FCHCIERRE: "20260615",
          PRODUCTO: "SE01",
          TOTAL: "20",
        },
      ],
    });

    const aggregated = aggregateNewSystemServiceOrders(result.rows.map(mapCanonicalOsToImportRow));
    expect(aggregated).toHaveLength(1);
    expect(aggregated[0].fecha_cierre_os).toBe("2026-06-15");
  });

  it("conserva el total de una linea SE como servicio", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [{
        Sucursal: "02",
        "NÂº OS": "00000019",
        ESTADO: "Cerrada",
        "Fc Abiert OS": "2026-07-21T00:00:00.000",
        GRUPO: "CO - COSECHADORA",
        PRODUCTO: "SE01",
        CANTIDAD: "1",
        TOTAL: "66",
        MONEDA: "2 - Dolares",
      }],
    });

    expect(result.rows[0].serviceOrderNumber).toBe("02-00000019");
    expect(result.rows[0].serviceValue).toBe(66);
    expect(result.rows[0].thirdPartyValue).toBe(0);
  });

  it("no suma cantidades de repuestos del grupo sembradora como horas de servicio", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [
        {
          Sucursal: "01",
          "NÂº OS": "00000016",
          "Fc Abiert OS": "2026-07-14T00:00:00.000",
          GRUPO: "SE - SEMBRADORA",
          CODIGO: "REPIN003344",
          CODFAB: "24767405",
          PRODUCTO: "CASQUILLO 24X3.5 6GV 24767405",
          TECNICO: "JUAN PATINO",
          CANTIDAD: "72",
          TOTAL: "38.88",
        },
        {
          Sucursal: "01",
          "NÂº OS": "00000016",
          "Fc Abiert OS": "2026-07-14T00:00:00.000",
          GRUPO: "SE - SEMBRADORA",
          CODIGO: "-------",
          CODFAB: "-------",
          PRODUCTO: "MA01",
          TECNICO: "JUAN PATINO",
          CANTIDAD: "2:00 Hs.",
          TOTAL: "120",
        },
      ],
    });

    expect(result.rows[0]).toMatchObject({
      serviceHours: 0,
      serviceValue: 0,
      sparePartsValue: 38.88,
    });
    expect(result.rows[1]).toMatchObject({
      serviceHours: 2,
      serviceValue: 120,
      sparePartsValue: 0,
    });

    const aggregated = aggregateNewSystemServiceOrders(result.rows.map(mapCanonicalOsToImportRow));
    expect(aggregated[0].servicios_cantidad).toBe(2);
    expect((aggregated[0].raw_data as any).totales_por_tecnico["JUAN PATINO"].horas).toBe(2);
  });

  it("incorpora auxiliares y asigna el kilometraje al responsable principal", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [
        {
          Sucursal: "02",
          "NÂº OS": "00000002",
          PRODUCTO: "MA01",
          TECNICO: "ME0001 - EDER ESQUIVEL",
          TECAUX001: "ME0006 - ANIBAL VILLALBA",
          TECAUX002: "ME0005 - HUGO RODAS",
          CANTIDAD: "2:00 Hs.",
          TOTAL: "140",
        },
        {
          Sucursal: "02",
          "NÂº OS": "00000002",
          PRODUCTO: "KM01",
          TECNICO: "-------",
          TECAUX001: "ME0006 - ANIBAL VILLALBA",
          TECAUX002: "ME0005 - HUGO RODAS",
          CANTIDAD: "14 Km.",
          TOTAL: "8.4",
        },
      ],
    });

    expect(result.rows[0].auxiliaryTechnicians).toEqual([
      "ME0006 - ANIBAL VILLALBA",
      "ME0005 - HUGO RODAS",
    ]);

    const [aggregated] = aggregateNewSystemServiceOrders(result.rows.map(mapCanonicalOsToImportRow));
    const raw = aggregated.raw_data as any;
    expect(aggregated.responsable).toBe("ME0001 - EDER ESQUIVEL");
    expect(raw.tecnicos_participantes).toEqual([
      "ME0001 - EDER ESQUIVEL",
      "ME0006 - ANIBAL VILLALBA",
      "ME0005 - HUGO RODAS",
    ]);
    expect(raw.totales_por_tecnico["ME0001 - EDER ESQUIVEL"]).toMatchObject({ horas: 2, kilometros: 14 });
    expect(raw.totales_por_tecnico["ME0006 - ANIBAL VILLALBA"]).toMatchObject({ horas: 2, kilometros: 0 });
    expect(raw.totales_por_tecnico["ME0005 - HUGO RODAS"]).toMatchObject({ horas: 2, kilometros: 0 });
    expect(raw.requiere_asignacion_tecnico).toBe(false);
    expect(raw.kilometros_sin_tecnico).toBe(0);
  });

  it("incluye a los tecnicos que aparecen solo en KM o SE y les atribuye el reloj completo de MA01", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [
        {
          Sucursal: "01",
          "NÂº OS": "00000129",
          PRODUCTO: "MA01",
          TECNICO: "ME0017 - JUAN PATINO",
          "Fch. Inicial": "2026-08-14",
          "Hora Inicial": "16:30",
          "Fch. Final": "2026-08-14",
          "Hora Final": "21:30",
          CANTIDAD: "4:37 Hs.",
          TOTAL: "350",
        },
        {
          Sucursal: "01",
          "NÂº OS": "00000129",
          PRODUCTO: "KM01",
          TECNICO: "ME0022 - RUBEN CACERES",
          CANTIDAD: "25 Km.",
          TOTAL: "15",
        },
        {
          Sucursal: "01",
          "NÂº OS": "00000129",
          CODIGO: "SE",
          PRODUCTO: "SERVICIO TERCERIZADO",
          TECNICO: "ME0030 - PABLO DIAZ",
          CANTIDAD: "1",
          TOTAL: "80",
        },
      ],
    });

    const [aggregated] = aggregateNewSystemServiceOrders(result.rows.map(mapCanonicalOsToImportRow));
    const raw = aggregated.raw_data as any;
    expect(aggregated.responsable).toBe("ME0017 - JUAN PATINO");
    expect(aggregated.servicios_cantidad).toBe(5);
    expect(raw.tecnicos_participantes).toEqual([
      "ME0017 - JUAN PATINO",
      "ME0022 - RUBEN CACERES",
      "ME0030 - PABLO DIAZ",
    ]);
    expect(raw.totales_por_tecnico["ME0017 - JUAN PATINO"].horas).toBe(5);
    expect(raw.totales_por_tecnico["ME0022 - RUBEN CACERES"].horas).toBe(5);
    expect(raw.totales_por_tecnico["ME0030 - PABLO DIAZ"].horas).toBe(5);
  });

  it("mantiene una OS sin responsable aunque tenga auxiliares", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [
        {
          Sucursal: "01",
          "NÂº OS": "00000012",
          PRODUCTO: "MA01",
          TECNICO: "-------",
          TECAUX001: "ME0022 - RUBEN LUGO",
          TECAUX002: "-------",
          CANTIDAD: "3:00 Hs.",
          TOTAL: "180",
        },
        {
          Sucursal: "01",
          "NÂº OS": "00000012",
          PRODUCTO: "KM01",
          TECNICO: "-------",
          TECAUX001: "ME0022 - RUBEN LUGO",
          TECAUX002: "-------",
          CANTIDAD: "696 Km.",
          TOTAL: "417.6",
        },
      ],
    });

    const [aggregated] = aggregateNewSystemServiceOrders(result.rows.map(mapCanonicalOsToImportRow));
    const raw = aggregated.raw_data as any;
    expect(aggregated.responsable).toBeNull();
    expect(raw.tecnicos_responsables).toEqual([]);
    expect(raw.tecnicos_auxiliares).toEqual(["ME0022 - RUBEN LUGO"]);
    expect(raw.tecnicos_participantes).toEqual(["ME0022 - RUBEN LUGO"]);
    expect(raw.totales_por_tecnico["ME0022 - RUBEN LUGO"]).toMatchObject({ horas: 3, kilometros: 0 });
    expect(raw.requiere_asignacion_tecnico).toBe(true);
    expect(raw.kilometros_sin_tecnico).toBe(696);
    expect(raw.valor_kilometraje_sin_tecnico).toBe(417.6);
  });

  it("no deja que el TECNICO de una linea de piezas gane el responsable de la OS", () => {
    // Caso real detectado en produccion (OS 01-00000060): la linea de
    // piezas ("Piezas Solicitadas") aparece ANTES que la linea MA01 de
    // mano de obra en el XML. El responsable debe salir de MA01
    // (GARCETE), nunca del pedidor de repuestos (PATINO), aunque este
    // aparezca primero en el archivo.
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [
        {
          Sucursal: "01",
          "NÂº OS": "00000060",
          GRUPO: "REPUESTOS",
          CODIGO: "RE1234",
          PRODUCTO: "CONTRATUERCA",
          TECNICO: "JUAN PATINO",
          CANTIDAD: "1",
          TOTAL: "45",
        },
        {
          Sucursal: "01",
          "NÂº OS": "00000060",
          PRODUCTO: "MA01",
          TECNICO: "JONATHAN GARCETE",
          CANTIDAD: "7:00 Hs.",
          TOTAL: "490",
        },
      ],
    });

    const [aggregated] = aggregateNewSystemServiceOrders(result.rows.map(mapCanonicalOsToImportRow));
    const raw = aggregated.raw_data as any;
    expect(aggregated.responsable).toBe("JONATHAN GARCETE");
    expect(raw.tecnicos_responsables).toEqual(["JONATHAN GARCETE"]);
    expect(raw.tecnicos_participantes).toEqual(["JONATHAN GARCETE"]);
    expect(raw.totales_por_tecnico["JONATHAN GARCETE"]).toMatchObject({ horas: 7 });
    expect(raw.totales_por_tecnico["JUAN PATINO"]).toMatchObject({ horas: 0, valor_repuestos: 45 });
    expect(raw.requiere_asignacion_tecnico).toBe(false);
  });

  it("conserva como terceros el total de una linea realmente no clasificada", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes de Servicio",
      headers: [],
      rows: [{
        Sucursal: "02",
        "NÂº OS": "00000020",
        GRUPO: "OTROS",
        PRODUCTO: "COURIER",
        CANTIDAD: "1",
        TOTAL: "25",
      }],
    });

    expect(result.rows[0].serviceValue).toBe(0);
    expect(result.rows[0].thirdPartyValue).toBe(25);
  });

  it("mantiene separadas las facturas Cliente y Garantia de una OS mixta", () => {
    const result = mapOrdenesServicioSheet("ordenes.xml", sheet);
    const aggregated = aggregateNewSystemServiceOrders(result.rows.map(mapCanonicalOsToImportRow));
    const branchOne = aggregated.find((row) => row.os_numero === "01-00000021")!;
    const raw = branchOne.raw_data as any;

    expect(aggregated).toHaveLength(2);
    expect(branchOne.tipo_tiempo).toBe("Mixto");
    expect(branchOne.factura).toBe("0010010004798; 0010010004797");
    expect(raw.tipos_tiempo).toEqual(["Cliente", "Garantia"]);
    expect(raw.facturas_por_tipo).toEqual({
      Cliente: ["0010010004798"],
      Garantia: ["0010010004797"],
    });
    // GUSTAVO ARCE solo aparece en una linea de garantia de repuesto (0
    // horas de servicio) -- no debe contar como participante de mano de
    // obra ni ser candidato a responsable, aunque su TECNICO figure en la
    // linea. Sigue registrado en totales_por_tecnico (para auditoria de
    // esa linea), pero afuera de tecnicos_participantes.
    expect(raw.tecnicos_participantes).toEqual([
      "ME0017 - JUAN PATINO",
    ]);
    expect(raw.totales_por_tecnico["ME0017 - JUAN PATINO"].horas).toBe(2);
    expect(raw.totales_por_tecnico["ME0016 - GUSTAVO ARCE"].horas).toBe(0);
  });

  it("clasifica cada factura por su documento aunque la OS sea mixta", () => {
    const rows = mapOrdenesServicioSheet("ordenes.xml", sheet).rows;
    const lookup = buildServiceOrderLookup(rows);
    const classify = (documentNumber: string, withLaborEvidence = true) =>
      crosswalkBillingRow({
        billingRowId: documentNumber,
        documentNumber,
        productCode: withLaborEvidence ? "MA01" : undefined,
        productGroup: withLaborEvidence ? "SERVICIOS" : undefined,
        description: withLaborEvidence ? "SERVICIO DE MANO DE OBRA" : undefined,
        serviceOrders: lookup,
        products: { byInternalCode: new Map(), byManufacturerCode: new Map() },
      }).inferredTimeType;

    expect(classify("0010010004798")).toBe("Cliente");
    expect(classify("0010000000013")).toBe("Interno");
  });

  it("clasifica tipo de tiempo con evidencia de linea en una OS multiclase", () => {
    const mixed = mapOrdenesServicioSheet("ordenes.xml", {
      name: "Ordenes",
      headers: [],
      rows: [
        {
          Sucursal: "01", "NRO OS": "SYN-OS-MIXED", DOCUMENTO: "SYN-DOC-MIXED",
          ITEM: "01", CODIGO: "MA01", PRODUCTO: "SERVICIO DE MANO DE OBRA",
          GRUPO: "SERVICIOS", TIPTEM: "GS - GARANTIA SERVICIOS", MARCA: "CLAAS",
        },
        {
          Sucursal: "01", "NRO OS": "SYN-OS-MIXED", DOCUMENTO: "SYN-DOC-MIXED",
          ITEM: "02", CODIGO: "KM01", PRODUCTO: "KILOMETRAJE",
          GRUPO: "SERVICIOS", TIPTEM: "CS - CLIENTE SERVICIOS", MARCA: "CLAAS",
        },
        {
          Sucursal: "01", "NRO OS": "SYN-OS-MIXED", DOCUMENTO: "SYN-DOC-MIXED",
          ITEM: "03", CODIGO: "MA01", PRODUCTO: "SERVICIO DE MANO DE OBRA",
          GRUPO: "SERVICIOS", TIPTEM: "", MARCA: "CLAAS",
        },
      ],
    }).rows;
    const serviceOrders = buildServiceOrderLookup(mixed);
    const products = { byInternalCode: new Map(), byManufacturerCode: new Map() };

    const warrantyLabor = crosswalkBillingRow({
      billingRowId: "labor",
      documentNumber: "SYN-DOC-MIXED",
      productCode: "MA01",
      productGroup: "SERVICIOS",
      description: "SERVICIO DE MANO DE OBRA",
      serviceOrders,
      products,
    });
    const clientKilometres = crosswalkBillingRow({
      billingRowId: "km",
      documentNumber: "SYN-DOC-MIXED",
      productCode: "KM01",
      productGroup: "SERVICIOS",
      description: "KILOMETRAJE",
      serviceOrders,
      products,
    });

    expect(warrantyLabor.inferredTimeType).toBe("Garantia");
    expect(warrantyLabor.timeTypeEvidence).toBe("partial");
    expect(warrantyLabor.knownTimeTypes).toEqual(["Garantia"]);
    expect(warrantyLabor.hasUnknownTimeType).toBe(true);
    expect(clientKilometres.inferredTimeType).toBe("Cliente");
    expect(clientKilometres.timeTypeEvidence).toBe("complete");
    expect(warrantyLabor.serviceOrderNumber).toBe("01-SYN-OS-MIXED");
  });

  it("no inventa Cliente ni borra la marca cuando falta evidencia de OS", () => {
    const result = crosswalkBillingRow({
      billingRowId: "sin-os",
      documentNumber: "SIN-COINCIDENCIA",
      productCode: "MA01",
      productGroup: "SERVICIOS",
      description: "SERVICIO DE MANO DE OBRA",
      billingTimeType: "Desconocido",
      billingProductBrand: "HORSCH",
      serviceOrders: buildServiceOrderLookup([]),
      products: { byInternalCode: new Map(), byManufacturerCode: new Map() },
    });

    expect(result.inferredTimeType).toBe("Desconocido");
    expect(result.timeTypeEvidence).toBe("missing");
    expect(result.knownTimeTypes).toEqual([]);
    expect(result.hasUnknownTimeType).toBe(false);
    expect(result.serviceOrderNumber).toBeNull();
    expect(result.serviceOrderEvidence).toBe("missing");
    expect(result.knownServiceOrders).toEqual([]);
    expect(result.productBrand).toBe("HORSCH");
    expect(result.productBrandEvidence).toBe("billing");
    expect(result.knownProductBrands).toEqual(["HORSCH"]);
  });

  it("distingue el fallback OTROS de evidencia explicita de marca", () => {
    const result = crosswalkBillingRow({
      billingRowId: "sin-marca",
      documentNumber: "SIN-MARCA",
      productCode: "SRV000006",
      productGroup: "SERVICIOS",
      description: "SERVICIO DE MANO DE OBRA",
      serviceOrders: buildServiceOrderLookup([]),
      products: { byInternalCode: new Map(), byManufacturerCode: new Map() },
    });

    expect(result.productBrand).toBe("OTROS");
    expect(result.productBrandEvidence).toBe("missing");
    expect(result.knownProductBrands).toEqual([]);
  });

  it("usa marca de OS solo con evidencia de linea y conserva la del producto en las demas", () => {
    const serviceOrders = buildServiceOrderLookup(mapOrdenesServicioSheet("ordenes.xml", sheet).rows);
    const products = buildProductLookup([
      {
        rowId: "product-service",
        internalCode: "SRV000006",
        manufacturerCode: null,
        description: "SERV. DE MANO DE OBRA - CLAAS",
        brand: "CLAAS",
        group: "SERVICIOS",
        family: null,
        unit: "HS",
        isActive: true,
        raw: {},
      },
      {
        rowId: "product-part",
        internalCode: "REP000001",
        manufacturerCode: "CLAAS-001",
        description: "REPUESTO CLAAS",
        brand: "CLAAS",
        group: "REPUESTOS",
        family: null,
        unit: "UN",
        isActive: true,
        raw: {},
      },
      {
        rowId: "product-km",
        internalCode: "KM000001",
        manufacturerCode: null,
        description: "KILOMETRAJE CLAAS",
        brand: "CLAAS",
        group: "KILOMETRAJE",
        family: null,
        unit: "KM",
        isActive: true,
        raw: {},
      },
    ]);

    const service = crosswalkBillingRow({
      billingRowId: "billing-service",
      documentNumber: "0010000000013",
      productCode: "SRV000006",
      productGroup: "SERVICIOS",
      description: "SERV. DE MANO DE OBRA - CLAAS",
      serviceOrders,
      products,
    });
    const sparePart = crosswalkBillingRow({
      billingRowId: "billing-part",
      documentNumber: "0010000000013",
      productCode: "REP000001",
      manufacturerCode: "CLAAS-001",
      productGroup: "REPUESTOS",
      description: "REPUESTO CLAAS",
      serviceOrders,
      products,
    });
    const kilometre = crosswalkBillingRow({
      billingRowId: "billing-km",
      documentNumber: "0010000000013",
      productCode: "KM000001",
      productGroup: "KILOMETRAJE",
      description: "KILOMETRAJE CLAAS",
      serviceOrders,
      products,
    });

    expect(service.inferredLineType).toBe("Servicio");
    expect(service.productBrand).toBe("HORSCH");
    expect(kilometre.inferredLineType).toBe("Kilometraje");
    expect(kilometre.productBrand).toBe("CLAAS");
    expect(sparePart.inferredLineType).toBe("Repuestos");
    expect(sparePart.productBrand).toBe("CLAAS");
  });
});

describe("importacion XML de facturacion", () => {
  it("normaliza la filial 04 San Juan Bautista a la sucursal Misiones", () => {
    const result = mapFacturaVentasSheet("facturas.xml", {
      name: "Facturas",
      headers: [],
      rows: [{
        FILIAL: "04 - San Juan Bautista",
        LOJA: "01",
        EMISION: "20261001",
        ESPECIE: "NF",
        DOCUMENTO: "SYN-DOC-BRANCH",
        ITEM: "01",
        CLIENTE: "SYN-ENTITY-001",
        NOMBRE: "SYNTHETIC ENTITY",
        CODIGO: "SYN-PROD-001",
        PRODUCTO: "SYNTHETIC ITEM",
        CANTIDAD: "1",
        TOTALGS: "100",
        VUNITGS: "100",
      }],
    });

    expect(result.rows[0].branch).toBe("Misiones");
    expect(result.rows[0].timeType).toBe("Desconocido");
    expect(result.rows[0].raw.FILIAL).toBe("04 - San Juan Bautista");
  });

  it("conserva el chasis y los datos finales de una venta de maquinaria", () => {
    const result = mapFacturaVentasSheet("facturas.xml", {
      name: "Facturas",
      headers: [],
      rows: [{
        FILIAL: "01 - Santa Rita",
        EMISION: "20260903",
        CLIENTE: "3524005-9",
        NOMBRE: "MARCOS LEANDRO WEIMANN WERLE",
        VENDEDOR: "FABRIZIO VEGA",
        MONORI: "Dolares",
        ESPECIE: "NF",
        SERIE: "FE1",
        DOCUMENTO: "0010010005017",
        MARCA: "MET - METASA",
        GRUPO: "999 - OTROS",
        CODIGO: "VEIC_000079",
        PRODUCTO: "Tipo: SEMBRADORA - Marca: METASA - Modelo: PDM 9810 - Casis: 600302406",
        CODFAB: "",
        CANTIDAD: "1,00",
        VUNITUSD: "14.090,91",
        TOTALUSD: "14.090,91",
        TIPOES: "501 - IVA 10% INCL C/STOCK",
      }],
    });

    expect(result.rows[0]).toMatchObject({
      emissionDate: "2026-09-03",
      invoiceLongNumber: "0010010005017",
      clientCode: "3524005-9",
      clientName: "MARCOS LEANDRO WEIMANN WERLE",
      seller: "FABRIZIO VEGA",
      productCode: "VEIC_000079",
      productName: "Tipo: SEMBRADORA - Marca: METASA - Modelo: PDM 9810 - Casis: 600302406",
      quantity: 1,
      currency: "USD",
      lineType: "Maquinarias",
      totalValueBase: 14090.91,
      totalValueWithIva: 15500,
    });
  });

  it("utiliza el total con IVA informado por TOTVS en operaciones con tratamiento mixto", () => {
    const result = mapFacturaVentasSheet("facturas.xml", {
      name: "Facturas",
      headers: [],
      rows: [{
        DOCUMENTO: "0010010005249",
        MONORI: "Dolares",
        ESPECIE: "NF",
        CANTIDAD: 1,
        TOTALUSD: 145454.55,
        VUNITUSD: 145454.55,
        TIPOES: "511 - 30% IVA 70% EXE C/S",
        UNIUSDIVA: 160000,
        TOTUSDIVA: 160000,
      }],
    });
    expect(result.rows[0]).toMatchObject({ totalValueBase: 145454.55, totalValueWithIva: 160000, unitValueWithIva: 160000 });
  });

  it("resta notas de credito y no usa la factura original como numero propio", () => {
    const result = mapFacturaVentasSheet("facturas.xml", {
      name: "Facturas",
      headers: [],
      rows: [{
        EMISION: "2026-07-20T00:00:00.000",
        ESPECIE: "NCC",
        DOCUMENTO: "0010010000426",
        NFORI: "FE1 - 0010010004175",
        NOMBRE: "CLIENTE",
        MONORI: "Dolares",
        TOTALUSD: "100",
        VUNITUSD: "100",
        TIPOES: "IVA 10%",
      }],
    });

    expect(result.rows[0].invoiceShortNumber).toBe("0010010000426");
    expect(result.rows[0].totalValueWithIva).toBe(-110);
    expect(result.rows[0].unitValueWithIva).toBe(-110);
    expect(result.rows[0].raw).toMatchObject({
      original_invoice_number: "FE1 - 0010010004175",
      canonical_document_kind: "NotaCredito",
    });
  });

  it("prioriza el total USD disponible aunque la moneda de origen sea guaranies", () => {
    const result = mapFacturaVentasSheet("facturas.xml", {
      name: "Facturas",
      headers: [],
      rows: [{
        EMISION: "2026-07-20T00:00:00.000",
        ESPECIE: "NF",
        DOCUMENTO: "0010010004805",
        NOMBRE: "CLIENTE",
        MONORI: "Guaranies",
        TOTALGS: "836364",
        VUNITGS: "836364",
        TOTALUSD: "138.04",
        VUNITUSD: "138.04",
        TIPOES: "IVA 10%",
      }],
    });

    expect(result.rows[0].currency).toBe("USD");
    expect(result.rows[0].totalValueBase).toBe(138.04);
    expect(result.rows[0].totalValueWithIva).toBe(151.84);
  });

  it("interpreta los tres importes cientificos observados y aplica la politica IVA vigente", () => {
    const result = mapFacturaVentasSheet("facturas.xml", {
      name: "Facturas",
      headers: [],
      rows: [
        {
          FILIAL: "01 - Santa Rita", EMISION: "20260727", ESPECIE: "NF", SERIE: "FE1",
          DOCUMENTO: "0010010004833", ITEM: "03", NOMBRE: "GANADERA EL FOGON S.A.",
          MONORI: "DOLARES", GRUPO: "009 - REPUESTOS", CODIGO: "REPIN001450",
          CODFAB: "00170049", PRODUCTO: "ARANDELA ELASTICA 00170049", CANTIDAD: "4",
          VUNITUSD: "1.7500000000000002E-2", TOTALUSD: "7.0000000000000007E-2",
          UNIUSDIVA: "0.02", TOTUSDIVA: "0.08", TIPOES: "509 - IVA 10% C/STOCK S/T",
        },
        {
          FILIAL: "02 - Katuete", EMISION: "20260916", ESPECIE: "NF", SERIE: "FE1",
          DOCUMENTO: "0020010003229", ITEM: "11", NOMBRE: "CAMPOS DEL MANANA S.A. - SANTA RITA",
          MONORI: "Dolares", GRUPO: "009 - REPUESTOS", CODIGO: "REPIN008338",
          CODFAB: "2350890", PRODUCTO: "PASADOR 235089.0", CANTIDAD: "1",
          VUNITUSD: "7.0000000000000007E-2", TOTALUSD: "7.0000000000000007E-2",
          UNIUSDIVA: "0.08", TOTUSDIVA: "0.08", TIPOES: "509 - IVA 10% C/STOCK S/T",
        },
        {
          FILIAL: "02 - Katuete", EMISION: "20260924", ESPECIE: "NF", SERIE: "FE1",
          DOCUMENTO: "0020010003252", ITEM: "11", NOMBRE: "CAMPOS DEL MANANA S.A. - SANTA RITA",
          MONORI: "Dolares", GRUPO: "009 - REPUESTOS", CODIGO: "REPIN008338",
          CODFAB: "2350890", PRODUCTO: "PASADOR 235089.0", CANTIDAD: "1",
          VUNITUSD: "7.0000000000000007E-2", TOTALUSD: "7.0000000000000007E-2",
          UNIUSDIVA: "0.08", TOTUSDIVA: "0.08", TIPOES: "509 - IVA 10% C/STOCK S/T",
        },
      ],
    });

    expect(result.rows.map((row) => ({
      rowId: row.rowId,
      unitValueBase: row.unitValueBase,
      totalValueBase: row.totalValueBase,
      unitValueWithIva: row.unitValueWithIva,
      totalValueWithIva: row.totalValueWithIva,
      currency: row.currency,
    }))).toEqual([
      {
        rowId: "0010010004833|REPIN001450|03|1", unitValueBase: 0.0175,
        totalValueBase: 0.07, unitValueWithIva: 0.02, totalValueWithIva: 0.08, currency: "USD",
      },
      {
        rowId: "0020010003229|REPIN008338|11|2", unitValueBase: 0.07,
        totalValueBase: 0.07, unitValueWithIva: 0.08, totalValueWithIva: 0.08, currency: "USD",
      },
      {
        rowId: "0020010003252|REPIN008338|11|3", unitValueBase: 0.07,
        totalValueBase: 0.07, unitValueWithIva: 0.08, totalValueWithIva: 0.08, currency: "USD",
      },
    ]);
    expect(result.rows.every((row) => row.raw.TOTALUSD === "7.0000000000000007E-2")).toBe(true);
  });

  it("preserva fechas compactas, notas de credito negativas y clasifica maquinarias", () => {
    const result = mapFacturaVentasSheet("facturas.xml", {
      name: "Facturas",
      headers: [],
      rows: [{
        FILIAL: "01",
        EMISION: "20260720",
        FCHVEN: "20260820",
        ESPECIE: "NCC",
        DOCUMENTO: "0010010004900",
        NOMBRE: "CLIENTE",
        MONORI: "Dolares",
        MARCA: "-",
        GRUPO: "002 - PICADORAS",
        CODIGO: "VEIC_000001",
        CODFAB: "JAGUAR-001",
        PRODUCTO: "Tipo: PICADORA Marca: CLAAS Modelo: JAGUAR Casis: 123456",
        TOTALUSD: "-100",
        VUNITUSD: "-100",
        TIPOES: "IVA 10%",
      }],
    });

    expect(result.rows[0]).toMatchObject({
      emissionDate: "2026-07-20",
      dueDate: "2026-08-20",
      lineType: "Maquinarias",
      productGroup: "002 - PICADORAS",
      productBrand: "CLAAS",
      manufacturerCode: "JAGUAR-001",
      totalValueBase: -100,
      totalValueWithIva: -110,
    });
  });
});

describe("importacion XML de catalogo de productos", () => {
  it("parsea el maestro de productos y clasifica marca por grupo", () => {
    const result = mapProductosSheet("productos.xml", {
      name: "Maestro de Productos",
      headers: [],
      rows: [{
        Codigo: "REPIN000001           ",
        Descripcion: "ABDECKBLECH 1234430",
        Unidad: "UN",
        CODFAB: "1234430",
        GRUPO: "009 - REPUESTOS",
        ESTADO: "Nuevo",
        MARCA: "CLA - CLAAS",
        FAMILIA: "15 - MECANICA GENERAL",
      }],
    });

    expect(result.rows[0]).toMatchObject({
      internalCode: "REPIN000001",
      manufacturerCode: "1234430",
      brand: "CLAAS",
      group: "009 - REPUESTOS",
      family: "15 - MECANICA GENERAL",
      isActive: true,
    });
  });

  it("marca como inactivo un producto con ESTADO Inactivo", () => {
    const result = mapProductosSheet("productos.xml", {
      name: "Maestro de Productos",
      headers: [],
      rows: [{ Codigo: "MER000099", Descripcion: "ARTICULO DISCONTINUADO", ESTADO: "Inactivo" }],
    });

    expect(result.rows[0].isActive).toBe(false);
  });

  it("mapCanonicalProductToRow descarta filas sin codigo interno", () => {
    const result = mapProductosSheet("productos.xml", {
      name: "Maestro de Productos",
      headers: [],
      rows: [{ Descripcion: "SIN CODIGO" }],
    });

    expect(mapCanonicalProductToRow(result.rows[0])).toBeNull();
  });
});

describe("importacion XML de maestro de clientes", () => {
  const filaBase = {
    Codigo: "80001340-9",
    Nombre: "AUTOMOTOR S.A.",
    RUC: "80001340-9",
    Direccion: "RUTA 6",
    Municipio: "SANTA RITA",
    "E-Mail": "cliente@ejemplo.com",
    Telefono: "0981123456",
    DISTRI: "SANTA RITA",
    ESTATUS: "ACTIVO",
  };

  it("mapea el telefono del cliente", () => {
    const result = mapClienteSheet("clientes.xml", { name: "Maestro de Clientes", headers: [], rows: [filaBase] });

    expect(result.rows[0].telefono).toBe("0981123456");
  });

  it("mapea un cliente activo con sucursal derivada de DISTRI", () => {
    const result = mapClienteSheet("clientes.xml", { name: "Maestro de Clientes", headers: [], rows: [filaBase] });

    expect(result.rows[0]).toMatchObject({
      codEntidad: "80001340-9",
      nombre: "AUTOMOTOR S.A.",
      sucursal: "Santa Rita",
      activo: true,
    });
  });

  it("marca como inactivo un cliente con ESTATUS Inactivo", () => {
    const result = mapClienteSheet("clientes.xml", {
      name: "Maestro de Clientes",
      headers: [],
      rows: [{ ...filaBase, ESTATUS: "INACTIVO" }],
    });

    expect(result.rows[0].activo).toBe(false);
  });

  it("reconoce San Juan Bautista como alias de Misiones tambien en clientes", () => {
    const result = mapClienteSheet("clientes.xml", {
      name: "Maestro de Clientes",
      headers: [],
      rows: [{ ...filaBase, DISTRI: "SAN JUAN BAUTISTA", Municipio: "SAN JUAN BAUTISTA" }],
    });

    expect(result.rows[0].sucursal).toBe("Misiones");
  });

  it("unifica el nombre cuando el mismo cliente aparece una vez por sucursal", () => {
    const result = mapClienteSheet("clientes.xml", {
      name: "Maestro de Clientes",
      headers: [],
      rows: [
        { ...filaBase, Codigo: "80056738-2", Nombre: "CAMPOS DEL MAÑANA S.A. - LOMA PLATA", DISTRI: "LOMA PLATA" },
        { ...filaBase, Codigo: "80056738-2", Nombre: "CAMPOS DEL MAÑANA S.A. - KATUETE", DISTRI: "KATUETE" },
      ],
    });

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].nombre).toBe("CAMPOS DEL MAÑANA S.A.");
  });

  it("descarta filas sin codigo", () => {
    const result = mapClienteSheet("clientes.xml", {
      name: "Maestro de Clientes",
      headers: [],
      rows: [{ Nombre: "SIN CODIGO" }],
    });

    expect(result.rows).toHaveLength(0);
  });

  it("corrige el nombre de un cliente existente por RUC sin cambiar su id", () => {
    const incoming = mapClienteSheet("clientes.xml", {
      name: "Maestro de Clientes",
      headers: [],
      rows: [{ ...filaBase, Codigo: "1.080.577-0", RUC: "1.080.577-0", Nombre: "PEDRO POCHIÑEC FIRAK" }],
    }).rows;

    const result = reconcileCanonicalClientes(incoming, [{
      id: "cliente-existente",
      cod_entidad: "590",
      nombre: "PEDRO POCHI?EC",
      ruc: "1080577-0",
      direccion: null,
      localidad: null,
      correo_principal: null,
      telefono: null,
      region: null,
      sucursal: null,
      activo: true,
    }]);

    expect(result.nuevos).toHaveLength(0);
    expect(result.actualizaciones).toEqual([
      expect.objectContaining({
        id: "cliente-existente",
        cod_entidad: "590",
        ruc: "1.080.577-0",
        nombre: "PEDRO POCHIÑEC FIRAK",
      }),
    ]);
  });
});

describe("importacion XML de stock de repuestos", () => {
  it("parsea el reporte de stock por sucursal y deposito", () => {
    const result = mapStockSheet("stock.xml", {
      name: "Reporte de Stock",
      headers: [],
      rows: [{
        FILIAL: "04 - San Juan Bautista",
        LOCAL: "01 - DEPOSITO GENERAL",
        Producto: "MER000002           ",
        Descripcion: "ABREBOTELLAS 02564630",
        Unidad: "UN",
        "Cod Faricant": "2564630",
        "Saldo Actual": "4",
      }],
    });

    expect(result.rows[0]).toMatchObject({
      productCode: "MER000002",
      description: "ABREBOTELLAS 02564630",
      manufacturerCode: "2564630",
      warehouse: "01 - DEPOSITO GENERAL",
      balance: 4,
    });
  });

  it("mapCanonicalStockToRow descarta filas sin codigo de producto", () => {
    const result = mapStockSheet("stock.xml", {
      name: "Reporte de Stock",
      headers: [],
      rows: [{ Descripcion: "SIN PRODUCTO", "Saldo Actual": "1" }],
    });

    expect(mapCanonicalStockToRow(result.rows[0])).toBeNull();
  });
});

describe("importacion XML de pedidos de compra", () => {
  it("parsea una linea de pedido con proveedor, cantidades y pendiente", () => {
    const result = mapPedidoCompraSheet("pedidos.xml", {
      name: "Pedidos de Compra",
      headers: [],
      rows: [{
        FILIAL: "01 - Santa Rita",
        "Nr.PedCompra": "000004",
        "Fch Emision": "2026-07-01T00:00:00.000",
        Proveedor: "55000004382  ",
        "Razon Social": "CLAAS SERVICE AND PARTS GMBH",
        MONEDA: "USD",
        Item: "0002",
        Producto: "REPIN003187         ",
        Descripcion: "CASQUILLO COJINETE 06673230",
        Unidad: "UN",
        Cantidad: "4",
        "Prc.Unitario": "22.45",
        "Valor Total": "89.8",
        "Ctd. Entrega": "4",
        PENDIENTE: "0",
      }],
    });

    expect(result.rows[0]).toMatchObject({
      nroPedido: "000004",
      item: "0002",
      supplierName: "CLAAS SERVICE AND PARTS GMBH",
      currency: "USD",
      productCode: "REPIN003187",
      quantity: 4,
      total: 89.8,
      pendingQuantity: 0,
    });
  });

  it("reconoce GRS como moneda distinta de USD, sin confundirla con GS por substring", () => {
    const result = mapPedidoCompraSheet("pedidos.xml", {
      name: "Pedidos de Compra",
      headers: [],
      rows: [{ "Nr.PedCompra": "000010", Item: "0001", MONEDA: "GRS" }],
    });

    expect(result.rows[0].currency).toBe("GS");
  });

  it("reconoce San Juan Bautista como alias de localidad de la sucursal Misiones", () => {
    const result = mapPedidoCompraSheet("pedidos.xml", {
      name: "Pedidos de Compra",
      headers: [],
      rows: [{ FILIAL: "04 - San Juan Bautista", "Nr.PedCompra": "000020", Item: "0001" }],
    });

    expect(result.rows[0].branch).toBe("Misiones");
  });

  it("mapCanonicalPedidoCompraToRow descarta filas sin nro de pedido o item", () => {
    const result = mapPedidoCompraSheet("pedidos.xml", {
      name: "Pedidos de Compra",
      headers: [],
      rows: [{ Producto: "REPIN000001" }],
    });

    expect(mapCanonicalPedidoCompraToRow(result.rows[0])).toBeNull();
  });
});

describe("importacion XML de solicitudes de compra", () => {
  it("parsea una linea de solicitud con marca propia y solicitante", () => {
    const result = mapSolicitudCompraSheet("solicitudes.xml", {
      name: "Solicitudes de Compra",
      headers: [],
      rows: [{
        FILIAL: "01 - Santa Rita",
        "Fch Emision": "2026-07-07T00:00:00.000",
        Solicitante: "lmauger",
        MONEDA: "Dolares",
        "Nro.Solc.Com": "000005",
        "Item Sl.Comp": "0001",
        Producto: "REPIN000406         ",
        "Cod Faricant": "2181800",
        MARCA: "CLA - CLAAS",
        Descripcion: "ANILLO DE JUNTA 2181800",
        "Unid. Medida": "UN",
        Cantidad: "5",
        "Prc Unitario": "0",
        "Val.Total": "0",
        Observacion: "STOCK",
      }],
    });

    expect(result.rows[0]).toMatchObject({
      nroSolicitud: "000005",
      item: "0001",
      requester: "lmauger",
      currency: "USD",
      productCode: "REPIN000406",
      requestedBrand: "CLAAS",
      quantity: 5,
    });
  });

  it("mapCanonicalSolicitudCompraToRow descarta filas sin nro de solicitud o item", () => {
    const result = mapSolicitudCompraSheet("solicitudes.xml", {
      name: "Solicitudes de Compra",
      headers: [],
      rows: [{ Producto: "REPIN000001" }],
    });

    expect(mapCanonicalSolicitudCompraToRow(result.rows[0])).toBeNull();
  });

  it("conserva el avance del formato TOTVS y distingue un cero de un campo ausente", () => {
    const [complete, pending, historical] = mapSolicitudCompraSheet("solicitudes.xml", {
      name: "Solicitudes", headers: [],
      rows: [
        { "Nro.Solc.Com": "10", "Item Sl.Comp": "01", USUARIO: "Operación", MEDTRANSP: "Aéreo", "Ctd.en Pedid": "2", PENDIENTE: "0" },
        { "Nro.Solc.Com": "10", "Item Sl.Comp": "02", MEDTRANSP: "-------", "Ctd.en Pedid": "0", PENDIENTE: "3" },
        { "Nro.Solc.Com": "11", "Item Sl.Comp": "01", Solicitante: "Operador" },
      ],
    }).rows.map(mapCanonicalSolicitudCompraToRow);
    expect(complete).toMatchObject({ solicitante: "Operación", medio_transporte: "Aéreo", cantidad_en_pedido: 2, cantidad_pendiente: 0 });
    expect(pending).toMatchObject({ medio_transporte: null, cantidad_en_pedido: 0, cantidad_pendiente: 3 });
    expect(historical).toMatchObject({ solicitante: "Operador" });
    expect(historical).not.toHaveProperty("cantidad_pendiente");
  });
});
