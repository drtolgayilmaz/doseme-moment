// Döşeme moment hesabı — TS 500 (Şubat 2000) Madde 11.4.3, Denk. 11.3, Çizelge 11.1.
// m = ll/ls mesnet eksenleri arasındaki uzunluklarla, moment net kısa açıklık lsn ile hesaplanır (TS 500 Bölüm 11 simgeleri).
// Arayüzden bağımsızdır; tarayıcıda `SlabCore`, Node'da `require` ile kullanılır.
(function (root) {
  "use strict";

  const RATIOS = [1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.75, 2.0];

  // α x 1000. null: o doğrultuda sürekli kenar yok, mesnet momenti tanımsız.
  const TYPES = {
    1: {
      name: "Dört kenar sürekli",
      shortSupport: [33, 40, 45, 50, 54, 59, 71, 83],
      shortSpan: [25, 30, 34, 38, 41, 45, 53, 62],
      longSupport: 33,
      longSpan: 25,
    },
    2: {
      name: "Bir kenar süreksiz",
      shortSupport: [42, 47, 53, 57, 61, 65, 75, 85],
      shortSpan: [31, 35, 40, 43, 46, 49, 56, 64],
      longSupport: 41,
      longSpan: 31,
    },
    3: {
      name: "İki komşu kenar süreksiz",
      shortSupport: [49, 56, 62, 66, 70, 73, 82, 90],
      shortSpan: [37, 42, 47, 50, 53, 55, 62, 68],
      longSupport: 49,
      longSpan: 37,
    },
    4: {
      name: "İki kısa kenar süreksiz",
      shortSupport: [56, 61, 65, 69, 71, 73, 77, 80],
      shortSpan: [44, 46, 49, 51, 53, 55, 58, 60],
      longSupport: null,
      longSpan: 44,
    },
    5: {
      name: "İki uzun kenar süreksiz",
      shortSupport: null,
      shortSpan: [44, 53, 60, 65, 68, 71, 77, 80],
      longSupport: 56,
      longSpan: 44,
    },
    6: {
      name: "Üç kenar süreksiz",
      shortSupport: [58, 65, 71, 77, 81, 85, 92, 98],
      shortSpan: [44, 49, 54, 58, 61, 64, 69, 74],
      longSupport: 58,
      longSpan: 44,
    },
    7: {
      name: "Dört kenar süreksiz",
      shortSupport: null,
      shortSpan: [50, 57, 62, 67, 71, 75, 81, 83],
      longSupport: null,
      longSpan: 50,
    },
  };

  // m > 2 için eşdeğer kiriş (Ahmet Topçu, Betonarme 2 ders notu, s. 183).
  // Anahtar: kısa doğrultuda sürekli (ankastre) uç sayısı. Katsayılar pd·lsn² ile çarpılır.
  const BEAMS = {
    0: { name: "İki ucu basit mesnetli kiriş", span: 1 / 8, spanText: "1/8", support: null, supportText: null },
    1: { name: "Bir ucu ankastre, diğer ucu basit mesnetli kiriş", span: 9 / 128, spanText: "9/128", support: 1 / 8, supportText: "1/8" },
    2: { name: "İki ucu ankastre kiriş", span: 1 / 24, spanText: "1/24", support: 1 / 12, supportText: "1/12" },
  };

  function interpolate(values, m) {
    if (m <= RATIOS[0]) return values[0];
    for (let i = 1; i < RATIOS.length; i++) {
      if (m <= RATIOS[i]) {
        const t = (m - RATIOS[i - 1]) / (RATIOS[i] - RATIOS[i - 1]);
        return values[i - 1] + t * (values[i] - values[i - 1]);
      }
    }
    return values[values.length - 1];
  }

  // Kare döşemede net açıklığı küçük olan doğrultu kısa sayılır.
  function shortAxis({ lx, ly, lxn, lyn }) {
    if (lx !== ly) return lx < ly ? "x" : "y";
    return lyn < lxn ? "y" : "x";
  }

  // Kenarlar: l/r (sol/sağ) X doğrultusunun, t/b (üst/alt) Y doğrultusunun mesnetleridir.
  function typeFromEdges({ l, r, t, b }, short) {
    const count = [l, r, t, b].filter(Boolean).length;
    if (count === 4) return 1;
    if (count === 3) return 2;
    if (count === 1) return 6;
    if (count === 0) return 7;
    if (l !== r) return 3;
    // Karşılıklı iki kenar: kısa doğrultunun mesnetleri (uzun kenarlar) sürekliyse tip 4.
    return (l ? "x" : "y") === short ? 4 : 5;
  }

  function edgesForType(type, short) {
    const [s1, s2, l1, l2] = {
      1: [1, 1, 1, 1],
      2: [1, 1, 1, 0],
      3: [0, 1, 1, 0],
      4: [1, 1, 0, 0],
      5: [0, 0, 1, 1],
      6: [0, 1, 0, 0],
      7: [0, 0, 0, 0],
    }[type].map(Boolean);
    return short === "x"
      ? { l: s1, r: s2, t: l1, b: l2 }
      : { t: s1, b: s2, l: l1, r: l2 };
  }

  // Tip numarasıyla hesap (mesnet momentleri negatif).
  function momentsByType(input, type) {
    const row = TYPES[type];
    if (!row) throw new RangeError("Döşeme tipi 1–7 olmalı.");
    const { lx, ly, lxn, lyn, pd } = input;
    const short = shortAxis(input);
    const m = Math.max(lx, ly) / Math.min(lx, ly);
    const mUsed = Math.min(m, 2);
    const lsn = short === "x" ? lxn : lyn;
    const scale = pd * lsn * lsn;
    const part = (alpha) => ({ alpha, moment: alpha * scale });
    const support = (v) => (v === null ? null : part(-v / 1000));
    return {
      type,
      short,
      m,
      mUsed,
      oneWay: m > 2,
      lsn,
      shortDir: {
        span: part(interpolate(row.shortSpan, mUsed) / 1000),
        support: support(row.shortSupport && interpolate(row.shortSupport, mUsed)),
      },
      longDir: {
        span: part(row.longSpan / 1000),
        support: support(row.longSupport),
      },
    };
  }

  // Kısa doğrultuda, çizelgenin m = 2 değeri ile aynı mesnetli kirişin momentinden büyüğü alınır.
  function applyBeam(res, dir, scale) {
    const model = BEAMS[Number(dir.start) + Number(dir.end)];
    const pick = (table, beamAlpha, sign) => {
      const beam = { alpha: sign * beamAlpha, moment: sign * beamAlpha * scale };
      const governs = beamAlpha > Math.abs(table.alpha) ? "beam" : "table";
      return { table, beam, governs, used: governs === "beam" ? beam : table };
    };
    const span = pick(dir.span, model.span, 1);
    const support = dir.support ? pick(dir.support, model.support, -1) : null;
    dir.span = span.used;
    if (support) dir.support = support.used;
    res.beam = { ...model, axis: dir.axis, spanCheck: span, supportCheck: support };
  }

  // Kenar koşullarıyla hesap. Sürekli kenarı olmayan doğrultuda mesnet momenti verilmez.
  // m > 2 ise kısa doğrultu momentleri eşdeğer kirişle alttan sınırlanır.
  function compute(input, edges) {
    const short = shortAxis(input);
    const res = momentsByType(input, typeFromEdges(edges, short));
    const dir = (axis, start, end) => {
      const d = axis === short ? res.shortDir : res.longDir;
      return {
        axis,
        isShort: axis === short,
        start,
        end,
        span: d.span,
        support: start || end ? d.support : null,
      };
    };
    const out = { ...res, x: dir("x", edges.l, edges.r), y: dir("y", edges.t, edges.b) };
    if (out.oneWay) applyBeam(out, out[short], input.pd * out.lsn * out.lsn);
    // shortDir/longDir, kenar koşulu ve eşdeğer kiriş uygulanmış x/y'nin kopyasıdır; ikisi çelişmez.
    // Çizelgenin ham değerleri için momentsByType kullanılır.
    const longAxis = short === "x" ? "y" : "x";
    out.shortDir = { span: out[short].span, support: out[short].support };
    out.longDir = { span: out[longAxis].span, support: out[longAxis].support };
    return out;
  }

  function parseNumber(text) {
    const s = String(text).trim().replace(",", ".");
    return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  }

  // Alan adı -> hata metni. Boş nesne: girdiler geçerli.
  function validate(v) {
    const errors = {};
    for (const key of ["lx", "ly", "lxn", "lyn"]) {
      if (!Number.isFinite(v[key])) errors[key] = "Sayı girin";
      else if (v[key] <= 0) errors[key] = "Sıfırdan büyük olmalı";
    }
    if (!Number.isFinite(v.pd)) errors.pd = "Sayı girin";
    else if (v.pd < 0) errors.pd = "Negatif olamaz";
    if (!errors.lx && !errors.lxn && v.lxn > v.lx) errors.lxn = "Lx değerini aşamaz";
    if (!errors.ly && !errors.lyn && v.lyn > v.ly) errors.lyn = "Ly değerini aşamaz";
    return errors;
  }

  const api = {
    RATIOS, TYPES, BEAMS, shortAxis, typeFromEdges, edgesForType,
    momentsByType, compute, parseNumber, validate,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SlabCore = api;
})(globalThis);
