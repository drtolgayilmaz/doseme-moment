// Kirişli döşeme eğilme donatısı ve konstrüktif kurallar.
// Dayanak: TS 500 (Şubat 2000) Bölüm 3, 6, 7, 11 ve TBDY 2018 Bölüm 7.
// Birimler: mm, N, MPa; moment kNm/m, donatı alanı mm²/m.
(function (root) {
  "use strict";

  // TBDY 7.2.5.1: en az C25. k1: TS 500 Çizelge 7.1 (C50'ye kadar verilir).
  const CONCRETE = {
    C25: { fck: 25, k1: 0.85 },
    C30: { fck: 30, k1: 0.82 },
    C35: { fck: 35, k1: 0.79 },
    C40: { fck: 40, k1: 0.76 },
    C45: { fck: 45, k1: 0.73 },
    C50: { fck: 50, k1: 0.70 },
  };
  // TBDY 7.2.5.3: B420C ve B500C. extraMin: kısa kenar üst donatısının alt sınırı,
  // TS 500 11.2.3 (S420 için Ø8/300, S500 için Ø5/150).
  const STEEL = {
    S420: { fyk: 420, name: "B420C", extraMin: (Math.PI * 16 * 1000) / 300, extraText: "Ø8/300" },
    S500: { fyk: 500, name: "B500C", extraMin: (Math.PI * 6.25 * 1000) / 150, extraText: "Ø5/150" },
  };
  const BARS = [8, 10, 12, 14];
  // Süreksiz kenarda mesnet momenti / açıklık momenti, m ≤ 2 (TS 500 11.4.3)
  const EDGE_RATIOS = [0.5, 1, 0];

  const GAMMA_C = 1.5; // TS 500 6.2.5
  const GAMMA_S = 1.15;
  const B = 1000;
  const TWO_WAY = { rhoMin: 0.0015, rhoTotal: 0.0035, shortMax: 200, longMax: 250 }; // 11.4.5
  const ONE_WAY = { rhoMin: 0.002, shortMax: 200, longMax: 300 }; // 11.2.3
  const MIN_COVER = 15; // 11.2.2, 11.4.2
  const MIN_THICKNESS = 80;
  const MAX_SUGGESTED = 500; // öneri aramasının sonu, standart sınırı değil

  const EPS = 1e-9; // kayan nokta payı; bütün sınır karşılaştırmalarında aynı
  const ceil10 = (v) => Math.ceil(v / 10 - EPS) * 10;
  const floor10 = (v) => Math.floor(v / 10 + EPS) * 10;
  // 9.5.2: aynı sıradaki çubuklar arasındaki net aralık çaptan ve 25 mm'den az olamaz
  // (agreganın 4/3'ü koşulu, en büyük agrega notunda karşılanır).
  const minClearSpacing = (bar) => Math.max(25, bar);
  const CLEAR_SOURCE = "TS 500 9.5.2";

  function minThickness(values, result, edges) {
    const lsn = result.lsn * 1000;
    if (result.oneWay) {
      // 11.2.2: basit mesnetli tek açıklıkta lsn/25, süreklide lsn/30
      const dir = result.x.isShort ? result.x : result.y;
      const divisor = dir.start || dir.end ? 30 : 25;
      const hFormula = lsn / divisor;
      return { divisor, hFormula, hMin: Math.max(MIN_THICKNESS, hFormula), hRule: `lsn/${divisor}`, hSource: "TS 500 11.2.2" };
    }
    // Denk. 11.1
    const { lx, ly } = values;
    const continuous = (edges.l + edges.r) * ly + (edges.t + edges.b) * lx;
    const perimeter = 2 * (lx + ly);
    const alphaS = continuous / perimeter;
    const hFormula = (lsn / (15 + 20 / result.m)) * (1 - alphaS / 4);
    return { continuous, perimeter, alphaS, hFormula, hMin: Math.max(MIN_THICKNESS, hFormula), hRule: "Denk. 11.1", hSource: "TS 500 11.4.2" };
  }

  // TS 500 6.3.5: hesap açıklığı mesnet eksenleri arasıdır; mesnetiyle birdöküm döşemede
  // serbest açıklığın 1,05 katına kadar azaltılabilir. Kirişli döşeme birdöküm sayılır.
  // Yalnızca 11.2.2'deki yaklaşık katsayı (pd·l²/24) için kullanılır; Denk. 11.3 lsn ile kalır.
  function calcSpan(values, result) {
    const ls = result.short === "x" ? values.lx : values.ly;
    return Math.min(ls, 1.05 * result.lsn);
  }

  function materials(concrete, steel) {
    const { fck, k1 } = CONCRETE[concrete];
    const fcd = fck / GAMMA_C;
    const fyd = STEEL[steel].fyk / GAMMA_S;
    // εcu = 0,003 ve Es = 200000 MPa -> 600 MPa
    const rhoBalanced = ((0.85 * k1 * fcd) / fyd) * (600 / (600 + fyd));
    return { fcd, fyd, rhoMax: Math.min(0.85 * rhoBalanced, 0.02) }; // 7.3
  }

  // Tek donatılı dikdörtgen kesit. Betonun taşıyamadığı momentte null döner.
  function requiredSteel(moment, d, { fcd, fyd }) {
    const k = (Math.abs(moment) * 1e6) / (0.85 * fcd * B * d * d);
    if (k >= 0.5) return null;
    const a = d * (1 - Math.sqrt(1 - 2 * k));
    return (0.85 * fcd * B * a) / fyd;
  }

  function validate({ h, cover }, bar) {
    const errors = {};
    if (!Number.isFinite(h)) errors.h = "Sayı girin";
    else if (h < MIN_THICKNESS) errors.h = "En az 80 mm olmalı";
    if (!Number.isFinite(cover)) errors.cover = "Sayı girin";
    else if (cover < MIN_COVER) errors.cover = "En az 15 mm olmalı";
    if (!errors.h && !errors.cover && h - cover - 1.5 * bar < h / 2) errors.cover = "Kalınlığa göre çok büyük";
    return errors;
  }

  // result: SlabCore.compute çıktısı.
  function design(values, result, edges, params) {
    const { h, cover, concrete, steel, bar, edgeRatio } = params;
    const mat = materials(concrete, steel);
    const barArea = (Math.PI * bar * bar) / 4;
    const dOuter = h - cover - bar / 2;
    const dInner = dOuter - bar;
    const shortDir = result.x.isShort ? result.x : result.y;
    const longDir = result.x.isShort ? result.y : result.x;
    const sections = [];

    // Üst donatı sırası: alttaki gibi kısa doğrultu dışta. İki doğrultuda da üst donatı varsa
    // köşelerde kesişirler; uzun doğrultunun üst donatısı bir çap içeride kalır.
    const shortTop = result.oneWay
      ? Boolean(shortDir.support) || Boolean(shortDir.start) !== Boolean(shortDir.end)
      : Boolean(shortDir.support) || (edgeRatio > 0 && !(shortDir.start && shortDir.end));
    const longTop = result.oneWay
      ? true // kısa kenar üst donatısı her zaman vardır (11.2.3)
      : Boolean(longDir.support) || (edgeRatio > 0 && !(longDir.start && longDir.end));
    const topBoth = shortTop && longTop;
    const dTopLong = topBoth ? dInner : dOuter;
    // Aynı yerde üst üste gelen katmanlar: iki alt sıra ve bir ya da iki üst sıra.
    const layerCount = topBoth ? 4 : 3;
    const layers = { count: layerCount, need: 2 * cover + layerCount * bar };
    layers.fits = layers.need <= h + EPS;

    // Gerekli alan kesite sığıyorsa aralık seçilir. Çubuklar sığmıyorsa "dense" (daha büyük çap gerekir);
    // aralık 10 mm'nin altına düşüyorsa hiç yerleştirilemez ve aralık tanımsız kalır.
    const setSpacing = (section, spacing) => {
      if (spacing <= 0) {
        delete section.spacing;
        delete section.asProvided;
        delete section.rho;
        section.status = "dense";
        return;
      }
      section.spacing = spacing;
      section.asProvided = (B * barArea) / spacing;
      section.rho = section.asProvided / (B * section.d);
      if (spacing - bar < minClearSpacing(bar) - EPS) section.status = "dense";
      else section.status = section.rho > mat.rhoMax + EPS ? "insufficient" : "ok";
    };

    // asFloor null: alt sınır ana açıklık donatısına bağlı ve o hesaplanamadı.
    const add = (dir, kind, moment, d, { rhoMin = 0, asFloor = 0, spacingMax }) => {
      const asCalc = requiredSteel(moment, d, mat);
      const asMin = asFloor === null ? null : Math.max(rhoMin * B * d, asFloor);
      const section = { axis: dir.axis, isShort: dir.isShort, kind, moment, d, asMin, asCalc, spacingMax };
      sections.push(section);
      if (asCalc === null || asCalc / (B * d) > mat.rhoMax + EPS) section.status = "insufficient";
      else if (asMin === null) section.status = "unknown";
      else setSpacing(section, Math.min(floor10((B * barArea) / Math.max(asCalc, asMin)), spacingMax));
      return section;
    };

    if (result.oneWay) {
      const main = { rhoMin: ONE_WAY.rhoMin, spacingMax: floor10(Math.min(1.5 * h, ONE_WAY.shortMax)) };
      const edgeSpan = calcSpan(values, result);
      const span = add(shortDir, "span", shortDir.span.moment, dOuter, main);
      // Açıklık kesiti betonla taşınamıyorsa asal donatı bilinmez; ona bağlı alt sınırlar da hesaplanmaz.
      const ask = span.asProvided ?? span.asCalc;
      const floor = (f) => (ask === null ? null : f(ask));
      if (shortDir.support) add(shortDir, "support", shortDir.support.moment, dOuter, main);
      if (Boolean(shortDir.start) !== Boolean(shortDir.end)) {
        // 11.2.2: sürekli plağın dış mesnetinde pd·l²/24 ve en az açıklık donatısının yarısı.
        // l hesap açıklığıdır (6.3.5): aks açıklığı; birdöküm mesnette 1,05·lsn'ye kadar azaltılabilir.
        // İki ucu süreksiz tek açıklıklı plak sürekli değildir; madde uygulanmaz.
        const edge = add(shortDir, "edge", -(values.pd * edgeSpan ** 2) / 24, dOuter, { ...main, asFloor: floor((a) => a / 2) });
        edge.span = edgeSpan;
      }
      // 11.2.3: dağıtma donatısı oranı tüm kesitle (b·h) hesaplanır ve asal donatı oranının (b·d)
      // 1/5'inden az olamaz: As,dağ / (b·h) ≥ As,asal / (5·b·d), yani As,dağ ≥ As,asal · h / (5·d).
      add(longDir, "distribution", longDir.span.moment, dInner,
        { asFloor: floor((a) => (a * h) / (5 * dOuter)), spacingMax: ONE_WAY.longMax });
      // Kısa kenarların üstündeki mesnet donatısı. Standart bu donatıya aralık sınırı vermez;
      // 300 mm, en az Ø8/300 koşulundan alınan uygulama sınırıdır (denetim satırı yoktur).
      add(longDir, "shortEdge", longDir.support ? longDir.support.moment : null, dTopLong,
        { asFloor: floor((a) => Math.max(0.6 * a, STEEL[steel].extraMin)), spacingMax: ONE_WAY.longMax });
    } else {
      for (const dir of [result.x, result.y]) {
        const rule = {
          rhoMin: TWO_WAY.rhoMin,
          spacingMax: floor10(Math.min(1.5 * h, dir.isShort ? TWO_WAY.shortMax : TWO_WAY.longMax)),
        };
        // Açıklıkta kısa doğrultu donatısı altta, uzun doğrultu donatısı onun üstündedir.
        add(dir, "span", dir.span.moment, dir.isShort ? dOuter : dInner, rule);
        const dTop = dir.isShort ? dOuter : dTopLong;
        if (dir.support) add(dir, "support", dir.support.moment, dTop, rule);
        if (edgeRatio > 0 && !(dir.start && dir.end)) add(dir, "edge", -edgeRatio * dir.span.moment, dTop, rule);
      }
      // İki doğrultudaki oranların toplamı yetmezse kısa doğrultu donatısı sıklaştırılır.
      const spans = sections.filter((s) => s.kind === "span");
      const s = spans.find((q) => q.isShort);
      if (spans.every((q) => q.status === "ok")) {
        while (s.status === "ok" && spans[0].rho + spans[1].rho < TWO_WAY.rhoTotal) {
          setSpacing(s, s.spacing - 10);
          s.raisedForTotal = true;
        }
      }
    }

    const res = { ...mat, ...minThickness(values, result, edges), sections, layers, oneWay: result.oneWay };
    res.checks = checks(res, params);
    return res;
  }

  // Önerilen kalınlık: en küçük kalınlığı sağlayan ve seçilen malzeme, çap ve örtüyle
  // bütün kesitlerin yettiği ilk 10 mm katı. pd sabit tutulur. Bulunamazsa suggested null döner.
  function thickness(values, result, edges, params) {
    const res = minThickness(values, result, edges);
    const ruleH = ceil10(res.hMin);
    for (let h = ruleH; h <= MAX_SUGGESTED; h += 10) {
      const trial = { ...params, h };
      if (Object.keys(validate(trial, params.bar)).length) continue;
      const d = design(values, result, edges, trial);
      if (d.layers.fits && d.sections.every((s) => s.status === "ok")) {
        return { ...res, ruleH, suggested: h };
      }
    }
    return { ...res, ruleH, suggested: null };
  }

  const num = (v, digits = 0) => v.toFixed(digits).replace(".", ",");
  // Girilen değerin ondalık basamağı (en çok 3); değer ile sınır aynı hassasiyette yazılsın diye.
  const decimals = (v) => Math.min(3, (String(v).split(".")[1] || "").length);

  // Seçilen donatının kurallara uygunluğu; değerler seçimden yeniden hesaplanır.
  function checks(res, { h, cover, concrete, steel, bar }) {
    const list = [];
    const add = (rule, value, limit, ok, source) => list.push({ rule, value, limit, ok, source });
    const placed = res.sections.filter((s) => s.spacing !== undefined);
    const of = (kind, isShort) => placed.find((s) => s.kind === kind && s.isShort === isShort);

    add("Beton sınıfı", concrete, "≥ C25", CONCRETE[concrete].fck >= 25, "TBDY 7.2.5.1");
    add("Donatı çeliği", STEEL[steel].name, "B420C, B500C", true, "TBDY 7.2.5.3");
    // Sınır yukarı, değer olduğu gibi yazılır; böylece "119 ≥ 120, Uygun" gibi çelişkili bir satır çıkmaz.
    const hDigits = decimals(h);
    const hLimit = Math.ceil(res.hMin * 10 ** hDigits - EPS) / 10 ** hDigits;
    add("Döşeme kalınlığı", `${num(h, hDigits)} mm`, `≥ ${num(hLimit, hDigits)} mm (${res.hRule}, en az 80)`, h >= res.hMin - EPS, `${res.hSource}, TBDY 7.11.2`);
    add("Net beton örtüsü", `${num(cover)} mm`, `≥ ${MIN_COVER} mm`, cover >= MIN_COVER, res.oneWay ? "TS 500 11.2.2" : "TS 500 11.4.2");
    // Standart maddesi değil, geometri: iki yüzde örtü ve üst üste gelen çubuklar kalınlığa sığmalı.
    const { count, need, fits } = res.layers;
    add(`Donatı katmanları (${count} sıra${count === 4 ? ", köşede" : ""})`, `2·${num(cover)} + ${count}·${bar} = ${num(need)} mm`,
      `≤ h = ${num(h, decimals(h))} mm`, fits, "Geometri");

    const insufficient = res.sections.some((s) => s.status === "insufficient");
    if (insufficient) add("Çekme donatısı oranı üst sınırı", "Aşılıyor", `≤ ${num(res.rhoMax, 4)}`, false, "TS 500 7.3 (kiriş)");
    if (res.sections.some((s) => s.status === "dense" && s.spacing === undefined)) {
      add("En küçük net aralık", "Çubuklar sığmıyor", `≥ ${minClearSpacing(bar)} mm`, false, CLEAR_SOURCE);
    }
    if (placed.length < res.sections.length) return list;

    const main = of("span", true);
    const flexural = placed.filter((s) => ["span", "support", "edge"].includes(s.kind));
    const spacings = (isShort) => Math.max(...flexural.filter((s) => s.isShort === isShort).map((s) => s.spacing));
    const spacingCheck = (name, isShort, max) => {
      const limit = Math.min(1.5 * h, max);
      const shown = Math.floor(limit * 10 + EPS) / 10; // üst sınır aşağı yuvarlanarak yazılır
      add(name, `${num(spacings(isShort))} mm`, `≤ ${num(shown, Number.isInteger(shown) ? 0 : 1)} mm (1,5h ve ${max})`,
        spacings(isShort) <= limit + EPS, res.oneWay ? "TS 500 11.2.3" : "TS 500 11.4.5");
    };
    // value ≥ limit satırı; uymuyorsa değer ile sınır aynı görünmesin diye basamak artırılır.
    const atLeast = (rule, value, limit, digits, unit, note, source) => {
      const ok = value >= limit - EPS;
      let k = digits;
      while (!ok && k < 6 && num(value, k) === num(limit, k)) k++;
      add(rule, `${num(value, k)}${unit}`, `≥ ${num(limit, k)}${unit}${note}`, ok, source);
    };

    if (res.oneWay) {
      atLeast("Asal donatı oranı ρ", Math.min(...flexural.map((s) => s.rho)), ONE_WAY.rhoMin, 4, "", "", "TS 500 11.2.3");
      spacingCheck("Asal donatı aralığı", true, ONE_WAY.shortMax);
      const edge = of("edge", true);
      if (edge) {
        atLeast("Süreksiz uzun kenar üst donatısı", edge.asProvided, main.asProvided / 2, 0, " mm²/m", " (açıklığın yarısı)", "TS 500 11.2.2");
      }
      const dist = of("distribution", false);
      atLeast("Dağıtma donatısı oranı", dist.asProvided / (B * h), main.rho / 5, 4, "",
        " (asal oranın 1/5'i, dağıtmada tüm kesit b·h)", "TS 500 11.2.3");
      add("Dağıtma donatısı aralığı", `${num(dist.spacing)} mm`, `≤ ${ONE_WAY.longMax} mm`, dist.spacing <= ONE_WAY.longMax + EPS, "TS 500 11.2.3");
      const extra = of("shortEdge", false);
      atLeast("Kısa kenar üst donatısı", extra.asProvided, Math.max(0.6 * main.asProvided, STEEL[steel].extraMin), 0, " mm²/m",
        ` (asalın 0,6'sı ve ${STEEL[steel].extraText})`, "TS 500 11.2.3");
    } else {
      const other = of("span", false);
      atLeast("Donatı oranı, her kesit", Math.min(...flexural.map((s) => s.rho)), TWO_WAY.rhoMin, 4, "", "", "TS 500 11.4.5");
      const total = main.rho + other.rho;
      const ok = total >= TWO_WAY.rhoTotal - EPS;
      add("İki doğrultunun oranları toplamı", `${num(main.rho, 4)} + ${num(other.rho, 4)} = ${num(total, ok ? 4 : 6)}`,
        `≥ ${num(TWO_WAY.rhoTotal, 4)}`, ok, "TS 500 11.4.5");
      spacingCheck("Kısa doğrultuda aralık", true, TWO_WAY.shortMax);
      spacingCheck("Uzun doğrultuda aralık", false, TWO_WAY.longMax);
    }

    if (!insufficient) {
      const highest = Math.max(...placed.map((s) => s.rho));
      add("Çekme donatısı oranı üst sınırı", num(highest, 4), `≤ ${num(res.rhoMax, 4)}`, highest <= res.rhoMax + EPS, "TS 500 7.3 (kiriş)");
    }
    const clear = Math.min(...placed.map((s) => s.spacing)) - bar;
    add("En küçük net aralık", `${num(clear)} mm`, `≥ ${minClearSpacing(bar)} mm`, clear >= minClearSpacing(bar) - EPS, CLEAR_SOURCE);
    return list;
  }

  // En büyük agrega dane boyutu için üst sınır (TS 500 3.1.2 ve 9.5.2'deki 4/3 koşulu).
  // Bütün kesitlere donatı yerleşmediyse anlamlı değildir; null döner.
  function maxAggregate(res, { h, cover, bar }) {
    if (!res.sections.every((s) => s.status === "ok")) return null;
    const clear = Math.min(...res.sections.map((s) => s.spacing - bar));
    return Math.max(0, Math.min(h / 3, 0.75 * clear, cover));
  }

  const api = {
    CONCRETE, STEEL, BARS, EDGE_RATIOS, MAX_SUGGESTED,
    MIN_COVER, calcSpan, minClearSpacing, materials, requiredSteel, minThickness, thickness, validate, design, maxAggregate,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SlabRebar = api;
})(globalThis);
