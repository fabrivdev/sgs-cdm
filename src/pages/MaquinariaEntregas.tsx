import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { PageHeader, PageShell } from "@/components/layout/AppPrimitives";
import { DeliveryApprovals } from "@/components/parque/DeliveryApprovals";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { deliveryTaskDate } from "@/lib/machineDeliveryTasks";

type DeliveryOrder = {
  id: string; operacion_id: string; np_numero: string | null; cliente: string | null;
  modelo: string | null; chasis: string | null; fecha: string | null;
};
const listRpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_listar_aprobaciones_entrega", args: { p_busqueda: string; p_unidad: string | null }) => {
    range: (from: number, to: number) => PromiseLike<{ data: DeliveryOrder[] | null; error: Error | null }>;
  };
const pageSize = 20;

export default function MaquinariaEntregas() {
  const [params] = useSearchParams();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const unit = params.get("unidad");
  const { user, hasSectionAccess, hasModuloAccess } = useAuth();
  const query = useQuery({
    queryKey: ["machine-delivery-approval-orders", user?.id, unit, unit ? "" : search.trim(), unit ? 0 : page],
    queryFn: async () => {
      const from = unit ? 0 : page * pageSize;
      const { data, error } = await listRpc("maquinaria_listar_aprobaciones_entrega", {
        p_busqueda: unit ? "" : search.trim(), p_unidad: unit,
      }).range(from, unit ? 0 : from + pageSize);
      if (error) throw error;
      return data ?? [];
    },
  });
  const order = unit ? query.data?.[0] : null;
  const mayOpenOrder = hasModuloAccess("parque") && hasSectionAccess("parque.operaciones");
  return <PageShell>
    <PageHeader title="Aprobaciones de entrega" />
    {unit ? <div className="flex flex-wrap gap-2">
      <Button variant="outline" asChild><Link to="/entregas">Volver a entregas</Link></Button>
      {order && mayOpenOrder && <Button variant="outline" asChild>
        <Link to={`/parque-operaciones?operacion=${order.operacion_id}`}>Abrir nota de pedido</Link>
      </Button>}
    </div> : <Input type="search" aria-label="Buscar entregas" placeholder="Buscar NP, cliente, modelo o chasis"
      className="max-w-md" value={search} onChange={e => { setPage(0); setSearch(e.target.value); }} />}
    {query.isPending && <p role="status" className="text-sm text-muted-foreground">Cargando entregas…</p>}
    {query.isError && <div role="alert" className="space-y-2 text-sm text-destructive">
      <p>{query.error.message}</p><Button variant="outline" size="sm" onClick={() => void query.refetch()}>Reintentar</Button>
    </div>}
    {query.data?.length === 0 && <p className="text-sm text-muted-foreground">
      {unit ? "Esta entrega no está disponible para tu cuenta." : "No hay unidades para mostrar."}
    </p>}
    {order && unit && <section className="space-y-3">
      <div className="rounded-lg border p-3">
        <h2 className="text-sm font-semibold">{order.np_numero ?? "Sin NP"} · {order.cliente ?? "Cliente sin informar"}</h2>
        <p className="text-sm text-muted-foreground">{order.modelo ?? "Modelo sin informar"} · {order.chasis ?? "Sin chasis"}</p>
      </div>
      <DeliveryApprovals key={unit} unitId={unit} />
    </section>}
    {!unit && !!query.data?.length && <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="bg-muted text-left text-muted-foreground">
          <tr>{["Nota de pedido", "Cliente", "Modelo", "Chasis", "Fecha propuesta", ""].map((label, i) =>
            <th key={i} scope="col" className="px-3 py-2 font-medium">{label || <span className="sr-only">Acciones</span>}</th>)}</tr>
        </thead>
        <tbody className="divide-y">{query.data.slice(0, pageSize).map(row => <tr key={row.id}>
          <td className="whitespace-nowrap px-3 py-2">{row.np_numero ?? "—"}</td>
          <td className="px-3 py-2">{row.cliente ?? "—"}</td>
          <td className="px-3 py-2">{row.modelo ?? "—"}</td>
          <td className="whitespace-nowrap px-3 py-2">{row.chasis ?? "—"}</td>
          <td className="whitespace-nowrap px-3 py-2">{row.fecha ? deliveryTaskDate(row.fecha) : "—"}</td>
          <td className="px-3 py-2"><Button asChild variant="outline" size="sm">
            <Link to={`/entregas?unidad=${row.id}`}>Ver entrega<span className="sr-only"> de {row.np_numero} {row.chasis}</span></Link>
          </Button></td>
        </tr>)}</tbody>
      </table>
    </div>}
    {!unit && (page > 0 || (query.data?.length ?? 0) > pageSize) && <div className="flex items-center justify-end gap-2">
      <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Anterior</Button>
      <span className="text-sm">Página {page + 1}</span>
      <Button variant="outline" size="sm" disabled={(query.data?.length ?? 0) <= pageSize} onClick={() => setPage(p => p + 1)}>Siguiente</Button>
    </div>}
  </PageShell>;
}
