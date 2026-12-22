// Níveis de adaptação avaliados pelo RH no Dashboard.

// Quem é avaliado. Atenção jurídica: avaliar uniforme, comportamento e horário
// de PJ pode ser lido como subordinação (indício de vínculo de emprego). Para
// desligar o PJ, basta tirar 'pj' desta lista.
export const ADAPTATION_TYPES = ['clt', 'estagio', 'pj'];

export const ADAPTATION_ITEMS = [
  { key: 'organizacao', label: 'Organização' },
  { key: 'comportamento', label: 'Comportamento' },
  { key: 'uniforme', label: 'Uniforme' },
  { key: 'cursos', label: 'Cursos' },
  { key: 'horarios', label: 'Horários' },
];

export const ADAPTATION_LEVELS = {
  verde: { label: 'Verde', badge: 'bg-emerald-100 text-emerald-800', solid: 'bg-emerald-600 text-white border-emerald-600' },
  amarelo: { label: 'Amarelo', badge: 'bg-amber-100 text-amber-800', solid: 'bg-amber-400 text-amber-950 border-amber-400' },
  vermelho: { label: 'Vermelho', badge: 'bg-red-100 text-red-800', solid: 'bg-red-600 text-white border-red-600' },
};
