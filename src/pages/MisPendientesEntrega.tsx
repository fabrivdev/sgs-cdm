import { useSearchParams } from "react-router-dom";
import { DeliveryTasks } from "@/components/parque/DeliveryTasks";
import { PageHeader, PageShell } from "@/components/layout/AppPrimitives";

export default function MisPendientesEntrega() {
  const [params] = useSearchParams();
  return <PageShell>
    <PageHeader title="Mis pendientes de entrega" />
    <DeliveryTasks personal focusedId={params.get("pendiente") ?? undefined} />
  </PageShell>;
}
