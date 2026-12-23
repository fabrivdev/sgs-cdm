begin;

alter policy "Parque select by role" on public.parque_maquinas
using (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  or public.has_role(auth.uid(), 'gerencia'::public.app_role)
  or (
    public.has_module_access(auth.uid(), 'parque')
    and (
      public.has_role(auth.uid(), 'jefatura'::public.app_role)
      or public.has_role(auth.uid(), 'operativo'::public.app_role)
    )
  )
);

alter policy "Clientes select parque" on public.clientes
using (
  public.has_module_access(auth.uid(), 'parque')
  and (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    or public.has_role(auth.uid(), 'gerencia'::public.app_role)
    or public.has_role(auth.uid(), 'jefatura'::public.app_role)
    or public.has_role(auth.uid(), 'operativo'::public.app_role)
  )
);

alter policy "Parque ultima actividad select" on public.parque_ultima_actividad
using (
  public.has_module_access(auth.uid(), 'parque')
  and (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    or public.has_role(auth.uid(), 'gerencia'::public.app_role)
    or exists (
      select 1
      from public.parque_maquinas pm
      where pm.cliente_id = parque_ultima_actividad.cliente_id
        and pm.activo = true
    )
  )
);

commit;
