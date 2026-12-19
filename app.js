{
'use strict';
const $ = id => document.getElementById(id), KEY = 'luna-luna';
const framed = window.self !== window.top;

// ---------- даты: внутри приложения день — это целое число ----------
const num = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const iso = n => new Date(n * 864e5).toISOString().slice(0, 10);
const today = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5; };
const fmt = (n, o = { day: 'numeric', month: 'long' }) => new Intl.DateTimeFormat('ru', { ...o, timeZone: 'UTC' }).format(n * 864e5);
const days = n => { const a = n % 10, b = n % 100; return n + ' ' + (a === 1 && b !== 11 ? 'день' : a > 1 && a < 5 && (b < 12 || b > 14) ? 'дня' : 'дней'); };
const mean = a => Math.round(a.reduce((x, y) => x + y, 0) / a.length);

// ---------- записи: periods = [{s: начало, e: конец или null}] ----------
let st = null, demo = false, view = null, undo = null, timer;
const clean = o => {
  if (!o || !Array.isArray(o.periods)) return null;
  const ok = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(num(s)) && iso(num(s)) === s;
  const ps = o.periods.filter(p => p && ok(p.s) && num(p.s) <= today() && (p.e == null || ok(p.e) && p.e >= p.s)).map(p => ({ s: p.s, e: p.e ?? null })).sort((a, b) => a.s < b.s ? -1 : 1);
  if (!ps.length && o.periods.length) return null;
  const lim = (v, a, b, d) => Number.isFinite(+v) && v >= a && v <= b ? Math.round(v) : d;
  const ovs = Array.isArray(o.ovs) ? [...new Set(o.ovs.filter(x => ok(x) && num(x) <= today()))].sort() : [];
  return { v: 1, periods: ps, cyc: lim(o.cyc, 15, 60, 28), per: lim(o.per, 1, 10, 5), ovs };
};
const load = () => { try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return null; } };
const save = () => {
  if (demo) return true;
  try { localStorage.setItem(KEY, JSON.stringify(st)); return true; } catch { return false; }
};

// ---------- расчёты ----------
const calc = () => {
  const T = today(), ps = st.periods.map(p => ({ s: num(p.s), e: p.e ? num(p.e) : null }));
  const closed = ps.filter(p => p.e !== null).map(p => p.e - p.s + 1).slice(-6);
  const per = closed.length ? mean(closed) : st.per;
  const cycles = ps.slice(1).map((p, i) => ({ s: ps[i].s, len: p.s - ps[i].s }));
  // очень длинный промежуток обычно значит пропущенную запись, в среднее его не берём
  const used = cycles.map(c => c.len).filter(l => l >= 15 && l <= 60).slice(-6);
  const len = used.length ? mean(used) : st.cyc;
  const spread = used.length > 2 ? Math.ceil((Math.max(...used) - Math.min(...used)) / 2) : 0;
  const last = ps[ps.length - 1];
  ps.forEach(p => { p.live = p === last && p.e === null && T - p.s < 10; p.end = p.e ?? (p.live ? T : p.s + per - 1); });
  // отмеченные овуляции: от овуляции до следующих месячных обычно проходит одинаковое число дней
  const ovs = (st.ovs || []).map(num).sort((a, b) => a - b);
  const luts = ovs.map(o => { const nx = ps.find(p => p.s > o); return nx ? nx.s - o : 0; }).filter(l => l >= 9 && l <= 18).slice(-6);
  const lut = luts.length ? mean(luts) : 14;
  const curOv = last ? ovs.find(o => o > last.s + 5 && o - last.s < 45) : undefined;
  const next = !last ? 0 : curOv !== undefined ? Math.max(curOv + lut, last.s + 15) : last.s + len;
  return { T, ps, per, cycles, used, len, spread, last, ovs, luts, lut, curOv, day: last ? T - last.s + 1 : 0, next };
};
// фаза любого дня: {d: день цикла, k: фаза}
const at = (c, n) => {
  let i = c.ps.length - 1; while (i >= 0 && c.ps[i].s > n) i--;
  if (i < 0) return null;
  const p = c.ps[i], nx = c.ps[i + 1];
  let s = p.s, L = nx ? nx.s - p.s : c.next - p.s, end = p.end;
  if (!nx && n >= s + L) {
    if (n <= c.T) return { d: n - s + 1, k: 'late' };
    const from = Math.max(s + L, c.T);               // при задержке прогноз начинается с сегодня
    if (n < from) return { d: n - s + 1, k: 'late' };
    L = c.len; s = from + Math.floor((n - from) / L) * L; end = s + c.per - 1;
  } else if (!nx && p.live) end = Math.max(p.end, s + c.per - 1);
  const d = n - s + 1, mk = c.ovs.find(o => o >= s + 5 && o < s + L), ov = mk !== undefined ? mk - s + 1 : Math.max(L - c.lut, end - s + 2);
  return { d, k: n <= end ? 'men' : d < ov - 1 ? 'fol' : d <= ov + 1 ? 'ov' : d > L - 5 ? 'pms' : 'lut', ov: d === ov, om: mk !== undefined && d === ov };
};
const NAME = { men: 'Месячные', fol: 'Фолликулярная фаза', ov: 'Овуляция', lut: 'Лютеиновая фаза', pms: 'Лютеиновая фаза', late: 'Месячные задерживаются' };
const HINT = {
  men: ['Можно сбавить темп. Тепло на живот и спокойная прогулка часто помогают.', 'Если сил мало, это обычное дело. Что не срочно, подождёт пару дней.', 'Хорошие дни для сна, тёплого чая и маленьких дел.'],
  fol: ['Энергии часто становится больше. Хорошее время для тренировок и новых дел.', 'Луна растёт. Если давно хотелось что-то начать, сейчас может быть легко.', 'Многим в эти дни проще сосредоточиться и учиться новому.'],
  ov: ['Многие в эти дни бодрее и общительнее обычного.', 'Может немного тянуть низ живота. Обычно это проходит за день-два.'],
  lut: ['Ритм часто становится спокойнее. Удобно доводить начатое до конца.', 'Если тренировки даются тяжелее, можно выбрать нагрузку помягче.', 'Аппетит может подрасти, это обычно для второй половины цикла.'],
  pms: ['Чувства могут быть острее обычного. Большие разговоры и решения можно отложить на пару дней.', 'Усталость перед месячными знакома многим. Немного больше сна не помешает.', 'Побольше мягкого к себе: тёплый душ, прогулка, ранний отбой.'],
  late: ['Сдвиг на несколько дней бывает часто. Если беременность возможна, можно сделать тест. Если месячных долго нет, стоит спросить врача.']
};

// ---------- настоящая луна: новолуния и полнолуния (формулы Жана Мёса) ----------
const syzygy = k => {
  const full = k % 1 !== 0, t = k / 1236.85, S = x => Math.sin(x * Math.PI / 180), E = 1 - .002516 * t;
  const M = 2.5534 + 29.1053567 * k, m = 201.5643 + 385.81693528 * k + .0107582 * t * t, F = 160.7108 + 390.67050284 * k - .0016118 * t * t, O = 124.7746 - 1.56375588 * k;
  const c = full ? [-.40614, .17302, .01614, .01043, .00734, -.00515, .00209] : [-.4072, .17241, .01608, .01039, .00739, -.00514, .00208];
  const jde = 2451550.09766 + 29.530588861 * k + .00015437 * t * t + c[0] * S(m) + c[1] * E * S(M) + c[2] * S(2 * m) + c[3] * S(2 * F) + c[4] * E * S(m - M) + c[5] * E * S(m + M) + c[6] * E * E * S(2 * M)
    - .00111 * S(m - 2 * F) - .00057 * S(m + 2 * F) + .00056 * E * S(2 * m + M) - .00042 * S(3 * m) + .00042 * E * S(M + 2 * F) + .00038 * E * S(M - 2 * F) - .00024 * E * S(2 * m - M) - .00017 * S(O);
  return new Date((jde - 2440587.5) * 864e5 - 7e4);
};
const localDay = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5;
// новолуния и полнолуния между днями a и b: Map(день -> 'new' | 'full')
const moons = (a, b) => {
  const out = new Map(); let k = Math.floor((a - 10962) / 29.530588861) - 1;
  for (; ; k += .5) { const d = localDay(syzygy(k)); if (d > b) return out; if (d >= a) out.set(d, k % 1 ? 'full' : 'new'); }
};
const nearMoon = n => {
  let best = null;
  for (const [d, k] of moons(n - 16, n + 16)) if (!best || Math.abs(d - n) < Math.abs(best.d - n)) best = { d, k };
  const x = n - best.d, nw = best.k === 'new';
  return x === 0 ? (nw ? 'в новолуние' : 'в полнолуние') : x < 0 ? `за ${days(-x)} до ${nw ? 'новолуния' : 'полнолуния'}` : `через ${days(x)} после ${nw ? 'новолуния' : 'полнолуния'}`;
};

// ---------- рисунок луны ----------
const moon = (x, y, r, p, lit, dark) => {
  p = ((p % 1) + 1) % 1;
  const rx = r * Math.abs(Math.cos(2 * Math.PI * p)), a = p < .5 ? 1 : 0, b = p < .25 ? 0 : p < .5 ? 1 : p < .75 ? 0 : 1, f = v => v.toFixed(1);
  return `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" fill="${dark}"/>` + (p > .02 && p < .98 ? `<path fill="${lit}" d="M${f(x)} ${f(y - r)}A${r} ${r} 0 0 ${a} ${f(x)} ${f(y + r)}A${f(rx)} ${r} 0 0 ${b} ${f(x)} ${f(y - r)}Z"/>` : '');
};

// ---------- экран ----------
const draw = () => {
  const has = !!(st && st.periods.length);
  $('start').hidden = has; $('app').hidden = !has;
  if (!has) return;
  const c = calc(), me = at(c, c.T), left = c.next - c.T, N = c.len;
  $('demo').hidden = !demo;
  $('date').textContent = fmt(c.T);
  $('day').textContent = c.day;
  const pm = c.spread ? `, ±${days(c.spread)}` : '';
  $('next').textContent = left < -45 ? `Последняя запись: ${fmt(c.last.s)}` : left > 0 ? `Месячные ${fmt(c.next)},\nчерез ${days(left)}` : left === 0 ? 'Месячные ожидаются сегодня' : `Задержка ${days(-left)}`;
  let R = '';
  for (let d = 1; d <= N; d++) {
    const a = -Math.PI / 2 + (d - 1) / N * 2 * Math.PI, x = 195 + 160 * Math.cos(a), y = 195 + 160 * Math.sin(a);
    const now = d === Math.min(c.day, N), bleed = c.last.s + d - 1 <= (c.last.live ? Math.max(c.last.end, c.last.s + c.per - 1) : c.last.end);
    const r = Math.min(11, 160 * Math.PI / N * .66) + (now ? 3 : 0);
    if (now) R += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r + 6).toFixed(1)}" fill="#141B45" stroke="#fff" stroke-width="2"/>`;
    R += moon(x, y, +r.toFixed(1), (d - 1) / N, bleed ? '#F08CB8' : '#DCE4FF', bleed ? '#A4487C' : '#343F78');
  }
  $('ring').innerHTML = R;
  $('ring').setAttribute('aria-label', `День ${c.day}, обычная длина цикла ${days(N)}`);
  const stale = left < -45;
  $('phase').textContent = stale ? 'Давно не было записей' : left === 0 ? 'Скоро месячные' : NAME[me.k];
  const h = HINT[left === 0 ? 'pms' : me.k];
  $('hint').textContent = stale ? 'Отметь последние месячные, и прогноз снова заработает.' : h[c.T % h.length];
  $('bOv').hidden = c.curOv !== undefined || c.last.live || ['men', 'late'].includes(me.k) || c.day < 8 || stale;
  $('bMark').textContent = c.last.live ? 'Месячные закончились' : 'Отметить месячные';
  calendar(c); stats(c, pm);
};

const calendar = c => {
  const now = new Date(c.T * 864e5), y0 = now.getUTCFullYear(), m0 = now.getUTCMonth();
  if (view === null) view = 0;
  const first = Date.UTC(y0, m0 + view, 1) / 864e5, n = Date.UTC(y0, m0 + view + 1, 1) / 864e5 - first;
  const t = fmt(first, { month: 'long' }), yr = new Date(first * 864e5).getUTCFullYear();
  $('month').textContent = t[0].toUpperCase() + t.slice(1) + (yr !== y0 ? ' ' + yr : '');
  $('bPrev').disabled = view <= -36; $('bNext').disabled = view >= 6;
  let H = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map(d => `<i>${d}</i>`).join('');
  const sky = moons(first, first + n - 1);
  const off = (new Date(first * 864e5).getUTCDay() + 6) % 7;
  for (let i = 0; i < n; i++) {
    const d = first + i, a = at(c, d), real = c.ps.some(p => d >= p.s && d <= p.end), fut = !real && d > c.T && a?.k === 'men';
    const cls = (real ? 'p ' : fut ? 'f ' : a?.om ? 'om ' : a?.ov ? 'o ' : '') + (d === c.T ? 't' : '');
    const say = fmt(d) + (d === c.T ? ', сегодня' : '') + (real ? ', месячные' : fut ? ', прогноз месячных' : a?.om ? ', овуляция' : a?.ov ? ', примерная овуляция' : '') + (sky.has(d) ? sky.get(d) === 'new' ? ', новолуние' : ', полнолуние' : '');
    H += `<button class="${cls}" data-d="${d}" aria-label="${say}"${i ? '' : ` style="grid-column:${off + 1}"`}><span>${i + 1}</span>${sky.has(d) ? `<b class="${sky.get(d)}"></b>` : ''}</button>`;
  }
  $('grid').innerHTML = H;
};

const stats = (c, pm) => {
  const cy = c.cycles.filter(x => x.len >= 15 && x.len <= 60).slice(-8);
  $('avg').textContent = cy.length ? `В среднем ${days(c.len)}` : 'Статистика';
  $('few').hidden = cy.length > 1;
  $('few').textContent = cy.length ? 'График появится, когда будет записано два полных цикла.' : 'Здесь появятся длина цикла и график. Чтобы увидеть их сразу, отметь прошлые месячные в календаре.';
  const s = $('chart'); s.style.display = cy.length > 1 ? '' : 'none';
  if (cy.length > 1) {
    const W = s.clientWidth || 340, ls = cy.map(x => x.len), lo = Math.min(...ls, c.len), hi = Math.max(...ls, c.len), k = 80 / Math.max(hi - lo, 4);
    const X = i => 22 + i * (W - 44) / (cy.length - 1), Y = v => 120 - (v - lo) * k;
    s.setAttribute('viewBox', `0 0 ${W} 170`);
    s.setAttribute('aria-label', 'Длина циклов: ' + cy.map(x => `${fmt(x.s)} ${days(x.len)}`).join('; '));
    s.innerHTML = `<line x1="0" x2="${W}" y1="${Y(c.len)}" y2="${Y(c.len)}" stroke="#4A568F" stroke-width="2" stroke-dasharray="2 7" stroke-linecap="round"/><polyline fill="none" stroke="#9FB2FF" stroke-width="2" points="${cy.map((x, i) => X(i) + ',' + Y(x.len)).join(' ')}"/>` +
      cy.map((x, i) => `<circle cx="${X(i)}" cy="${Y(x.len)}" r="6" fill="#DCE4FF"/><text x="${X(i)}" y="${Y(x.len) - 14}" text-anchor="middle" font-size="16" fill="#fff">${x.len}</text><text x="${X(i)}" y="160" text-anchor="middle" font-size="14" fill="#AEBBEB">${fmt(x.s, { month: 'short' }).replace('.', '')}</text>`).join('');
  }
  const f = [];
  if (c.next > c.T) f.push(['Следующие', fmt(c.next) + pm]);
  if (c.used.length > 1) f.push(['Короткий и длинный', `${Math.min(...c.used)} и ${days(Math.max(...c.used))}`]);
  f.push(['Месячные обычно', days(c.per)]);
  if (c.luts.length) f.push(['От овуляции до месячных', days(c.lut)]);
  f.push(['Последние начались', nearMoon(c.last.s)]);
  $('facts').innerHTML = f.map(([a, b]) => `<div><span>${a}</span><span>${b}</span></div>`).join('');
};

// ---------- изменения ----------
const change = (fn, msg) => {
  const before = JSON.stringify(st); fn();
  st.periods.sort((a, b) => a.s < b.s ? -1 : 1);
  const ok = save(); $('sheet').close(); draw();
  toast(ok ? msg : 'Не получилось сохранить: память браузера недоступна', ok ? () => { st = JSON.parse(before); save(); draw(); } : null);
};
const toast = (m, u) => { clearTimeout(timer); undo = u; $('tText').textContent = m; $('tUndo').hidden = !u; $('toast').hidden = false; timer = setTimeout(() => $('toast').hidden = true, 6000); };
$('tUndo').onclick = () => { $('toast').hidden = true; undo?.(); };
const begin = n => change(() => {
  const c = calc(), near = st.periods.find(p => num(p.s) > n && num(p.s) - n <= 10);
  if (near) { near.s = iso(n); return; }               // начало было раньше, чем записано
  const e = n + c.per - 1;
  // прошлую незакрытую запись закрываем, чтобы она не считалась текущей
  st.periods.forEach(p => { if (p.e === null && num(p.s) < n) p.e = iso(Math.min(num(p.s) + c.per - 1, n - 1)); });
  st.periods.push({ s: iso(n), e: e < c.T ? iso(e) : null });
}, 'Начало отмечено: ' + fmt(n));
const finish = (s, n) => change(() => { st.periods.find(p => p.s === s).e = iso(n); }, 'Конец отмечен: ' + fmt(n));

const ovMark = n => change(() => { st.ovs = [...st.ovs.filter(x => Math.abs(num(x) - n) > 7), iso(n)].sort(); }, 'Овуляция отмечена: ' + fmt(n));
$('bOv').onclick = () => ovMark(today());
const sheet = (title, text, acts) => {
  $('sTitle').textContent = title; $('sText').textContent = text; $('sText').hidden = !text;
  $('acts').replaceChildren(...acts.map(a => {
    if (a instanceof Node) return a;
    const b = document.createElement('button'); b.textContent = a[0]; b.className = a[2] || 'sec'; b.onclick = a[1]; return b;
  }));
  if (!$('sheet').open) $('sheet').showModal();
};
const close = ['Закрыть', () => $('sheet').close(), 'link'];
$('sheet').onclick = e => { if (e.target === $('sheet')) $('sheet').close(); };

$('bMark').onclick = () => {
  const c = calc(), T = c.T, nm = ['Сегодня', 'Вчера', 'Позавчера'];
  if (c.last.live) {
    sheet('Когда закончились?', 'Последний день месячных. Другой день можно выбрать в календаре.', [...nm.map((x, i) => [x, () => finish(iso(c.last.s), T - i), i ? 'sec' : 'main']).filter((_, i) => T - i >= c.last.s), close]);
  } else {
    sheet('Когда начались?', 'Другой день можно выбрать в календаре.', [...nm.map((x, i) => [x, () => begin(T - i), i ? 'sec' : 'main']).filter((_, i) => T - i > c.last.end), close]);
  }
};
$('grid').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  const n = +b.dataset.d, c = calc(), a = at(c, n), acts = [];
  const p = c.ps.find(p => n >= p.s && n <= p.end), prev = [...c.ps].reverse().find(p => p.s <= n);
  if (n <= c.T) {
    if (p) {
      if (n !== p.s) acts.push(['Начались в этот день', () => change(() => { st.periods.find(q => q.s === iso(p.s)).s = iso(n); }, 'Начало отмечено: ' + fmt(n))]);
      if (n !== p.e) acts.push(['Закончились в этот день', () => finish(iso(p.s), n)]);
      acts.push(['Удалить эти месячные', () => {
        if (st.periods.length === 1) return toast('Это единственная запись. Сначала отметь другую или удали всё внизу экрана.'), $('sheet').close();
        change(() => { st.periods = st.periods.filter(q => q.s !== iso(p.s)); }, 'Запись удалена');
      }]);
    } else {
      if (!prev || n - prev.s > 10) acts.push(['Месячные начались в этот день', () => begin(n), 'main']);
      else acts.push(['Месячные шли до этого дня', () => finish(iso(prev.s), n), 'main']);
    }
  }
  if (n <= c.T && !p) {
    const has = st.ovs.includes(iso(n));
    acts.push(has ? ['Убрать отметку овуляции', () => change(() => { st.ovs = st.ovs.filter(x => x !== iso(n)); }, 'Отметка овуляции убрана')] : ['Овуляция в этот день', () => ovMark(n)]);
  }
  const info = a ? (a.k === 'late' ? `День ${a.d}, месячные ещё не начались` : `${n > c.T ? 'Прогноз: день' : 'День'} ${a.d}, ${NAME[a.k].toLowerCase()}`) : 'Раньше первой записи';
  const sky = moons(n, n).get(n);
  sheet(fmt(n, { day: 'numeric', month: 'long', weekday: 'long' }), info + (sky ? (sky === 'new' ? '. Новолуние' : '. Полнолуние') : ''), [...acts, close]);
};
$('bPrev').onclick = () => { view--; calendar(calc()); };
$('bNext').onclick = () => { view++; calendar(calc()); };

// ---------- копия ----------
const area = (id, label) => { const t = document.createElement('textarea'); t.id = id; t.setAttribute('aria-label', label); return t; };
$('bSave').onclick = () => {
  const text = JSON.stringify(st), t = area('copy', 'Копия записей'); t.value = text; t.readOnly = true;
  const acts = [t, ['Скопировать', async () => {
    try { await navigator.clipboard.writeText(text); } catch { t.select(); document.execCommand('copy'); }
    $('sheet').close(); toast('Скопировано. Вставь в заметки.');
  }, 'main']];
  if (!framed) acts.push(['Сохранить файлом', async () => {
    const f = new File([text], `luna-luna-${iso(today())}.json`, { type: 'application/json' });
    try { if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f] }); return; } } catch (e) { if (e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }]);
  sheet('Копия записей', 'Сохрани этот текст в заметках. По нему можно вернуть все записи или перенести их на другой телефон.', [...acts, close]);
};
const restore = () => {
  const t = area('paste', 'Текст копии'); t.placeholder = 'Вставь текст копии сюда';
  const f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json,text/plain'; f.hidden = true;
  f.onchange = async () => { if (f.files[0]) t.value = await f.files[0].text(); };
  sheet('Восстановить записи', st && !demo ? 'Записи из копии заменят те, что есть сейчас.' : '', [t, f, ['Выбрать файл', () => f.click()], ['Восстановить', () => {
    let o; try { o = clean(JSON.parse(t.value)); } catch { o = null; }
    if (!o || !o.periods.length) { $('sText').hidden = false; $('sText').textContent = 'Это не похоже на копию записей. Проверь, что текст вставлен целиком.'; return; }
    const was = st, wasDemo = demo; demo = false; st = o; view = null;
    const ok = save(); $('sheet').close(); draw(); scrollTo(0, 0);
    toast(ok ? 'Записи восстановлены' : 'Не получилось сохранить: память браузера недоступна', ok && was && !wasDemo ? () => { st = was; save(); draw(); } : null);
  }, 'main'], close]);
};
$('bRest').onclick = $('bRest0').onclick = restore;
$('bWipe').onclick = () => sheet('Удалить все записи?', 'Вернуть их можно будет только из копии.', [['Удалить', () => {
  if (!demo) try { localStorage.removeItem(KEY); } catch {}
  st = null; demo = false; view = null; $('sheet').close(); draw(); scrollTo(0, 0);
}, 'sec'], close]);

// ---------- начало ----------
$('iStart').max = iso(today());
$('start').onsubmit = e => {
  e.preventDefault();
  const v = $('iStart').value, c = +$('iCyc').value, p = +$('iPer').value, T = today();
  const bad = !v ? 'Выбери дату начала последних месячных.' : num(v) > T ? 'Эта дата ещё не наступила.' : T - num(v) > 365 ? 'Выбери дату за последний год.' : !(c >= 15 && c <= 60) ? 'Длина цикла должна быть от 15 до 60 дней.' : !(p >= 1 && p <= 10) ? 'Месячные должны длиться от 1 до 10 дней.' : '';
  $('err').hidden = !bad; $('err').textContent = bad; if (bad) return;
  const n = num(v), end = n + Math.round(p) - 1;
  st = { v: 1, periods: [{ s: v, e: end < T ? iso(end) : null }], cyc: Math.round(c), per: Math.round(p), ovs: [] }; demo = false; view = null;
  const ok = save(); draw(); scrollTo(0, 0);
  if (!ok) toast('Не получилось сохранить: память браузера недоступна');
  navigator.storage?.persist?.().catch(() => {});
};
$('bDemo').onclick = () => {
  let s = today() - 9; const a = [{ s: iso(s), e: iso(s + 4) }];
  for (const l of [26, 30, 28, 29, 27]) { s -= l; a.unshift({ s: iso(s), e: iso(s + 4) }); }
  st = { v: 1, periods: a, cyc: 28, per: 5, ovs: [iso(today() - 23)] }; demo = true; view = null; draw(); scrollTo(0, 0);
};
$('bOwn').onclick = () => { st = null; demo = false; view = null; draw(); scrollTo(0, 0); };
$('logo').innerHTML = moon(78, 66, 56, .32, '#DCE4FF', '#343F78') + moon(166, 84, 28, .72, '#F08CB8', '#A4487C');
$('ios').hidden = framed || !(/iPhone|iPad/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || navigator.standalone === true;

st = load(); draw();
let seen = today();
document.addEventListener('visibilitychange', () => { if (!document.hidden && today() !== seen) { seen = today(); view = null; $('iStart').max = iso(seen); draw(); } });
addEventListener('resize', () => { if (st?.periods.length) { const c = calc(); stats(c, c.spread ? `, ±${days(c.spread)}` : ''); } });
if (!framed && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
