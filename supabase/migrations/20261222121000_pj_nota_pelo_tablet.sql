-- Envio de NFSe pelo tablet do PJ.
--
-- professional_documents só aceita gravação de supervisor, então o envio feito
-- no tablet era recusado. Em vez de abrir a tabela, esta função grava apenas uma
-- nota nova e pendente, para um prestador ativo e validado da unidade do tablet.

CREATE OR REPLACE FUNCTION public.submit_pj_invoice_kiosk(
  p_professional_id uuid,
  p_competencia text,
  p_numero_nf text,
  p_valor numeric,
  p_pdf_content text,
  p_file_name text,
  p_file_size text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof public.professionals%ROWTYPE;
  v_doc_key text;
BEGIN
  SELECT * INTO v_prof FROM public.professionals WHERE id = p_professional_id;
  -- Mesma resposta para "não existe" e "é de outra unidade".
  IF NOT FOUND
     OR NOT COALESCE(public.jwt_is_professional_kiosk_for_unit(v_prof.unit_id)
                  OR public.jwt_is_supervisor_for_unit(v_prof.unit_id), false) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;
  IF NOT COALESCE(v_prof.active, false) OR v_prof.registration_status IS DISTINCT FROM 'validated' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'prestador_inativo');
  END IF;
  IF p_competencia IS NULL OR p_competencia !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'competencia_invalida');
  END IF;
  IF p_valor IS NULL OR p_valor <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'valor_invalido');
  END IF;
  -- 5 MB de PDF viram ~7 milhões de caracteres em base64.
  IF COALESCE(length(p_pdf_content), 0) = 0 OR length(p_pdf_content) > 7500000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'arquivo_invalido');
  END IF;

  v_doc_key := 'nf-' || p_competencia || '-' || round(extract(epoch from clock_timestamp()) * 1000)::text;

  INSERT INTO public.professional_documents (professional_id, doc_key, content, meta)
  VALUES (p_professional_id, v_doc_key, p_pdf_content, jsonb_build_object(
    'name', COALESCE(left(p_file_name, 200), 'nfse.pdf'),
    'size', COALESCE(left(p_file_size, 30), '—'),
    'type', 'nf',
    'competencia', p_competencia,
    'numeroNf', NULLIF(trim(left(COALESCE(p_numero_nf, ''), 60)), ''),
    'valor', p_valor,
    'unitId', v_prof.unit_id,
    'uploadedAt', now(),
    'status', 'pendente',
    'origem', 'tablet'
  ));

  RETURN jsonb_build_object('ok', true, 'doc_key', v_doc_key);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_pj_invoice_kiosk(uuid, text, text, numeric, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_pj_invoice_kiosk(uuid, text, text, numeric, text, text, text) TO authenticated;
