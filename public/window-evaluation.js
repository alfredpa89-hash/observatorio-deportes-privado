import { SETTLEMENTS } from './football-handicap.js';
import { jsonRequest } from './api-client.js';

const node = (tag, text = '') => {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
};
const number = value => Number.isFinite(value) ? value.toLocaleString('es-EC', { maximumFractionDigits: 4 }) : '—';
const date = value => new Date(value).toLocaleDateString('es-EC', { timeZone: 'America/Guayaquil' });
const dateTime = value => new Date(value).toLocaleString('es-EC', { timeZone: 'America/Guayaquil' });

function select(form, title, choices = []) {
  const label = node('label'), input = node('select');
  label.className = 'field';
  label.append(node('span', title), input);
  form.append(label);
  options(input, choices);
  return input;
}
function options(input, choices) {
  input.replaceChildren(...choices.map(([value, text]) => {
    const item = node('option', text);
    item.value = value;
    return item;
  }));
}
function details(title, content) {
  const box = node('details');
  box.append(node('summary', title), content);
  return box;
}
function calibration(row) {
  const list = node('ul');
  for (const bin of row.bins || []) {
    list.append(node('li', bin.from + '–' + bin.to + ' % · ' + bin.n + ' casos · previsto ' +
      number(bin.predicted) + ' % · observado ' + number(bin.observed) + ' % · intervalo 95 % ' +
      number(bin.low) + '–' + number(bin.high) + ' %'));
  }
  if (row.settlements) for (const [kind, count] of Object.entries(row.settlements)) {
    list.append(node('li', (SETTLEMENTS[kind] || kind) + ' · ' + count));
  }
  if (row.distribution) list.append(node('li', 'Brier de los cinco resultados del hándicap · ' +
    number(row.distribution.model.brier) + ' · referencia ' + number(row.distribution.reference.brier)));
  for (const comparison of row.comparisons || []) {
    const { primary, alternative, lookback } = comparison;
    list.append(node('li', 'Prueba en paralelo · ' + primary.n + ' resultados comunes · Brier con 20 partidos ' +
      number(primary.brier) + ' · con ' + lookback + ' partidos ' + number(alternative.brier) +
      (primary.n < 100 ? ' · muestra limitada' : '')));
  }
  if (!list.children.length) list.append(node('li', 'Sin intervalos para esta condición.'));
  return details('Calibración y resultados', list);
}
function scores(row) {
  return 'n = ' + row.n + ' · Brier ' + number(row.brier) + ' · log loss ' + number(row.logLoss) +
    ' · acierto ' + number(row.accuracy) + ' %' + (row.n < 100 ? ' · muestra limitada' : '');
}

function registerPanel() {
  const content = node('div'), action = node('button', 'Consultar registro'), output = node('div');
  action.type = 'button';
  action.className = 'button button-secondary';
  content.append(node('p', 'Se guarda la primera estimación válida por encuentro y jugador al abrir la app y al actualizar datos. La ventana es de 20 partidos. Se exigen cinco minutos antes del inicio y cinco registros útiles por lado.'), action, output);
  action.addEventListener('click', async () => {
    action.disabled = true;
    output.textContent = 'Consultando resultados guardados…';
    try {
      const result = await jsonRequest('/api/forecasts');
      output.replaceChildren(node('p', result.registered + ' registros · ' + result.resolved + ' resueltos · ' +
        result.pending + ' pendientes · ' + result.excluded + ' excluidos · ' + result.invalid + ' inválidos'));
      const events = node('ul');
      for (const item of result.recent) events.append(node('li', item.title + (item.player ? ' · ' + item.player : '') + ' · ' + dateTime(item.date) +
        ' · guardado ' + dateTime(item.createdAt) + ' · ' + item.version + ' · ' + item.markets + ' condiciones · ' + item.status +
        ' · ' + (item.sources?.join(', ') || 'Historial guardado')));
      if (events.children.length) output.append(details('Últimos registros', events));
      const groups = new Map();
      for (const row of result.byCondition) {
        const title = [row.league, row.season, row.surface, row.bestOf && 'Mejor de ' + row.bestOf, row.version].filter(Boolean).join(' · ');
        if (!groups.has(title)) groups.set(title, node('div'));
        groups.get(title).append(details(row.label + ' · ' + scores(row), calibration(row)));
      }
      for (const [title, group] of groups) output.append(details(title, group));
    } catch (error) { output.textContent = error.message; }
    finally { action.disabled = false; }
  });
  return details('Registro automático de los tres deportes', content);
}

export function mountWindowEvaluation(parent) {
  const content = node('div'), panel = details('Comparar ventanas de historial', content);
  const form = node('form'), status = node('p'), output = node('div');
  form.className = 'overview-filters';
  status.setAttribute('role', 'status');
  const league = select(form, 'Competición'), season = select(form, 'Temporada');
  const format = select(form, 'Formato', [[3, 'Mejor de 3'], [5, 'Mejor de 5']]);
  const surface = select(form, 'Superficie', [['all', 'Todas'], ['Hard', 'Dura'], ['Clay', 'Arcilla'], ['Grass', 'Hierba']]);
  const category = select(form, 'Torneo', [['all', 'Todos'], ['atp-500', 'ATP 500'], ['masters-1000', 'Masters 1000'], ['grand-slam', 'Grand Slam']]);
  const period = select(form, 'Tramo', [['last', 'Último 30 %'], ['early', 'Del 40 al 70 %'], ['both', 'Ambos tramos']]);
  const windows = [5, 10, 15, 20, 25, 30];
  const depth = select(form, 'Partidos', [['all', 'Las seis ventanas'], ...windows.map(n => [n, String(n)])]);
  depth.value = '20';
  const start = node('button', 'Evaluar historial');
  start.className = 'button button-primary';
  start.type = 'submit';
  form.append(start);
  const condition = select(content, 'Condición y línea');
  condition.parentElement.hidden = true;
  content.prepend(node('p', 'Cada pronóstico usa solo resultados anteriores al encuentro. Compara el Brier más bajo con la misma muestra y el mismo tramo. En tenis se estudian hasta 200 partidos por tramo y las fechas de torneo pueden ser aproximadas.'), form, status);
  content.append(output);
  parent.append(registerPanel(), panel);
  let catalog = [], reports = [];
  function update() {
    const item = catalog[Number(league.value)];
    if (!item) return;
    options(season, item.seasons.map(value => [value, value]));
    for (const input of [format, surface, category]) input.parentElement.hidden = item.sport !== 'tennis';
    output.replaceChildren();
    condition.parentElement.hidden = true;
    status.textContent = '';
  }
  league.addEventListener('change', update);
  form.addEventListener('change', () => {
    reports = [];
    output.replaceChildren();
    condition.parentElement.hidden = true;
    status.textContent = '';
  });
  const retry = node('button', 'Volver a cargar competiciones');
  retry.type = 'button';
  retry.hidden = true;
  status.after(retry);
  let loading = false;
  async function loadCatalog() {
    if (!panel.open || catalog.length || loading) return;
    loading = true;
    retry.hidden = true;
    status.textContent = 'Consultando competiciones disponibles…';
    start.disabled = true;
    try {
      catalog = await jsonRequest('/api/evaluation/catalog');
      options(league, catalog.map((item, index) => [index, item.name]));
      update();
      if (!catalog.length) status.textContent = 'Sin historiales disponibles.';
    } catch (error) { status.textContent = error.message; }
    finally {
      loading = false;
      retry.hidden = Boolean(catalog.length);
      start.disabled = !catalog.length;
    }
  }
  panel.addEventListener('toggle', loadCatalog);
  retry.addEventListener('click', loadCatalog);
  function render() {
    output.replaceChildren();
    for (const report of reports) {
      const row = report.rows.find(item => item.id === condition.value);
      if (!row) continue;
      const card = node('article');
      card.className = 'overview-card';
      card.append(node('strong', report.lookback + ' partidos · ' + date(report.first) + ' – ' + date(report.last)),
        node('p', scores(row)), node('p', 'Referencia Brier ' + number(row.reference) + ' · ' + row.missing +
        ' sin resultado de la línea · ' + row.unavailable + ' sin estimación · ' + report.candidates + ' partidos candidatos'));
      if (report.error) {
        const { total, reference, quarter, half, n } = report.error;
        const text = n == null ? 'Error medio en puntos · Total ' + number(total) + ' · Referencia ' + number(reference) +
          ' · 1Q ' + number(quarter) + ' · Descanso ' + number(half)
          : 'Error medio en juegos · Simulación ' + number(total) + ' · Promedio histórico ' + number(reference) + ' · ' + n + ' partidos comunes';
        card.append(node('p', text));
      }
      card.append(calibration(row));
      output.append(card);
    }
  }
  condition.addEventListener('change', render);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (start.disabled) return;
    const item = catalog[Number(league.value)];
    const selected = { sport: item.sport, key: item.key, season: season.value, bestOf: Number(format.value),
      surface: surface.value, category: category.value };
    const depths = depth.value === 'all' ? windows : [Number(depth.value)];
    const periods = period.value === 'both' ? [true, false] : [period.value === 'early'];
    reports = [];
    output.replaceChildren();
    const controls = [...form.querySelectorAll('button,select')];
    for (const control of controls) control.disabled = true;
    try {
      for (const earlier of periods) for (const lookback of depths) {
        status.textContent = 'Calculando ' + (reports.length + 1) + ' de ' + (periods.length * depths.length) + ' · ' + lookback + ' partidos…';
        const result = await jsonRequest('/api/evaluation/window', { ...selected, lookback, earlier });
        reports.push(result);
        if (reports.length === 1) {
          options(condition, result.rows.map(row => [row.id, row.label]));
          if (item.sport === 'tennis') condition.value = 'histórico/player1-win';
          condition.parentElement.hidden = false;
        }
        render();
      }
      status.textContent = item.name + ' · ' + selected.season + ' · ' + reports.length + ' evaluaciones retrospectivas.';
    } catch (error) { status.textContent = error.message + ' · ' + reports.length + ' evaluaciones completadas.'; }
    finally { for (const control of controls) control.disabled = false; }
  });
}
