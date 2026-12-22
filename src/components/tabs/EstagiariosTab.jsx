import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useBackLayers } from '../../hooks/useBackHandler';
import useFocusPerson from '../../hooks/useFocusPerson';
import { Users, Plus, Pencil, Trash2, Save, X, Building2, Upload, Camera, RefreshCw, CheckCircle2, AlertCircle, ScanFace } from 'lucide-react';
import { checkBeforeValidation } from '../../utils/admissionDocs';
import { supabase } from '../../supabase';
import useInternPhotos from '../../hooks/useInternPhotos';
import { fetchInternBiometry, fetchInternBiometryIds, invalidateInternPhoto } from '../../utils/internBiometry';
import { createDebounced } from '../../utils/debounce';
import { mapInternFromDb, mapInternToDb, mapUnitFromDb, generateUsername, compressImage, canvasToDataUrl, IMAGE_PRESETS, getFriendlyDbErrorMessage, INTERN_SELECT_FIELDS } from '../../utils/mappings';
import { validateCPF } from '../../utils/helpers';
import { BRANDING } from '../../config/branding';
import { CourseSelect, InternshipTypeField } from '../CourseFields';
import { normalizeCourseValue, getInternshipTypeLabel } from '../../config/academicCourses';
import { getFaceDescriptor } from '../../utils/faceBiometrics';
import Skeleton from '../Skeleton';
import { toast } from 'sonner';
import { useStaffDiscOverlay } from '../../hooks/useStaffDisc';
import { useCandidateDiscByEmail } from '../../hooks/useCandidateDiscByEmail';
import StaffDiscCell from '../talent/StaffDiscCell';

export default function EstagiariosTab({ filterUnit, restrictedUnitIds = [], focus }) {
  const [interns, setInterns] = useState([]);
  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [photoVersion, setPhotoVersion] = useState(0);

  // Quando o workspace está travado numa única unidade (filterUnit !== 'all'),
  // todo novo/editado estagiário deve nascer preso a essa unidade.
  const defaultUnitId = useCallback(
    (fallbackUnits) => (filterUnit !== 'all' ? filterUnit : (fallbackUnits?.[0]?.id || '')),
    [filterUnit]
  );

  // CRUD States
  const [showManage, setShowManage] = useState(false);
  const [editingId, setEditingId] = useState(null);

  // State do Modal de Biometria POP-UP
  const [bioModalIntern, setBioModalIntern] = useState(null);
  const [isBioCameraActive, setIsBioCameraActive] = useState(false);
  const [bioPhoto, setBioPhoto] = useState('');
  const [bioDescriptor, setBioDescriptor] = useState('');
  const [isProcessingBio, setIsProcessingBio] = useState(false);
  const [bioStatusMsg, setBioStatusMsg] = useState('');

  // State do Pop-up de Processamento de Upload de Foto
  const [isBioUploadModalOpen, setIsBioUploadModalOpen] = useState(false);
  const [bioUploadStatus, setBioUploadStatus] = useState('processing'); // 'processing', 'success', 'error'
  const [bioUploadMsg, setBioUploadMsg] = useState('');

  // State da Varredura em Lote de Biometria
  const [onlyWithoutBio, setOnlyWithoutBio] = useState(false);
  const [isBatchScanOpen, setIsBatchScanOpen] = useState(false);
  const [batchScanRunning, setBatchScanRunning] = useState(false);

  // Botão/gesto voltar do celular: fecha a subtela mais interna (ver hooks/useBackHandler).
  useBackLayers([
    { active: isBatchScanOpen, back: () => { if (!batchScanRunning) setIsBatchScanOpen(false); } },
    { active: isBioUploadModalOpen, back: () => setIsBioUploadModalOpen(false) },
    { active: !!bioModalIntern, back: () => handleCloseBiometricsModal() },
    { active: showManage, back: () => resetForm() }
  ]);
  const [batchScanTotal, setBatchScanTotal] = useState(0);
  const [batchScanCurrent, setBatchScanCurrent] = useState(0);
  const [batchScanCurrentName, setBatchScanCurrentName] = useState('');
  const [batchScanResults, setBatchScanResults] = useState([]); // [{name, status:'ok'|'no_face'|'error'}]
  const [bioUploadTimeLeft, setBioUploadTimeLeft] = useState(20);

  const bioVideoRef = useRef(null);
  const bioStreamRef = useRef(null);

  const startBioCamera = async () => {
    try {
      setIsBioCameraActive(true);
      setBioStatusMsg('Ativando câmera...');
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
      bioStreamRef.current = stream;
      
      if (bioVideoRef.current) {
        bioVideoRef.current.srcObject = stream;
        bioVideoRef.current.play().catch(() => {});
      }
      setBioStatusMsg('Câmera ativa. Centralize seu rosto.');
    } catch (err) {
      console.error("Erro ao acessar câmera:", err);
      setIsBioCameraActive(false);
      toast.error("Não foi possível ativar a câmera. Verifique as permissões do seu navegador.");
    }
  };

  const stopBioCamera = () => {
    if (bioStreamRef.current) {
      bioStreamRef.current.getTracks().forEach(track => track.stop());
      bioStreamRef.current = null;
    }
    setIsBioCameraActive(false);
  };

  const handleOpenBiometricsModal = (intern) => {
    setBioModalIntern(intern);
    setBioPhoto(intern.photo || '');
    setBioDescriptor(intern.faceDescriptor || '');
    setBioStatusMsg('');
    setIsBioCameraActive(false);
    // Foto/descritor não vêm na lista: carrega sob demanda ao abrir o modal.
    if (intern.photo === undefined || intern.faceDescriptor === undefined) {
      fetchInternBiometry(intern.id).then((bio) => {
        if (!bio) return;
        setBioPhoto((p) => p || bio.photo || '');
        setBioDescriptor((d) => d || bio.faceDescriptor || '');
      });
    }
  };

  const handleCloseBiometricsModal = () => {
    stopBioCamera();
    setBioModalIntern(null);
    setBioPhoto('');
    setBioDescriptor('');
    setBioStatusMsg('');
  };

  const captureBioPhoto = async () => {
    if (!bioVideoRef.current) return;
    try {
      setIsProcessingBio(true);
      setBioStatusMsg('Processando imagem e extraindo assinatura biométrica...');
      const video = bioVideoRef.current;
      const vWidth = video.videoWidth || 640;
      const vHeight = video.videoHeight || 480;

      const canvas = document.createElement('canvas');
      canvas.width = vWidth;
      canvas.height = vHeight;
      const ctx = canvas.getContext('2d');
      // Inverte horizontalmente para foto espelhada idêntica ao preview
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, vWidth, vHeight);
      const base64 = canvasToDataUrl(canvas, IMAGE_PRESETS.selfie.quality);
      setBioPhoto(base64);

      const descriptor = await getFaceDescriptor(base64);
      if (descriptor && descriptor.length === 128) {
        setBioDescriptor(JSON.stringify(descriptor));
        setBioStatusMsg('✅ Rosto identificado! Assinatura biométrica gerada com sucesso.');
        toast.success('Assinatura biométrica extraída com sucesso!');
        stopBioCamera();
      } else {
        setBioDescriptor('');
        setBioStatusMsg('⚠️ Rosto não identificado com clareza. Tente aproximação ou iluminação direta.');
        toast.error('Nenhum rosto foi identificado na foto capturada.');
      }
    } catch (err) {
      console.error("Erro ao capturar foto:", err);
      setBioStatusMsg('Erro ao processar captura.');
    } finally {
      setIsProcessingBio(false);
    }
  };

  const handleBioFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsProcessingBio(true);
      setBioStatusMsg('Extraindo assinatura biométrica do arquivo...');
      const base64 = await compressImage(file, 400, 400, 0.8);
      setBioPhoto(base64);
      const descriptor = await getFaceDescriptor(base64);
      if (descriptor && descriptor.length === 128) {
        setBioDescriptor(JSON.stringify(descriptor));
        setBioStatusMsg('✅ Rosto identificado! Assinatura biométrica gerada com sucesso.');
        toast.success('Assinatura biométrica gerada da foto enviada!');
      } else {
        setBioDescriptor('');
        setBioStatusMsg('⚠️ Rosto não identificado na imagem enviada.');
        toast.error('Nenhum rosto foi identificado na foto enviada.');
      }
    } catch (err) {
      console.error("Erro ao processar imagem:", err);
      toast.error('Erro ao processar imagem.');
    } finally {
      setIsProcessingBio(false);
    }
  };

  const handleSaveBiometrics = async () => {
    if (!bioModalIntern) return;
    try {
      setIsProcessingBio(true);
      const { error } = await supabase
        .from('interns')
        .update({
          photo: bioPhoto || null,
          face_descriptor: bioDescriptor || null
        })
        .eq('id', bioModalIntern.id);

      if (error) throw error;
      toast.success('Biometria salva com sucesso!');
      invalidateInternPhoto(bioModalIntern.id);
      setPhotoVersion((v) => v + 1);
      handleCloseBiometricsModal();
      fetchData();
    } catch (err) {
      console.error("Erro ao salvar biometria:", err);
      toast.error("Erro ao salvar biometria: " + err.message);
    } finally {
      setIsProcessingBio(false);
    }
  };

  const handleClearBiometrics = async () => {
    if (!bioModalIntern) return;
    const ok = window.confirm("Deseja realmente remover a biometria facial deste estagiário?");
    if (!ok) return;
    try {
      setIsProcessingBio(true);
      const { error } = await supabase
        .from('interns')
        .update({ face_descriptor: null })
        .eq('id', bioModalIntern.id);
      if (error) throw error;
      toast.success('Biometria removida.');
      setBioDescriptor('');
      setBioStatusMsg('Biometria removida com sucesso.');
      fetchData();
    } catch (err) {
      toast.error('Erro ao remover biometria: ' + err.message);
    } finally {
      setIsProcessingBio(false);
    }
  };
  
  const [form, setForm] = useState({
    name: '', course: '', institution: '', internshipType: '', shift: 'Manhã',
    dailyHours: 6, unitId: '', active: true,
    startDate: new Date().toISOString().split('T')[0],
    endDate: new Date(Date.now() + 365 * 2 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    photo: '', cpf: '', email: '', rg: '', phone: '', address: '',
    bankName: '', bankAgency: '', bankAccount: '', pixKey: '',
    emergencyName: '', emergencyRelationship: 'Pais', emergencyPhone: '',
    allowance: 0, supervisorName: '', birthdate: '', faceDescriptor: '',
  });

  const fetchData = useCallback(async () => {
    try {
      const { data: internsData } = await supabase
        .from('interns')
        .select(INTERN_SELECT_FIELDS)
        .order('name', { ascending: true });
      // Consulta leve (só ids) para o selo "Biometria Ok", sem baixar o descritor.
      const bioIds = await fetchInternBiometryIds();

      const { data: unitsData } = await supabase
        .from('units')
        .select('*')
        .order('name', { ascending: true });

      if (internsData) setInterns(internsData.map((r) => ({ ...mapInternFromDb(r), hasBiometry: bioIds.has(r.id) })).filter(i => !restrictedUnitIds.includes(i.unitId)));
      if (unitsData) {
        const mappedUnits = unitsData.map(mapUnitFromDb).filter(u => !restrictedUnitIds.includes(u.id));
        setUnits(mappedUnits);
        // Inicializa unitId apenas se ainda não foi definido (sem dependência no callback)
        setForm(f => f.unitId ? f : { ...f, unitId: mappedUnits[0]?.id || '' });
      }
    } catch (err) {
      console.error('Erro ao carregar estagiários:', err);
    } finally {
      setLoading(false);
    }
  }, [restrictedUnitIds]);

  useEffect(() => {
    const onRealtimeChange = createDebounced(() => fetchData());
    fetchData();

    const internsChannel = supabase
      .channel('estagiarios-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'interns' }, onRealtimeChange)
      .subscribe();

    return () => {
      onRealtimeChange.cancel();
      supabase.removeChannel(internsChannel);
    };
  }, [fetchData]);

  // Workspace travado numa única unidade: mantém o formulário sempre preso a ela,
  // mesmo ao trocar de workspace com o formulário já aberto.
  useEffect(() => {
    if (filterUnit !== 'all') {
      setForm(f => (f.unitId === filterUnit ? f : { ...f, unitId: filterUnit }));
    }
  }, [filterUnit]);

  const resetForm = () => {
    setEditingId(null);
    setForm({
      name: '', course: '', institution: '', internshipType: '', shift: 'Manhã',
      dailyHours: 6, unitId: defaultUnitId(units), active: true,
      startDate: new Date().toISOString().split('T')[0],
      endDate: new Date(Date.now() + 365 * 2 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      photo: '', cpf: '', email: '', rg: '', phone: '', address: '',
      bankName: '', bankAgency: '', bankAccount: '', pixKey: '',
      emergencyName: '', emergencyRelationship: 'Pais', emergencyPhone: '',
      allowance: 0, supervisorName: '', birthdate: '', faceDescriptor: '',
    });
    setShowManage(false);
  };

  const handleEditIntern = (intern) => {
    setEditingId(intern.id);
    // Foto/descritor não vêm na lista: carrega sob demanda e completa o formulário.
    fetchInternBiometry(intern.id).then((bio) => {
      if (bio) setForm((f) => ({ ...f, photo: f.photo || bio.photo || '', faceDescriptor: f.faceDescriptor || bio.faceDescriptor || '' }));
    });
    setForm({
      name: intern.name || '',
      course: intern.course || '',
      institution: intern.institution || '',
      internshipType: intern.internshipType || '',
      shift: intern.shift || 'Manhã',
      dailyHours: intern.dailyHours || 6,
      unitId: intern.unitId || (filterUnit !== 'all' ? filterUnit : units[0]?.id) || '',
      active: intern.active !== false,
      startDate: intern.startDate || '',
      endDate: intern.endDate || '',
      photo: intern.photo, // undefined até carregar: não sobrescreve a foto no update
      cpf: intern.cpf || '',
      email: intern.email || '',
      rg: intern.rg || '',
      phone: intern.phone || '',
      address: intern.address || '',
      bankName: intern.bankName || '',
      bankAgency: intern.bankAgency || '',
      bankAccount: intern.bankAccount || '',
      pixKey: intern.pixKey || '',
      emergencyName: intern.emergencyName || '',
      emergencyRelationship: intern.emergencyRelationship || 'Pais',
      emergencyPhone: intern.emergencyPhone || '',
      allowance: intern.allowance || 0,
      supervisorName: intern.supervisorName || '',
      birthdate: intern.birthdate || '',
      faceDescriptor: intern.faceDescriptor, // idem
    });
    setShowManage(true);
  };

  useFocusPerson(focus, interns, handleEditIntern);

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsBioUploadModalOpen(true);
    setBioUploadStatus('processing');
    setBioUploadMsg('Compactando foto 3x4 e inicializando modelos neurais...');
    setBioUploadTimeLeft(20);

    let timeLeft = 20;
    const timerInterval = setInterval(() => {
      timeLeft -= 1;
      setBioUploadTimeLeft(timeLeft);
      if (timeLeft <= 0) {
        clearInterval(timerInterval);
      }
    }, 1000);

    const runExtraction = async (base64) => {
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => {
          reject(new Error('TIMEOUT'));
        }, 20000);
      });
      return Promise.race([
        getFaceDescriptor(base64),
        timeoutPromise
      ]);
    };

    try {
      const base64 = await compressImage(file, 200, 260, 0.7);
      setForm(f => ({ ...f, photo: base64 }));
      setBioUploadMsg('Analisando traços faciais na imagem (limite de 20s)...');
      
      const descriptor = await runExtraction(base64);
      clearInterval(timerInterval);

      if (descriptor && descriptor.length === 128) {
        const descriptorStr = JSON.stringify(descriptor);
        setForm(f => ({ 
          ...f, 
          faceDescriptor: descriptorStr,
          registrationStatus: 'biometria validada'
        }));
        setBioUploadStatus('success');
        setBioUploadMsg('✅ Biometria validada com sucesso! O rosto foi identificado e a assinatura biométrica foi anexada ao cadastro. O estagiário está isento de futuras validações presenciais.');

        // Atualizar banco imediatamente se for edição
        if (editingId) {
          try {
            await supabase
              .from('interns')
              .update({
                photo: base64,
                face_descriptor: descriptorStr,
                registration_status: 'biometria validada'
              })
              .eq('id', editingId);
            invalidateInternPhoto(editingId);
            setPhotoVersion((v) => v + 1);
          } catch (dbErr) {
            console.error("Erro ao persistir biometria no banco:", dbErr);
          }
        }
      } else {
        setBioUploadStatus('error');
        setBioUploadMsg('❌ Rosto não identificado na imagem. Certifique-se de usar uma foto bem iluminada, de frente e sem adereços que cubram o rosto.');
      }
    } catch (err) {
      clearInterval(timerInterval);
      console.error('Erro ao processar biometria:', err);
      setBioUploadStatus('error');
      if (err.message === 'TIMEOUT') {
        setBioUploadMsg('❌ Tempo limite de 20 segundos esgotado. A extração biométrica falhou.');
      } else {
        setBioUploadMsg('❌ Falha técnica ao decodificar a foto ou processar a detecção facial.');
      }
    }
  };

  const handleSaveIntern = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return toast.error('Nome completo é obrigatório.');
    if (!form.birthdate) return toast.error('Data de Nascimento é obrigatória.');
    if (form.cpf && !validateCPF(form.cpf)) return toast.error('CPF informado é inválido.');
    if (!form.course) return toast.error('Selecione o curso acadêmico na lista.');
    if (!form.internshipType) return toast.error('Informe se o estágio é obrigatório ou não obrigatório.');

    const payload = {
      ...form,
      name: form.name.trim(),
      course: normalizeCourseValue(form.course) || form.course.trim(),
      institution: form.institution.trim(),
      internshipType: form.internshipType,
      photo: form.photo,
      cpf: form.cpf.trim(),
      email: form.email.trim(),
      rg: form.rg.trim(),
      phone: form.phone.trim(),
      address: form.address.trim(),
      bankName: form.bankName.trim(),
      bankAgency: form.bankAgency.trim(),
      bankAccount: form.bankAccount.trim(),
      pixKey: form.pixKey.trim(),
      emergencyName: form.emergencyName.trim(),
      emergencyRelationship: form.emergencyRelationship,
      emergencyPhone: form.emergencyPhone.trim(),
      allowance: Number(form.allowance) || 0,
      supervisorName: form.supervisorName.trim(),
    };

    try {
      if (form.cpf) {
        const cleanCpf = form.cpf.replace(/\D/g, '');
        let formattedCpf = cleanCpf;
        if (cleanCpf.length === 11) {
          formattedCpf = `${cleanCpf.slice(0, 3)}.${cleanCpf.slice(3, 6)}.${cleanCpf.slice(6, 9)}-${cleanCpf.slice(9)}`;
        }
        const { data: existingCpfUsers, error: cpfError } = await supabase
          .from('interns')
          .select('id, name, cpf')
          .or(`cpf.eq.${cleanCpf},cpf.eq.${formattedCpf},cpf.eq.${form.cpf.trim()}`);
        if (cpfError) throw cpfError;
        const duplicate = existingCpfUsers?.find(intern => {
          const cleanDbCpf = (intern.cpf || '').replace(/\D/g, '');
          return cleanDbCpf === cleanCpf && intern.id !== editingId;
        });
        if (duplicate) {
          toast.error(`Duplicidade de Cadastro: Já existe um estagiário cadastrado com este CPF (${duplicate.name}).`);
          return;
        }
      }

      if (editingId) {
        const dbPayload = mapInternToDb(payload);
        delete dbPayload.last_report_date;
        delete dbPayload.recess_days_taken;
        delete dbPayload.semestral_reports;
        delete dbPayload.contract_termination;

        const { error } = await supabase
          .from('interns')
          .update(dbPayload)
          .eq('id', editingId);
        if (error) throw error;
        invalidateInternPhoto(editingId);
        setPhotoVersion((v) => v + 1);
        toast.success('Estagiário atualizado com sucesso!');
      } else {
        const email = payload.email || `${generateUsername(payload.name)}@${BRANDING.fallbackInternEmailDomain}`;
        const createResult = await supabase.rpc('create_intern_user', {
          p_email: email,
          p_password: '0000',
          p_name: payload.name,
          p_course: payload.course,
          p_institution: payload.institution,
          p_shift: payload.shift,
          p_daily_hours: payload.dailyHours,
          p_unit_id: payload.unitId,
          p_start_date: payload.startDate,
          p_end_date: payload.endDate,
          p_photo: payload.photo || null,
          p_cpf: payload.cpf || null,
          p_rg: payload.rg || null,
          p_phone: payload.phone || null,
          p_address: payload.address || null,
          p_bank_name: payload.bankName || null,
          p_bank_agency: payload.bankAgency || null,
          p_bank_account: payload.bankAccount || null,
          p_pix_key: payload.pixKey || null,
          p_emergency_name: payload.emergencyName || null,
          p_emergency_relationship: payload.emergencyRelationship || 'Pais',
          p_emergency_phone: payload.emergencyPhone || null,
          p_allowance: Number(payload.allowance) || 0,
          p_supervisor_name: payload.supervisorName || null,
          p_registration_status: 'validated',
          p_documents: {},
          p_birthdate: payload.birthdate || null,
          p_face_descriptor: payload.faceDescriptor || null
        });

        if (createResult.error) {
          console.warn("Tentando fallback de criação...", createResult.error);
          const fallbackResult = await supabase.rpc('create_intern_user', {
            p_email: email,
            p_password: '0000',
            p_name: payload.name,
            p_course: payload.course,
            p_institution: payload.institution,
            p_shift: payload.shift,
            p_daily_hours: payload.dailyHours,
            p_unit_id: payload.unitId,
            p_start_date: payload.startDate,
            p_end_date: payload.endDate,
            p_photo: payload.photo || null,
            p_cpf: payload.cpf || null,
            p_rg: payload.rg || null,
            p_phone: payload.phone || null,
            p_address: payload.address || null,
            p_bank_name: payload.bankName || null,
            p_bank_agency: payload.bankAgency || null,
            p_bank_account: payload.bankAccount || null,
            p_pix_key: payload.pixKey || null,
            p_emergency_name: payload.emergencyName || null,
            p_emergency_relationship: payload.emergencyRelationship || 'Pais',
            p_emergency_phone: payload.emergencyPhone || null,
            p_allowance: Number(payload.allowance) || 0
          });
          if (fallbackResult.error) throw fallbackResult.error;
          const newId = fallbackResult.data;
          if (newId) {
            const { error: updateError } = await supabase.from('interns').update({
              supervisor_name: payload.supervisorName,
              birthdate: payload.birthdate || null,
              face_descriptor: payload.faceDescriptor || null,
              internship_type: payload.internshipType || null
            }).eq('id', newId);
            if (updateError) {
              console.error('Erro ao gravar dados complementares do estagiário:', updateError);
              toast.error('Estagiário criado, mas não foi possível salvar a data de nascimento: ' + getFriendlyDbErrorMessage(updateError));
            }
          }
        } else {
          const newId = createResult.data;
          if (newId && (payload.supervisorName || payload.birthdate || payload.faceDescriptor || payload.internshipType)) {
            const { error: updateError } = await supabase.from('interns').update({
              supervisor_name: payload.supervisorName,
              birthdate: payload.birthdate || null,
              face_descriptor: payload.faceDescriptor || null,
              internship_type: payload.internshipType || null
            }).eq('id', newId);
            if (updateError) {
              console.error('Erro ao gravar dados complementares do estagiário:', updateError);
              toast.error('Estagiário criado, mas não foi possível salvar a data de nascimento: ' + getFriendlyDbErrorMessage(updateError));
            }
          }
        }
        toast.success('Estagiário criado com sucesso!');
      }
      resetForm();
      fetchData();
    } catch (error) {
      console.error('Erro ao salvar estagiário:', error);
      toast.error('Erro ao salvar estagiário: ' + getFriendlyDbErrorMessage(error));
    }
  };

  const handleDeleteIntern = async (intern) => {
    const ok = window.confirm(
      `Excluir o estagiário "${intern.name}"?\n\n` +
      `Os registros de ponto já feitos serão mantidos no histórico. Esta ação não pode ser desfeita.`
    );
    if (!ok) return;
    try {
      const { error } = await supabase.rpc('delete_intern_user', {
        p_intern_id: intern.id
      });
      if (error) throw error;
      toast.success('Estagiário excluído com sucesso!');
      resetForm();
      fetchData();
    } catch (error) {
      console.error('Erro ao excluir estagiário:', error);
      toast.error('Erro ao excluir estagiário.');
    }
  };

  const handleApproveRegistration = async (internId) => {
    try {
      const check = await checkBeforeValidation('estagio', { id: internId });
      if (check.error) { toast.error(check.error, { duration: 12000 }); return; }
      if (!window.confirm(`Deseja realmente aprovar e validar o recadastro deste estagiário?${check.warning}`)) return;
      const { error } = await supabase
        .from('interns')
        .update({ registration_status: 'validated' })
        .eq('id', internId);
      if (error) throw error;
      toast.success("Cadastro validado com sucesso!");
      fetchData();
    } catch (err) {
      console.error("Erro ao aprovar cadastro:", err);
      toast.error("Erro ao validar cadastro: " + err.message);
    }
  };

  // ============================================================
  // VARREDURA EM LOTE — Extração biométrica de todas as fotos
  // ============================================================
  const handleBatchBioScan = async () => {
    // Alvo: estagiários com foto 3x4 mas sem face_descriptor ainda.
    // A lista não traz photo: busca só os pendentes, sob demanda (clique do gestor).
    let targets = [];
    try {
      const { data: pending, error: pendingError } = await supabase
        .from('interns')
        .select('id, name, photo')
        .is('face_descriptor', null)
        .not('photo', 'is', null);
      if (pendingError) throw pendingError;
      const allowedIds = new Set(interns.map(i => i.id));
      targets = (pending || []).filter(i => i.photo && allowedIds.has(i.id));
    } catch (err) {
      toast.error('Erro ao buscar estagiários pendentes: ' + err.message);
      return;
    }
    if (targets.length === 0) {
      toast.info('Nenhum estagiário pendente de extração biométrica.');
      return;
    }

    setIsBatchScanOpen(true);
    setBatchScanRunning(true);
    setBatchScanTotal(targets.length);
    setBatchScanCurrent(0);
    setBatchScanResults([]);

    const results = [];

    for (let i = 0; i < targets.length; i++) {
      const intern = targets[i];
      setBatchScanCurrent(i + 1);
      setBatchScanCurrentName(intern.name);

      try {
        // Timeout de 25s por estagiário
        const descriptorPromise = getFaceDescriptor(intern.photo);
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('TIMEOUT')), 25000)
        );
        const descriptor = await Promise.race([descriptorPromise, timeoutPromise]);

        if (descriptor && descriptor.length === 128) {
          const descriptorStr = JSON.stringify(Array.from(descriptor));
          const { error } = await supabase
            .from('interns')
            .update({
              face_descriptor: descriptorStr,
              registration_status: 'biometria ok'
            })
            .eq('id', intern.id);

          if (error) throw error;
          results.push({ name: intern.name, status: 'ok' });
        } else {
          results.push({ name: intern.name, status: 'no_face' });
        }
      } catch (err) {
        const isTimeout = err.message === 'TIMEOUT';
        results.push({ name: intern.name, status: isTimeout ? 'timeout' : 'error' });
        console.warn(`Erro na varredura de ${intern.name}:`, err.message);
      }

      setBatchScanResults([...results]);
    }

    setBatchScanRunning(false);
    fetchData(); // Recarrega a lista com os status atualizados

    const successCount = results.filter(r => r.status === 'ok').length;
    toast.success(`Varredura concluída: ${successCount} de ${targets.length} biometria(s) extraída(s) com sucesso.`);
  };

  const hasBio = (i) => !!i.hasBiometry;
  const unitInterns = useMemo(
    () => interns.filter(i => filterUnit === 'all' || i.unitId === filterUnit),
    [interns, filterUnit]
  );
  const withoutBioCount = useMemo(() => unitInterns.filter(i => i.active !== false && !hasBio(i)).length, [unitInterns]);
  const filteredInterns = useMemo(
    () => (onlyWithoutBio ? unitInterns.filter(i => !hasBio(i)) : unitInterns),
    [unitInterns, onlyWithoutBio]
  );
  const unitName = (id) => units.find(u => u.id === id)?.name || '—';

  // Fotos (avatar) carregadas sob demanda, com cache; refaz após editar foto/biometria.
  const filteredInternIdsForPhotos = useMemo(() => filteredInterns.map(i => i.id), [filteredInterns]);
  const internPhotos = useInternPhotos(filteredInternIdsForPhotos, photoVersion);

  const internIds = useMemo(
    () => (BRANDING.showStaffDiscAssessment !== false ? filteredInterns.map((i) => i.id) : []),
    [filteredInterns]
  );
  const internEmails = useMemo(
    () => (BRANDING.showStaffDiscAssessment !== false ? filteredInterns.map((i) => i.email) : []),
    [filteredInterns]
  );
  const { tokensById: discTokensById, assessmentsById: discAssessmentsById, reload: reloadDisc } = useStaffDiscOverlay('intern', internIds);
  const candidateDiscByEmail = useCandidateDiscByEmail(internEmails);

  if (loading) {
    return (
      <div className="bg-white rounded-xl shadow-md p-6">
        <Skeleton className="h-8 w-48 mb-6" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map(i => (
            <div key={i} className="border rounded-xl p-4 h-32 flex flex-col gap-3">
              <div className="flex gap-3">
                <Skeleton className="w-12 h-16 shrink-0 rounded-lg" />
                <div className="w-full space-y-2">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl shadow-md overflow-hidden transition-all hover:shadow-lg duration-300 border border-slate-100">
      <div className="p-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-gray-700 flex items-center gap-2">
          <Users size={20} className="text-blue-600" /> Gestão de Estagiários
        </h2>
        {!showManage && (
          <div className="flex items-center gap-2">
            <button
              onClick={handleBatchBioScan}
              disabled={batchScanRunning}
              className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-semibold py-1.5 px-3 rounded-lg text-xs transition-colors inline-flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
              title="Extrair biometria de todos os estagiários com foto mas sem biodados"
            >
              <ScanFace size={14} /> Varredura em Lote
            </button>
            <button
              onClick={() => setShowManage(true)}
              className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs transition-colors inline-flex items-center gap-1"
            >
              <Plus size={14} /> Novo Estagiário
            </button>
          </div>
        )}
      </div>

      <div className="p-4 space-y-6">
        {showManage ? (
          <form onSubmit={handleSaveIntern} className="bg-slate-50 rounded-xl p-5 border border-slate-200 animate-fade-in space-y-4">
            <div className="flex justify-between items-center border-b pb-2.5">
              <h3 className="text-sm font-bold text-gray-800 flex items-center gap-1.5">
                <Building2 size={16} className="text-slate-500" /> 
                {editingId ? 'Editar Perfil de Estagiário' : 'Cadastrar Novo Estagiário'}
              </h3>
              <button
                type="button"
                onClick={resetForm}
                className="text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="space-y-1">
                <label className="font-semibold text-gray-700">Nome Completo *</label>
                <input
                  type="text"
                  required
                  placeholder="Nome do estagiário"
                  className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  value={form.name}
                  onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-gray-700">Curso Acadêmico *</label>
                <CourseSelect
                  required
                  value={form.course}
                  onChange={value => setForm(f => ({ ...f, course: value }))}
                  className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-gray-700">Instituição de Ensino (IES)</label>
                <input
                  type="text"
                  placeholder="Ex: UFPA"
                  className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  value={form.institution}
                  onChange={e => setForm(f => ({ ...f, institution: e.target.value }))}
                />
              </div>

              <div className="space-y-1 md:col-span-3">
                <label className="font-semibold text-gray-700">Tipo de Estágio *</label>
                <InternshipTypeField
                  value={form.internshipType}
                  onChange={value => setForm(f => ({ ...f, internshipType: value }))}
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-gray-700">Turno de Trabalho</label>
                <select
                  className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white"
                  value={form.shift}
                  onChange={e => setForm(f => ({ ...f, shift: e.target.value }))}
                >
                  <option>Manhã</option>
                  <option>Tarde</option>
                  <option>Noite</option>
                  <option>Integral</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-gray-700">Carga Horária Diária (horas)</label>
                <input
                  type="number"
                  min="1"
                  max="12"
                  className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  value={form.dailyHours}
                  onChange={e => setForm(f => ({ ...f, dailyHours: Number(e.target.value) }))}
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-gray-700">Unidade Recomendada</label>
                {filterUnit !== 'all' ? (
                  <div className="w-full border rounded-lg p-2 bg-gray-100 text-gray-500">
                    {unitName(filterUnit)} <span className="text-gray-400">(fixo)</span>
                  </div>
                ) : (
                  <select
                    className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white"
                    value={form.unitId}
                    onChange={e => setForm(f => ({ ...f, unitId: e.target.value }))}
                  >
                    {units.map(u => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-gray-700">Início do Estágio *</label>
                <input
                  type="date"
                  required
                  className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  value={form.startDate}
                  onChange={e => setForm(f => ({ ...f, startDate: e.target.value }))}
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-gray-700">Fim do Contrato (Previsão)</label>
                <input
                  type="date"
                  className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  value={form.endDate}
                  onChange={e => setForm(f => ({ ...f, endDate: e.target.value }))}
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-gray-700">Bolsa / Auxílio Mensal (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  value={form.allowance}
                  onChange={e => setForm(f => ({ ...f, allowance: Number(e.target.value) }))}
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-gray-700">Supervisor Responsável</label>
                <input
                  type="text"
                  placeholder="Nome do Supervisor"
                  className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  value={form.supervisorName}
                  onChange={e => setForm(f => ({ ...f, supervisorName: e.target.value }))}
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-gray-700">CPF</label>
                <input
                  type="text"
                  placeholder="Ex: 000.000.000-00"
                  className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  value={form.cpf}
                  onChange={e => {
                    const val = e.target.value;
                    const isValid = validateCPF(val);
                    setForm(f => ({
                      ...f,
                      cpf: val,
                      pixKey: isValid ? val : f.pixKey
                    }));
                  }}
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-gray-700">E-mail de Login/Contato *</label>
                <input
                  type="email"
                  required
                  placeholder="Email"
                  disabled={!!editingId}
                  className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-500 focus:outline-none disabled:bg-gray-100 disabled:text-gray-400"
                  value={form.email}
                  onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-gray-700">Data de Nascimento *</label>
                <input
                  type="date"
                  required
                  className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  value={form.birthdate}
                  onChange={e => setForm(f => ({ ...f, birthdate: e.target.value }))}
                />
              </div>
            </div>

            <div className="border-t pt-3 flex flex-wrap gap-4 items-center justify-between">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="active"
                  className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                  checked={form.active}
                  onChange={e => setForm(f => ({ ...f, active: e.target.checked }))}
                />
                <label htmlFor="active" className="text-xs font-semibold text-gray-700">
                  Estagiário ativo e autorizado a registrar frequência
                </label>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 bg-white border rounded-lg px-3 py-1.5 text-xs text-gray-600 relative overflow-hidden cursor-pointer hover:bg-gray-50">
                  <Upload size={14} /> Upload Foto 3x4
                  <input
                    type="file"
                    accept="image/*"
                    className="absolute inset-0 opacity-0 cursor-pointer"
                    onChange={handlePhotoUpload}
                  />
                </div>
                {form.photo && (
                  <div className="w-9 h-9 rounded-lg overflow-hidden border border-slate-200 shadow-sm relative group">
                    <img src={form.photo} alt="Preview" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setForm(f => ({ ...f, photo: '' }))}
                      className="absolute inset-0 bg-black/50 text-white items-center justify-center hidden group-hover:flex text-[9px] font-bold"
                    >
                      Remover
                    </button>
                  </div>
                )}
              </div>
            </div>
            {form.registrationStatus === 'biometria validada' && (
              <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full border border-emerald-300">
                <CheckCircle2 size={10} /> Biometria Validada — Isento de Validação Presencial
              </span>
            )}

            <div className="flex justify-end gap-3.5 border-t pt-3.5">
              <button
                type="button"
                onClick={resetForm}
                className="px-4 py-2 border rounded-lg text-xs font-semibold hover:bg-gray-100 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-4 rounded-lg text-xs transition-colors inline-flex items-center gap-1"
              >
                <Save size={14} /> Salvar Alterações
              </button>
            </div>
          </form>
        ) : null}

        {withoutBioCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800">
            <span>
              <strong>{withoutBioCount}</strong> estagiário(s) sem biometria facial salva. A referência é gerada na hora
              a partir da foto 3x4 e pode falhar no ponto. Refaça pela câmera (botão "Biometria" do cartão).
            </span>
            <button
              type="button"
              onClick={() => setOnlyWithoutBio(v => !v)}
              className="rounded-lg border border-amber-400 bg-white px-2 py-1 font-semibold hover:bg-amber-100"
            >
              {onlyWithoutBio ? 'Mostrar todos' : 'Mostrar só sem biometria'}
            </button>
          </div>
        )}

        {/* Interns List */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredInterns.length === 0 ? (
            <div className="col-span-full p-8 text-center text-gray-400 italic">
              Nenhum estagiário cadastrado nesta unidade.
            </div>
          ) : (
            filteredInterns.map((intern) => (
              <div
                key={intern.id}
                className={`border rounded-xl p-4 flex flex-col justify-between transition-all duration-300 relative ${
                  intern.active === false 
                    ? 'bg-slate-50 border-slate-200 opacity-60' 
                    : 'bg-white border-slate-100 hover:shadow-md'
                }`}
              >
                {/* Status Badges */}
                <div className="absolute top-4 right-4 flex flex-col gap-1 items-end">
                  <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                    intern.active !== false ? 'bg-green-100 text-green-700' : 'bg-slate-200 text-slate-600'
                  }`}>
                    {intern.active !== false ? 'Ativo' : 'Inativo'}
                  </span>
                  {intern.registrationStatus === 'pending_validation' && (
                    <button
                      onClick={() => handleApproveRegistration(intern.id)}
                      className="text-[8px] bg-amber-100 text-amber-700 font-extrabold px-1.5 py-0.5 rounded-full hover:bg-amber-200 transition-colors flex items-center gap-0.5 shadow-sm border border-amber-200"
                      title="Clique para aprovar o recadastro feito pelo estagiário"
                    >
                      ⚠️ Validar Recadastro
                    </button>
                  )}
                </div>

                <div className="flex gap-3">
                  <div className="w-12 h-16 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center">
                    {internPhotos[intern.id] ? (
                      <img src={internPhotos[intern.id]} alt={intern.name} className="w-full h-full object-cover" />
                    ) : (
                      <Users size={20} className="text-slate-400" />
                    )}
                  </div>

                  <div className="space-y-1 pr-14">
                    <h3 className="text-xs font-bold text-gray-800 line-clamp-1">{intern.name}</h3>
                    <p className="text-[10px] text-gray-500 leading-none">{intern.course || 'Sem curso'} • {intern.institution || 'Sem IES'}</p>
                    {intern.internshipType && (
                      <p className="text-[10px] text-slate-400 leading-none mt-0.5">
                        Estágio {getInternshipTypeLabel(intern.internshipType).toLowerCase()}
                      </p>
                    )}
                    <p className="text-[9px] text-indigo-600 font-semibold">{unitName(intern.unitId)}</p>
                    <p className="text-[9px] text-slate-500 font-medium">Turno: {intern.shift} ({intern.dailyHours}h/dia)</p>
                  </div>
                </div>

                <div className="border-t mt-3 pt-2.5 flex justify-between items-center text-[10px]">
                  <div className="text-gray-500">
                    <p>Início: {intern.startDate ? new Date(intern.startDate).toLocaleDateString('pt-BR') : '—'}</p>
                    <p>Bolsa: {intern.allowance ? intern.allowance.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'R$ 0,00'}</p>
                  </div>

                  <div className="flex items-center gap-1">
                    {BRANDING.showStaffDiscAssessment !== false && (
                      <StaffDiscCell
                        subjectType="intern"
                        subjectId={intern.id}
                        name={intern.name}
                        email={intern.email}
                        phone={intern.phone}
                        token={discTokensById[intern.id]}
                        assessment={discAssessmentsById[intern.id]}
                        candidateMatch={candidateDiscByEmail[(intern.email || '').toLowerCase()]}
                        onSent={reloadDisc}
                      />
                    )}
                    <button
                      onClick={() => handleOpenBiometricsModal(intern)}
                      className={`px-2 py-1 text-[10px] font-bold rounded-lg transition-all flex items-center gap-1 border shadow-2xs ${
                        intern.hasBiometry
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100'
                          : 'bg-purple-50 text-purple-700 border-purple-300 hover:bg-purple-100'
                      }`}
                      title="Cadastrar / Editar Biometria Facial"
                    >
                      <ScanFace size={13} />
                      <span>{intern.hasBiometry ? 'Biometria Ok' : 'Biometria'}</span>
                    </button>
                    <button
                      onClick={() => handleEditIntern(intern)}
                      className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors border border-transparent hover:border-blue-200"
                      title="Editar"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      onClick={() => handleDeleteIntern(intern)}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors border border-transparent hover:border-red-200"
                      title="Excluir"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* MODAL POP-UP DE BIOMETRIA */}
      {bioModalIntern && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-100 flex flex-col">
            {/* Header */}
            <div className="bg-slate-900 text-white p-4 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <ScanFace className="text-blue-400" size={20} />
                <div>
                  <h3 className="text-sm font-bold leading-tight">Cadastro de Biometria Facial</h3>
                  <p className="text-[11px] text-slate-300 font-medium">{bioModalIntern.name}</p>
                </div>
              </div>
              <button
                onClick={handleCloseBiometricsModal}
                className="text-slate-400 hover:text-white transition-colors p-1"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              {/* Status Badge */}
              <div className="flex items-center justify-between bg-slate-50 p-2.5 rounded-xl border border-slate-200 text-xs">
                <span className="font-semibold text-slate-700">Status Biométrico:</span>
                {bioDescriptor && bioDescriptor !== '[]' ? (
                  <span className="bg-emerald-100 text-emerald-800 font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1 text-[10px]">
                    <CheckCircle2 size={12} /> Assinatura Ativa (128-d)
                  </span>
                ) : (
                  <span className="bg-amber-100 text-amber-800 font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1 text-[10px]">
                    <AlertCircle size={12} /> Sem Biometria Cadastrada
                  </span>
                )}
              </div>

              {/* View Area: Camera or Captured Photo */}
              <div className="relative w-full aspect-square bg-slate-900 rounded-xl overflow-hidden flex items-center justify-center border border-slate-800 shadow-inner group">
                {isBioCameraActive ? (
                  <>
                    <video
                      ref={(node) => {
                        bioVideoRef.current = node;
                        if (node && bioStreamRef.current && node.srcObject !== bioStreamRef.current) {
                          node.srcObject = bioStreamRef.current;
                          node.play().catch(() => {});
                        }
                      }}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover transform -scale-x-100"
                    />
                    {/* Moldura do Scanner de Rosto */}
                    <div className="absolute inset-8 border-2 border-blue-400/70 border-dashed rounded-full pointer-events-none flex items-center justify-center">
                      <div className="w-full h-0.5 bg-blue-500/50 animate-pulse"></div>
                    </div>
                    <span className="absolute top-2 left-2 bg-red-600 text-white text-[9px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" /> Ao Vivo
                    </span>
                  </>
                ) : bioPhoto ? (
                  <img src={bioPhoto} alt="Biometria Preview" className="w-full h-full object-cover" />
                ) : (
                  <div className="text-center p-6 text-slate-400 space-y-2">
                    <ScanFace size={48} className="mx-auto text-slate-500 opacity-60" />
                    <p className="text-xs font-semibold text-slate-300">Nenhuma foto capturada.</p>
                    <p className="text-[10px] text-slate-400">Ative a câmera ou envie um arquivo para extrair a biometria.</p>
                  </div>
                )}

                {isProcessingBio && (
                  <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-xs flex flex-col items-center justify-center text-white gap-2 p-4 text-center">
                    <RefreshCw size={28} className="animate-spin text-blue-400" />
                    <span className="text-xs font-semibold">Processando biometria facial...</span>
                  </div>
                )}
              </div>

              {/* Feedback Message */}
              {bioStatusMsg && (
                <div className={`p-2.5 rounded-lg text-[11px] font-semibold border ${
                  bioStatusMsg.includes('✅') 
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                    : bioStatusMsg.includes('⚠️')
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-blue-50 text-blue-800 border-blue-200'
                }`}>
                  {bioStatusMsg}
                </div>
              )}

              {/* Controls */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                {isBioCameraActive ? (
                  <button
                    type="button"
                    onClick={captureBioPhoto}
                    disabled={isProcessingBio}
                    className="col-span-2 bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-colors shadow-sm cursor-pointer"
                  >
                    <Camera size={16} /> Capturar Foto & Extrair Biometria
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={startBioCamera}
                      disabled={isProcessingBio}
                      className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-colors shadow-sm cursor-pointer"
                    >
                      <Camera size={15} /> Ativar Câmera
                    </button>

                    <label className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer transition-colors border border-slate-200">
                      <Upload size={15} /> Upload Foto 3x4
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleBioFileUpload}
                        disabled={isProcessingBio}
                      />
                    </label>
                  </>
                )}
              </div>

              {bioDescriptor && bioDescriptor !== '[]' && !isBioCameraActive && (
                <button
                  type="button"
                  onClick={handleClearBiometrics}
                  disabled={isProcessingBio}
                  className="w-full text-red-600 hover:text-red-700 hover:bg-red-50 font-semibold py-1.5 px-3 rounded-lg text-xs flex items-center justify-center gap-1 transition-colors border border-red-200 cursor-pointer"
                >
                  <Trash2 size={13} /> Remover Biometria do Cadastro
                </button>
              )}
            </div>

            {/* Footer */}
            <div className="bg-slate-50 border-t p-3.5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={handleCloseBiometricsModal}
                className="px-4 py-2 border rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveBiometrics}
                disabled={isProcessingBio || !bioPhoto}
                className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold py-2 px-4 rounded-lg text-xs flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
              >
                <Save size={14} /> Salvar Biometria
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE PROCESSAMENTO DE BIOMETRIA DE UPLOAD DE FOTO (3x4) */}
      {isBioUploadModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full overflow-hidden border border-slate-100 flex flex-col p-6 space-y-4 animate-fade-in">
            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5 border-b pb-2">
              <ScanFace size={16} className="text-indigo-600 animate-pulse" /> Extração Biométrica Facial
            </h3>
            
            <div className="py-4 flex flex-col items-center justify-center text-center space-y-3">
              {bioUploadStatus === 'processing' && (
                <>
                  <div className="relative flex items-center justify-center">
                    <RefreshCw size={36} className="animate-spin text-indigo-600" />
                    <span className="absolute text-[10px] font-black text-indigo-700">{bioUploadTimeLeft}s</span>
                  </div>
                  <p className="text-xs font-semibold text-slate-600 leading-normal">{bioUploadMsg}</p>
                </>
              )}

              {bioUploadStatus === 'success' && (
                <>
                  <div className="bg-emerald-100 p-3 rounded-full text-emerald-600">
                    <CheckCircle2 size={36} />
                  </div>
                  <p className="text-xs font-semibold text-slate-700 leading-relaxed">{bioUploadMsg}</p>
                </>
              )}

              {bioUploadStatus === 'error' && (
                <>
                  <div className="bg-rose-100 p-3 rounded-full text-rose-600">
                    <AlertCircle size={36} />
                  </div>
                  <p className="text-xs font-semibold text-slate-700 leading-relaxed">{bioUploadMsg}</p>
                </>
              )}
            </div>

            <div className="flex justify-end pt-2 border-t">
              <button
                type="button"
                onClick={() => setIsBioUploadModalOpen(false)}
                disabled={bioUploadStatus === 'processing'}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg text-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {bioUploadStatus === 'processing' ? 'Aguardando...' : 'Fechar'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MODAL DE VARREDURA EM LOTE */}
      {isBatchScanOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-100 flex flex-col overflow-hidden">
            {/* Header */}
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ScanFace size={20} className="text-indigo-400" />
                <div>
                  <p className="text-sm font-bold">Varredura Biométrica em Lote</p>
                  <p className="text-[10px] text-slate-400">Extração de biodados faciais de todas as fotos 3x4</p>
                </div>
              </div>
              {!batchScanRunning && (
                <button
                  onClick={() => setIsBatchScanOpen(false)}
                  className="text-slate-400 hover:text-white transition-colors"
                >
                  <X size={18} />
                </button>
              )}
            </div>

            {/* Progress bar */}
            {batchScanRunning && (
              <div className="px-5 pt-4 pb-2">
                <div className="flex justify-between text-[10px] text-slate-500 mb-1">
                  <span className="font-semibold truncate max-w-[70%]">Processando: {batchScanCurrentName}</span>
                  <span>{batchScanCurrent} / {batchScanTotal}</span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-indigo-500 h-2 rounded-full transition-all duration-500"
                    style={{ width: `${batchScanTotal > 0 ? (batchScanCurrent / batchScanTotal) * 100 : 0}%` }}
                  />
                </div>
                <p className="text-[10px] text-indigo-600 mt-1.5 font-semibold flex items-center gap-1">
                  <RefreshCw size={10} className="animate-spin" /> Aguarde, processando estagi&aacute;rios...
                </p>
              </div>
            )}

            {!batchScanRunning && batchScanResults.length > 0 && (
              <div className="px-5 pt-3 pb-1">
                <div className="flex gap-3 text-xs font-bold">
                  <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    ✅ {batchScanResults.filter(r => r.status === 'ok').length} validados
                  </span>
                  <span className="text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                    ⚠️ {batchScanResults.filter(r => r.status === 'no_face').length} sem rosto
                  </span>
                  <span className="text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                    ❌ {batchScanResults.filter(r => r.status === 'error' || r.status === 'timeout').length} falha
                  </span>
                </div>
              </div>
            )}

            {/* Results list */}
            <div className="flex-1 overflow-y-auto max-h-72 px-5 py-3 space-y-1.5">
              {batchScanResults.length === 0 && batchScanRunning && (
                <p className="text-xs text-slate-400 italic text-center py-4">Iniciando análise...</p>
              )}
              {batchScanResults.map((r, idx) => (
                <div key={idx} className="flex items-center justify-between text-xs border border-slate-100 rounded-lg px-3 py-2 bg-slate-50">
                  <span className="font-medium text-slate-700 truncate max-w-[70%]">{r.name}</span>
                  {r.status === 'ok' && (
                    <span className="flex items-center gap-1 text-emerald-700 font-bold text-[10px]">
                      <CheckCircle2 size={12} /> Biometria OK
                    </span>
                  )}
                  {r.status === 'no_face' && (
                    <span className="flex items-center gap-1 text-amber-700 font-bold text-[10px]">
                      <AlertCircle size={12} /> Rosto não detectado
                    </span>
                  )}
                  {r.status === 'timeout' && (
                    <span className="flex items-center gap-1 text-rose-600 font-bold text-[10px]">
                      <AlertCircle size={12} /> Tempo esgotado
                    </span>
                  )}
                  {r.status === 'error' && (
                    <span className="flex items-center gap-1 text-rose-600 font-bold text-[10px]">
                      <AlertCircle size={12} /> Erro
                    </span>
                  )}
                </div>
              ))}
            </div>

            <div className="px-5 py-3 border-t flex justify-end">
              <button
                type="button"
                disabled={batchScanRunning}
                onClick={() => setIsBatchScanOpen(false)}
                className="px-5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg text-xs transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {batchScanRunning ? 'Processando...' : 'Fechar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
