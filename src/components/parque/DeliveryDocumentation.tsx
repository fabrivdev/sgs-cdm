import { useState, type FormEvent, type ReactNode } from "react";
import { FileCheck2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { deliveryTaskDate } from "@/lib/machineDeliveryTasks";

const modalities = [
  { id: "contado", label: "Contado" },
  { id: "banco", label: "Financiación bancaria" },
  { id: "credito", label: "Crédito directo" },
] as const;
type Modality = typeof modalities[number]["id"];
type Part = { modalidad: Modality; importe: string } & Record<string, string | boolean>;
export type DeliveryDocumentationData = { partes: Part[]; revisado: boolean; mes_facturacion: string };
export type DeliverySale = { importe: string | null; moneda: string };
export type ApprovedDocumentation = DeliverySale & { partes: Part[] };

const amountText = (value: string) => value.trim().replace(",", ".");
const cents = (value: string) => {
  const [whole, fraction = ""] = value.split(".");
  return /^\d{1,14}(\.\d{1,2})?$/.test(value) ? BigInt(whole + fraction.padEnd(2, "0")) : 0n;
};
const formatAmount = (value: bigint, currency: string) =>
  new Intl.NumberFormat("es-PY", { style: "currency", currency, currencyDisplay: "code" }).format(Number(value) / 100);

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
  if (part.modalidad === "banco") return part.banco_aprobado === true && Boolean(part.desembolso);
  return Boolean(part.momento && (part.cobro === "recibido"
    ? part.medio && String(part.referencia ?? "").trim()
    : part.cobro === "pendiente" && part.fecha_cobro));
}

export function DocumentationSummary({ documentation }: { documentation: ApprovedDocumentation }) {
  return <Collapsible className="rounded-lg border bg-card p-3">
    <CollapsibleTrigger asChild>
      <Button type="button" variant="outline" size="sm"><FileCheck2 aria-hidden="true" />Ver revisión de documentación</Button>
    </CollapsibleTrigger>
    <CollapsibleContent>
      <ul className="mt-2 divide-y text-sm">
        {documentation.partes.map(part => <li key={part.modalidad} className="space-y-1 py-2">
          <p className="font-medium">{modalities.find(item => item.id === part.modalidad)?.label} · {formatAmount(cents(part.importe), documentation.moneda)}</p>
          {part.modalidad === "credito" && <p className="text-xs text-muted-foreground">Riesgos aprobado · Contrato y pagaré firmados</p>}
          {part.modalidad === "banco" && <p className="text-xs text-muted-foreground">
            Banco aprobado · Contado · Desembolso {part.desembolso === "recibido" ? "recibido" : "pendiente"}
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
  const [reviewed, setReviewed] = useState(false);
  const [deferred, setDeferred] = useState(false);
  const [month, setMonth] = useState("");
  const paidParts = modalities.flatMap(({ id }) => {
    const part = parts[id];
    return part ? [{ ...part, importe: amountText(part.importe) }] : [];
  });
  const total = paidParts.reduce((sum, part) => sum + cents(part.importe), 0n);
  const expected = cents(sale?.importe ?? "");
  const currency = sale?.moneda ?? "USD";
  const matches = expected > 0n && total === expected;
  const monthAllowed = !deferred || Boolean(month && (!deliveryDate || month >= deliveryDate.slice(0, 7)));
  const canSave = !disabled && matches && paidParts.length > 0 && paidParts.every(validPart) && reviewed && monthAllowed;
  const update = (id: Modality, key: string, value: string | boolean) => {
    setReviewed(false);
    setParts(previous => {
      const part = previous[id];
      return part ? { ...previous, [id]: { ...part, [key]: value } } : previous;
    });
  };

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSave) save({ partes: paidParts, revisado: reviewed, mes_facturacion: deferred ? month : "" });
  }

  return <form className="space-y-3 rounded-lg border bg-card p-3" onSubmit={submit}>
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="text-sm font-semibold">Revisión de documentación</h3>
      {expected > 0n && <span className="text-xs font-medium">Total de la máquina · {formatAmount(expected, currency)}</span>}
    </div>
    {expected <= 0n && <p className="text-sm text-destructive">Falta el importe acordado de esta máquina en la nota de pedido.</p>}
    <fieldset className="divide-y rounded-md border">
      <legend className="ml-2 px-1 text-xs font-medium">Modalidades de pago</legend>
      {modalities.map(({ id, label }) => {
        const part = parts[id];
        const field = (key: string) => String(part?.[key] ?? "");
        const set = (key: string) => (value: string | boolean) => update(id, key, value);
        return <div key={id} className="space-y-2 p-2.5">
          <Confirm checked={Boolean(part)} onChange={checked => {
            setReviewed(false);
            setParts(previous => ({ ...previous, [id]: checked ? { modalidad: id, importe: "" } : undefined }));
          }}>{label}</Confirm>
          {part && <div className="space-y-2 pl-1">
            <label className="block space-y-1 text-xs font-medium">
              <span>Importe · {currency}</span>
              <Input aria-label={`Importe de ${label}`} inputMode="decimal" maxLength={17} value={part.importe} onChange={event => set("importe")(event.target.value)} />
            </label>
            {id === "contado" && <>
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
            </>}
            {id === "banco" && <>
              <p className="text-xs text-muted-foreground">Este tramo se registra como contado.</p>
              <Confirm checked={part.banco_aprobado === true} onChange={set("banco_aprobado")}>Banco aprobó el importe</Confirm>
              <Choice label="Desembolso" choices={[["recibido", "Recibido"], ["pendiente", "Pendiente"]]} value={field("desembolso")} onChange={set("desembolso")} />
            </>}
            {id === "credito" && <>
              <Confirm checked={part.riesgos === true} onChange={set("riesgos")}>Riesgos aprobó el importe</Confirm>
              <Confirm checked={part.contrato === true} onChange={set("contrato")}>Contrato firmado</Confirm>
              <Confirm checked={part.pagare === true} onChange={set("pagare")}>Pagaré firmado</Confirm>
            </>}
          </div>}
        </div>;
      })}
    </fieldset>
    {paidParts.length > 0 && <p className="text-xs text-muted-foreground" aria-live="polite">
      Registrado · {formatAmount(total, currency)}{matches ? " · Coincide con el total" : " · Debe coincidir con el total"}
    </p>}
    <div className="space-y-2 border-t pt-2">
      <Confirm checked={deferred} onChange={setDeferred}>Facturar después de la entrega</Confirm>
      {deferred && <label className="block max-w-56 space-y-1 text-xs font-medium"><span>Mes previsto de facturación</span>
        <Input type="month" min={deliveryDate?.slice(0, 7)} value={month} onChange={event => setMonth(event.target.value)} />
      </label>}
      <Confirm checked={reviewed} onChange={setReviewed}>Revisé todos los tramos antes de la entrega</Confirm>
    </div>
    {children}
    <div className="flex justify-end"><Button size="sm" disabled={!canSave}>Aprobar documentación</Button></div>
  </form>;
}
