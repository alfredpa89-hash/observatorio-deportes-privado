import { jsonRequest } from './api-client.js';
import { marketGroupLabel } from './market-catalog.js';
import { SETTLEMENTS } from './football-handicap.js';

const node = (tag, text = '', className = '') => {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  return el;
};
const num = value => Number.isFinite(value) ? value.toLocaleString('es-EC', { maximumFractionDigits: 2 }) : '—';
const date = value => new Date(value).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short' });
const button = (text, action) => {
  const el = node('button', text, 'button button-secondary');
  el.type = 'button';
  el.addEventListener('click', action);
  return el;
};
function field(parent, title, type = 'select') {
  const label = node('label', '', 'field'), input = node(type === 'select' ? 'select' : 'input');
  if (type !== 'select') input.type = type;
  label.append(node('span', title), input);
  parent.append(label);
  return input;
}
function options(input, pairs) {
  input.replaceChildren(...pairs.map(([key, label]) => new Option(label, key)));
}
function details(name, content) {
  const el = node('details');
  el.append(node('summary', name), content);
  return el;
}
function table(labels, rows) {
  const container = node('div', '', 'research-scroll'), el = node('table');
  const header = el.createTHead().insertRow();
  for (const label of labels) header.append(node('th', label));
  const body = el.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) {
      const cell = row.insertCell();
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? '—';
    }
  }
  container.append(el);
  return container;
}
export function reliabilityText(bin) {
  if (!bin) return 'Sin evaluación comparable en este registro.';
  const range = bin.from + '–' + bin.to + ' %';
  if (!bin.n) return 'Sin casos anteriores comparables en el rango ' + range + '.';
  return range + ' · ' + bin.hits + ' de ' + bin.n + ' se cumplieron (' + num(bin.observed) + ' %). Media prevista ' +
    num(bin.predicted) + ' % · Intervalo 95 % ' + num(bin.low) + '–' + num(bin.high) + ' %' +
    (bin.limited ? ' · Muestra limitada' : '');
}

const dialog = node('dialog', '', 'daily-overview');
dialog.id = 'investigation';
dialog.setAttribute('aria-labelledby', 'investigation-title');
const header = node('header', '', 'overview-header'), title = node('h2', 'Buscar y analizar');
title.id = 'investigation-title';
header.append(title, button('Cerrar', () => dialog.close()));
const body = node('div', '', 'overview-body'), form = node('form', '', 'overview-filters');
const league = field(form, 'Competición'), kind = field(form, 'Buscar por'), season = field(form, 'Temporada');
const q = field(form, 'Nombre o encuentro', 'search');
q.placeholder = 'Equipo, jugador o torneo';
const lookback = field(form, 'Últimos partidos');
options(lookback, [5, 10, 15, 20, 25, 30].map(n => [n, n]));
lookback.value = '20';
const advanced = node('div', '', 'overview-filters'), extra = details('Más filtros', advanced);
const team = field(advanced, 'Equipo', 'search'), opponent = field(advanced, 'Rival', 'search');
const venue = field(advanced, 'Condición'), surface = field(advanced, 'Superficie'), bestOf = field(advanced, 'Formato');
const from = field(advanced, 'Desde', 'date'), to = field(advanced, 'Hasta', 'date');
options(venue, [['', 'Todas'], ['home', 'Local'], ['away', 'Visitante']]);
options(surface, [['', 'Todas'], ['Hard', 'Dura'], ['Clay', 'Arcilla'], ['Grass', 'Hierba'], ['Carpet', 'Alfombra']]);
options(bestOf, [['', 'Todos'], ['3', 'Mejor de 3'], ['5', 'Mejor de 5']]);
const submit = node('button', 'Buscar', 'button button-primary');
submit.type = 'submit';
const inputs = { kind, season, q, lookback, team, opponent, venue, surface, bestOf, from, to };
const status = node('p', '', 'overview-status'), list = node('div', '', 'research-list'), output = node('section');
status.setAttribute('role', 'status');
form.append(submit, button('Guardar búsqueda', () => {
  try {
    localStorage.setItem('observatorio.search', JSON.stringify(parameters()));
    status.textContent = 'Búsqueda guardada en este navegador.';
  } catch { status.textContent = 'El navegador bloqueó el guardado local.'; }
}));
body.append(form, extra, status, list, output);
dialog.append(header, body);
document.body.append(dialog);
let catalog = [], token = 0, current = null;
const competition = () => catalog.find(item => item.key === league.value);
function update(preset = {}) {
  const item = competition();
  if (!item) return;
  const tennis = item.sport === 'tennis';
  const kinds = [['match', 'Encuentro'], ['player', 'Jugador']];
  if (!tennis) kinds.splice(1, 0, ['team', 'Equipo']);
  options(kind, kinds);
  kind.value = preset.kind || 'match';
  if (!kind.value) kind.value = 'match';
  options(season, [['', 'Todas'], ...item.seasons.map(year => [year,
    year + (kind.value === 'player' && !item.playerSeasons.includes(year) ? ' · sin fichas' : '')])]);
  season.value = preset.season ?? (kind.value === 'player' ? '' : item.seasons[0]);
  if (season.selectedIndex < 0) season.value = '';
  for (const field of [venue, team, surface, bestOf]) {
    field.parentElement.hidden = [surface, bestOf].includes(field) !== tennis;
    if (field.parentElement.hidden) field.value = '';
  }
  for (const [key, input] of Object.entries(inputs)) {
    if (!['kind', 'season'].includes(key) && preset[key] !== undefined && !input.parentElement.hidden) input.value = preset[key];
  }
  extra.open = [venue, team, surface, bestOf, from, to, opponent].some(input => input.value);
}
function parameters() {
  return { league: league.value, sport: competition()?.sport, ...Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value])) };
}
function csv(profile) {
  const ids = Object.keys(profile.fields);
  const rows = [['Fecha', 'Temporada', 'Fecha aproximada', 'Jugador', 'Equipo o jugador', 'Rival', 'Localía', 'Resultado', 'Marcador', 'Minutos', 'Titular', 'Fuente', ...Object.values(profile.fields)],
    ...profile.rows.map(row => [row.date, row.season, row.approximate ? 'Sí' : 'No', profile.name, row.team, row.opponent, row.venue, row.result, row.score,
      row.minutes, row.starter == null ? '' : row.starter ? 'Sí' : 'No', row.source, ...ids.map(id => row.values[id])])];
  const escape = value => {
    const text = String(value ?? '');
    const guarded = typeof value === 'string' && /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + guarded.replaceAll('"', '""') + '"';
  };
  const blob = new Blob(['\ufeff' + rows.map(row => row.map(escape).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob), link = node('a');
  link.href = url;
  link.download = 'historial-deportivo.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function renderProfile(profile, query) {
  const panel = node('article', '', 'overview-card'), { name, total, recent, fields } = profile;
  const summary = sample => sample.games + ' partidos · ' + sample.wins + ' ganados · ' + sample.draws + ' empatados · ' +
    (sample.games - sample.wins - sample.draws) + ' perdidos' + (sample.minutes == null ? '' :
      ' · ' + num(sample.minutes) + ' min de media · ' + sample.starts + ' titularidades de ' + sample.knownStarts + ' conocidas');
  panel.append(node('h3', name), node('p', 'Historial filtrado · ' + summary(total)), node('p', 'Últimos ' + query.lookback + ' · ' + summary(recent)));
  const controls = node('div', '', 'overview-filters'), metric = field(controls, 'Estadística'), line = field(controls, 'Línea', 'number');
  options(metric, Object.entries(fields));
  metric.value = profile.metric;
  line.value = String(profile.line);
  line.min = '0';
  line.step = 'any';
  const rates = node('p', '', 'research-reliability'), history = node('div');
  function refresh() {
    const id = metric.value, limit = Number(line.value);
    const data = profile.rows.slice(0, recent.games).map(row => row.values[id]).filter(Number.isFinite);
    const hits = data.filter(value => value > limit).length, below = data.filter(value => value < limit).length;
    rates.textContent = line.value === '' ? 'Elige una línea.' : 'Últimos ' + recent.games + ' · Más de ' + num(limit) + ' en ' + hits +
      ' de ' + data.length + ' · Menos en ' + below + ' · Iguales ' + (data.length - hits - below) + ' · Sin dato ' + (recent.games - data.length);
    history.replaceChildren(table(['Fecha', 'Equipo', 'Rival', 'Marcador', 'Minutos', 'Titular', fields[id], 'Fuente'],
      profile.rows.map(row => [row.date + (row.approximate ? ' (semana)' : ''), row.team, row.opponent, row.score,
        num(row.minutes), row.starter == null ? '—' : row.starter ? 'Sí' : 'No', num(row.values[id]), row.source])));
  }
  metric.onchange = line.oninput = refresh;
  refresh();
  const averages = table(['Estadística', 'Historial · media / n', 'Últimos · media / n', 'Por minuto'], Object.entries(fields).map(([id, label]) => {
    const describe = sample => num(sample.metrics[id].average) + ' / ' + sample.metrics[id].n;
    return [label, describe(total), describe(recent), num(recent.metrics[id].perMinute)];
  }));
  panel.append(controls, rates, details('Medias y cobertura por estadística', averages),
    details('Ver partidos · ' + profile.rows.length + ' de ' + total.games, history));
  if (profile.rows.length) panel.append(button('Exportar historial CSV', () => csv(profile)));
  if (query.kind === 'match') panel.append(button('Buscar ' + name, () => openInvestigation({
    league: query.league, kind: query.sport === 'tennis' ? 'player' : 'team', season: query.season, entity: profile.key
  })));
  return panel;
}

function renderForecasts(result, query) {
  const section = node('section', '', 'research-forecasts');
  const batches = [...result.forecasts, ...(result.previews || [])];
  section.append(node('h3', 'Pronósticos y fiabilidad'));
  if (!batches.length) {
    section.append(node('p', 'Sin pronósticos guardados para esta selección. Los datos históricos están disponibles en las fichas.'));
    return section;
  }
  section.append(node('p', 'La fiabilidad usa resultados anteriores al corte de la misma competición, temporada, modelo, ventana, condición y rango de probabilidad. En tenis se separan superficie y formato. En hándicap asiático se mide la victoria completa.', 'overview-notice'));
  const all = batches.flatMap(batch => batch.markets.map(market => ({ batch, market })));
  const controls = node('div', '', 'overview-filters'), group = field(controls, 'Condición'), search = field(controls, 'Línea o jugador', 'search');
  const groups = [...new Set(all.map(item => item.market.group))];
  options(group, [['', 'Todas'], ...groups.map(id => [id, id === 'juegos' ? 'Juegos' : marketGroupLabel(id, query.sport)])]);
  const highlight = all.find(({ market, batch }) => market.id === query.market && market.spec?.playerKey === query.playerKey &&
    (query.mode !== 'sealed' || batch.mode === 'sealed'));
  if (highlight) {
    group.value = highlight.market.group;
    search.value = highlight.market.label;
  }
  let page = 0;
  const container = node('div'), show = () => {
    const filtered = all.filter(({ market }) => (!group.value || market.group === group.value) &&
      market.label.toLocaleLowerCase('es').includes(search.value.trim().toLocaleLowerCase('es')));
    const rows = filtered.slice(page * 40, page * 40 + 40).map(({ batch, market }) => {
      const { fixture, createdAt, cutoff, resolved } = batch;
      const info = node('div');
      info.append(node('strong', market.label), node('p', fixture.home + ' – ' + fixture.away + ' · ' + date(fixture.date) + (batch.result ? ' · ' + batch.result : '')),
        node('small', (createdAt ? 'Guardado ' + date(createdAt) : 'Vista actual ' + date(cutoff)) + ' · ' + (batch.lookback || batch.scope?.lookback) + ' partidos'));
      const sample = market.samples || market.evidence?.samples || [market.evidence];
      const notes = node('div');
      notes.append(node('p', 'Datos útiles · ' + sample.map(row => row?.n ?? '—').join(' / ')),
        node('p', (batch.sources || []).join(' · ') || 'Historial guardado'));
      if (market.observed) notes.append(node('p', Object.values(market.observed).map(row => row.hits + ' de ' + row.n + ' cumplieron').join(' / ')));
      if (market.projectedMinutes != null) notes.append(node('p', num(market.projectedMinutes) + ' min previstos · Media ' + num(market.expected)));
      if (market.alternative) notes.append(node('p', 'En prueba · ' + market.alternative.lookback + ' partidos · ' + num(market.alternative.probability) + ' %'));
      if (batch.availability?.note) notes.append(node('p', batch.availability.note));
      info.append(details('Muestra y fuentes', notes));
      const outcome = !createdAt ? 'Vista previa' : !resolved ? 'Pendiente' :
        ({ 0: 'Falló', 1: 'Se cumplió', ...SETTLEMENTS })[market.outcome] || 'Sin dato';
      const usable = !(market.evidence?.level >= 3);
      return [info, usable ? num(market.probability) + ' %' : 'Solo referencia', outcome,
        usable ? reliabilityText(market.reliability) : 'Muestra insuficiente o antigua'];
    });
    container.replaceChildren(node('p', (page * 40 + rows.length) + ' de ' + filtered.length + ' condiciones' +
      (result.forecastCount > 30 ? ' · Últimos 30 de ' + result.forecastCount + ' registros' : '')),
      table(['Condición', 'Probabilidad', 'Resultado', 'Fiabilidad previa'], rows));
    if (page) container.append(button('Anteriores', () => { page--; show(); }));
    if ((page + 1) * 40 < filtered.length) container.append(button('Siguientes', () => { page++; show(); }));
  };
  group.onchange = search.oninput = () => { page = 0; show(); };
  show();
  section.append(controls, container);
  return section;
}

function renderResult(result, query) {
  const { selected, event, reports, profiles, players, candidates, h2h } = result;
  output.replaceChildren(node('h2', selected.title + (selected.score ? ' · ' + selected.score : '')));
  if (event) {
    const when = event.approximate ? 'Semana del torneo ' + selected.date : date(event.date);
    output.append(node('p', [when, selected.season, event.tournament, event.surface, event.bestOf && 'Mejor de ' + event.bestOf, event.source].filter(Boolean).join(' · ')),
      node('p', 'Historial previo al corte del ' + date(result.cutoff) + ' · Guayaquil. Los resultados del encuentro se muestran por separado.', 'overview-notice'));
  }
  const context = node('div');
  for (const row of reports) {
    const note = node('p', [row.name, row.team, row.status, row.note, row.minutesLimit && row.minutesLimit + ' min',
      date(row.date), row.source].filter(Boolean).join(' · '));
    if (/^https:\/\//i.test(row.sourceUrl)) {
      const link = node('a', ' Ver fuente');
      link.href = row.sourceUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      note.append(link);
    }
    context.append(note);
  }
  if (reports.length) output.append(details('Disponibilidad y contexto · ' + reports.length, context));
  else output.append(node('p', 'Sin partes vigentes verificados para este corte.', 'overview-notice'));
  output.append(renderForecasts(result, query));
  const cards = node('div', '', 'overview-cards');
  for (const profile of profiles) cards.append(renderProfile(profile, query));
  output.append(cards);
  if (h2h?.length) output.append(details('Enfrentamientos directos · ' + h2h.length,
    table(['Fecha', 'Temporada', 'Encuentro', 'Marcador'], h2h.map(row => [row.date, row.season, row.title, row.score]))));
  if (candidates?.length) output.append(details('Jugadores con historial previo · ' + candidates.length,
    table(['Jugador', 'Equipo', 'Última participación previa'], candidates.map(row => [
      button(row.name, () => openInvestigation({ league: query.league, kind: 'player', entity: row.key, season: selected.season, to: row.date })),
      row.team, row.date
    ]))));
  if (players?.length) output.append(details('Participaciones del encuentro · ' + players.length,
    table(['Jugador', 'Equipo', 'Minutos', 'Titular'], players.map(row => [
      button(row.name, () => openInvestigation({ league: query.league, kind: 'player', entity: row.key, season: selected.season })),
      row.team, num(row.minutes), row.starter == null ? '—' : row.starter ? 'Sí' : 'No'
    ]))));
  output.scrollIntoView?.({ block: 'start' });
}

async function load(query) {
  const request = ++token;
  status.textContent = 'Consultando el historial guardado…';
  list.replaceChildren();
  output.replaceChildren();
  try {
    const result = await jsonRequest('/api/investigation?' + new URLSearchParams(query));
    if (request !== token) return;
    current = query;
    status.textContent = result.total ? result.total + ' coincidencias · ' + result.competition.name :
      'Sin coincidencias. Revisa la temporada, los filtros y la cobertura de la competición.';
    if (result.selected) {
      list.append(button('Volver a la lista', () => {
        const { entity, fixture, date, market, playerKey, line, period, mode, ...filters } = query;
        dialog.scrollTop = 0;
        load(filters);
      }));
      renderResult(result, query);
      return;
    }
    const offset = Number(query.offset || 0);
    list.append(...result.items.map(item => button([item.title, item.team, item.date, item.tournament, item.score].filter(Boolean).join(' · '),
      () => load({ ...query, entity: item.id }))));
    if (offset) list.append(button('Anteriores', () => load({ ...query, offset: offset - 40 })));
    if (offset + 40 < result.total) list.append(button('Siguientes', () => load({ ...query, offset: offset + 40 })));
  } catch (error) {
    if (request === token) status.textContent = error.message;
  }
}

export async function openInvestigation(preset) {
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  const request = ++token;
  try {
    if (!catalog.length || !preset) {
      status.textContent = 'Consultando competiciones…';
      const result = await jsonRequest('/api/investigation');
      if (request !== token) return;
      catalog = result.catalog;
      options(league, catalog.map(item => [item.key, item.name]));
    }
    if (!catalog.length) {
      status.textContent = 'No hay competiciones guardadas.';
      return;
    }
    if (!preset) {
      try { preset = JSON.parse(localStorage.getItem('observatorio.search')); } catch { preset = null; }
    }
    form.reset();
    for (const input of Object.values(inputs)) if (input.tagName === 'INPUT') input.value = '';
    league.value = preset?.league || 'nba';
    if (!competition()) league.selectedIndex = 0;
    update(preset || {});
    const query = parameters();
    if (preset?.fixture) {
      Object.assign(query, { fixture: preset.fixture, date: preset.date, market: preset.market, mode: preset.mode || '' });
      if (preset.line != null) Object.assign(query, { line: preset.line, period: preset.period });
    }
    if (preset?.playerKey) query.playerKey = preset.playerKey;
    if (preset?.entity) query.entity = preset.entity;
    await load(query);
  } catch (error) { status.textContent = error.message; }
}
form.addEventListener('submit', event => {
  event.preventDefault();
  load(parameters());
});
league.onchange = () => { update({ kind: kind.value }); load(parameters()); };
kind.onchange = () => { update({ kind: kind.value }); load(parameters()); };
lookback.onchange = () => {
  if (current?.entity || current?.fixture) load({ ...current, lookback: lookback.value });
};
dialog.addEventListener('close', () => { token++; });
document.getElementById('open-investigation')?.addEventListener('click', () => openInvestigation());
