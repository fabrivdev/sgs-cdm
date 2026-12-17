import { useRef, useState } from "react";
import { LoaderCircle, Paperclip, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export type SaleInvoiceLink = { documento_id: string; unidad_operacion_id: string };
const linkInvoiceRpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_vincular_factura_venta", args: { p_documento_id: string; p_unidad_ids: string[] }) =>
    PromiseLike<{ error: Error | null }>;

async function linkSaleInvoice(documentId: string, unitIds: string[]) {
  const { error } = await linkInvoiceRpc("maquinaria_vincular_factura_venta", {
    p_documento_id: documentId,
    p_unidad_ids: unitIds,
  });
  if (error) throw error;
}

async function uploadSaleInvoice(file: File, operationId: string, unitIds: string[]) {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("Sesión no válida");
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "-");
  const path = `${auth.user.id}/${operationId}/facturas/${crypto.randomUUID()}-${safeName}`;
  const { error: storageError } = await supabase.storage.from("maquinaria-documentos").upload(path, file, { contentType: file.type });
  if (storageError) throw storageError;
  const savedAt = new Date().toISOString();
  const { data: document, error: documentError } = await supabase.from("maquinaria_documentos").insert({
    operacion_id: operationId,
    tipo: "FACTURA_VENTA",
    archivo_nombre: file.name,
    storage_path: path,
    mime_type: file.type,
    tamano_bytes: file.size,
    estado_extraccion: "REVISADO",
    datos_extraidos: {},
    revisado_por: auth.user.id,
    revisado_en: savedAt,
    creado_en: savedAt,
    actualizado_en: savedAt,
  }).select("id").single();
  if (documentError) {
    await supabase.storage.from("maquinaria-documentos").remove([path]);
    throw documentError;
  }
  try {
    await linkSaleInvoice(document.id, unitIds);
  } catch (error) {
    await supabase.from("maquinaria_documentos").delete().eq("id", document.id);
    await supabase.storage.from("maquinaria-documentos").remove([path]);
    throw error;
  }
}

export function SaleInvoiceButton({ operationId, units, lines, links, documentId, onSaved, compact = false, singleUnit = false }: {
  operationId: string;
  units: { id: string; linea_id: string; numero_unidad: number; chasis?: string | null; estado?: string }[];
  lines: { id: string; modelo?: string | null; producto?: string | null }[];
  links: SaleInvoiceLink[];
  documentId?: string;
  onSaved: () => void;
  compact?: boolean;
  singleUnit?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const occupied = new Set(links.filter(link => link.documento_id !== documentId).map(link => link.unidad_operacion_id));
  const current = new Set(links.filter(link => link.documento_id === documentId).map(link => link.unidad_operacion_id));
  const available = units.filter(unit => !occupied.has(unit.id) && unit.estado !== "CANCELADA");
  const reset = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) setSelected(singleUnit && available.length === 1 ? [available[0].id] : [...current]);
    else { setFile(null); setSelected([]); }
  };
  const save = async () => {
    if (!selected.length || (!documentId && !file)) return;
    setBusy(true);
    try {
      if (documentId) await linkSaleInvoice(documentId, selected);
      else await uploadSaleInvoice(file!, operationId, selected);
      toast.success(documentId ? "Factura asignada a la máquina" : "Factura agregada");
      reset(false);
      onSaved();
    } catch (error) {
      const message = error && typeof error === "object" && "message" in error ? String(error.message) : "No se pudo registrar la factura";
      toast.error(message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const actionLabel = documentId ? "Asignar máquina a factura" : "Adjuntar factura";
  return <Dialog open={open} onOpenChange={reset}>
    <Button type="button" variant={compact || documentId ? "ghost" : "outline"} size={compact ? "icon" : "sm"} className={compact ? "h-8 w-8" : undefined} aria-label={compact ? actionLabel : undefined} title={compact ? actionLabel : undefined} disabled={singleUnit ? available.length !== 1 : !available.length} onClick={() => reset(true)}>
      <Paperclip className={cn("h-3.5 w-3.5", !compact && "mr-1.5")} />{!compact && (documentId ? "Asignar máquina" : "Adjuntar factura")}
    </Button>
    <DialogContent className="max-w-lg">
      <DialogHeader><DialogTitle>{documentId ? "Asignar factura" : "Nueva factura"}</DialogTitle><DialogDescription>{singleUnit ? "Adjuntá la factura de esta unidad emitida en TOTVS." : "Seleccioná únicamente las máquinas incluidas en esta factura."}</DialogDescription></DialogHeader>
      {!documentId && <div className="space-y-1.5"><Label>Archivo</Label><input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden" onChange={event => setFile(event.target.files?.[0] ?? null)} /><Button type="button" variant="outline" className="w-full justify-start" onClick={() => fileRef.current?.click()}><Upload className="mr-2 h-4 w-4" />{file?.name ?? "Seleccionar PDF o imagen"}</Button></div>}
      <div className="space-y-2"><Label>Máquinas facturadas</Label>{available.map(unit => {
        const line = lines.find(candidate => candidate.id === unit.linea_id);
        const checked = selected.includes(unit.id);
        return <label key={unit.id} className="flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm"><input type="checkbox" disabled={singleUnit} checked={checked} onChange={() => setSelected(value => checked ? value.filter(id => id !== unit.id) : [...value, unit.id])} /><span className="min-w-0"><span className="block font-medium">{line?.modelo || line?.producto || "Máquina"}</span><span className="block text-[11px] text-muted-foreground">Unidad {unit.numero_unidad}{unit.chasis ? ` · Ch. ${unit.chasis}` : ""}</span></span></label>;
      })}</div>
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => reset(false)}>Cancelar</Button><Button onClick={save} disabled={busy || !selected.length || (!documentId && !file)}>{busy ? "Guardando..." : "Guardar"}</Button></div>
    </DialogContent>
  </Dialog>;
}
