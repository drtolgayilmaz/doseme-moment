(function () {
  "use strict";
  const C = window.SlabCore;
  const R = window.SlabRebar;
  const $ = (id) => document.getElementById(id);
  const FIELDS = ["lx", "ly", "lxn", "lyn", "pd"];
  const REBAR_FIELDS = ["h", "cover"];
  const EDGES = ["l", "r", "t", "b"];
  const EDGE_NAMES = { l: "Sol", r: "Sağ", t: "Üst", b: "Alt" };

  // Seçim kutuları: id -> [değer, etiket]
  const SELECTS = {
    concrete: Object.keys(R.CONCRETE).map((c) => [c, c]),
    steel: Object.entries(R.STEEL).map(([key, s]) => [key, s.name]),
    bar: R.BARS.map((b) => [String(b), `Ø${b}`]),
    edgeRatio: R.EDGE_RATIOS.map((r) => [String(r), {
      0.5: "Kısmen engelli (0,5·M açıklık)",
      1: "Tam engelli (1,0·M açıklık)",
      0: "Serbest (mesnet donatısı yok)",
    }[r]]),
  };
  const TOPCU = "Ahmet Topçu, Betonarme 2 ders notu, s. 183";
  // Ekranda ve CSV'de aynı yazılan kapsam sınırları.
  const BEAM_LIMIT = "Bu yaklaşım her sürekli sistem için güvenli bir üst sınır değildir: sürekli kenarın dönme rijitliği komşu açıklığa ve yüke bağlıdır. TS 500 11.2.2 sürekli kiriş çözümü ister; komşu açıklıklar biliniyorsa onu kullanın.";
  const COMMON_SUPPORT = "Ortak mesnette komşu döşemenin momenti hesaba katılmaz. Komşu momentin bu döşemeninkine oranı 0,8'den küçükse farkın 2/3'ü şerit rijitliklerine göre dağıtılır, donatıda büyük moment esas alınır (TS 500 11.4.3).";
  const ALL_FIELDS = [...FIELDS, ...REBAR_FIELDS];

  // Ham metin tutulur; kullanıcı yazarken alanın içeriği değiştirilmez.
  // Kenarlar esastır, tip onlardan türetilir.
  const state = {
    text: { lx: "4,00", ly: "6,00", lxn: "3,75", lyn: "5,75", pd: "9,56", h: "120", cover: "15" },
    select: { concrete: "C30", steel: "S420", bar: "8", edgeRatio: "0.5" },
    edges: C.edgesForType(5, "x"),
  };
  let current = null; // son geçerli { values, result }, girdiler hatalıysa null
  let rebar = null; // { params, design }; moment veya donatı girdisi hatalıysa null
  let thickness = null; // R.thickness çıktısı; h hatalı olsa da hesaplanır
  let rulesOpen = false; // konstrüktif kurallar açık mı; her çizimde korunur
  let printing = false;
  let planGeometry = { lx: 4, ly: 6, lxn: 3.75, lyn: 5.75 };

  const fmt = (v, digits = 2) =>
    v.toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false })
      .replace("-", "−");

  /* ---------- Çizim yardımcıları ---------- */

  // (x1,y1)-(x2,y2) kenarının dışına, (nx,ny) yönünde 45° tarama.
  function hatch(x1, y1, x2, y2, nx, ny, step, depth) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    const n = Math.max(2, Math.round(len / step));
    let d = "";
    for (let i = 0; i <= n; i++) {
      const x = x1 + (ux * len * i) / n;
      const y = y1 + (uy * len * i) / n;
      d += `M${x.toFixed(1)} ${y.toFixed(1)}l${((nx - ux) * depth).toFixed(1)} ${((ny - uy) * depth).toFixed(1)}`;
    }
    return d;
  }

  function edgeLines(x, y, w, h) {
    return {
      l: [x, y, x, y + h, -1, 0],
      r: [x + w, y, x + w, y + h, 1, 0],
      t: [x, y, x + w, y, 0, -1],
      b: [x, y + h, x + w, y + h, 0, 1],
    };
  }

  function typeIcon(type, short) {
    const [w, h] = short === "x" ? [18, 28] : [30, 18];
    const x = (44 - w) / 2;
    const y = (40 - h) / 2;
    const edges = C.edgesForType(type, short);
    const lines = edgeLines(x, y, w, h);
    const d = EDGES.filter((e) => edges[e]).map((e) => hatch(...lines[e], 4.5, 4)).join("");
    return `<svg viewBox="0 0 44 40" aria-hidden="true"><rect x="${x}" y="${y}" width="${w}" height="${h}"/><path d="${d}"/></svg>`;
  }

  // Planın sol alt köşesindeki eksen göstergesi.
  const COMPASS = `<g class="compass" transform="translate(20 382)">
    <path class="arm" d="M0 -34V0H34"/>
    <path class="tip" d="M0 -43l-4.5 11h9zM43 0l-11 -4.5v9z"/>
    <circle class="tip" r="3"/>
    <text x="48" y="5.5">X</text>
    <text x="0" y="-48" text-anchor="middle">Y</text>
  </g>`;

  /* ---------- Görünüm ---------- */

  function renderTypes(type, short) {
    $("types").innerHTML = Object.keys(C.TYPES).map((t) =>
      `<button type="button" data-type="${t}" aria-pressed="${Number(t) === type}" aria-label="Tip ${t}: ${C.TYPES[t].name}" title="${C.TYPES[t].name}">${typeIcon(Number(t), short)}${t}</button>`
    ).join("");
  }

  function renderPlan(type) {
    const { lx, ly } = planGeometry;
    // Çok uzun döşemelerde çizim okunur kalsın diye oran sınırlanır; ölçüler gerçek değerdir.
    const ratio = Math.min(3, Math.max(1 / 3, lx / ly));
    const w = Math.min(340, 270 * ratio);
    const h = w / ratio;
    const x = 250 - w / 2;
    const y = 180 - h / 2;
    const lines = edgeLines(x, y, w, h);
    const label = (key) => (current ? `${fmt(current.values[key])} m` : "–");

    const edges = EDGES.map((e) => {
      const [x1, y1, x2, y2, nx, ny] = lines[e];
      const on = state.edges[e];
      const pad = 18;
      const hit = `x="${Math.min(x1, x2) - (nx ? pad : 0)}" y="${Math.min(y1, y2) - (ny ? pad : 0)}" width="${Math.abs(x2 - x1) + (nx ? 2 * pad : 0)}" height="${Math.abs(y2 - y1) + (ny ? 2 * pad : 0)}"`;
      return `<g class="edge" data-edge="${e}" role="button" tabindex="0" aria-pressed="${on}" aria-label="${EDGE_NAMES[e]} kenar sürekli">
        <rect class="hit" ${hit} rx="4"/>
        <line class="edge-line" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>
        ${on ? `<path class="hatch" d="${hatch(x1, y1, x2, y2, nx, ny, 11, 11)}"/>` : ""}
      </g>`;
    }).join("");

    const dy = y + h + 34;
    const dx = x - 34;
    const tick = (cx, cy) => `<line class="dim" x1="${cx - 4}" y1="${cy + 4}" x2="${cx + 4}" y2="${cy - 4}"/>`;
    $("plan").innerHTML = `
      <rect class="slab" x="${x}" y="${y}" width="${w}" height="${h}"/>
      ${edges}
      <g aria-hidden="true">
        <text class="type-no" x="250" y="${180 + 19}" text-anchor="middle">${type}</text>
        <line class="dim" x1="${x}" y1="${dy}" x2="${x + w}" y2="${dy}"/>${tick(x, dy)}${tick(x + w, dy)}
        <text class="dim-text" x="250" y="${dy + 22}" text-anchor="middle">Lx = ${label("lx")}</text>
        <line class="dim" x1="${dx}" y1="${y}" x2="${dx}" y2="${y + h}"/>${tick(dx, y)}${tick(dx, y + h)}
        <text class="dim-text" transform="translate(${dx - 10} 180) rotate(-90)" text-anchor="middle">Ly = ${label("ly")}</text>
        ${COMPASS}
      </g>`;
    $("type-name").textContent = `Tip ${type}: ${C.TYPES[type].name}`;
  }

  // Şematik moment diyagramı: uç ve açıklık ortası değerlerinden geçen parabol.
  // Pozitif moment çekme yüzüne, eksenin altına çizilir.
  function diagram(dir, scale) {
    const x0 = 46, x1 = 354, axis = 62;
    const support = dir.support ? dir.support.moment : 0;
    const a = dir.start ? support : 0;
    const b = dir.end ? support : 0;
    const mid = dir.span.moment;
    const M = (t) => a * (1 - t) * (1 - 2 * t) + 4 * mid * t * (1 - t) + b * t * (2 * t - 1);
    const pts = [];
    for (let i = 0; i <= 60; i++) pts.push([x0 + ((x1 - x0) * i) / 60, M(i / 60) * scale]);
    const path = (f) => pts.map(([x, v]) => `${x.toFixed(1)},${(axis + f(v)).toFixed(1)}`).join(" ");
    const area = (f) => `${x0},${axis} ${path(f)} ${x1},${axis}`;

    const supportMark = (x, continuous, side) => continuous
      ? `<line class="wall" x1="${x}" y1="${axis - 20}" x2="${x}" y2="${axis + 20}"/><path class="wall" d="${hatch(x, axis - 20, x, axis + 20, side, 0, 8, 8)}"/>`
      : `<path class="wall" d="M${x} ${axis + 2}l-8 13h16z"/>`;
    const value = (x, y, v, cls, anchor) =>
      `<text class="v ${cls}" x="${x}" y="${y}" text-anchor="${anchor}">${fmt(v)}</text>`;

    const axisName = dir.axis.toUpperCase();
    const desc = `${axisName} doğrultusu: açıklık ${fmt(mid)} kNm/m` + (dir.support ? `, mesnet ${fmt(support)} kNm/m` : ", mesnet momenti yok");
    return `<div class="diagram">
      <h3>${axisName} doğrultusu <span>${dir.isShort ? "kısa" : "uzun"} açıklık</span></h3>
      <svg viewBox="0 0 400 150" role="img" aria-label="${desc}">
        <polygon class="area-pos" points="${area((v) => Math.max(v, 0))}"/>
        <polygon class="area-neg" points="${area((v) => Math.min(v, 0))}"/>
        <polyline class="curve" points="${path((v) => v)}"/>
        <line class="beam" x1="${x0}" y1="${axis}" x2="${x1}" y2="${axis}"/>
        ${supportMark(x0, dir.start, -1)}${supportMark(x1, dir.end, 1)}
        ${dir.start ? value(x0 + 34, 24, support, "neg", "start") : ""}
        ${dir.end ? value(x1 - 34, 24, support, "neg", "end") : ""}
        ${value(200, axis + mid * scale + 27, mid, "pos", "middle")}
      </svg>
    </div>`;
  }

  // Tablo ve CSV aynı satırlardan üretilir.
  function rows({ result }) {
    const list = [];
    for (const dir of [result.x, result.y]) {
      const key = dir.isShort ? "Ms" : "Ml";
      const name = `${dir.axis.toUpperCase()} (${dir.isShort ? "kısa" : "uzun"})`;
      list.push({ name, part: `Açıklık (${key}m)`, ...dir.span, cls: "pos" });
      list.push({ name, part: `Mesnet (${key}e)`, ...(dir.support || { alpha: null, moment: null }), cls: "neg" });
    }
    return list;
  }

  function renderResults() {
    const warning = $("warning");
    $("btn-csv").disabled = !current;
    $("btn-link").disabled = !current;
    $("btn-print").disabled = !current;
    warning.hidden = !(current && current.result.oneWay);
    $("diagram-note").hidden = !current;
    if (!current) {
      $("diagrams").innerHTML = `<p class="empty">Sonuçlar için işaretli girdileri düzeltin.</p>`;
      $("steps").innerHTML = `<p class="empty">Hesap yapılamadı.</p>`;
      return;
    }
    const { result: r, values: v } = current;
    if (r.oneWay) {
      warning.innerHTML = `m = ${fmt(r.m)} &gt; 2: döşeme tek doğrultuda çalışır (TS 500 11.2.1). Kısa doğrultu momentleri <b>Ahmet Topçu'nun eşdeğer kiriş yaklaşımıyla</b> bulundu: çizelgenin m = 2 değeri ile aynı mesnetli kirişin momentinden büyüğü alınır. Karşılaştırma hesap özetindedir.`;
    }

    // İki diyagram aynı düşey ölçektedir.
    const all = [r.x, r.y].flatMap((d) => [d.span.moment, d.support ? -d.support.moment : 0]);
    const peak = Math.max(...all);
    const scale = peak > 0 ? 52 / peak : 0;
    $("diagrams").innerHTML = diagram(r.x, scale) + diagram(r.y, scale);

    $("steps").innerHTML = `
      <dl>
        <dt>m = l<sub>l</sub> / l<sub>s</sub> (aks açıklıkları)</dt><dd>${fmt(r.m, 3)}</dd>
        <dt>Hesapta kullanılan m</dt><dd>${fmt(r.mUsed, 3)}</dd>
        <dt>Kısa doğrultunun net açıklığı l<sub>sn</sub></dt><dd>${fmt(r.lsn)} m</dd>
        <dt>P<sub>d</sub> · l<sub>sn</sub>²</dt><dd>${fmt(v.pd)} · ${fmt(r.lsn)}² = ${fmt(v.pd * r.lsn * r.lsn)} kN</dd>
      </dl>
      <div class="table"><table>
        <thead><tr><th>Doğrultu</th><th>Kesit</th><th>α</th><th>M<sub>d</sub> = α · P<sub>d</sub> · l<sub>sn</sub>² (kNm/m)</th></tr></thead>
        <tbody>${rows(current).map((x) => `<tr><td>${x.name}</td><td>${x.part}</td><td>${x.alpha === null ? "–" : fmt(x.alpha, 4)}</td><td class="${x.alpha === null ? "" : x.cls}">${x.alpha === null ? "–" : fmt(x.moment)}</td></tr>`).join("")}</tbody>
      </table></div>
      ${r.beam ? beamTable(r.beam) : ""}`;
  }

  function beamRows(beam) {
    const row = (part, check, text) => check && {
      part, text, table: check.table, beam: check.beam, used: check.used, governs: check.governs,
    };
    return [row("Açıklık", beam.spanCheck, beam.spanText), row("Mesnet", beam.supportCheck, beam.supportText)].filter(Boolean);
  }

  function beamTable(beam) {
    const cell = (x, governs) => `<td class="${governs ? "governs" : ""}">${fmt(x.moment)}</td>`;
    return `<div class="table beam-check">
      <h3>Eşdeğer kiriş yaklaşımı (Ahmet Topçu)</h3>
      <p class="note">${beam.axis.toUpperCase()} doğrultusunda 1 m'lik şerit: ${beam.name.toLocaleLowerCase("tr")}, açıklık l<sub>sn</sub>. Momentler kNm/m, büyük olan kullanılır.</p>
      <table>
        <thead><tr><th>Kesit</th><th>Kiriş katsayısı (× P<sub>d</sub> · l<sub>sn</sub>²)</th><th>Çizelge 11.1, m = 2</th><th>Eşdeğer kiriş</th><th>Kullanılan</th></tr></thead>
        <tbody>${beamRows(beam).map((x) => `<tr><td>${x.part}</td><td>${x.text}</td>${cell(x.table, x.governs === "table")}${cell(x.beam, x.governs === "beam")}<td>${fmt(x.used.moment)}</td></tr>`).join("")}</tbody>
      </table>
      <p class="note">Kaynak: ${TOPCU}. Uzun doğrultu momentleri Çizelge 11.1'dendir. ${BEAM_LIMIT}</p>
    </div>`;
  }

  const KIND_NAMES = {
    span: "Açıklık (alt)", support: "Mesnet (üst)", edge: "Süreksiz kenar (üst)",
    distribution: "Dağıtma (alt)", shortEdge: "Kısa kenar (üst)",
  };
  const STATUS_TEXT = { insufficient: "Kesit yetersiz", dense: "Çok sık", unknown: "Hesaplanamadı" };
  const dash = (v, digits) => (v === null || v === undefined ? "–" : fmt(v, digits));

  function barText(s) {
    return s.status === "ok" ? `Ø${rebar.params.bar}/${s.spacing}` : STATUS_TEXT[s.status];
  }

  function rebarWarnings({ params, design }) {
    const list = [];
    // Uyarı ve değerleri, konstrüktif kurallar satırıyla aynıdır (aynı tolerans, aynı yazılış).
    const row = design.checks.find((c) => c.rule === "Döşeme kalınlığı");
    if (!row.ok) {
      list.push(`h = ${row.value}, en küçük kalınlıktan (${row.limit.replace(/^≥ | \(.*$/g, "")}, ${design.hSource}) az.`);
    }
    if (!design.layers.fits) {
      list.push(`Köşede iki alt ve iki üst sıra donatı üst üste gelir: 2·örtü + 4·Ø = ${fmt(design.layers.need, 0)} mm, kalınlığa sığmaz. Kalınlığı artırın veya çapı ya da örtüyü küçültün.`);
    }
    if (design.sections.some((s) => s.status === "insufficient")) {
      list.push("Kesit yetersiz olan yerlerde döşeme kalınlığını veya beton sınıfını artırın.");
    }
    if (design.sections.some((s) => s.status === "unknown")) {
      list.push("Asal donatı hesaplanamadığı için ona bağlı dağıtma ve kenar donatıları da belirlenemedi.");
    }
    if (design.sections.some((s) => s.status === "dense")) {
      list.push(`Çok sık yazan yerlerde çubuklar arası net aralık ${R.minClearSpacing(params.bar)} mm'nin altına iniyor (TS 500 9.5.2). Daha büyük çap veya kalınlık seçin.`);
    }
    return list;
  }

  function renderThickness(h) {
    const out = $("thickness");
    if (!thickness) {
      out.innerHTML = "";
      return;
    }
    const { lsn, m, oneWay } = current.result;
    const t = thickness;
    const span = fmt(lsn * 1000, 0);
    const formula = oneWay
      ? `<p>h ≥ l<sub>sn</sub> / ${t.divisor} = ${span} / ${t.divisor} = <b>${fmt(t.hFormula, 1)} mm</b> (${t.divisor === 30 ? "sürekli" : "basit mesnetli tek açıklık"})</p>`
      : `<p>α<sub>s</sub> = sürekli kenarlar / çevre = ${fmt(t.continuous)} / ${fmt(t.perimeter)} = ${fmt(t.alphaS, 3)}</p>
        <p>h ≥ l<sub>sn</sub> / (15 + 20/m) · (1 − α<sub>s</sub>/4) = ${span} / (15 + 20/${fmt(m, 3)}) · (1 − ${fmt(t.alphaS, 3)}/4) = <b>${fmt(t.hFormula, 1)} mm</b></p>`;
    let advice;
    if (t.suggested === null) {
      advice = `<p>En küçük kalınlık ${fmt(t.ruleH, 0)} mm, ama seçilen beton, çelik, çap ve örtüyle ${R.MAX_SUGGESTED} mm'ye kadar yeterli bir kalınlık bulunamadı. Arama ${R.MAX_SUGGESTED} mm'de durur; daha kalın bir değeri kendiniz girip denetleyebilirsiniz.</p>`;
    } else {
      const reason = t.suggested > t.ruleH
        ? `Kural için ${fmt(t.ruleH, 0)} mm yeter; donatının sığması ve taşıması için ${fmt(t.suggested, 0)} mm gerekir.`
        : "10 mm'ye yukarı yuvarlandı; bütün kesitler yeterli.";
      advice = `<p>Önerilen <b>h = ${fmt(t.suggested, 0)} mm</b>. ${reason}</p>
        ${h === t.suggested ? "" : `<button type="button" id="apply-h">${fmt(t.suggested, 0)} mm uygula</button>`}`;
    }
    out.innerHTML = `<h3>En küçük kalınlık <span>${t.hSource}, en az 80 mm</span></h3>${formula}<div class="advice">${advice}</div>`;
  }

  function renderRebar() {
    const out = $("rebar-out");
    if (!rebar) {
      out.innerHTML = `<p class="empty">Donatı için işaretli girdileri düzeltin.</p>`;
      return;
    }
    const { params, design } = rebar;
    const { result } = current;
    const shortAxisLength = Math.min(current.values.lx, current.values.ly);
    const body = design.sections.map((s) => `<tr>
        <td>${s.axis.toUpperCase()} (${s.isShort ? "kısa" : "uzun"})</td><td>${KIND_NAMES[s.kind]}</td>
        <td class="${s.status === "ok" ? "bar" : "bar neg"}">${barText(s)}</td>
        <td>${dash(s.moment)}</td><td>${fmt(s.d, 0)}</td>
        <td>${s.moment === null ? "–" : dash(s.asCalc, 0)}</td><td>${dash(s.asMin, 0)}</td>
        <td>${s.status === "ok" ? fmt(s.asProvided, 0) : "–"}</td>
      </tr>`).join("");
    out.innerHTML = `${rebarWarnings(rebar).map((w) => `<p class="warning">${w}</p>`).join("")}
      <div class="table"><table>
        <thead><tr><th>Doğrultu</th><th>Kesit</th><th>Donatı</th><th>M<sub>d</sub> (kNm/m)</th><th>d (mm)</th><th>A<sub>s</sub> hesap</th><th>A<sub>s</sub> min</th><th>A<sub>s</sub> mevcut</th></tr></thead>
        <tbody>${body}</tbody>
      </table></div>
      <p class="note">f<sub>cd</sub> = ${fmt(design.fcd, 1)} MPa, f<sub>yd</sub> = ${fmt(design.fyd, 1)} MPa. Donatı alanları mm²/m, aralıklar mm'dir. Seçim düz donatı içindir; pilye varsa mesnetteki payını düşün. P<sub>d</sub>, ${String(params.h).replace(".", ",")} mm döşemenin öz ağırlığını da içermelidir.${result.oneWay ? ` m > 2'de yukarıdaki süreksiz kenar seçimi kullanılmaz. ${oneWayEdgeNote(result, design)}` : ""}</p>
      <details id="rules" class="rules"${rulesOpen || printing ? " open" : ""}>
        <summary><h3>Konstrüktif kurallar</h3>${rulesStatus(design.checks)}</summary>
        <div class="table"><table class="checks">
          <thead><tr><th>Kural</th><th>Değer</th><th>Sınır</th><th>Dayanak</th><th>Durum</th></tr></thead>
          <tbody>${design.checks.map((c) => `<tr><td>${c.rule}</td><td>${c.value}</td><td>${c.limit}</td><td>${c.source}</td><td class="${c.ok ? "ok" : "neg"}">${c.ok ? "Uygun" : "Uygun değil"}</td></tr>`).join("")}</tbody>
        </table></div>
        <p class="note">Çizimde ve uygulamada:</p>
        <ul class="note">${siteNotes(result, design, params, shortAxisLength).map((t) => `<li>${t}</li>`).join("")}</ul>
      </details>`;
  }

  // m > 2: uzun kenarların (kısa doğrultu mesnetlerinin) sürekliliğine göre TS 500 11.2.2 notu.
  function oneWayEdgeNote(result, design) {
    const dir = result.x.isShort ? result.x : result.y;
    const continuous = Number(Boolean(dir.start)) + Number(Boolean(dir.end));
    if (continuous === 1) {
      const edge = design.sections.find((s) => s.kind === "edge");
      return `Sürekli plağın süreksiz uzun kenarında moment P<sub>d</sub>·l²/24 alınır ve üst donatı açıklık donatısının en az yarısıdır (TS 500 11.2.2). Hesap açıklığı l = min(l<sub>s</sub>; 1,05·l<sub>sn</sub>) = ${fmt(edge.span)} m (TS 500 6.3.5, birdöküm mesnet). Bu yaklaşık katsayı, komşu açıklık oranı en az 0,8 ve hareketli yükün kalıcı yüke oranı 2'den küçükken geçerlidir.`;
    }
    if (continuous === 0) {
      return "İki uzun kenar da süreksiz, plak tek açıklıklıdır; TS 500 11.2.2'deki kenar mesnet üst donatısı sürekli plaklar içindir ve burada istenmez.";
    }
    return "İki uzun kenar da sürekli olduğu için süreksiz uzun kenar yoktur.";
  }

  // Bölüm kapalıyken de uymayan kural başlıkta görünür; güvensiz sonuç gizlenmez.
  function rulesStatus(checks) {
    const failed = checks.filter((c) => !c.ok).length;
    return failed
      ? `<span class="neg">${failed} kural uygun değil</span>`
      : `<span>${checks.length} kuralın hepsi uygun</span>`;
  }

  // Hesapla denetlenemeyen, çizimde ve şantiyede uyulacak kurallar.
  function siteNotes(result, design, params, ls) {
    const dir = result.x.isShort ? result.x : result.y;
    const list = ["Kenar mesnetlerde donatı, mesnet yüzünden en az 150 mm kenetlenir (TS 500 11.2.1, 11.4.1)."];
    const aggregate = R.maxAggregate(design, params);
    list.push(aggregate === null
      ? "En büyük agrega dane boyutu, bütün kesitlere donatı yerleşince bulunur (TS 500 3.1.2, 9.5.2)."
      : `En büyük agrega dane boyutu ${fmt(Math.floor(aggregate), 0)} mm'yi aşamaz: h/3, net aralığın 3/4'ü ve beton örtüsü (TS 500 3.1.2, 9.5.2).`);
    if (result.oneWay) {
      list.push(`Açıklıktaki alt donatının en az ${dir.start || dir.end ? "1/3'ü" : "1/2'si"} mesnetten mesnete kesilmeden uzatılır (TS 500 11.2.3).`);
      list.push(`Kısa kenar üst donatısı her iki yana kısa açıklığın 1/4'ü kadar, ${fmt(ls / 4)} m uzatılır (TS 500 11.2.3).`);
    }
    if (result.oneWay) list.push("Üzerinden taşıt geçen döşemede kalınlık en az 120 mm'dir (TS 500 11.2.2).");
    if (EDGES.some((e) => state.edges[e])) list.push(COMMON_SUPPORT);
    list.push("Döşeme düzlemindeki deprem gerilmeleri elastik diyafram kabulüyle ayrıca hesaplanır ve burada hesaplanmaz (TBDY 7.11.3). A2 veya A3 düzensizliği varsa 7.11.4'teki ek koşullar da uygulanır.");
    list.push("Bina TBDY Bölüm 17'deki basitleştirilmiş kurallarla tasarlanıyorsa kirişli döşeme kalınlığı en az 150 mm'dir (TBDY 17.2.10).");
    list.push("Kesme, sehim ve çatlak burada hesaplanmaz.");
    return list;
  }

  function updateRebar() {
    const params = { ...state.select, bar: Number(state.select.bar), edgeRatio: Number(state.select.edgeRatio) };
    for (const f of REBAR_FIELDS) params[f] = C.parseNumber(state.text[f]);
    const errors = R.validate(params, params.bar);
    showErrors(REBAR_FIELDS, errors);
    const ok = Object.keys(errors).length === 0;
    // Örtü kendi başına geçerliyse öneri hesaplanır; "kalınlığa göre çok büyük" hatası
    // yalnızca girilen h içindir, öneri daha büyük h'leri dener.
    const coverValid = Number.isFinite(params.cover) && params.cover >= R.MIN_COVER;
    thickness = current && coverValid
      ? R.thickness(current.values, current.result, state.edges, params)
      : null;
    renderThickness(params.h);
    rebar = ok && current
      ? { params, design: R.design(current.values, current.result, state.edges, params) }
      : null;
    renderRebar();
  }

  function showErrors(fields, errors) {
    for (const f of fields) {
      $(f).closest(".field").classList.toggle("invalid", Boolean(errors[f]));
      $(f).setAttribute("aria-invalid", Boolean(errors[f]));
      $(`${f}-err`).textContent = errors[f] || "";
    }
  }

  function update() {
    const values = {};
    for (const f of FIELDS) values[f] = C.parseNumber(state.text[f]);
    const errors = C.validate(values);
    showErrors(FIELDS, errors);
    const ok = Object.keys(errors).length === 0;
    if (ok) planGeometry = values;
    current = ok ? { values, result: C.compute(values, state.edges) } : null;

    const short = C.shortAxis(planGeometry);
    const type = C.typeFromEdges(state.edges, short);
    renderTypes(type, short);
    renderPlan(type);
    renderResults();
    updateRebar();
    if (ok) saveToUrl(values);
  }

  /* ---------- Bağlantı, CSV ---------- */

  function saveToUrl(values) {
    const p = new URLSearchParams(FIELDS.map((f) => [f, String(values[f])]));
    p.set("k", EDGES.map((e) => Number(state.edges[e])).join(""));
    for (const f of REBAR_FIELDS) {
      const v = C.parseNumber(state.text[f]);
      if (Number.isFinite(v)) p.set(f, String(v));
    }
    for (const id of Object.keys(SELECTS)) p.set(id, state.select[id]);
    try { history.replaceState(null, "", `#${p}`); } catch { /* dosyadan açıldığında engellenebilir */ }
  }

  function loadFromUrl() {
    const p = new URLSearchParams(location.hash.slice(1));
    for (const f of ALL_FIELDS) {
      const v = C.parseNumber(p.get(f) ?? "");
      if (Number.isFinite(v)) state.text[f] = String(v).replace(".", ",");
    }
    const k = p.get("k");
    if (/^[01]{4}$/.test(k || "")) EDGES.forEach((e, i) => { state.edges[e] = k[i] === "1"; });
    for (const [id, options] of Object.entries(SELECTS)) {
      if (options.some(([value]) => value === p.get(id))) state.select[id] = p.get(id);
      else if (p.has(id)) toast("Bağlantıdaki bazı seçimler artık yok (en az C25, B420C veya B500C). Malzemeyi denetleyin.", 8000);
      $(id).value = state.select[id];
    }
    for (const f of ALL_FIELDS) $(f).value = state.text[f];
  }

  // Ayırıcı, tırnak veya satır sonu içeren hücre tırnaklanır; içteki tırnak çiftlenir (RFC 4180).
  const csvCell = (x) => {
    const s = String(x);
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const plain = (html) => html.replace(/<[^>]+>/g, "");

  // Programın sahibi; index.html'deki alt bilgiyle aynı olmalı.
  const CREDIT = "Döşeme moment ve donatı hesabı, © 2026 Tolga Yılmaz, Konya Teknik Üniversitesi, https://drtolgayilmaz.github.io/doseme-moment/";

  // Türkçe Excel: UTF-8 BOM, noktalı virgül ayırıcı, ondalık virgül.
  function buildCsv({ values: v, result: r }) {
    const n = (x, d) => fmt(x, d).replace("−", "-");
    const raw = (x) => String(x).replace(".", ",");
    const lines = [
      ["Parametre", "Değer"],
      ["Lx (m)", raw(v.lx)], ["Ly (m)", raw(v.ly)],
      ["Lx net (m)", raw(v.lxn)], ["Ly net (m)", raw(v.lyn)],
      ["Pd (kN/m²)", raw(v.pd)],
      ["Döşeme tipi", `${r.type} - ${C.TYPES[r.type].name}`],
      ["Sürekli kenarlar", EDGES.filter((e) => state.edges[e]).map((e) => EDGE_NAMES[e]).join(", ") || "Yok"],
      [],
      ["m", n(r.m, 3)], ["Hesapta kullanılan m", n(r.mUsed, 3)], ["lsn (m)", raw(r.lsn)],
      [],
      ["Doğrultu", "Kesit", "α", "Md (kNm/m)"],
      ...rows(current).map((x) => [x.name, x.part, x.alpha === null ? "" : n(x.alpha, 4), x.alpha === null ? "" : n(x.moment, 2)]),
    ];
    if (r.beam) {
      lines.push(
        [],
        ["m > 2: eşdeğer kiriş yaklaşımı", TOPCU],
        ["Kesit", "Kiriş formülü", "Çizelge 11.1 m=2 (kNm/m)", "Eşdeğer kiriş (kNm/m)", "Kullanılan (kNm/m)"],
        ...beamRows(r.beam).map((x) => [x.part, `${x.text}·Pd·lsn²`, n(x.table.moment, 2), n(x.beam.moment, 2), n(x.used.moment, 2)]),
        ["NOT", BEAM_LIMIT],
      );
    }
    if (rebar) {
      const { params, design } = rebar;
      lines.push(
        [],
        ["h (mm)", raw(params.h)], ["En küçük h (mm)", n(design.hMin, 1)], ["Önerilen h (mm)", thickness.suggested ?? ""], ["Net beton örtüsü (mm)", raw(params.cover)],
        ["Beton", params.concrete], ["Çelik", R.STEEL[params.steel].name],
        ["Çubuk çapı (mm)", raw(params.bar)],
        ["Süreksiz kenar (m ≤ 2)", SELECTS.edgeRatio.find(([value]) => Number(value) === params.edgeRatio)[1]],
        [],
        ["Doğrultu", "Kesit", "Md (kNm/m)", "d (mm)", "As hesap (mm²/m)", "As min (mm²/m)", "Donatı", "As mevcut (mm²/m)"],
        ...design.sections.map((s) => [
          `${s.axis.toUpperCase()} (${s.isShort ? "kısa" : "uzun"})`, KIND_NAMES[s.kind], s.moment === null ? "" : n(s.moment, 2), n(s.d, 0),
          s.moment === null || s.asCalc === null ? "" : n(s.asCalc, 0), s.asMin === null ? "" : n(s.asMin, 0), barText(s),
          s.status === "ok" ? n(s.asProvided, 0) : "",
        ]),
        ...rebarWarnings(rebar).map((w) => ["UYARI", w]),
        [],
        ["Konstrüktif kural", "Değer", "Sınır", "Dayanak", "Durum"],
        ...design.checks.map((c) => [c.rule, c.value, c.limit, c.source, c.ok ? "Uygun" : "Uygun değil"]),
        [],
        ...(r.oneWay ? [["NOT", plain(oneWayEdgeNote(r, design))]] : []),
        ...siteNotes(r, design, params, Math.min(v.lx, v.ly)).map((t) => ["Çizimde ve uygulamada", t]),
      );
    }
    lines.push([], ["Program", CREDIT]);
    return "﻿" + lines.map((l) => l.map(csvCell).join(";")).join("\r\n") + "\r\n";
  }

  let toastTimer;
  function toast(message, duration = 2500) {
    $("toast").textContent = message;
    $("toast").classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $("toast").classList.remove("show"), duration);
  }

  /* ---------- Olaylar ---------- */

  for (const form of [$("form"), $("rebar-form")]) {
    form.addEventListener("input", ({ target }) => {
      if (ALL_FIELDS.includes(target.id)) state.text[target.id] = target.value;
      else if (target.id in SELECTS) state.select[target.id] = target.value;
      else return;
      update();
    });
    form.addEventListener("submit", (e) => e.preventDefault());
  }

  $("thickness").addEventListener("click", (e) => {
    if (!e.target.closest("#apply-h")) return;
    state.text.h = $("h").value = String(thickness.suggested);
    update();
    $("h").focus({ preventScroll: true });
    toast("Kalınlık uygulandı. Pd içindeki öz ağırlığı da güncelleyin.", 5000);
  });

  $("types").addEventListener("click", (e) => {
    const button = e.target.closest("[data-type]");
    if (!button) return;
    const type = button.dataset.type;
    state.edges = C.edgesForType(Number(type), C.shortAxis(planGeometry));
    update();
    $("types").querySelector(`[data-type="${type}"]`).focus({ preventScroll: true });
  });

  function toggleEdge(target) {
    const edge = target.closest("[data-edge]")?.dataset.edge;
    if (!edge) return false;
    state.edges[edge] = !state.edges[edge];
    update();
    $("plan").querySelector(`[data-edge="${edge}"]`).focus({ preventScroll: true });
    return true;
  }
  $("plan").addEventListener("click", (e) => toggleEdge(e.target));
  $("plan").addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && toggleEdge(e.target)) e.preventDefault();
  });

  $("btn-csv").addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([buildCsv(current)], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "doseme_moment.csv" });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $("btn-link").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      toast("Bağlantı kopyalandı");
    } catch {
      toast("Kopyalanamadı. Adres çubuğundaki bağlantıyı kullanın.");
    }
  });
  $("btn-print").addEventListener("click", () => window.print());
  // toggle kabarmaz; yakalama evresinde dinlenir. Yazdırırken bölüm açılır, sonra eski haline döner.
  $("rebar-out").addEventListener("toggle", (e) => {
    if (e.target.id === "rules" && !printing) rulesOpen = e.target.open;
  }, true);
  window.addEventListener("beforeprint", () => {
    printing = true;
    if ($("rules")) $("rules").open = true;
  });
  window.addEventListener("afterprint", () => {
    if ($("rules")) $("rules").open = rulesOpen;
    printing = false;
  });
  window.addEventListener("hashchange", () => { loadFromUrl(); update(); });

  for (const [id, options] of Object.entries(SELECTS)) {
    $(id).innerHTML = options.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
  }
  loadFromUrl();
  update();
})();
