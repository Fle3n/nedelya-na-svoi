// QR-код для плаката наставника: ссылка на игру с кодом недели и регионом.
// Своя реализация по стандарту ISO/IEC 18004 без сторонних библиотек: байтовый режим, уровень коррекции M, версии 1–10
// (до 213 байт — с запасом для ссылки). Проверено тестами: код совпадает с эталонным генератором и читается сканером.
(function (N) {
  'use strict';

  // Уровень M, версии 1–10: сколько блоков и сколько байт коррекции в каждом
  const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
  const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
  const MAX_VERSION = 10;

  // Сколько модулей занимают данные (без служебных узоров), по формуле из стандарта
  function rawModules(ver) {
    let n = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      const align = Math.floor(ver / 7) + 2;
      n -= (25 * align - 10) * align - 55;
      if (ver >= 7) n -= 36;
    }
    return n;
  }
  const dataCodewords = (ver) => Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[ver] * BLOCKS[ver];

  // Умножение в поле Галуа GF(2^8) с образующим многочленом 0x11D
  function gfMul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xff;
  }
  function rsDivisor(degree) {
    const r = new Array(degree).fill(0);
    r[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
      for (let j = 0; j < degree; j++) {
        r[j] = gfMul(r[j], root);
        if (j + 1 < degree) r[j] ^= r[j + 1];
      }
      root = gfMul(root, 0x02);
    }
    return r;
  }
  function rsRemainder(data, divisor) {
    const r = new Array(divisor.length).fill(0);
    for (const b of data) {
      const f = b ^ r.shift();
      r.push(0);
      divisor.forEach((c, i) => { r[i] ^= gfMul(c, f); });
    }
    return r;
  }

  function utf8(text) {
    return Array.from(new TextEncoder().encode(text));
  }

  // Биты сообщения: режим «байты», длина, данные, конец и заполнители
  function codewords(bytes, ver) {
    const bits = [];
    const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
    put(0b0100, 4);
    put(bytes.length, ver < 10 ? 8 : 16);
    bytes.forEach((b) => put(b, 8));
    const cap = dataCodewords(ver) * 8;
    put(0, Math.min(4, cap - bits.length));
    put(0, (8 - (bits.length % 8)) % 8);
    for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
    const out = [];
    for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
    return out;
  }

  // Делим на блоки, добавляем коррекцию Рида — Соломона и перемешиваем блоки
  function withEcc(data, ver) {
    const nBlocks = BLOCKS[ver];
    const eccLen = ECC_PER_BLOCK[ver];
    const raw = Math.floor(rawModules(ver) / 8);
    const nShort = nBlocks - (raw % nBlocks);
    const shortLen = Math.floor(raw / nBlocks);
    const div = rsDivisor(eccLen);
    const blocks = [];
    for (let i = 0, k = 0; i < nBlocks; i++) {
      const dat = data.slice(k, k + shortLen - eccLen + (i < nShort ? 0 : 1));
      k += dat.length;
      const ecc = rsRemainder(dat, div);
      if (i < nShort) dat.push(0);
      blocks.push(dat.concat(ecc));
    }
    const out = [];
    for (let i = 0; i < blocks[0].length; i++) {
      blocks.forEach((b, j) => { if (i !== shortLen - eccLen || j >= nShort) out.push(b[i]); });
    }
    return out;
  }

  function alignPositions(ver, size) {
    if (ver === 1) return [];
    const n = Math.floor(ver / 7) + 2;
    const step = Math.floor((ver * 8 + n * 3 + 5) / (n * 4 - 4)) * 2;
    const res = [6];
    for (let pos = size - 7; res.length < n; pos -= step) res.splice(1, 0, pos);
    return res;
  }

  const MASKS = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];

  function build(bytes, ver, mask) {
    const size = ver * 4 + 17;
    const m = Array.from({ length: size }, () => new Array(size).fill(false));
    const fn = Array.from({ length: size }, () => new Array(size).fill(false));
    const set = (x, y, dark) => { m[y][x] = dark; fn[y][x] = true; };

    // Поисковые узоры в трёх углах, полосы синхронизации, выравнивающие узоры
    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const x = cx + dx, y = cy + dy;
          if (x < 0 || y < 0 || x >= size || y >= size) continue;
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          set(x, y, d !== 2 && d !== 4);
        }
      }
    }
    const al = alignPositions(ver, size);
    al.forEach((ax, i) => al.forEach((ay, j) => {
      const last = al.length - 1;
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));

    // Служебная информация: уровень коррекции и маска (дважды), номер версии для версий 7+
    const fmtData = (0 << 3) | mask; // 0 — уровень M
    let rem = fmtData;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const fmt = ((fmtData << 10) | rem) ^ 0x5412;
    const bit = (v, i) => ((v >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(fmt, i));
    set(8, 7, bit(fmt, 6));
    set(8, 8, bit(fmt, 7));
    set(7, 8, bit(fmt, 8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(fmt, i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(fmt, i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(fmt, i));
    set(8, size - 8, true);
    if (ver >= 7) {
      let r = ver;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
      const vb = (ver << 12) | r;
      for (let i = 0; i < 18; i++) {
        const a = size - 11 + (i % 3), b = Math.floor(i / 3);
        set(a, b, bit(vb, i));
        set(b, a, bit(vb, i));
      }
    }

    // Данные змейкой снизу вверх по парам столбцов
    const data = withEcc(codewords(bytes, ver), ver);
    let k = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let v = 0; v < size; v++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const up = ((right + 1) & 2) === 0;
          const y = up ? size - 1 - v : v;
          if (!fn[y][x] && k < data.length * 8) {
            m[y][x] = bit(data[k >>> 3], 7 - (k & 7));
            k++;
          }
        }
      }
    }
    const mk = MASKS[mask];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && mk(x, y)) m[y][x] = !m[y][x];
    return m;
  }

  // Штраф за неудобные для сканера узоры — выбираем маску с наименьшим (правила из стандарта)
  function penalty(m) {
    const size = m.length;
    let p = 0;
    const lines = [];
    for (let i = 0; i < size; i++) {
      lines.push(m[i]);
      lines.push(m.map((row) => row[i]));
    }
    const finderA = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0].join('');
    const finderB = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1].join('');
    for (const line of lines) {
      let run = 1;
      for (let i = 1; i <= size; i++) {
        if (i < size && line[i] === line[i - 1]) { run++; continue; }
        if (run >= 5) p += 3 + (run - 5);
        run = 1;
      }
      // узоры, похожие на поисковый, с белым полем с одной стороны (поле вокруг кода считается белым)
      const s = '0000' + line.map((v) => (v ? 1 : 0)).join('') + '0000';
      for (let i = 0; i + 11 <= s.length; i++) {
        const w = s.slice(i, i + 11);
        if (w === finderA || w === finderB) p += 40;
      }
    }
    for (let y = 0; y < size - 1; y++) {
      for (let x = 0; x < size - 1; x++) {
        const c = m[y][x];
        if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3;
      }
    }
    let dark = 0;
    m.forEach((row) => row.forEach((v) => { if (v) dark++; }));
    const total = size * size;
    p += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
    return p;
  }

  // Матрица QR-кода: массив строк из true (тёмный модуль) и false
  function encode(text, opts = {}) {
    const bytes = utf8(text);
    let ver = opts.version || 1;
    while (ver <= MAX_VERSION && (bytes.length + (ver < 10 ? 2 : 3)) > dataCodewords(ver)) ver++;
    if (ver > MAX_VERSION) throw new Error('Слишком длинный текст для QR-кода');
    if (opts.mask != null) return { version: ver, mask: opts.mask, modules: build(bytes, ver, opts.mask) };
    let best = null;
    for (let mask = 0; mask < 8; mask++) {
      const modules = build(bytes, ver, mask);
      const score = penalty(modules);
      if (!best || score < best.score) best = { version: ver, mask, modules, score };
    }
    return best;
  }

  // SVG: каждый ряд — один путь из тёмных отрезков, вокруг белое поле в 4 модуля
  function svg(text, opts = {}) {
    const { modules } = encode(text);
    const size = modules.length;
    const q = 4;
    let d = '';
    modules.forEach((row, y) => {
      let x = 0;
      while (x < size) {
        if (!row[x]) { x++; continue; }
        const start = x;
        while (x < size && row[x]) x++;
        d += `M${start + q} ${y + q}h${x - start}v1h-${x - start}z`;
      }
    });
    const full = size + q * 2;
    const label = opts.label ? ` role="img" aria-label="${String(opts.label).replace(/"/g, '&quot;')}"` : ' aria-hidden="true"';
    return `<svg class="qr" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges"${label}><rect width="${full}" height="${full}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  }

  N.qr = { encode, svg, dataCodewords };
})(window.NNS);
