import { test, expect } from '@playwright/test';

// Roda com: VITE_WORKSPACE_ID=grupoib VITE_SUPABASE_URL=https://mock.supabase.co
//           VITE_SUPABASE_ANON_KEY=x npx playwright test e2e/menu-geral.spec.js
// Seção Geral com CLT, estágio e PJ fictícios; Supabase 100% simulado.
const SHOTS = process.env.SHOTS_DIR || 'test-results';
const U1 = 'clinica-teste-a';
const U2 = 'clinica-teste-b';
const now = new Date();
const month = String(now.getMonth() + 1).padStart(2, '0');

const makeDb = () => ({
  units: [
    { id: U1, name: 'Clínica Teste Centro', workspace_id: 'grupoib', lat: -1.4, lng: -48.4, radius_km: 1 },
    { id: U2, name: 'Clínica Teste Norte', workspace_id: 'grupoib', lat: -1.4, lng: -48.4, radius_km: 1 },
  ],
  employees: [
    { id: 'e1', name: 'Ana Exemplo CLT', unit_id: U1, status: 'ativo', job_title: 'Recepcionista', department: 'Recepção', admission_date: '2024-02-01', birthdate: `1990-${month}-12`, phone: '(91) 90000-0001', email: 'ana@exemplo.com', registration_status: 'validated', weekly_hours: 44, base_salary: 2000, contract_type: 'indeterminado', cpf: '000.000.000-00' },
    { id: 'e2', name: 'Bia Exemplo Pendente', unit_id: U2, status: 'ativo', job_title: 'Auxiliar', admission_date: '2026-01-10', birthdate: '1995-01-05', registration_status: 'pending_validation', weekly_hours: 44, base_salary: 1800, contract_type: 'experiencia' },
  ],
  interns: [
    { id: 'i1', name: 'Caio Exemplo Estágio', unit_id: U2, active: true, course: 'Psicologia', institution: 'Faculdade Teste', start_date: '2026-02-01', end_date: '2027-12-01', birthdate: `2003-${month}-20`, daily_hours: 6, allowance: 1000, registration_status: 'validated', documents: {} },
  ],
  professionals: [
    { id: 'p1', name: 'Dani Exemplo PJ', unit_id: U1, active: true, profession: 'Fonoaudiologia', contract_start: '2025-05-01', registration_status: 'validated', razao_social: 'Exemplo Serviços', email: 'dani@exemplo.com' },
    { id: 'p2', name: 'Edu Exemplo Inativo', unit_id: U1, active: false, profession: 'Psicologia', registration_status: 'validated' },
  ],
  professional_documents: [
    { professional_id: 'p1', doc_key: 'nf-2026-11', content: 'data:application/pdf;base64,JVBERi0=', meta: { type: 'nf', name: 'nota-teste.pdf', competencia: '2026-11', valor: 500 }, created_at: '2026-11-30T12:00:00Z' },
  ],
  employee_asos: [], adaptation_reviews: [],
});

const supervisor = {
  id: 'sup-id', aud: 'authenticated', role: 'authenticated', email: 'supervisor@exemplo.com',
  user_metadata: { role: 'supervisor', name: 'RH Teste' },
  app_metadata: { role: 'supervisor', provider: 'email', workspace_scope: ['grupoib'] },
  created_at: now.toISOString(),
};
const session = { access_token: 'fake', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: supervisor };

async function open(page, { missing = [] } = {}) {
  const db = makeDb();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/auth/v1/**', (route) => json(route, route.request().url().includes('/user') ? supervisor : session));
  await page.route('**/rest/v1/**', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.split('/').pop();
    if (url.pathname.includes('/rpc/')) return json(route, []);
    if (missing.includes(table)) return json(route, { code: 'PGRST205', message: 'table not found' }, 404);
    const rows = db[table] || (db[table] = []);
    const match = (r) => [...url.searchParams].every(([k, v]) => !v.startsWith('eq.') || !(k in r) || String(r[k]) === v.slice(3));
    if (req.method() === 'POST') {
      const body = [].concat(JSON.parse(req.postData() || '[]')).map((r, i) => ({ id: `novo-${rows.length + i}`, created_at: new Date().toISOString(), ...r }));
      rows.push(...body);
      return json(route, body, 201);
    }
    if (req.method() === 'PATCH') {
      const hit = rows.filter(match);
      hit.forEach((r) => Object.assign(r, JSON.parse(req.postData())));
      return json(route, hit);
    }
    const hit = rows.filter(match);
    const single = (req.headers().accept || '').includes('pgrst.object');
    return json(route, single ? hit[0] || {} : hit);
  });
  await page.route('**/functions/v1/**', (route) => json(route, {}));
  await page.addInitScript((s) => localStorage.setItem('sb-mock-auth-token', JSON.stringify(s)), session);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Equipe por unidade' })).toBeVisible({ timeout: 20000 });
  return { db, errors };
}

const menu = (page, name) => page.getByRole('button', { name, exact: true }).first().click();
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png` });

test('menu: telas removidas não aparecem e a seção Geral abre com todas as unidades', async ({ page }) => {
  const { errors } = await open(page);
  for (const name of ['Alertas & Pendências', 'Aniversariantes', 'Contratos & Notas Fiscais', 'Contratos & Termos (CLT)']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  }
  await expect(page.locator('select[title="Filtrar por unidade"]').first()).toHaveValue('all');
  expect(errors).toEqual([]);
});

test('Dashboard: aniversários e avaliação de adaptação', async ({ page }) => {
  const { db, errors } = await open(page);
  const births = page.getByRole('region', { name: 'Aniversários' });
  await expect(births).toContainText('Ana Exemplo CLT');
  await expect(births).toContainText('Caio Exemplo Estágio');
  await page.getByRole('button', { name: 'Caio Exemplo Estágio' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('group', { name: 'Uniforme' }).getByRole('button', { name: 'Vermelho' }).click();
  await dialog.getByRole('group', { name: 'Cursos' }).getByRole('button', { name: 'Verde' }).click();
  await dialog.getByLabel('Observação').fill('Observação de teste');
  await shot(page, 'adaptacao-avaliar');
  await dialog.getByRole('button', { name: 'Salvar avaliação' }).click();
  await expect(dialog).toHaveCount(0);
  expect(db.adaptation_reviews[0]).toMatchObject({ intern_id: 'i1', unit_id: U2, uniforme: 'vermelho', cursos: 'verde', organizacao: null });
  const first = page.getByRole('region', { name: 'Níveis de adaptação' }).locator('tbody tr').first();
  await expect(first).toContainText('Caio Exemplo Estágio');
  await shot(page, 'dashboard');
  expect(errors).toEqual([]);
});

test('Dashboard: sem a tabela no banco, avisa em vez de falhar', async ({ page }) => {
  await open(page, { missing: ['adaptation_reviews'] });
  await expect(page.getByText('Esta parte ainda não está ativa.')).toBeVisible();
});

test('Equipe lista os três vínculos e abre o cadastro', async ({ page }) => {
  const { errors } = await open(page);
  await menu(page, 'Equipe');
  for (const name of ['Ana Exemplo CLT', 'Caio Exemplo Estágio', 'Dani Exemplo PJ']) await expect(page.getByRole('button', { name }).last()).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, 'equipe');
  await page.getByRole('button', { name: 'Dani Exemplo PJ' }).last().click();
  await expect.poll(() => page.locator('input:visible').evaluateAll((els) => els.map((e) => e.value))).toContain('Dani Exemplo PJ');
  expect(errors).toEqual([]);
});

test('Apuração e Férias mostram todos com a unidade', async ({ page }) => {
  const { errors } = await open(page);
  await menu(page, 'Apuração Mensal');
  for (const name of ['Ana Exemplo CLT', 'Caio Exemplo Estágio', 'Dani Exemplo PJ']) await expect(page.getByText(name).last()).toBeVisible();
  await shot(page, 'apuracao');
  await menu(page, 'Férias');
  await expect(page.getByText('Ana Exemplo CLT').last()).toBeVisible();
  await expect(page.getByText('Caio Exemplo Estágio').last()).toBeVisible();
  await expect(page.getByText('Clínica Teste Norte').last()).toBeVisible();
  await shot(page, 'ferias');
  expect(errors).toEqual([]);
});

test('Contratos reúne os documentos de estágio, PJ e CLT', async ({ page }) => {
  const { errors } = await open(page);
  await menu(page, 'Contratos & Termos');
  const others = page.getByRole('region', { name: 'Outros documentos' });
  await page.getByRole('button', { name: /Caio Exemplo Estágio/ }).last().click();
  await expect(others).toContainText('Declaração de Vínculo');
  await page.getByRole('button', { name: 'Ler rascunho' }).click();
  await expect(page.getByRole('dialog')).toContainText('Só entra no PDF de assinatura depois da aprovação');
  await shot(page, 'regras-rascunho');
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByRole('button', { name: 'PJ', exact: true }).click();
  await expect(page.getByRole('button', { name: /Edu Exemplo Inativo/ })).toHaveCount(0);
  await page.getByLabel('Mostrar inativos e desligados').check();
  await expect(page.getByRole('button', { name: /Edu Exemplo Inativo/ })).toBeVisible();
  await page.getByRole('button', { name: /Dani Exemplo PJ/ }).last().click();
  await expect(others).toContainText('nota-teste.pdf');
  await expect(others.getByRole('button', { name: /Lançar nota fiscal/ })).toBeVisible();
  await shot(page, 'contratos-pj');
  await page.getByRole('button', { name: 'CLT', exact: true }).click();
  await page.getByRole('button', { name: /Ana Exemplo CLT/ }).last().click();
  await expect(others.getByRole('button', { name: /Arquivar no dossiê/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('RH não valida cadastro sem os documentos', async ({ page }) => {
  const { db } = await open(page);
  await menu(page, 'Equipe');
  await page.getByRole('button', { name: 'Bia Exemplo Pendente' }).last().click();
  await page.getByRole('button', { name: 'Cancelar', exact: true }).last().click();
  await page.getByRole('button', { name: /Validar Cadastro/ }).click();
  await expect(page.getByText(/Ainda não dá para validar\. Faltam: RG ou CNH, CPF/)).toBeVisible();
  expect(db.employees[1].registration_status).toBe('pending_validation');
});

test('celular: Dashboard e Contratos cabem na tela', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { errors } = await open(page);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow()).toBeLessThanOrEqual(1);
  await shot(page, 'celular-dashboard');
  await page.evaluate(() => localStorage.setItem('admin_nav_sup-id', JSON.stringify({ module: 'interns', tab: 'contratos' })));
  await page.reload();
  await page.getByRole('button', { name: /Caio Exemplo Estágio/ }).click();
  await expect(page.getByRole('region', { name: 'Outros documentos' })).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(1);
  await shot(page, 'celular-contratos');
  expect(errors).toEqual([]);
});

test('autocadastro PJ: documento que falhou é reenviado sem refazer o cadastro', async ({ page }) => {
  const calls = [];
  let fail = true;
  await page.route('**/rest/v1/**', (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (name === 'create_professional_self_registration') { calls.push('criar'); return json({ professional_id: 'novo', upload_token: 't' }); }
    if (name === 'attach_professional_self_registration_document') {
      const { p_doc_key: key } = route.request().postDataJSON();
      calls.push(key);
      return key === 'contrato_social' && fail ? json({ message: 'invalid_file_type' }, 400) : json({ ok: true });
    }
    return json([]);
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Prestador|Profissiona/i }).first().click();
  await page.getByRole('button', { name: /Cadastro Obrigatório de/ }).click();
  await page.locator('section:has(> label:has-text("Unidade contratante")) select').selectOption({ index: 1 });
  const field = (label) => page.locator(`div:has(> label:text-is("${label}")) > :is(input, select)`).first();
  await field('Nome do(a) prestador(a) *').fill('Fulano Teste');
  await field('CNPJ *').fill('11.222.333/0001-81');
  await field('Razão Social *').fill('Teste Ltda');
  await field('Profissão *').selectOption({ index: 1 });
  await page.getByPlaceholder('CRP').fill('CRP');
  await page.locator('div:has(> input[placeholder="CRP"]) + div input').fill('123');
  await page.locator('section:has(h2:has-text("Representante")) input').first().fill('Fulano Teste');
  await page.getByPlaceholder('000.000.000-00').fill('529.982.247-25');
  await page.locator('section:has(h2:has-text("Representante")) div:has(> label:has-text("RG")) > input').fill('12345');
  const file = { name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') };
  const inputs = page.locator('input[type="file"]');
  for (let i = 1; i < 5; i++) await inputs.nth(i).setInputFiles(file);
  for (const box of await page.locator('input[type="checkbox"]').all()) await box.check();
  await page.locator('button[type="submit"]').click();
  await expect(page.getByText('Revise os campos destacados')).toBeVisible();
  expect(calls).toEqual([]); // sem o Cartão CNPJ nada é enviado
  await inputs.nth(0).setInputFiles(file);
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole('heading', { name: 'Falta enviar 1 documento(s)' })).toBeVisible();
  await shot(page, 'autocadastro-falta-documento');
  fail = false;
  await page.getByRole('button', { name: 'Reenviar o que falta' }).click();
  await expect(page.getByText('Cadastro enviado com sucesso')).toBeVisible();
  expect(calls.filter((c) => c === 'criar')).toHaveLength(1);
  expect(calls.slice(-1)).toEqual(['contrato_social']);
});
