import { SALES_LABELS } from "@/components/ventas/salesLabels";
import { machinePeriodData } from "@/components/ventas/machinePeriodData";
import { loadPeriodComparisons } from "@/components/ventas/salesPeriodComparison";
import { SalesViewSwitcher } from "@/components/ventas/SalesViewSwitcher";
import { SalesMobileProvider, SalesMobileTabs, SalesMobileSummary, SalesMobileAverage } from "@/components/ventas/SalesMobileWorkspace";
import { useSalesMobile, useSalesExplorerView } from "@/components/ventas/salesMobileContext";
import { SalesSectionExportsProvider, SalesSectionExportMenu } from "@/components/ventas/SalesSectionExports";
/* eslint-disable @typescript-eslint/no-explicit-any -- La RPC queda tipada al regenerar los tipos después de aplicar su migración. */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { salesHeader, TableScroll } from "@/components/ventas/TableScroll";
import { AlertTriangle, ChevronDown, FileText, Receipt, Users } from "lucide-react";
import { differenceInCalendarDays, endOfDay, endOfISOWeek, endOfMonth, endOfYear, format, startOfMonth, startOfWeek, startOfYear, subMonths, subWeeks } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, PageShell, KpiItem, KpiStrip, Panel } from "@/components/layout/AppPrimitives";
import { FilterCustom, FilterDate, FilterSelect, FiltersBar } from "@/components/filters/FiltersBar";
import { Switch } from "@/components/ui/switch";
import { PeriodSelector } from "@/components/dashboard/DashboardPanels";
import type { PeriodMode } from "@/components/dashboard/types";
import { ErrorState } from "@/components/ErrorState";
import { cn } from "@/lib/utils";
import { SUCURSALES } from "@/lib/constants";
import { ServiciosPanorama, type ServiciosSummary } from "@/components/ventas/ServiciosPanorama";
import { ServiciosDetalleOS } from "@/components/ventas/ServiciosDetalleOS";
import { ServiciosClientes } from "@/components/ventas/ServiciosClientes";
import { ServiciosResumen } from "@/components/ventas/ServiciosResumen";
import { ServiciosTecnicos } from "@/components/ventas/ServiciosTecnicos";
import { ServiciosMaquinas } from "@/components/ventas/ServiciosMaquinas";
import { MaquinasExplorer, MaquinasPanorama, type MaquinasDashboardResponse } from "@/components/ventas/MaquinasVentas";
import { RepuestosVentas } from "@/components/ventas/RepuestosVentas";
import { serviceSalesError } from "@/lib/serviceSalesError";
import { money as formatMoney } from "@/components/dashboard/utils";
import { serviceFiltersKey, type ServiceSalesFilters } from "@/components/ventas/serviceSalesFilters";
import { partsSellerName } from "@/lib/partsSellerName";

const totvsUpdateFormatter = new Intl.DateTimeFormat("es-PY", {
  timeZone: "America/Asuncion",
  dateStyle: "short",
  timeStyle: "short",
  hourCycle: "h23",
});

function SalesLastUpdate({ area }: { area: VentasArea }) {
  const { data, isPending, isError } = useQuery({
    queryKey: ["ventas-ultima-actualizacion-totvs", area],
    queryFn: async ({ signal }) => {
      const request = area === "repuestos"
        ? supabase.rpc("ventas_repuestos_ultima_actualizacion_v1")
        : supabase.rpc("ventas_ultima_actualizacion_totvs_v1", { p_area: area });
      const { data, error } = await request.abortSignal(signal);
      if (error) throw error;
      return data;
    },
    staleTime: 60_000,
    retry: false,
  });
  const date = data ? new Date(data) : null;

  return <span aria-live="polite" className="max-w-28 text-right text-[11px] leading-tight text-muted-foreground sm:max-w-none sm:text-xs">
    Última actualización de TOTVS · {isError ? "No disponible" : isPending ? "Consultando…" :
      date && Number.isFinite(date.getTime())
        ? <time dateTime={date.toISOString()} className="whitespace-nowrap tabular-nums">{totvsUpdateFormatter.format(date)}</time>
        : "Sin carga registrada"}
  </span>;
}
import { machineSalesSellerName } from "@/lib/machineSalesSellerName";

export type VentasArea = "servicios" | "repuestos" | "maquinas";
type ExplorerView = "facturas" | "clientes" | "analisis" | "resumen" | "tecnicos" | "maquinas";
type PivotColumn = "none" | "mes" | "sucursal";
type PivotMetric = "usd" | "facturas" | "cantidad";
type PivotRow = "concepto" | "cliente" | "sucursal" | "repuesto" | "subgrupo" | "modelo";
type SalesLine = {
  id: string; fecha: string; factura: string; cliente: string; sucursal: string | null;
  concepto: string; metodologia: "historico" | "actual"; total_venta: number; cantidad: number;
  os_numero: string | null; codigo: string | null; codigo_fabricante: string | null;
  descripcion: string | null; marca: string | null; modelo: string | null; chasis: string | null; es_nota_credito: boolean;
};
type SalesResponse = {
  total: number; facturas: number; clientes: number; promedio: number;
  historico: number; actual: number; cruza_corte: boolean; lineas: SalesLine[];
  clientes_detalle: Array<{ nombre: string; importe: number; facturas: number }>;
  pendientes_vinculacion: { facturas: number; importe: number };
};
type AnalysisResponse = {
  columns: Array<{ key: string; label: string }>;
  rows: Array<{ key: string; values: Record<string, number>; total: number }>;
  total: number; pagina: number; por_pagina: number; paginas: number;
};
type SalesDocument = {
  id: string; fecha: string; factura: string; cliente: string; sucursal: string | null;
  metodologia: "historico" | "actual"; total_venta: number; cantidad_lineas: number; lineas: SalesLine[];
  os_numero?: string; tipo?: string; facturas?: number; mano_obra?: number; kilometraje?: number; repuestos?: number; otros?: number;
};
type DocumentsResponse = { total: number; pagina: number; por_pagina: number; paginas: number; documentos: SalesDocument[] };

type ClientComparison = {
  nombre: string; importe: number; importe_anterior: number | null; facturas: number;
  ordenes: number; ultima: string | null; sucursales: string | null;
};
type ClientResponse = { clientes: ClientComparison[]; comparable: boolean; desde_anterior: string; hasta_anterior: string };

const AREA_COPY = {
  servicios: { title: "Ventas de Servicios", search: "OS, factura, cliente, chasis, código o descripción…", primary: "OS", primaryValue: "concepto" as const, empty: "No hay ventas de Servicios en el período." },
  repuestos: { title: "Ventas de Repuestos", search: "Código, repuesto, factura o cliente…", primary: "Repuesto", primaryValue: "repuesto" as const, empty: "No hay ventas de Repuestos en el período." },
  maquinas: { title: "Ventas de Máquinas", search: "Modelo, chasis, factura, cliente, vendedor o código…", primary: "Máquina", primaryValue: "subgrupo" as const, empty: "No hay ventas de Máquinas en el período." },
};

const usd = { format: (value: number) => formatMoney(value) };
const money = new Intl.NumberFormat("es-PY", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const quantity = new Intl.NumberFormat("es-PY", { maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat("es-PY", { day: "2-digit", month: "2-digit", year: "2-digit" });

function isoDate(date: Date) { return format(date, "yyyy-MM-dd"); }
function cleanModel(value: string | null) {
  return (value ?? "").replace(/\s*[-·]?\s*(?:chasis|casis)\s*:?\s*[\w-]+.*$/i, "").trim() || "Modelo no informado";
}
function formatMetric(value: number, metric: PivotMetric) {
  if (metric === "usd") return usd.format(value);
  return metric === "facturas" ? Math.round(value).toLocaleString("es-PY") : quantity.format(value);
}

function SalesLines({area,lines}:{area:VentasArea;lines:SalesLine[]}) {
  return <div className="border-b bg-muted/15 px-5 py-2">
    <TableScroll rows={lines.length}>
    <table className="w-full table-fixed text-[11px] [&_th]:py-2 [&_th]:pr-3 [&_th]:font-medium [&_td]:py-2 [&_td]:pr-3 [&_td]:align-top">
      <thead className={`sticky top-0 z-10 bg-muted text-left text-muted-foreground ${salesHeader}`}><tr>
        {area === "servicios" && <><th className="w-[150px] text-left">Factura</th><th className="w-[90px] text-left">Fecha</th><th className="w-[110px] text-left">Componente</th></>}
        <th className="w-[135px] text-left">{area === "maquinas" ? "Modelo" : "Cód. repuesto"}</th><th className="w-[145px] text-left">{area === "maquinas" ? "Chasis" : "Cód. fabricante"}</th><th className="text-left">Descripción</th><th className="w-[80px] text-center">Cantidad</th><th className="w-[120px] text-right">Importe</th>
      </tr></thead>
      <tbody>{lines.map(line=><tr key={line.id} className="border-t border-border/50">
        {area === "servicios" && <><td className="font-mono">{line.factura}</td><td>{shortDate.format(new Date(line.fecha+"T00:00:00"))}</td><td>{line.concepto==="Servicio"?"Mano de obra":line.concepto}</td></>}
        <td className="break-all font-mono text-foreground">{area === "maquinas" ? cleanModel(line.modelo) : line.codigo || "—"}</td><td className="break-all font-mono text-foreground">{area === "maquinas" ? line.chasis || "—" : line.codigo_fabricante || "—"}</td><td className="break-words">{line.descripcion || (line.metodologia==="historico"?"Histórico sin detalle de artículo":"—")}{line.es_nota_credito && <span className="ml-2 text-muted-foreground">Nota de crédito</span>}</td><td className="text-center tabular-nums">{quantity.format(Number(line.cantidad))}</td><td className="text-right tabular-nums">{money.format(Number(line.total_venta))}</td>
      </tr>)}</tbody>
    </table>
    </TableScroll>
  </div>;
}

function Pager({ page, pages, total, onChange }: { page: number; pages: number; total: number; onChange: (page: number) => void }) {
  if (total <= 0) return null;
  return <div className="flex items-center justify-between border-t px-3 py-2 text-[10px] text-muted-foreground"><span>{total.toLocaleString("es-PY")} registros</span><div className="flex items-center gap-2"><button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)} className="rounded border px-2 py-1 text-foreground disabled:opacity-40">Anterior</button><span>{page} de {pages}</span><button type="button" disabled={page >= pages} onClick={() => onChange(page + 1)} className="rounded border px-2 py-1 text-foreground disabled:opacity-40">Siguiente</button></div></div>;
}

export function SalesExplorer({ area, data, loading, desde, hasta, sucursal, buscar, tipoTiempo, marca = "", tipoMaquina = "", filtros }: { area: VentasArea; data: SalesResponse | null; loading: boolean; desde: string; hasta: string; sucursal: string; buscar: string; tipoTiempo: string; marca?: string; tipoMaquina?: string; filtros?: ServiceSalesFilters }) {
  const copy = AREA_COPY[area];
  const [view, setView] = useSalesExplorerView<ExplorerView>(area === "servicios" ? "resumen" : "facturas", "facturas");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [documentPage, setDocumentPage] = useState(1);
  const [documents, setDocuments] = useState<DocumentsResponse>({ total: 0, pagina: 1, por_pagina: 50, paginas: 1, documentos: [] });
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [documentsError, setDocumentsError] = useState<string | null>(null);
  const [pivotRows, setPivotRows] = useState<PivotRow>(copy.primaryValue);
  const [pivotColumns, setPivotColumns] = useState<PivotColumn>("mes");
  const [pivotMetric, setPivotMetric] = useState<PivotMetric>("usd");
  const [analysisPage, setAnalysisPage] = useState(1);
  const [analysis, setAnalysis] = useState<AnalysisResponse>({ columns: [], rows: [], total: 0, pagina: 1, por_pagina: 50, paginas: 1 });
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [clientData, setClientData] = useState<ClientResponse | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const [clientLoading, setClientLoading] = useState(false);
  const [clientPage, setClientPage] = useState(1);
  const [clientSort, setClientSort] = useState<"importe" | "nombre" | "facturas">("importe");
  const clients = useMemo(() => [...(clientData?.clientes ?? [])].sort((a,b) => clientSort === "nombre" ? a.nombre.localeCompare(b.nombre) : Number(b[clientSort])-Number(a[clientSort])), [clientData,clientSort]);
  useEffect(() => { setClientPage(1); }, [area,buscar,desde,hasta,sucursal,clientSort]);
  useEffect(() => {
    if(area === "servicios" || view !== "clientes") return;
    let alive = true;
    setClientLoading(true); setClientError(null);
    void (supabase as any).rpc("ventas_clientes_comparacion", {
      p_area: area, p_desde: desde, p_hasta: hasta, p_sucursal: sucursal === "TODAS" ? null : sucursal,
      p_buscar: buscar.trim() || null
    }).then(({data: response,error}: {data: ClientResponse; error: {message:string} | null}) => {
      if(!alive) return;
      setClientData(error ? null : response); setClientError(error?.message ?? null); setClientLoading(false);
    });
    return () => { alive = false; };
  }, [area,buscar,desde,hasta,sucursal,view]);

  useEffect(() => { setView(area === "servicios" ? "resumen" : "facturas"); setExpanded(null); setDocumentPage(1); setAnalysisPage(1); setPivotRows(copy.primaryValue); setPivotMetric("usd"); }, [area, copy.primaryValue, setView]);
  useEffect(() => { setDocumentPage(1); setAnalysisPage(1); }, [buscar, desde, hasta, sucursal]);

  useEffect(() => {
    if (area === "servicios" || view !== "facturas") return;
    let alive = true;
    setDocumentsLoading(true); setDocumentsError(null);
    void (supabase as any).rpc("ventas_area_documentos", {
      p_area: area, p_desde: desde, p_hasta: hasta, p_sucursal: sucursal === "TODAS" ? null : sucursal,
      p_buscar: buscar.trim() || null, p_pagina: documentPage, p_por_pagina: 20,
    }).then(({ data: response, error }: { data: unknown; error: { message?: string } | null }) => {
      if (!alive) return;
      if (error) { setDocumentsError(error.message ?? "No se pudieron cargar las facturas."); setDocuments({ total: 0, pagina: 1, por_pagina: 50, paginas: 1, documentos: [] }); }
      else setDocuments(response as DocumentsResponse);
      setDocumentsLoading(false);
    });
    return () => { alive = false; };
  }, [area, buscar, desde, documentPage, hasta, sucursal, view]);

  useEffect(() => {
    if (area === "servicios" || view !== "analisis") return;
    let alive = true;
    setAnalysisLoading(true); setAnalysisError(null);
    void (supabase as any).rpc("ventas_area_analisis_negocio", {
      p_area: area, p_desde: desde, p_hasta: hasta, p_sucursal: sucursal === "TODAS" ? null : sucursal,
      p_buscar: buscar.trim() || null, p_filas: pivotRows, p_columnas: pivotColumns, p_medida: pivotMetric,
      p_pagina: analysisPage, p_por_pagina: 50,
    }).then(({ data: response, error }: { data: unknown; error: { message?: string } | null }) => {
      if (!alive) return;
      if (error) { setAnalysisError(error.message ?? "No se pudo calcular el análisis."); setAnalysis({ columns: [], rows: [], total: 0, pagina: 1, por_pagina: 50, paginas: 1 }); }
      else setAnalysis(response as AnalysisResponse);
      setAnalysisLoading(false);
    });
    return () => { alive = false; };
  }, [analysisPage, area, buscar, desde, hasta, pivotColumns, pivotMetric, pivotRows, sucursal, view]);

  const rowOptions = area === "servicios"
    ? [{ value: "concepto" as const, label: "Componente" }, { value: "cliente" as const, label: "Cliente" }, { value: "sucursal" as const, label: "Sucursal" }]
    : area === "maquinas"
      ? [{ value: "subgrupo" as const, label: "Tipo de máquina" }, { value: "modelo" as const, label: "Modelo normalizado" }, { value: "cliente" as const, label: "Cliente" }, { value: "sucursal" as const, label: "Sucursal" }]
      : [{ value: "repuesto" as const, label: "Código y repuesto" }, { value: "cliente" as const, label: "Cliente" }, { value: "sucursal" as const, label: "Sucursal" }];


  return (
    <Panel className="sales-explorer p-3">
      <div className="sales-explorer-heading flex flex-col gap-2 border-b pb-3 md:flex-row md:items-center md:justify-between">
        <h2 className="text-[13px] font-semibold">{area === "servicios" ? "Indicadores de postventa" : "Ventas"}</h2>
        <SalesViewSwitcher value={view} onChange={value=>{setView(value);setExpanded(null);}} options={area === "servicios"
            ? ([['resumen', 'Resumen'], ['tecnicos', 'Técnicos'], ['clientes', 'Clientes'], ['maquinas', 'Máquinas'], ['facturas', 'Detalle']] as const)
            : ([['facturas', 'Facturas'], ['clientes', 'Clientes'], ['analisis', 'Análisis']] as const)
          } />
      </div>

      {loading ? <div className="py-16 text-center text-[12px] text-muted-foreground">Cargando facturación…</div>
      : area === "servicios" && view === "resumen" ? (
        <ServiciosResumen desde={desde} hasta={hasta} sucursal={sucursal} buscar={buscar} tipoTiempo={tipoTiempo} marca={marca} tipoMaquina={tipoMaquina} filtros={filtros} />
      ) : area === "servicios" && view === "tecnicos" ? (
        <ServiciosTecnicos desde={desde} hasta={hasta} sucursal={sucursal} buscar={buscar} tipoTiempo={tipoTiempo} marca={marca} tipoMaquina={tipoMaquina} filtros={filtros} />
      ) : area === "servicios" && view === "maquinas" ? (
        <ServiciosMaquinas desde={desde} hasta={hasta} sucursal={sucursal} buscar={buscar} tipoTiempo={tipoTiempo} marca={marca} tipoMaquina={tipoMaquina} filtros={filtros} />
      ) : area === "servicios" && view === "facturas" ? (
        <ServiciosDetalleOS desde={desde} hasta={hasta} sucursal={sucursal} buscar={buscar} tipoTiempo={tipoTiempo} marca={marca} tipoMaquina={tipoMaquina} filtros={filtros} />
      ) : area === "servicios" && view === "clientes" ? (
        <ServiciosClientes desde={desde} hasta={hasta} sucursal={sucursal} buscar={buscar} tipoTiempo={tipoTiempo} marca={marca} tipoMaquina={tipoMaquina} filtros={filtros} />
      ) : view === "facturas" ? (
        <div className="mt-3">
          {documentsLoading ? <div className="py-12 text-center text-sm text-muted-foreground">Cargando…</div> : documentsError ? <div role="alert" className="py-8 text-destructive">{documentsError}</div> : !documents.documentos.length ? <div className="py-12 text-center text-sm text-muted-foreground">{copy.empty}</div> : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full min-w-[1000px] text-xs [&_th]:whitespace-nowrap [&_th]:px-3 [&_th]:py-3 [&_th]:font-medium [&_td]:px-3 [&_td]:py-3 [&_td]:align-top">
                <thead className={`border-b bg-muted/50 text-left text-muted-foreground ${salesHeader}`}>
                  <tr><th className="text-left">{area === "servicios" ? "OS / documento" : "Factura"}</th><th className="w-[24%] text-left">Cliente</th><th className="text-left">Sucursal</th>
                    {area === "servicios" ? <><th className="text-center">Facturas</th><th className="text-right">Mano de obra</th><th className="text-right">Km</th><th className="text-right">Repuestos</th><th className="text-right">Otros</th></> :
                      area === "maquinas" ? <><th className="text-left">Modelo</th><th className="text-left">Chasis</th></> : <th className="text-center">Líneas</th>}
                    <th className="text-left">{area === "servicios" ? "Última factura" : "Fecha"}</th><th className="text-right">Total</th>
                  </tr>
                </thead>
                <tbody>{documents.documentos.map(document => {
                  const isOpen = expanded === document.id;
                  const count = area === "servicios" ? 10 : area === "maquinas" ? 7 : 6;
                  return <Fragment key={document.id}>
                    <tr className={cn("border-b",isOpen && "bg-primary/5")}>
                      <td>{area === "repuestos" ? <span className="font-mono font-semibold">{document.factura}</span> : <button type="button" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : document.id)} className="flex items-center gap-2 text-left font-mono font-semibold text-primary">
                        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform",!isOpen && "-rotate-90")}/>
                        {area === "servicios" ? document.os_numero || document.factura : document.factura}
                      </button>}{area === "servicios" && !document.os_numero && <span className="mt-1 block text-[11px] text-muted-foreground">{document.tipo}</span>}</td>
                      <td className="font-medium break-words">{document.cliente}</td><td className="text-muted-foreground">{document.sucursal || "—"}</td>
                      {area === "servicios" ? <>
                        <td className="text-center tabular-nums">{document.facturas}</td>
                        {[document.mano_obra,document.kilometraje,document.repuestos,document.otros].map((amount,i) => <td key={i} className="text-right tabular-nums">{amount == null ? "—" : money.format(Number(amount))}</td>)}
                      </> : area === "maquinas" ? <>
                        <td className="max-w-[250px]">{document.lineas.map(l => <div key={l.id}>{cleanModel(l.modelo || l.descripcion)}</div>)}</td>
                        <td className="font-mono">{document.lineas.map(l => <div key={l.id}>{l.chasis || "—"}</div>)}</td>
                      </> : <td className="text-center tabular-nums">{document.cantidad_lineas}</td>}
                      <td className="whitespace-nowrap text-muted-foreground">{shortDate.format(new Date(document.fecha+"T00:00:00"))}</td>
                      <td className="text-right font-semibold tabular-nums whitespace-nowrap">{money.format(Number(document.total_venta))}</td>
                    </tr>
                    {(isOpen || area === "repuestos") && <tr><td colSpan={count} className="!p-0"><SalesLines area={area} lines={document.lineas}/></td></tr>}
                  </Fragment>;
                })}</tbody>
              </table>
            </div>
          )}
          {!documentsLoading && !documentsError && <Pager page={documents.pagina} pages={documents.paginas} total={documents.total} onChange={(page) => { setDocumentPage(page); setExpanded(null); }}/>}
        </div>
      ) : view === "clientes" ? (
        <div className="mt-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-muted-foreground">Comparación: mismo período del año anterior{clientData && !clientData.comparable ? " · Histórico con distinto alcance" : ""}</span>
            <label className="flex items-center gap-2">Ordenar por <select className="rounded-md border bg-background px-2 py-1.5" value={clientSort} onChange={e=>setClientSort(e.target.value as typeof clientSort)}><option value="importe">Facturación</option><option value="facturas">Facturas</option><option value="nombre">Cliente</option></select></label>
          </div>
          {clientLoading ? <div className="py-10 text-center text-muted-foreground">Cargando clientes…</div> : clientError ? <div role="alert" className="py-8 text-destructive">{clientError}</div> : (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full min-w-[1050px] text-xs [&_th]:px-3 [&_th]:py-3 [&_th]:font-medium [&_td]:px-3 [&_td]:py-3">
              <thead className={`border-b bg-muted/50 text-left text-muted-foreground ${salesHeader}`}><tr><th className="text-left">#</th><th className="w-[24%] text-left">Cliente</th><th className="text-left">Sucursal</th><th className="text-left">Última compra</th>{area === "servicios" && <th className="text-center">OS identificadas</th>}<th className="text-center">Facturas</th><th className="text-right">Promedio / factura</th><th className="text-right">Año anterior</th><th className="text-right">Variación</th><th className="text-right">Actual</th><th className="w-[130px] text-right">Participación</th></tr></thead>
              <tbody>{clients.slice((clientPage-1)*20,clientPage*20).map((client,i)=>{
                const share = (data?.total ?? 0)>0 ? Number(client.importe)/Number(data!.total)*100 : null;
                const change = clientData?.comparable && client.importe_anterior != null && Number(client.importe_anterior)>0 ? (Number(client.importe)/Number(client.importe_anterior)-1)*100 : null;
                return <tr key={client.nombre} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="text-muted-foreground">{(clientPage-1)*20+i+1}</td><td className="font-medium">{client.nombre}</td><td className="text-muted-foreground">{client.sucursales || "—"}</td><td className="whitespace-nowrap">{client.ultima ? shortDate.format(new Date(client.ultima+"T00:00:00")) : "—"}</td>
                  {area === "servicios" && <td className="text-center tabular-nums">{client.ordenes}</td>}<td className="text-center tabular-nums">{client.facturas}</td><td className="text-right tabular-nums">{client.facturas ? money.format(Number(client.importe)/client.facturas) : "—"}</td>
                  <td className="text-right tabular-nums">{client.importe_anterior == null ? "—" : money.format(Number(client.importe_anterior))}</td>
                  <td className={cn("text-right tabular-nums whitespace-nowrap",change != null && (change<0 ? "text-red-700" : "text-green-700"))} title={!clientData?.comparable ? "La clasificación histórica no permite comparar el porcentaje de forma homogénea." : undefined}>{change == null ? "—" : (change>0 ? "+" : "")+change.toFixed(1)+"%"}</td>
                  <td className="text-right font-semibold tabular-nums">{money.format(Number(client.importe))}</td><td><span className="block text-right tabular-nums">{share == null ? "—" : share.toFixed(1)+"%"}</span><div className="mt-1 h-1 rounded bg-muted"><div className="h-1 rounded bg-primary/60" style={{width:Math.min(100,Math.max(0,share??0))+"%"}}/></div></td>
                </tr>;
              })}</tbody>
            </table>{!clients.length && <div className="py-10 text-center text-muted-foreground">{copy.empty}</div>}
            <Pager page={clientPage} pages={Math.max(1,Math.ceil(clients.length/20))} total={clients.length} onChange={setClientPage}/>
          </div>)}
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <div className="grid gap-2 rounded-md border p-3 md:grid-cols-3">
            <label className="space-y-1"><span className="text-[10px] font-medium text-muted-foreground">Analizar por</span><select value={pivotRows} onChange={(event) => { const next = event.target.value as PivotRow; setPivotRows(next); if (next === "concepto" && pivotMetric === "facturas") setPivotMetric("usd"); setAnalysisPage(1); }} className="h-9 w-full rounded-md border bg-background px-3 text-[12px]">{rowOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            <label className="space-y-1"><span className="text-[10px] font-medium text-muted-foreground">Desagregar en</span><select value={pivotColumns} onChange={(event) => { setPivotColumns(event.target.value as PivotColumn); setAnalysisPage(1); }} className="h-9 w-full rounded-md border bg-background px-3 text-[12px]"><option value="mes">Mes</option><option value="sucursal">Sucursal</option><option value="none">Sin desglose</option></select></label>
            <label className="space-y-1"><span className="text-[10px] font-medium text-muted-foreground">Mostrar</span><select value={pivotMetric} onChange={(event) => { setPivotMetric(event.target.value as PivotMetric); setAnalysisPage(1); }} className="h-9 w-full rounded-md border bg-background px-3 text-[12px]"><option value="usd">Facturación ($)</option><option value="cantidad">{area === "maquinas" ? "Unidades" : "Cantidad"}</option>{pivotRows !== "concepto" && <option value="facturas">Facturas</option>}</select></label>
          </div>
          {area === "repuestos" && data?.historico !== 0 && <div className="flex items-start gap-2 rounded-md bg-muted/50 px-3 py-2 text-[10px] text-muted-foreground"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />Antes del 01/07/2026 no existe detalle por código; ese importe aparece agrupado como histórico sin detalle.</div>}
          <div className="overflow-x-auto rounded-md border">{analysisLoading ? <div className="py-12 text-center text-[12px] text-muted-foreground">Calculando todo el período…</div> : analysisError ? <div className="py-12 text-center text-[12px] text-destructive">{analysisError}</div> : <div className="min-w-max"><div className={`grid items-center border-b bg-muted/60 px-3 py-2 text-[11px] font-medium text-muted-foreground ${salesHeader}`} style={{ gridTemplateColumns: `minmax(280px,1fr) ${analysis.columns.length ? `repeat(${analysis.columns.length}, minmax(130px, 1fr))` : ""} 140px` }}><div>{rowOptions.find((option) => option.value === pivotRows)?.label}</div>{analysis.columns.map((column) => <div key={column.key} className="text-right">{column.label}</div>)}<div className="text-right">Total</div></div><div className="max-h-[440px] overflow-y-auto">{!analysis.rows.length ? <div className="w-[700px] py-12 text-center text-[12px] text-muted-foreground">No hay datos para esta combinación.</div> : analysis.rows.map((row) => <div key={row.key} className="grid items-center border-b px-3 py-2 text-[12px] last:border-0" style={{ gridTemplateColumns: `minmax(280px,1fr) ${analysis.columns.length ? `repeat(${analysis.columns.length}, minmax(130px, 1fr))` : ""} 140px` }}><div className="truncate font-medium" title={row.key}>{row.key}</div>{analysis.columns.map((column) => <div key={column.key} className="text-right tabular-nums text-muted-foreground">{row.values[column.key] == null ? "—" : formatMetric(Number(row.values[column.key]), pivotMetric)}</div>)}<div className="text-right font-semibold tabular-nums">{formatMetric(Number(row.total), pivotMetric)}</div></div>)}</div><Pager page={analysis.pagina} pages={analysis.paginas} total={analysis.total} onChange={setAnalysisPage} /></div>}</div>
        </div>
      )}
    </Panel>
  );
}

export default function Ventas({ area }: { area: VentasArea }) {
  return <SalesMobileProvider key={area}><VentasContent area={area} /></SalesMobileProvider>;
}

function VentasContent({ area }: { area: VentasArea }) {
  const mobile = useSalesMobile();
  const now = useMemo(() => new Date(), []);
  const linkedRange = useMemo(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const from = searchParams.get('desde'), to = searchParams.get('hasta');
    const valid = (value: string | null) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
    return valid(from) && valid(to) && from! <= to! ? { from: from!, to: to! } : null;
  }, []);
  const [desde, setDesde] = useState(() => linkedRange?.from ?? `${now.getFullYear()}-01-01`); const [hasta, setHasta] = useState(() => linkedRange?.to ?? isoDate(now));
  const [sucursal, setSucursal] = useState("TODAS"); const [buscar, setBuscar] = useState("");
  const [periodMode, setPeriodMode] = useState<PeriodMode>("mes");
  const [marca, setMarca] = useState("");
  const [tipoMaquina, setTipoMaquina] = useState("");
  const [partsBrand, setPartsBrand] = useState("");
  const [partsSeller, setPartsSeller] = useState("");
  const [includePartsInOs, setIncludePartsInOs] = useState(false);
  const [serviceFilters, setServiceFilters] = useState<ServiceSalesFilters>({});
  const serviceFilterKey = serviceFiltersKey(serviceFilters);
  const changeServiceFilter = useCallback((key: keyof ServiceSalesFilters, value: string) => {
    setServiceFilters(previous => previous[key] === value ? previous : { ...previous, [key]: value });
  }, []);
  const [machineOptions, setMachineOptions] = useState<{marca: string; tipo_maquina: string}[]>([]);
  const [machineOptionsError, setMachineOptionsError] = useState("");
  const [partsSellerOptions, setPartsSellerOptions] = useState<string[]>([]);
  const [partsOptionsError, setPartsOptionsError] = useState("");
  useEffect(() => {
    if (area !== "servicios") return;
    let alive = true;
    setMachineOptionsError("");
    (supabase as any).rpc("ventas_servicios_dimensiones").then(({data,error}: any) => {
      if (alive) { setMachineOptions(Array.isArray(data) ? data : []); if (error) setMachineOptionsError(serviceSalesError(error)); }
    });
    return () => { alive = false; };
  }, [area]);
  useEffect(() => {
    if (area !== "repuestos") return;
    let alive = true;
    setPartsOptionsError("");
    const report = includePartsInOs ? "ventas_repuestos_listado_con_os_v1" : "ventas_repuestos_listado_v3";
    (supabase as any).rpc(report, {
      p_desde: desde,
      p_hasta: hasta,
      p_sucursal: sucursal === "TODAS" ? null : sucursal,
      p_buscar: null,
      p_vista: "vendedores",
      p_orden: "vendedor",
      p_direccion: "asc",
      p_exportar: true,
    }).then(({ data: response, error: optionsError }: any) => {
      if (!alive) return;
      const sellers = Array.isArray(response?.filas)
        ? response.filas.map((row: { vendedor?: unknown }) => typeof row.vendedor === "string" ? row.vendedor : "").filter(Boolean)
        : [];
      setPartsSellerOptions([...new Set<string>(sellers)]);
      if (optionsError) setPartsOptionsError(optionsError.message ?? "No se pudieron cargar los vendedores.");
    });
    return () => { alive = false; };
  }, [area, desde, hasta, sucursal, includePartsInOs]);
  const [tipoTiempo, setTipoTiempo] = useState("TODOS");
  const [machineSeller, setMachineSeller] = useState("");
  const [selectedPeriod, setSelectedPeriod] = useState<string | null>(null);
  const [serviciosSummary, setServiciosSummary] = useState<ServiciosSummary | null>(null);
  const [maquinasData, setMaquinasData] = useState<MaquinasDashboardResponse | null>(null);
  const [data, setData] = useState<SalesResponse | null>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null);
  const loadRequest = useRef(0);
  const load = useCallback(async () => {
    const request = ++loadRequest.current;
    setLoading(true); setError(null);
    if (!desde || !hasta || desde > hasta) { setError("Seleccioná un rango de fechas válido."); setData(null); setLoading(false); return; }
    if (area === "servicios" || area === "repuestos") { setData(null); setMaquinasData(null); setLoading(false); return; }
    if (area === "maquinas") {
      try {
        const machineParams = {
          p_desde: desde,
          p_hasta: hasta,
          p_sucursal: sucursal === "TODAS" ? null : sucursal,
          p_buscar: buscar.trim() || null,
          p_marca: marca || null,
          p_tipo_maquina: tipoMaquina || null,
          p_vendedor: machineSeller || null,
          p_agrupacion: periodMode,
        };
        const { data: response, error: rpcError } = await (supabase as any).rpc("ventas_maquinas_dashboard_filtros_v2", machineParams);
        if (request !== loadRequest.current) return;
        if (rpcError) { setError(rpcError.message ?? "No se pudo cargar Ventas de Máquinas."); setMaquinasData(null); }
        else {
          const current = machinePeriodData(response as MaquinasDashboardResponse, desde, hasta, periodMode);
          setMaquinasData(current); setLoading(false);
          const periodComparisons = await loadPeriodComparisons(desde, hasta, periodMode, async window => {
            const result = await (supabase as any).rpc("ventas_maquinas_dashboard_filtros_v2", { ...machineParams, p_desde: window.from, p_hasta: window.to, p_agrupacion: "dia" });
            if (result.error) throw result.error;
            return result.data?.periodos;
          });
          if (request === loadRequest.current) setMaquinasData({ ...current, periodComparisons });
        }
      } catch (loadError) {
        if (request !== loadRequest.current) return;
        setError(loadError instanceof Error ? loadError.message : "No se pudo cargar Ventas de Máquinas.");
        setMaquinasData(null);
      } finally {
        if (request === loadRequest.current) { setData(null); setLoading(false); }
      }
    }
  }, [area, buscar, desde, hasta, machineSeller, marca, periodMode, sucursal, tipoMaquina]);
  useEffect(() => {
    void load();
    return () => { loadRequest.current += 1; };
  }, [load]);
  useEffect(() => { setSelectedPeriod(null); setServiciosSummary(null); }, [area, desde, hasta, periodMode, sucursal, tipoTiempo, machineSeller, marca, tipoMaquina, partsBrand, partsSeller, serviceFilterKey]);

  const weekStart = useMemo(() => startOfWeek(now, { weekStartsOn: 1 }), [now]);
  const previousWeekStart = useMemo(() => subWeeks(weekStart, 1), [weekStart]);
  const datePresets = useMemo(() => [
    { key: "current-week", label: "Semana actual", from: weekStart, to: endOfISOWeek(weekStart), mode: "dia" as PeriodMode },
    { key: "previous-week", label: "Semana anterior", from: previousWeekStart, to: endOfISOWeek(previousWeekStart), mode: "dia" as PeriodMode },
    { key: "previous-current-week", label: "Semana anterior + actual", from: previousWeekStart, to: endOfISOWeek(weekStart), mode: "dia" as PeriodMode },
    { key: "current-month", label: "Este mes", from: startOfMonth(now), to: endOfMonth(now), mode: "semana" as PeriodMode },
    { key: "last-6-months", label: "Últimos 6 meses", from: startOfMonth(subMonths(now, 5)), to: now, mode: "mes" as PeriodMode },
    { key: "last-12-months", label: "Últimos 12 meses", from: startOfMonth(subMonths(now, 11)), to: now, mode: "mes" as PeriodMode },
    { key: "current-year", label: "Este año", from: startOfYear(now), to: endOfYear(now), mode: "mes" as PeriodMode },
  ], [now, previousWeekStart, weekStart]);
  const activeDatePreset = useMemo(() => datePresets.find((preset) => desde === format(preset.from, "yyyy-MM-dd") && hasta === format(preset.to, "yyyy-MM-dd") && periodMode === preset.mode)?.key ?? "", [datePresets, desde, hasta, periodMode]);
  const applyDatePreset = (key: string) => {
    const preset = datePresets.find((item) => item.key === key); if (!preset) return;
    setDesde(format(preset.from, "yyyy-MM-dd")); setHasta(format(preset.to, "yyyy-MM-dd")); setPeriodMode(preset.mode);
  };
  const rangeDays = useMemo(() => differenceInCalendarDays(new Date(`${hasta}T00:00:00`), new Date(`${desde}T00:00:00`)), [desde, hasta]);
  const disabledGranularities = useMemo(() => { const disabled = new Set<PeriodMode>(); if (rangeDays > 31) disabled.add("dia"); if (rangeDays > 364) disabled.add("semana"); return disabled; }, [rangeDays]);
  useEffect(() => {
    if (periodMode === "dia" && rangeDays > 31) setPeriodMode(rangeDays <= 364 ? "semana" : "mes");
    else if (periodMode === "semana" && rangeDays > 364) setPeriodMode("mes");
  }, [periodMode, rangeDays]);

  const explorerRange = useMemo(() => {
    if (!selectedPeriod) return { desde, hasta };
    const start = new Date(`${selectedPeriod}T00:00:00`);
    const end = periodMode === "dia" ? endOfDay(start) : periodMode === "semana" ? endOfISOWeek(start) : periodMode === "anio" ? endOfYear(start) : endOfMonth(start);
    const periodEndIso = isoDate(end);
    return { desde: selectedPeriod > desde ? selectedPeriod : desde, hasta: periodEndIso < hasta ? periodEndIso : hasta };
  }, [selectedPeriod, desde, hasta, periodMode]);
  const copy = AREA_COPY[area];
  const activeFilters = Number(sucursal !== "TODAS") + Number(Boolean(buscar)) + Number(area === "servicios" && tipoTiempo !== "TODOS") + Number((area === "servicios" || area === "maquinas") && Boolean(marca)) + Number((area === "servicios" || area === "maquinas") && Boolean(tipoMaquina)) + Number(area === "maquinas" && Boolean(machineSeller)) + Number(area === "repuestos" && Boolean(partsBrand)) + Number(area === "repuestos" && Boolean(partsSeller)) + Number(area === "repuestos" && includePartsInOs) + (area === "servicios" ? Object.keys(JSON.parse(serviceFilterKey)).length : 0);
  
  const summary = area === "servicios" ? serviciosSummary : area === "maquinas" ? maquinasData?.resumen : data;
  const averageValue = area === "maquinas"
    ? maquinasData?.resumen.promedio_unidad ?? 0
    : area === "servicios"
      ? serviciosSummary?.promedio ?? 0
      : data?.promedio ?? 0;
  const dimensionOptions = area === "maquinas"
    ? {
        marcas: [...new Set([...(maquinasData?.dimensiones.marcas ?? []), ...(marca ? [marca] : [])])].sort(),
        tipos: [...new Set([...(maquinasData?.dimensiones.tipos ?? []), ...(tipoMaquina ? [tipoMaquina] : [])])].sort(),
        vendedores: [...new Set([...(maquinasData?.dimensiones.vendedores ?? []), ...(machineSeller ? [machineSeller] : [])])].sort(),
      }
    : { marcas: [...new Set(machineOptions.map(option => option.marca))].sort(), tipos: [...new Set(machineOptions.map(option => option.tipo_maquina))].sort(), vendedores: [] };
  return (
    <SalesSectionExportsProvider><PageShell className="sales-workspace">
      <PageHeader className="sales-page-header" title={copy.title} actions={<SalesLastUpdate area={area} />} />
      <FiltersBar className="sales-toolbar" secondaryActions={<SalesSectionExportMenu />} search={{ value: buscar, onChange: setBuscar, placeholder: copy.search }} activeCount={activeFilters} onClear={() => { setBuscar(""); setSucursal("TODAS"); setTipoTiempo("TODOS"); setMarca(""); setTipoMaquina(""); setMachineSeller(""); setPartsBrand(""); setPartsSeller(""); setIncludePartsInOs(false); setServiceFilters({}); }} expanded={<>
        {area === "servicios" && <>
          <FilterSelect label="Tipo de tiempo" value={tipoTiempo} onChange={setTipoTiempo} placeholder="Todos" width="w-full" options={[{ value: "TODOS", label: "Todos" }, { value: "Cliente", label: "Cliente" }, { value: "Garantia", label: "Garantía" }, { value: "Interno", label: "Interno" }, { value: "Agrega al costo", label: "Agrega al costo" }, { value: "No informado", label: "No informado" }]} />
          <FilterSelect label="Marca" value={marca || "TODAS"} onChange={v => setMarca(v === "TODAS" ? "" : v)} placeholder="Todas" width="w-full" options={[{value:"TODAS",label:"Todas"}, ...dimensionOptions.marcas.map(value=>({value,label:value}))]} />
          <FilterSelect label="Tipo de máquina" value={tipoMaquina || "TODOS"} onChange={v => setTipoMaquina(v === "TODOS" ? "" : v)} placeholder="Todos" width="w-full" options={[{value:"TODOS",label:"Todos"}, ...dimensionOptions.tipos.map(value=>({value,label:value}))]} />
          <FilterSelect label="Componente" value={serviceFilters.componente || "TODOS"} onChange={v=>changeServiceFilter("componente",v === "TODOS" ? "" : v)} placeholder="Todos" width="w-full" options={[{value:"TODOS",label:"Todos"}, ...["Servicio","Kilometraje","Repuestos","Terceros"].map(value=>({value,label:value === "Servicio" ? "Mano de obra" : value}))]} />
          <FilterSelect label="Documento" value={serviceFilters.documento || "TODOS"} onChange={v=>changeServiceFilter("documento",v === "TODOS" ? "" : v)} placeholder="Todos" width="w-full" options={[{value:"TODOS",label:"Todos"},{value:"factura",label:"Factura"},{value:"nc",label:SALES_LABELS.creditNote}]} />
          <FilterSelect label="Vínculo OS" value={serviceFilters.vinculo || "TODOS"} onChange={v=>changeServiceFilter("vinculo",v === "TODOS" ? "" : v)} placeholder="Todos" width="w-full" options={[{value:"TODOS",label:"Todos"},{value:"con_os",label:"Con OS"},{value:"sin_os",label:"Sin OS"}]} />
        </>}
        {area === "maquinas" && <>
          <FilterSelect label="Marca" value={marca || "TODAS"} onChange={v => setMarca(v === "TODAS" ? "" : v)} placeholder="Todas" width="w-full" options={[{value:"TODAS",label:"Todas"}, ...dimensionOptions.marcas.map(value=>({value,label:value}))]} />
          <FilterSelect label="Tipo de máquina" value={tipoMaquina || "TODOS"} onChange={v => setTipoMaquina(v === "TODOS" ? "" : v)} placeholder="Todos" width="w-full" options={[{value:"TODOS",label:"Todos"}, ...dimensionOptions.tipos.map(value=>({value,label:value}))]} />
          <FilterSelect label="Vendedor" value={machineSeller || "TODOS"} onChange={v => setMachineSeller(v === "TODOS" ? "" : v)} placeholder="Todos" width="w-full" options={[{value:"TODOS",label:"Todos"}, ...dimensionOptions.vendedores.map(value=>({value,label:value === "__SIN_VENDEDOR__" ? "Sin vendedor" : machineSalesSellerName(value)}))]} />
        </>}
        {area === "repuestos" && <>
          <FilterSelect label="Marca" value={partsBrand || "TODAS"} onChange={value => setPartsBrand(value === "TODAS" ? "" : value)} placeholder="Todas" width="w-full" options={[{ value: "TODAS", label: "Todas" }, { value: "CLAAS", label: "CLAAS" }, { value: "HORSCH", label: "HORSCH" }, { value: "OTROS", label: "Otros" }]} />
          <FilterSelect label="Vendedor" value={partsSeller || "TODOS"} onChange={value => setPartsSeller(value === "TODOS" ? "" : value)} placeholder="Todos" width="w-full" options={[{ value: "TODOS", label: "Todos" }, ...[...new Set([...partsSellerOptions, partsSeller].filter(Boolean))].map(value => ({ value, label: partsSellerName(value) }))]} />
        </>}
      </>}>
        <FilterCustom label="Período rápido" width="w-[190px]"><select value={activeDatePreset} onChange={(event) => applyDatePreset(event.target.value)} className="h-8 w-full rounded-md border border-input bg-background px-2 text-[12px]"><option value="">Personalizado</option>{datePresets.map((preset) => <option key={preset.key} value={preset.key}>{preset.label}</option>)}</select></FilterCustom>
        <FilterDate label="Desde" value={desde} onChange={setDesde} max={hasta} /><FilterDate label="Hasta" value={hasta} onChange={setHasta} min={desde} />
        <PeriodSelector value={periodMode} onChange={setPeriodMode} disabledModes={disabledGranularities} />
        <FilterSelect label="Sucursal" value={sucursal} onChange={setSucursal} placeholder="Todas" options={[{ value: "TODAS", label: "Todas" }, ...SUCURSALES.map((value) => ({ value, label: value }))]} />
        {area === "repuestos" && (
          <FilterCustom label="Facturado en OS" width="w-[132px]">
            <div className="flex h-9 items-center px-1 max-sm:h-11">
              <Switch aria-label="Facturado en OS" checked={includePartsInOs} onCheckedChange={setIncludePartsInOs} className="relative before:absolute before:-inset-3 before:content-['']" />
            </div>
          </FilterCustom>
        )}
      </FiltersBar>
      <SalesMobileTabs selectedPeriod={selectedPeriod} desde={explorerRange.desde} hasta={explorerRange.hasta} onClear={() => setSelectedPeriod(null)} />
      {area === "servicios" && machineOptionsError && <p role="alert" className="text-xs text-destructive">{machineOptionsError}</p>}
      {area === "repuestos" && partsOptionsError && <p role="alert" className="text-xs text-destructive">{partsOptionsError}</p>}
      {area === "repuestos" ? <RepuestosVentas desde={desde} hasta={hasta} sucursal={sucursal} buscar={buscar} marca={partsBrand} vendedor={partsSeller} includeInOs={includePartsInOs} periodMode={periodMode} selectedPeriod={selectedPeriod} onSelectPeriod={setSelectedPeriod} /> : error ? <ErrorState description={error} onRetry={() => void load()} /> : <>
        {mobile.active ? <SalesMobileSummary billing={loading || !summary ? "—" : usd.format(summary.total)} quantityLabel={area === "servicios" ? "OS" : "Unidades"} quantityTitle={area === "servicios" ? "Órdenes de servicio" : "Unidades netas"} quantity={loading || !summary ? "—" : (area === "servicios" ? serviciosSummary?.ordenes ?? 0 : maquinasData?.resumen.netas ?? 0).toLocaleString("es-PY")} clients={loading || !summary ? "—" : summary.clientes.toLocaleString("es-PY")} /> :
          <KpiStrip><KpiItem label={SALES_LABELS.netRevenue} value={loading || !summary ? "—" : usd.format(summary?.total ?? 0)} icon={<Receipt />} /><KpiItem label={area === "servicios" ? "Órdenes de servicio" : area === "maquinas" ? "Unidades netas" : "Facturas"} value={loading || !summary ? "—" : (area === "servicios" ? serviciosSummary?.ordenes ?? 0 : area === "maquinas" ? maquinasData?.resumen.netas ?? 0 : data?.facturas ?? 0).toLocaleString("es-PY")} icon={<FileText />} /><KpiItem label={area === "maquinas" ? "Clientes facturados" : "Clientes"} value={loading || !summary ? "—" : (summary?.clientes ?? 0).toLocaleString("es-PY")} icon={<Users />} /><KpiItem label={area === "servicios" ? "Promedio por OS" : area === "maquinas" ? "Promedio por unidad neta" : "Promedio por factura"} value={loading || !summary ? "—" : usd.format(averageValue)} /></KpiStrip>}
        <SalesMobileAverage label={area === "servicios" ? "Promedio por OS · rango general" : "Promedio por unidad neta · rango general"} value={loading || !summary ? "—" : usd.format(averageValue)} />
        
        {area === "servicios" && (
          <ServiciosPanorama desde={desde} hasta={hasta} sucursal={sucursal} buscar={buscar} tipoTiempo={tipoTiempo} marca={marca} tipoMaquina={tipoMaquina} filtros={serviceFilters} periodMode={periodMode} selectedPeriod={selectedPeriod} onSelectPeriod={setSelectedPeriod} onSummary={setServiciosSummary} />
        )}
        {area === "maquinas" && <MaquinasPanorama data={maquinasData} loading={loading} error={error} periodMode={periodMode} selectedPeriod={selectedPeriod} onSelectPeriod={setSelectedPeriod} />}
        {(!mobile.active || mobile.view !== "periodos") && (area === "maquinas"
          ? <MaquinasExplorer data={maquinasData} loading={loading} error={error} desde={explorerRange.desde} hasta={explorerRange.hasta}
              pendingFilters={{ sucursal, buscar, marca, tipoMaquina, vendedor: machineSeller }} />
          : <SalesExplorer area={area} data={data} loading={loading} desde={explorerRange.desde} hasta={explorerRange.hasta} sucursal={sucursal} buscar={buscar} tipoTiempo={tipoTiempo} marca={marca} tipoMaquina={tipoMaquina} filtros={serviceFilters} />)}
      </>}
    </PageShell></SalesSectionExportsProvider>
  );
}
