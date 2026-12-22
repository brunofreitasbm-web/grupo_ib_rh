// Menu do painel administrativo: fonte única das abas (App.jsx monta o menu e
// valida por aqui a aba salva no navegador).

import {
  LayoutDashboard, Users, Calculator, Palmtree, FileSignature, Wallet, GraduationCap, Printer, ClipboardList,
  CalendarDays, FolderOpen, TrendingUp, AlertTriangle, Lock, CalendarCheck, FileText, Briefcase, Timer,
  Stethoscope, UserMinus, Scale, UserSearch, Settings, Bell,
} from 'lucide-react';
import { BRANDING } from './branding';
import { INTERNS_DASHBOARD_ENABLED } from './features';

// Seção "Geral": CLT, estágio e PJ juntos. Abre com todas as unidades.
export const HOME_TAB = 'equipe';
const showFinance = BRANDING.showFinanceModule ?? true;
export const GENERAL_NAV = [
  { id: 'equipe', label: 'Equipe', icon: Users },
  { id: 'apuracao', label: 'Apuração Mensal', icon: Calculator },
  { id: 'ferias', label: 'Férias', icon: Palmtree },
  { id: 'contratos', label: 'Contratos & Termos', icon: FileSignature },
  ...(showFinance ? [{ id: 'financeiro', label: 'Financeiro', icon: Wallet }] : []),
];

export const MODULE_NAV = {
  interns: [
    ...(INTERNS_DASHBOARD_ENABLED ? [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }] : []),
    { id: 'estagiarios', label: 'Estagiários', icon: GraduationCap },
    { id: 'documentos', label: 'Documentos', icon: Printer },
    { id: 'frequencia', label: 'Frequência', icon: ClipboardList },
    { id: 'escala', label: 'Escala', icon: CalendarDays },
    { id: 'admissional', label: 'Documentos Admissionais', icon: FolderOpen },
    { id: 'acompanhamento', label: 'Acompanhamento & Recesso', icon: TrendingUp },
    { id: 'ocorrencias', label: 'Abonos & Ocorrências', icon: AlertTriangle },
    { id: 'finalizacao', label: 'Desligamento / Rescisão', icon: Lock },
    { id: 'rh', label: 'Alertas & Pendências', icon: Bell },
  ],
  professionals: BRANDING.showProfessionalsModule ? [
    { id: 'pj_dashboard', label: 'Resumo PJ', icon: LayoutDashboard },
    { id: 'pj_profissionais', label: BRANDING.professionalLabels?.plural || 'Profissionais PJ', icon: Users },
    { id: 'pj_presenca', label: BRANDING.professionalLabels?.presence || 'Registro de Presença', icon: CalendarCheck },
    { id: 'pj_documentos', label: 'Contratos & Notas Fiscais', icon: FileText },
  ] : [],
  employees: BRANDING.showEmployeesModule ? [
    { id: 'clt_dashboard', label: 'Resumo CLT', icon: LayoutDashboard },
    { id: 'clt_funcionarios', label: BRANDING.employeeLabels?.plural || 'Funcionários CLT', icon: Briefcase },
    { id: 'clt_dossie', label: 'Documentos Admissionais', icon: FolderOpen },
    { id: 'clt_documentos', label: 'Contratos & Termos (CLT)', icon: FileText },
    { id: 'clt_ponto', label: BRANDING.employeeLabels?.timesheet || 'Ponto Eletrônico', icon: Timer },
    { id: 'clt_saude', label: 'Saúde Ocupacional', icon: Stethoscope },
    { id: 'clt_ocorrencias', label: 'Ocorrências', icon: AlertTriangle },
    { id: 'clt_encerramento', label: 'Desligamento / Rescisão', icon: UserMinus },
    { id: 'clt_alertas', label: 'Alertas & Pendências', icon: Bell },
  ] : [],
  freelance: BRANDING.showFreelanceModule ? [
    { id: 'freelance_freelancers', label: BRANDING.freelanceLabels?.plural || 'Freelancers', icon: Users },
    { id: 'freelance_trabalhos', label: BRANDING.freelanceLabels?.jobs || 'Trabalhos (OS)', icon: FileText },
    { id: 'freelance_conformidade', label: 'Conformidade', icon: Scale },
  ] : [],
};

export const SYSTEM_NAV = [
  ...(BRANDING.showTalentBankModule ? [{ id: 'banco_talentos', label: 'Banco de Talentos', icon: UserSearch }] : []),
  { id: 'configuracoes', label: 'Configurações', icon: Settings },
];

export const isGeneralTab = (tab) => GENERAL_NAV.some((t) => t.id === tab);

// Navegação salva no navegador → { module, tab }. Aba que não existe mais (ou de
// módulo desligado) cai na tela inicial.
export function restoreNav(saved) {
  const module = MODULE_NAV[saved?.module]?.length ? saved.module : 'interns';
  const known = [...GENERAL_NAV, ...SYSTEM_NAV, ...MODULE_NAV[module]].some((t) => t.id === saved?.tab);
  return { module, tab: known ? saved.tab : HOME_TAB };
}
