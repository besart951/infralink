-- Mandanten eines Kontos für die Auswahl nach der Anmeldung (ADR 0003). Mitgliedschaften sind mandantengetrennt;
-- ohne gesetzten Mandanten sieht die Anwendung keine. Diese Funktion liefert nur die Zeilen des übergebenen
-- Kontos; die Anwendung ruft sie mit der Benutzer-ID aus der geprüften Sitzung auf.
CREATE OR REPLACE FUNCTION user_tenants(account uuid)
RETURNS TABLE (tenant_id uuid, tenant_name text, company_id uuid, company_type text, is_admin boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT m.tenant_id, t.name, m.company_id, c.type::text, m.is_admin
    FROM public.tenant_member m
    JOIN public.tenant t ON t.id = m.tenant_id
    JOIN public.company c ON c.tenant_id = m.tenant_id AND c.id = m.company_id
   WHERE m.user_id = account
   ORDER BY t.name;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION user_tenants(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION user_tenants(uuid) TO infralink_app;
--> statement-breakpoint
-- delete_tenant kennt die neuen Mandantentabellen (Konten bleiben, sie gehören keinem Mandanten).
CREATE OR REPLACE FUNCTION delete_tenant(target uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM set_config('app.tenant_delete', target::text, true);
  DELETE FROM public.domain_event WHERE tenant_id = target;
  DELETE FROM public.project_member WHERE tenant_id = target;
  DELETE FROM public.project_control_cabinet WHERE tenant_id = target;
  DELETE FROM public.project WHERE tenant_id = target;
  DELETE FROM public.bacnet_object WHERE tenant_id = target;
  DELETE FROM public.field_device WHERE tenant_id = target;
  DELETE FROM public.mstp_device WHERE tenant_id = target;
  DELETE FROM public.controller_plant WHERE tenant_id = target;
  DELETE FROM public.sps_controller WHERE tenant_id = target;
  DELETE FROM public.room WHERE tenant_id = target;
  DELETE FROM public.plant WHERE tenant_id = target;
  DELETE FROM public.control_cabinet WHERE tenant_id = target;
  DELETE FROM public.building_group_iws_code WHERE tenant_id = target;
  DELETE FROM public.iws_code WHERE tenant_id = target;
  DELETE FROM public.building_group WHERE tenant_id = target;
  DELETE FROM public.catalog_version WHERE tenant_id = target;
  DELETE FROM public.tenant_member WHERE tenant_id = target;
  DELETE FROM public.company WHERE tenant_id = target;
  DELETE FROM public.tenant WHERE id = target;
  PERFORM set_config('app.tenant_delete', '', true);
END
$$;
