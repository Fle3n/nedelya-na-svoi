// Корзина на продуктовый сертификат: что купить на 2, 3, 5 тысяч, чтобы семье хватило не только калорий,
// но и белка, и овощей с фруктами. Без DOM — проверяется тестами.
//
// Как считаем. Для каждого числа дней D (с шагом полдня) собираем самую дешёвую корзину, которая закрывает
// нормы семьи на D дней, и берём наибольшее D, которое укладывается в сертификат. Корзина собирается в три шага:
//   1) овощи и фрукты — 400 г в день на взрослого (ВОЗ), детям меньше; не меньше пятой части — фрукты;
//   2) белок — половина нормы из животных продуктов (МР 2.3.1.0253-21), из них не меньше четверти — молочное;
//   3) калории — крупы, хлеб, картофель, масло, сахар.
// В каждом шаге берём самое дешёвое за килограмм, грамм белка или килокалорию, но с потолком на каждый продукт:
// чтобы не получилась «неделя на одной гречке». Сертификат тратится за один раз, поэтому скоропортящегося
// берём не больше, чем семья успеет съесть до конца срока; мясо и хлеб можно заморозить.
(function (N) {
  'use strict';
  const G = N.engine;
  const P = G.P;

  // Нормы МР 2.3.1.0253-21: взрослые 18–29 лет и пожилые 65–74 года — вторая группа активности (КФА 1,6–1,7),
  // дети — по возрасту. Овощи и фрукты: 400 г взрослым по рекомендации ВОЗ, детям меньше.
  const TYPES = [
    { id: 'woman', name: 'Женщина', age: '18–44 лет', kcal: 2200, prot: 72, vf: 400 },
    { id: 'man', name: 'Мужчина', age: '18–44 лет', kcal: 2750, prot: 89, vf: 400 },
    { id: 'teen', name: 'Подросток', age: '11–17 лет', kcal: 2500, prot: 75, vf: 400 },
    { id: 'kid', name: 'Ребёнок', age: '7–10 лет', kcal: 2100, prot: 63, vf: 300 },
    { id: 'small', name: 'Ребёнок', age: '3–6 лет', kcal: 1800, prot: 54, vf: 250 },
    { id: 'grandma', name: 'Пожилая женщина', age: '65+ лет', kcal: 1900, prot: 67, vf: 400 },
    { id: 'grandpa', name: 'Пожилой мужчина', age: '65+ лет', kcal: 2400, prot: 84, vf: 400 },
  ];
  const T = Object.fromEntries(TYPES.map((t) => [t.id, t]));
  const PRESETS = [
    { id: 'mom2', name: 'Мама и двое детей', family: { woman: 1, kid: 1, small: 1 } },
    { id: 'four', name: 'Семья из четырёх', family: { woman: 1, man: 1, teen: 1, kid: 1 } },
    { id: 'old2', name: 'Пожилая пара', family: { grandma: 1, grandpa: 1 } },
    { id: 'grad', name: 'Выпускник', family: { man: 1 } },
  ];
  const AMOUNTS = [2000, 3000, 5000, 7000, 10000];
  const MAX_DAYS = 30; // дальше за один поход в магазин не планируем: остаток сертификата — на следующий раз

  // Что и в каких долях можно брать. Доля — потолок от нормы шага на весь срок.
  const VF = { morkov: 0.25, luk: 0.1, kapusta: 0.3, svekla: 0.15, ogurcy: 0.1, pomidory: 0.1, ovoshi_zam: 0.2, yabloki: 0.3, banany: 0.15 };
  const FRUIT = ['yabloki', 'banany'];
  const ANIMAL = { okorochka: 0.35, farsh: 0.2, tushenka: 0.2, ryba_konserv: 0.2, yaica: 0.3, tvorog: 0.2, moloko: 0.25, kefir: 0.15, syr: 0.15, pelmeni: 0.1, sosiski: 0.1 };
  const DAIRY = ['moloko', 'kefir', 'tvorog', 'syr'];
  const ENERGY = { grechka: 0.15, ris: 0.12, makarony: 0.15, gerkules: 0.12, psheno: 0.08, goroh: 0.08, hleb: 0.15, kartofel: 0.12, maslo_pods: 0.1, sahar: 0.05 };
  // На оставшиеся деньги — то, что долго хранится и полезно: запас, а не сладкое
  const EXTRA = ['yaica', 'yabloki', 'ryba_konserv', 'grechka', 'morkov', 'gerkules', 'kartofel', 'tushenka'];

  function needsOf(family) {
    const n = { kcal: 0, prot: 0, vf: 0, persons: 0 };
    for (const [id, q] of Object.entries(family || {})) {
      const t = T[id];
      if (!t || !(q > 0)) continue;
      n.kcal += t.kcal * q; n.prot += t.prot * q; n.vf += t.vf * q; n.persons += q;
    }
    return n;
  }

  const packPrice = (units, pid) => {
    const p = P[pid];
    return Math.max(1, Math.round(p.basis === 'pack' ? units[pid] : (units[pid] * p.pack) / 1000));
  };
  const per100 = (pid, key) => P[pid][key] / 100;
  // Какую часть срока продукт может закрыть: молоко хранится 5 дней — на 10 дней его берём вдвое меньше.
  // Мясо и хлеб можно заморозить, поэтому для них ограничения нет.
  const shelfShare = (pid, days) => (P[pid].freeze ? 1 : Math.min(1, P[pid].shelf / days));

  // Самая дешёвая корзина на days дней (в граммах), до округления до упаковок, и потолок каждого продукта в граммах
  function grams(units, need, days) {
    const g = {};
    const caps = {};
    const add = (pid, x) => { if (x > 0) g[pid] = (g[pid] || 0) + x; };
    const rub = (pid) => packPrice(units, pid) / P[pid].pack; // ₽ за грамм

    // заполняем «value» (функция от граммов) до цели самым дешёвым, с потолками cap(pid) в граммах
    function fill(list, target, valuePerG, cap) {
      let got = 0;
      const sorted = list.slice().sort((a, b) => rub(a) / valuePerG(a) - rub(b) / valuePerG(b));
      for (const pid of list) caps[pid] = Math.max(caps[pid] || 0, cap(pid));
      for (const pid of sorted) {
        if (got >= target) break;
        const room = cap(pid) - (g[pid] || 0);
        if (room <= 0) continue;
        const x = Math.min(room, (target - got) / valuePerG(pid));
        add(pid, x);
        got += x * valuePerG(pid);
      }
      return got;
    }

    // 1. Овощи и фрукты
    const V = need.vf * days;
    const vfCap = (pid) => VF[pid] * V * shelfShare(pid, days);
    const fruit = fill(FRUIT, V * 0.2, () => 1, vfCap);
    fill(Object.keys(VF), V - fruit, () => 1, vfCap);

    // 2. Животный белок: половина нормы, из неё не меньше четверти — молочное
    const A = need.prot * days * 0.5;
    const protCap = (pid) => (ANIMAL[pid] * A * shelfShare(pid, days)) / per100(pid, 'prot');
    const protG = (pid) => per100(pid, 'prot');
    const dairy = fill(DAIRY, A * 0.25, protG, protCap);
    fill(Object.keys(ANIMAL), A - dairy, protG, protCap);

    // 3. Калории
    const K = need.kcal * days;
    const kcalNow = Object.entries(g).reduce((s, [pid, x]) => s + x * per100(pid, 'kcal'), 0);
    const kcalCap = (pid) => (ENERGY[pid] * K * shelfShare(pid, days)) / per100(pid, 'kcal');
    const kcalG = (pid) => per100(pid, 'kcal');
    // картошка — основа супов и вторых блюд: хотя бы немного, даже если крупы дешевле за калорию
    const potato = fill(['kartofel'], Math.min(K * 0.06, K - kcalNow), kcalG, kcalCap);
    fill(Object.keys(ENERGY), K - kcalNow - potato, kcalG, kcalCap);
    return { g, caps };
  }

  function totals(packs) {
    const t = { kcal: 0, prot: 0, animal: 0, vf: 0 };
    for (const [pid, q] of Object.entries(packs)) {
      const gr = q * P[pid].pack;
      t.kcal += gr * per100(pid, 'kcal');
      t.prot += gr * per100(pid, 'prot');
      if (ANIMAL[pid] != null) t.animal += gr * per100(pid, 'prot');
      if (P[pid].vf) t.vf += gr;
    }
    return t;
  }
  const costOf = (units, packs) => Object.entries(packs).reduce((s, [pid, q]) => s + packPrice(units, pid) * q, 0);

  // Округляем до упаковок и докладываем, если после округления чего-то не хватает
  function toPacks(units, need, days, { g, caps }) {
    const packs = {};
    for (const [pid, x] of Object.entries(g)) {
      const q = Math.round(x / P[pid].pack);
      if (q > 0) packs[pid] = q;
      else if (x >= 0.3 * P[pid].pack) packs[pid] = 1;
    }
    const goal = { kcal: need.kcal * days, prot: need.prot * days, animal: need.prot * days * 0.5, vf: need.vf * days };
    const lists = { vf: Object.keys(VF), animal: Object.keys(ANIMAL), prot: Object.keys(ANIMAL), kcal: Object.keys(ENERGY) };
    const val = { vf: () => 1, animal: (pid) => per100(pid, 'prot'), prot: (pid) => per100(pid, 'prot'), kcal: (pid) => per100(pid, 'kcal') };
    for (let guard = 0; guard < 200; guard++) {
      const t = totals(packs);
      const short = ['vf', 'animal', 'prot', 'kcal'].find((k) => t[k] < goal[k] - 1e-6);
      if (!short) break;
      // самое дешёвое за единицу недостающего — из того, что ещё не вышло за свой потолок (с запасом в упаковку)
      const fits = (pid) => ((packs[pid] || 0) + 1) * P[pid].pack <= (caps[pid] || 0) * 1.5 + P[pid].pack;
      const lasting = (pid) => P[pid].freeze || P[pid].shelf >= days;
      const pool = lists[short].filter(fits);
      const cand = pool.length ? pool : lists[short].filter(lasting);
      const best = cand.slice().sort((a, b) => packPrice(units, a) / (P[a].pack * val[short](a)) - packPrice(units, b) / (P[b].pack * val[short](b)))[0];
      packs[best] = (packs[best] || 0) + 1;
    }
    return packs;
  }

  function basketFor(units, need, days) {
    const packs = toPacks(units, need, days, grams(units, need, days));
    return { packs, cost: costOf(units, packs) };
  }

  // «Самое дешёвое и сытное»: только крупы, макароны, хлеб, картофель, сахар и масло — как часто и покупают.
  // Нужна для сравнения: калорий много, а белка, овощей и фруктов мало или нет совсем.
  const CHEAP = { makarony: 0.25, ris: 0.15, psheno: 0.1, hleb: 0.2, kartofel: 0.1, sahar: 0.1, maslo_pods: 0.1 };
  function cheapBasket(units, amount) {
    const packs = {};
    let cost = 0;
    // раскладываем сумму по долям, затем докупаем самое дешёвое за калорию на остаток
    for (const [pid, share] of Object.entries(CHEAP)) {
      const q = Math.floor((amount * share) / packPrice(units, pid));
      if (q > 0) { packs[pid] = q; cost += q * packPrice(units, pid); }
    }
    const byKcal = Object.keys(CHEAP).sort((a, b) => packPrice(units, a) / (P[a].pack * per100(a, 'kcal')) - packPrice(units, b) / (P[b].pack * per100(b, 'kcal')));
    for (const pid of byKcal) {
      while (cost + packPrice(units, pid) <= amount) { packs[pid] = (packs[pid] || 0) + 1; cost += packPrice(units, pid); }
    }
    return { packs, cost };
  }

  // Порядок как в магазине: по отделам
  const CAT = N.categories.map((c) => c.id);
  const order = (pid) => CAT.indexOf(P[pid].cat) * 100 + N.products.indexOf(P[pid]);

  function make(opts) {
    const units = G.unitPrices(opts.region);
    const amount = Math.max(0, Math.round(opts.amount || 0));
    const need = needsOf(opts.family);
    const empty = { amount, region: opts.region, need, days: 0, cost: 0, left: amount, items: [], cover: { kcal: 0, prot: 0, animal: 0, vf: 0 }, cheap: null, recipes: [], perPersonDay: 0 };
    if (!need.persons || amount <= 0) return empty;

    // наибольший срок с шагом полдня, на который хватает сертификата
    let best = null;
    for (let d = 0.5; d <= MAX_DAYS; d += 0.5) {
      const b = basketFor(units, need, d);
      if (b.cost > amount) break;
      best = { days: d, ...b };
    }
    if (!best) {
      const one = basketFor(units, need, 1);
      return { ...empty, short: one.cost }; // не хватает даже на полдня — показываем, сколько стоит день
    }

    // остаток — на запас долгого хранения, по кругу, не больше двух упаковок сверху
    const packs = { ...best.packs };
    let cost = best.cost;
    const added = {};
    for (let round = 0; round < 2; round++) {
      for (const pid of EXTRA) {
        const pr = packPrice(units, pid);
        if (cost + pr > amount) continue;
        packs[pid] = (packs[pid] || 0) + 1;
        added[pid] = (added[pid] || 0) + 1;
        cost += pr;
      }
    }

    const t = totals(packs);
    const items = Object.entries(packs).map(([pid, q]) => {
      const p = P[pid];
      let note = '';
      if (p.freeze && p.shelf < best.days) note = 'часть заморозить';
      else if (p.shelf < best.days) note = `съесть за ${p.shelf} ${G.plural(p.shelf, ['день', 'дня', 'дней'])}`;
      return { pid, q, price: packPrice(units, pid), sum: q * packPrice(units, pid), extra: added[pid] || 0, note };
    }).sort((a, b) => order(a.pid) - order(b.pid));

    const cheap = cheapBasket(units, amount);
    const ct = totals(cheap.packs);
    const daysOf = (x, perDay) => (perDay > 0 ? x / perDay : 0);
    const has = new Set(Object.keys(packs));
    const recipes = N.recipes.filter((r) => r.ing.every(([pid]) => has.has(pid))).map((r) => r.id);

    const cover = { kcal: daysOf(t.kcal, need.kcal), prot: daysOf(t.prot, need.prot), animal: daysOf(t.animal, need.prot * 0.5), vf: daysOf(t.vf, need.vf) };
    // Срок — сколько дней закрыты все четыре нормы сразу (после округления до упаковок он бывает чуть больше расчётного)
    const all = Math.min(cover.kcal, cover.prot, cover.animal, cover.vf);
    const days = Math.min(MAX_DAYS, Math.max(best.days, Math.floor(all * 2) / 2));
    return {
      amount, region: opts.region, need,
      days, month: all >= MAX_DAYS, cost, left: amount - cost, items, recipes,
      perPersonDay: cost / (days * need.persons),
      cover,
      cheap: { cost: cheap.cost, kcal: daysOf(ct.kcal, need.kcal), prot: daysOf(ct.prot, need.prot), animal: daysOf(ct.animal, need.prot * 0.5), vf: daysOf(ct.vf, need.vf) },
    };
  }

  // «8 дней», «8,5 дня», «1 день»
  function daysText(d) {
    if (d % 1) return `${String(d).replace('.', ',')} дня`;
    return `${d} ${G.plural(d, ['день', 'дня', 'дней'])}`;
  }

  // Текст списка для заметок и мессенджера
  function asText(res, regionName) {
    const lines = [
      `Корзина на сертификат ${G.fmtRub(res.amount)} — ${regionName}`,
      `${res.month ? 'Хватит на месяц и больше' : `Хватит на ${daysText(res.days)}`}: калории, белок, овощи и фрукты по норме. По списку ${G.fmtRub(res.cost)}.`,
      '',
    ];
    for (const it of res.items) lines.push(`☐ ${P[it.pid].name} — ${it.q} × ${G.fmtPack(it.pid)}, ${G.fmtRub(it.sum)}${it.note ? ` (${it.note})` : ''}`);
    lines.push('', 'Составлено в «Неделе на свои»: https://fle3n.github.io/nedelya-na-svoi/#cert');
    return lines.join('\n');
  }

  N.cert = { TYPES, PRESETS, AMOUNTS, MAX_DAYS, make, asText, daysText, needsOf, cheapBasket };
})(window.NNS);
