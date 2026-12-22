-- Ponto CLT: quem esqueceu a saída consegue registrar a entrada no dia seguinte.
--
-- Antes, qualquer batida nas últimas 20h prendia a pessoa ao dia anterior: na
-- manhã seguinte o tablet só oferecia "Saída"/"Fim do intervalo", a marcação ia
-- para o dia errado e o dia novo aparecia como falta. A janela passa a 14h:
-- cobre o plantão 12x36 (diurno ou noturno, com 2h de folga) e libera o novo dia.
--
-- As duas funções precisam usar a MESMA janela (o tablet decide os botões pela
-- lista; o registro valida a sequência). Nenhuma batida existente é alterada.
-- Só o intervalo muda: o corpo é o que está em produção em 2026-12-22.

DO $mig$
DECLARE
  v_name text;
  v_def text;
BEGIN
  FOREACH v_name IN ARRAY ARRAY['register_employee_time_record', 'get_employee_kiosk_roster'] LOOP
    SELECT pg_get_functiondef(p.oid) INTO STRICT v_def
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = v_name;

    IF position('interval ''14 hours''' IN v_def) > 0 THEN
      CONTINUE; -- já aplicada
    END IF;
    IF position('interval ''20 hours''' IN v_def) = 0 THEN
      RAISE EXCEPTION 'Janela de 20h não encontrada em %: revise a função antes de migrar.', v_name;
    END IF;
    EXECUTE replace(v_def, 'interval ''20 hours''', 'interval ''14 hours''');
  END LOOP;
END;
$mig$;
