import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader, KpiStrip, KpiItem } from "@/components/layout/AppPrimitives";
import { FiltersBar, FilterDate, FilterSelect } from "@/components/filters/FiltersBar";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SalesDataTable, type SalesDisplayColumn } from "@/components/ventas/SalesDataTable";
import { SalesSectionExportsProvider, SalesSectionExportMenu } from "@/components/ventas/SalesSectionExports";
import { PartsReportState } from "@/components/ventas/PartsReportState";
import { Button } from "@/components/ui/button";
import { SUCURSALES } from "@/lib/constants";

type Period = "actual" | "anterior" | "antiguo";
type Row = { clave: string; nombre: string | null; descripcion: string | null }
  & Record<Period, number | null> & Partial<Record<`cantidad_${Period}`, number | null>>;
type Report = { anio: number; anios_con_datos: number[]; filas: Row[] };
const periods = ["actual", "anterior", "antiguo"] as const;
const quantity = new Intl.NumberFormat("es-PY", { maximumFractionDigits: 6 });
const money = (value: number | null) => value == null ? "—" : "$ " + new Intl.NumberFormat("es-PY", { maximumFractionDigits: 0 }).format(value);
const percent = (value: number | null, signed = true) => value == null ? "—" : new Intl.NumberFormat("es-PY", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: signed ? "exceptZero" : "auto" }).format(value);
const variation = (row: Row) => row.actual == null || row.anterior == null || row.anterior <= 0 ? null : (row.actual-row.anterior)/row.anterior;
const difference = (row: Row) => row.actual == null || row.anterior == null ? null : row.actual-row.anterior;

export default function RepuestosHistorico() {
  return <SalesSectionExportsProvider><HistoricalWorkspace /></SalesSectionExportsProvider>;
}

function HistoricalWorkspace() {
  const { user } = useAuth();
  const today = format(new Date(), "yyyy-MM-dd");
  const endOfYear = today.slice(0, 4) + "-12-31";
  const [cutoff, setCutoff] = useState(today);
  const [view, setView] = useState("clientes");
  const [branch, setBranch] = useState("TODAS");
  const [brand, setBrand] = useState("TODAS");
  const [search, setSearch] = useState("");
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(cutoff) && cutoff >= "2002-01-01" && cutoff <= endOfYear;
  const query = useQuery({
    queryKey: ["parts-historical", user?.id, cutoff, view, branch, brand],
    queryFn: async ({ signal }) => {
      // RPC pendiente de incorporación a los tipos generados de la base.
      const { data, error } = await (supabase as unknown as {
        rpc: (name: string, args: Record<string, unknown>) => {
          abortSignal: (signal: AbortSignal) => PromiseLike<{ data: Report; error: { message: string } | null }>;
        };
      }).rpc("repuestos_historico_v2", { p_corte: cutoff, p_vista: view, p_sucursal: branch === "TODAS" ? null : branch, p_marca: brand === "TODAS" ? null : brand }).abortSignal(signal);
      if (error) throw new Error(error.message);
      if (!data || !Array.isArray(data.filas)) throw new Error("No se pudo leer el histórico.");
      return data;
    },
    enabled: valid, retry: false, staleTime: 60_000, refetchOnWindowFocus: false,
  });
  const rows = (query.data?.filas ?? []).filter(row => {
    const term = search.trim().toLowerCase();
    if (term && ![row.nombre, row.descripcion].some(value => value?.toLowerCase().includes(term))) return false;
    return true;
  });
  const year = query.data?.anio ?? Number(cutoff.slice(0,4));
  const currentTotal = rows.reduce((sum, row) => sum + (row.actual ?? 0), 0);
  const participation = (row: Row) => row.actual == null || currentTotal <= 0 ? null : row.actual / currentTotal;
  const columns: SalesDisplayColumn<Row>[] = [
    { key: "nombre", label: view === "clientes" ? "Cliente" : "Código", kind: "text", value: row => row.nombre, weight: view === "clientes" ? 2.5 : 1.2 },
    ...(view === "repuestos" ? [{ key: "descripcion", label: "Descripción", kind: "text" as const, value: (row: Row) => row.descripcion, weight: 2.3 }] : []),
    ...periods.flatMap((key, index): SalesDisplayColumn<Row>[] => {
      const periodYear = year - index;
      const sales: SalesDisplayColumn<Row> = {
        key, label: "Ventas " + periodYear, kind: "number", align: "right",
        value: row => row[key], render: row => money(row[key]), excelFormat: '"$" #,##0', weight: 1.3,
      };
      if (view !== "repuestos") return [sales];
      const quantityKey = `cantidad_${key}` as const;
      return [sales, {
        key: quantityKey, label: "Cant. " + periodYear, kind: "number", align: "center", weight: 1,
        value: row => row[quantityKey] ?? null,
        render: row => row[quantityKey] == null ? "—" : quantity.format(row[quantityKey]),
        excelFormat: "General",
      }];
    }),
    { key: "diferencia", label: "Variación $", kind: "number", align: "right", value: difference, render: row => money(difference(row)), excelFormat: '"$" #,##0', weight: 1.2 },
    { key: "variacion", label: "Variación %", kind: "number", align: "right", value: variation, render: row => percent(variation(row)), excelFormat: "0.0%" },
    { key: "participacion", label: "Participación %", kind: "number", align: "right", value: participation, render: row => percent(participation(row), false), excelFormat: "0.0%", weight: 1.2 },
  ];
  const totals = (field: Period) => query.data?.anios_con_datos.includes(year-periods.indexOf(field))
    ? rows.reduce((sum,row) => sum+(row[field] ?? 0),0) : null;
  const totalRow: Row = { clave: "total", nombre: null, descripcion: null, actual: totals("actual"), anterior: totals("anterior"), antiguo: totals("antiguo") };
  const ready = valid && query.isSuccess;
  return <PageShell>
    <PageHeader title="Histórico" />
    <FiltersBar search={{ value: search, onChange: setSearch, placeholder: view === "clientes" ? "Cliente" : "Código o descripción" }}
      activeCount={[search, branch === "TODAS" ? "" : branch, brand === "TODAS" ? "" : brand].filter(Boolean).length}
      onClear={() => { setSearch(""); setBranch("TODAS"); setBrand("TODAS"); setCutoff(today); }}
      secondaryActions={<div className="flex items-end gap-2">
        <Tabs value={view} onValueChange={setView}><TabsList aria-label="Vista del histórico">
          <TabsTrigger value="clientes">Clientes</TabsTrigger>
          <TabsTrigger value="repuestos">Repuestos</TabsTrigger>
        </TabsList></Tabs>
        <SalesSectionExportMenu />
      </div>}>
      <FilterDate label="Comparar hasta" value={cutoff} onChange={setCutoff} max={endOfYear} min="2002-01-01" />
      <FilterSelect label="Sucursal" value={branch} onChange={setBranch} placeholder="Todas"
        options={[{ value: "TODAS", label: "Todas" }, ...SUCURSALES.map(value => ({ value, label: value }))]} />
      <FilterSelect label="Marca" value={brand} onChange={setBrand} placeholder="Todas"
        options={[{ value: "TODAS", label: "Todas" }, { value: "CLAAS", label: "CLAAS" }, { value: "HORSCH", label: "HORSCH" }, { value: "OTROS", label: "Otros" }]} />
    </FiltersBar>
    {!valid ? <p role="alert" className="text-sm text-destructive">Seleccioná una fecha de corte válida.</p>
      : query.isPending ? <PartsReportState loading />
      : query.isError ? <div role="alert" className="text-sm">No se pudo cargar el histórico. <Button variant="outline" onClick={() => query.refetch()}>Reintentar</Button></div>
      : ready && <>
        <KpiStrip>
          <KpiItem label="Año actual" value={money(totalRow.actual)} />
          <KpiItem label="Año anterior" value={money(totalRow.anterior)} />
          <KpiItem label="Año antepasado" value={money(totalRow.antiguo)} />
          <KpiItem label="Variación" value={percent(variation(totalRow))} />
        </KpiStrip>
        <SalesDataTable key={view + cutoff + branch + brand} title={view === "clientes" ? "Evolución de compras por cliente" : "Evolución de ventas por repuesto"}
          rows={rows} columns={columns} initialSort={{ key: "actual", direction: "desc" }}
          rowKey={row => row.clave} fileName={"historico-" + view + ".xlsx"} sheetName="Histórico"
          empty="Sin movimientos para estos filtros." desktopBreakpoint={view === "repuestos" ? 1024 : 640} visibleRows={20} />
      </>}
  </PageShell>;
}
