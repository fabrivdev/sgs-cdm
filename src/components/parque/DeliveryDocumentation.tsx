import { useState, type FormEvent, type ReactNode } from "react";
import { ChevronDown, FileCheck2, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { deliveryTaskDate } from "@/lib/machineDeliveryTasks";
import { cn } from "@/lib/utils";

const modalities = [
  { id: "contado", label: "Contado" },
  { id: "banco", label: "Financiación bancaria" },
  { id: "credito", label: "Crédito directo" },
] as const;
type Modality = typeof modalities[number]["id"];
type Part = { modalidad: Modality; importe: string } & Record<string, string | boolean>;
export type DeliveryDocumentationData = { partes: Part[]; revisado: boolean; mes_facturacion: string };
export type DeliverySale = { importe: string | null; moneda: string; facturada?: boolean };
export type ApprovedDocumentation = DeliverySale & { partes: Part[] };

const amountText = (value: string) => value.trim().replace(",", ".");
const cents = (value: string) => {
  const [whole, fraction = ""] = value.split(".");
  return /^\d{1,14}(\.\d{1,2})?$/.test(value) ? BigInt(whole + fraction.padEnd(2, "0")) : 0n;
};
const formatAmount = (value: bigint, currency: string) =>
  new Intl.NumberFormat("es-PY", {
    style: "currency", currency, currencyDisplay: "code",
    minimumFractionDigits: value % 100n ? 2 : 0, maximumFractionDigits: 2,
  }).format(Number(value) / 100);
const amountInput = (value: bigint) => `${value / 100n},${String(value % 100n).padStart(2, "0")}`;

function Confirm({ children, checked, onChange }: { children: ReactNode; checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
    <Checkbox checked={checked} onCheckedChange={value => onChange(value === true)} />{children}
  </label>;
}

function Choice({ label, choices, value, onChange }: {
  label: string; choices: [string, string][]; value: string; onChange: (value: string) => void;
}) {
  return <div className="space-y-1">
    <div className="text-xs font-medium">{label}</div>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label}><SelectValue placeholder="Seleccionar" /></SelectTrigger>
      <SelectContent>{choices.map(([id, text]) => <SelectItem key={id} value={id}>{text}</SelectItem>)}</SelectContent>
    </Select>
  </div>;
}

function validPart(part: Part) {
  if (cents(part.importe) <= 0n) return false;
  if (part.modalidad === "credito") return part.riesgos === true && part.contrato === true && part.pagare === true;
  if (part.modalidad === "banco") return Boolean(part.desembolso);
  return Boolean(part.momento && (part.cobro === "recibido"
    ? part.medio && String(part.referencia ?? "").trim()
    : part.cobro === "pendiente" && part.fecha_cobro));
}

export function DocumentationSummary({ documentation }: { documentation: ApprovedDocumentation }) {
  return <Collapsible className="rounded-lg border bg-card p-3">
    <CollapsibleTrigger asChild>
      <Button type="button" variant="outline" size="sm"><FileCheck2 aria-hidden="true" />Ver revisión financiera</Button>
    </CollapsibleTrigger>
    <CollapsibleContent>
      <ul className="mt-2 divide-y text-sm">
        {documentation.partes.map(part => <li key={part.modalidad} className="space-y-1 py-2">
          <p className="font-medium">{modalities.find(item => item.id === part.modalidad)?.label} · {formatAmount(cents(part.importe), documentation.moneda)}</p>
          {part.modalidad === "credito" && <p className="text-xs text-muted-foreground">Riesgos aprobado · Contrato y pagaré firmados</p>}
          {part.modalidad === "banco" && <p className="text-xs text-muted-foreground">
            Registrado como contado · {part.desembolso === "recibido" ? "Pago recibido" : "Pendiente de cobro"}
          </p>}
          {part.modalidad === "contado" && <div className="space-y-1 text-xs text-muted-foreground">
            <p>{part.momento === "antes_factura" ? "Antes de facturar" : "Después de entregar"}</p>
            <p className="break-words">{part.cobro === "recibido"
              ? `${part.medio === "cheque" ? "Cheque" : "Transferencia"} · ${part.referencia}`
              : `Cobro previsto · ${deliveryTaskDate(String(part.fecha_cobro))}`}</p>
          </div>}
        </li>)}
      </ul>
    </CollapsibleContent>
  </Collapsible>;
}

export function DeliveryDocumentation({ sale, deliveryDate, disabled, children, save }: {
  sale?: DeliverySale; deliveryDate: string | null; disabled: boolean; children: ReactNode;
  save: (documentation: DeliveryDocumentationData) => void;
}) {
  const [parts, setParts] = useState<Partial<Record<Modality, Part>>>({});
  const [activePart, setActivePart] = useState<Modality | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [deferred, setDeferred] = useState(false);
  const billsAfterDelivery = deferred && !sale?.facturada;
  const [month, setMonth] = useState("");
  const paidParts = modalities.flatMap(({ id }) => {
    const part = parts[id];
    return part ? [{ ...part, importe: amountText(part.importe) }] : [];
  });
  const total = paidParts.reduce((sum, part) => sum + cents(part.importe), 0n);
  const expected = cents(sale?.importe ?? "");
  const currency = sale?.moneda ?? "USD";
  const matches = expected > 0n && total === expected;
  const remaining = expected - total;
  const completeParts = paidParts.filter(validPart).length;
  const monthAllowed = !billsAfterDelivery || Boolean(month && (!deliveryDate || month >= deliveryDate.slice(0, 7)));
  const canSave = !disabled && matches && paidParts.length > 0 && completeParts === paidParts.length && reviewed && monthAllowed;
  const update = (id: Modality, key: string, value: string | boolean) => {
    setReviewed(false);
    setParts(previous => {
      const part = previous[id];
      return part ? { ...previous, [id]: { ...part, [key]: value } } : previous;
    });
  };

  function addPart(id: Modality) {
    setReviewed(false);
    setParts(previous => ({ ...previous, [id]: { modalidad: id, importe: remaining > 0n ? amountInput(remaining) : "" } }));
    setActivePart(id);
  }

  function removePart(id: Modality) {
    setReviewed(false);
    setParts(previous => ({ ...previous, [id]: undefined }));
    setActivePart(null);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSave) save({ partes: paidParts, revisado: reviewed, mes_facturacion: billsAfterDelivery ? month : "" });
  }

  return <form className="space-y-3 rounded-lg border bg-card p-3 max-sm:border-0 max-sm:bg-transparent max-sm:p-2" onSubmit={submit}>
    <h3 className="text-sm font-semibold">Revisión financiera</h3>
    {expected > 0n ? <dl className="grid grid-cols-2 gap-3 rounded-md bg-muted/55 px-3 py-2.5">
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">Total de la máquina</dt>
        <dd className="break-words text-sm font-semibold tabular-nums">{formatAmount(expected, currency)}</dd>
      </div>
      <div className="min-w-0" aria-live="polite">
        <dt className="text-xs text-muted-foreground">{remaining < 0n ? "Exceso" : "Por asignar"}</dt>
        <dd className={cn("break-words text-sm font-semibold tabular-nums", remaining < 0n && "text-destructive", matches && "text-emerald-700 dark:text-emerald-400")}>
          {formatAmount(remaining < 0n ? -remaining : remaining, currency)}
        </dd>
      </div>
    </dl> : <p className="text-sm text-destructive">Falta el importe acordado de esta máquina en la nota de pedido.</p>}
    <section className="space-y-2" aria-labelledby="delivery-payments-title">
      <h4 id="delivery-payments-title" className="text-xs font-medium">Modalidades de pago</h4>
      {paidParts.length > 0 && <div className="divide-y rounded-md border">
      {paidParts.map(normalized => {
        const { modalidad: id } = normalized;
        const label = modalities.find(item => item.id === id)?.label;
        const part = parts[id]!;
        const field = (key: string) => String(part[key] ?? "");
        const set = (key: string) => (value: string | boolean) => update(id, key, value);
        const complete = validPart(normalized);
        return <Collapsible key={id} open={activePart === id} onOpenChange={open => setActivePart(open ? id : null)}>
          <CollapsibleTrigger asChild>
            <button type="button" className="group flex min-h-11 w-full flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-2 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <span className="mr-auto text-sm font-medium">{label}</span>
              <span className="text-xs tabular-nums">{cents(normalized.importe) > 0n ? formatAmount(cents(normalized.importe), currency) : "Sin importe"}</span>
              <Badge variant={complete ? "secondary" : "outline"}>{complete ? "Completo" : "Pendiente"}</Badge>
              <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-2 border-t px-2.5 py-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <label className="block min-w-0 max-w-48 flex-1 space-y-1 text-xs font-medium">
                <span>Importe · {currency}</span>
                <Input aria-label={`Importe de ${label}`} inputMode="decimal" maxLength={17} value={part.importe} onChange={event => set("importe")(event.target.value)} />
              </label>
              <Button type="button" size="sm" variant="ghost" aria-label={`Quitar ${label}`} onClick={() => removePart(id)}>
                <X aria-hidden="true" />Quitar
              </Button>
            </div>
            {id === "contado" && <div className="grid gap-2 min-[440px]:grid-cols-2">
              <Choice label="Momento del pago" choices={[["antes_factura", "Antes de facturar"], ["despues_entrega", "Después de entregar"]]} value={field("momento")} onChange={set("momento")} />
              <Choice label="Estado del cobro" choices={[["recibido", "Pago recibido"], ["pendiente", "Pendiente de cobro"]]} value={field("cobro")} onChange={set("cobro")} />
              {field("cobro") === "recibido" && <>
                <Choice label="Medio de pago" choices={[["transferencia", "Transferencia"], ["cheque", "Cheque"]]} value={field("medio")} onChange={set("medio")} />
                <label className="block space-y-1 text-xs font-medium"><span>Referencia del pago</span>
                  <Input maxLength={200} value={field("referencia")} onChange={event => set("referencia")(event.target.value)} />
                </label>
              </>}
              {field("cobro") === "pendiente" && <label className="block space-y-1 text-xs font-medium"><span>Fecha acordada de cobro</span>
                <Input type="date" value={field("fecha_cobro")} onChange={event => set("fecha_cobro")(event.target.value)} />
              </label>}
            </div>}
            {id === "banco" && <>
              <p className="text-xs text-muted-foreground">Este tramo se registra como contado.</p>
              <Choice label="Estado del cobro" choices={[["recibido", "Pago recibido"], ["pendiente", "Pendiente de cobro"]]} value={field("desembolso")} onChange={set("desembolso")} />
            </>}
            {id === "credito" && <>
              <Confirm checked={part.riesgos === true} onChange={set("riesgos")}>Riesgos aprobó el importe</Confirm>
              <Confirm checked={part.contrato === true} onChange={set("contrato")}>Contrato firmado</Confirm>
              <Confirm checked={part.pagare === true} onChange={set("pagare")}>Pagaré firmado</Confirm>
            </>}
          </CollapsibleContent>
        </Collapsible>;
      })}
      </div>}
      <div className="flex flex-wrap gap-2 max-sm:gap-1.5">
        {modalities.filter(({ id }) => !parts[id]).map(({ id, label }) => <Button key={id} type="button" size="sm"
          variant="outline" className="max-sm:min-h-11 max-sm:flex-1 max-sm:px-1.5"
          aria-label={`Agregar ${label}`} onClick={() => addPart(id)}><Plus aria-hidden="true" className="max-sm:hidden" />
          {id === "banco" ? <><span className="sm:hidden">Banco</span><span className="hidden sm:inline">{label}</span></> : label}
        </Button>)}
      </div>
    </section>
    {!sale?.facturada && <div className="space-y-2 border-t pt-2">
      <Confirm checked={deferred} onChange={setDeferred}>Facturar después de la entrega</Confirm>
      {deferred && <label className="block max-w-56 space-y-1 text-xs font-medium"><span>Mes previsto de facturación</span>
        <Input type="month" min={deliveryDate?.slice(0, 7)} value={month} onChange={event => setMonth(event.target.value)} />
      </label>}
    </div>}
    {children}
    <div className="space-y-2 border-t pt-2 max-sm:sticky max-sm:bottom-0 max-sm:z-10 max-sm:-mx-2 max-sm:bg-background max-sm:px-2 max-sm:pb-2">
      <Confirm checked={reviewed} onChange={setReviewed}>Revisé todos los tramos antes de la entrega</Confirm>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {matches && completeParts < paidParts.length && <p className="mr-auto text-xs text-muted-foreground">Completá las modalidades pendientes.</p>}
        <Button size="sm" className="max-sm:min-h-11 max-sm:w-full" disabled={!canSave}>Dar OK financiero</Button>
      </div>
    </div>
  </form>;
}
