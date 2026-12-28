/* Motorpedia V5.0 — ficha técnica y comparador adaptados a la base de datos V5
 *
 * - Diccionarios para traducir los códigos de la base (Comb, Tracción, Motor,
 *   Transmisión, Alimentación, Culata, Segmento, Carrocería…) a texto legible.
 * - Los campos compuestos ("A | B | C": Diferencial, Chasis, Horquilla,
 *   Amortiguador, Frenada…) se muestran desglosados por partes.
 * - Las columnas internas (ID, Contrastado, Revisado, Completo, Comentarios,
 *   Pendiente) no llegan a vehicles.json; aun así se filtran aquí por seguridad.
 */
(() => {
  const esc = s => escapeHtml(s);
  const norm = s => String(s ?? "").replace(/\s+/g, " ").trim();
  const isDash = s => ["", "-", "–", "—"].includes(norm(s));
  const has = s => s !== null && s !== undefined && !isDash(s);
  const cap = s => { const t = norm(s); return t ? t[0].toUpperCase() + t.slice(1) : t; };
  const grp = n => formatPriceNumber(n); // 250000 → "250.000"

  // Divide por un separador ignorando lo que va entre paréntesis.
  function splitTop(str, sep) {
    const out = []; let depth = 0, cur = "";
    for (const ch of String(str)) {
      if (ch === "(") depth++;
      if (ch === ")") depth = Math.max(0, depth - 1);
      if (ch === sep && depth === 0) { out.push(cur); cur = ""; continue; }
      cur += ch;
    }
    out.push(cur);
    return out.map(x => x.trim());
  }

  // ───────────────────────── Diccionarios ─────────────────────────
  const SEGMENTS = {
    "A": { name: "Urbano", order: 1, letter: true },
    "B": { name: "Utilitario", order: 2, letter: true },
    "C": { name: "Compacto", order: 3, letter: true },
    "D": { name: "Medio", order: 4, letter: true },
    "E": { name: "Grande (ejecutivo)", order: 5, letter: true },
    "F": { name: "Lujo", order: 6, letter: true },
    "Pick-up": { name: "Pick-up", order: 7 },
    "S": { name: "Deportivo", order: 8 },
    "GT": { name: "Gran turismo", order: 9 },
    "Superdeportivo": { name: "Superdeportivo", order: 10 },
    "Hiperdeportivo": { name: "Hiperdeportivo", order: 11 },
    "Competición": { name: "Competición", order: 12 }
  };
  const segmentInfo = code => SEGMENTS[norm(code)] || null;
  const segmentLabel = code => {
    const c = norm(code); if (!c) return "";
    const info = segmentInfo(c);
    if (!info) return c;
    return info.letter ? `${c} · ${info.name}` : info.name;
  };
  const segmentOrder = label => {
    const found = Object.entries(SEGMENTS).find(([c]) => segmentLabel(c) === label || c === label);
    return found ? found[1].order : 99;
  };

  const BODY_COMPLEMENTS = {
    "3p": "3 puertas", "5p": "5 puertas", "3p / 5p": "3 y 5 puertas", "2 puertas": "2 puertas",
    "campero": "Campero", "techo duro retráctil": "Techo duro retráctil",
    "lona corredizo": "Techo de lona corredizo", "t-top": "T-top"
  };
  function bodyParts(raw) {
    const s = norm(raw); if (!s) return null;
    const m = s.match(/^(.*?)\s*\((.+)\)\s*$/);
    if (!m) return { base: s, extra: "" };
    const extra = m[2].trim();
    return { base: m[1].trim(), extra: BODY_COMPLEMENTS[extra.toLowerCase()] || cap(extra) };
  }
  const bodyBase = raw => bodyParts(raw)?.base || "";
  const bodyLabel = raw => { const p = bodyParts(raw); return p ? (p.extra ? `${p.base} · ${p.extra}` : p.base) : ""; };

  const FUELS = {
    "G": { main: "Gasolina", group: "Gasolina" },
    "D": { main: "Diésel", group: "Diésel" },
    "E": { main: "Eléctrico", group: "Eléctrico" },
    "GNC": { main: "Gas natural (GNC)", sub: "Bifuel con gasolina", group: "Gas" },
    "GN": { main: "Gas natural (GNC)", sub: "Bifuel con gasolina", group: "Gas" },
    "GLP": { main: "Autogás (GLP)", sub: "Bifuel con gasolina", group: "Gas" },
    "HE": { main: "Híbrido enchufable (PHEV)", group: "Híbrido enchufable" },
    "G-EREV": { main: "Eléctrico de autonomía extendida", sub: "Motor de gasolina como generador · EREV", group: "Eléctrico" }
  };
  const HYBRID = {
    MHEV: { main: "Híbrido ligero", group: "Híbrido ligero" },
    HEV: { main: "Híbrido", group: "Híbrido" },
    PHEV: { main: "Híbrido enchufable", group: "Híbrido enchufable" },
    EREV: { main: "Eléctrico de autonomía extendida", group: "Eléctrico" }
  };
  const FUEL_GROUP_ORDER = ["Gasolina", "Diésel", "Híbrido ligero", "Híbrido", "Híbrido enchufable", "Eléctrico", "Gas"];
  function fuelInfo(raw) {
    const c = norm(raw).toUpperCase(); if (!c) return null;
    if (FUELS[c]) return FUELS[c];
    const m = c.match(/^([GD])-(MHEV|HEV|PHEV|EREV)$/);
    if (m) {
      const h = HYBRID[m[2]];
      return { main: `${h.main} (${m[2]})`, sub: m[1] === "G" ? "Gasolina" : "Diésel", group: h.group };
    }
    return { main: norm(raw), group: norm(raw) };
  }

  const ENGINE_POS = { D: "Motor delantero", C: "Motor central", T: "Motor trasero", E: "Motor eléctrico" };
  const DRIVE = { D: "Delantera", T: "Trasera", "4": "Total" };
  function driveInfo(raw) {
    const c = norm(raw).toUpperCase();
    const m = c.match(/^M([DCTE])T([DT4])$/);
    if (!m) return c ? { main: norm(raw), group: "" } : null;
    return { main: `Tracción ${DRIVE[m[2]].toLowerCase()}${m[2] === "4" ? " (4x4)" : ""}`, sub: ENGINE_POS[m[1]], group: DRIVE[m[2]] };
  }

  const NUMBER_WORDS = { 1: "Monocilíndrico", 2: "Bicilíndrico", 3: "Tricilíndrico", 4: "Tetracilíndrico" };
  function engineArch(raw) {
    const s = norm(raw).replace(/\s*\+\s*/g, " + ");
    const describe = p => {
      let m;
      if (/^E$/i.test(p)) return "Eléctrico";
      if ((m = p.match(/^VR(\d+)\s*(.*)$/i))) return `${m[1]} cilindros en VR${m[2] ? " · " + m[2] : ""}`;
      if ((m = p.match(/^W(\d+)\s*(.*)$/i))) return `${m[1]} cilindros en W${m[2] ? " · " + m[2] : ""}`;
      if ((m = p.match(/^V(\d+)\s*(.*)$/i))) return `${m[1]} cilindros en V${m[2] ? " · " + m[2] : ""}`;
      if ((m = p.match(/^I(\d+)\s*(.*)$/i))) return `${m[1] === "1" ? "Monocilíndrico" : m[1] + " cilindros en línea"}${m[2] ? " · " + m[2] : ""}`;
      if ((m = p.match(/^B(\d+)\s*(.*)$/i))) return `Bóxer de ${m[1]} cilindros${m[2] ? " · " + m[2] : ""}`;
      if ((m = p.match(/^R(\d+)\s*(.*)$/i))) return `Rotativo Wankel de ${m[1]} rotores${m[2] ? " · " + m[2] : ""}`;
      return p;
    };
    const parts = s.split(" + ").map(describe);
    const main = parts.map((p, i) => i ? p.toLowerCase() : p).join(" + ");
    return { main, sub: main === s ? "" : s };
  }

  function motoCylinders(raw) {
    let s = typeof raw === "number" ? `I${raw}` : norm(raw);
    s = s.replace(/^(\d)\b/, "I$1").replace(/\b(\d{2,3})(?!\s*º)(?=\s|$)/, "$1º");
    const m = s.match(/^([IVB])(\d)\s*(\d{2,3}º)?\s*(2T)?/i);
    if (!m) return { main: s };
    const n = Number(m[2]);
    const layout = m[1].toUpperCase();
    let main = n === 1 ? "Monocilíndrico" : NUMBER_WORDS[n] || `${n} cilindros`;
    if (layout === "I" && n > 1) main += " en línea";
    if (layout === "V") main += ` en V${m[3] ? " a " + m[3] : ""}`;
    if (layout === "B") main = `Bóxer ${main.toLowerCase()}`;
    if (m[4]) main += " · dos tiempos";
    return { main, sub: s };
  }

  const TRANSMISSION_TYPES = { DC: "Doble embrague", AM: "Manual robotizado", A: "Automático", M: "Manual" };
  function transmissionLines(raw) {
    return splitTop(norm(raw), "/").filter(Boolean).map(o => {
      if (/^CVT/i.test(o)) return { main: "Variador continuo (CVT)", sub: o.replace(/^CVT\s*/i, "").replace(/^\((.*)\)$/, "$1") };
      const m = o.match(/^(\d+)\s*(DC|AM|A|M)(?![a-z])\s*(.*)$/i);
      if (!m) return { main: o };
      const extra = m[3].trim().replace(/^\((.*)\)$/, "$1");
      return { main: `${TRANSMISSION_TYPES[m[2].toUpperCase()]} de ${m[1]} velocidades`, sub: extra };
    });
  }

  const FEED = {
    MPI: { main: "Inyección indirecta multipunto", sub: "MPI" },
    DI: { main: "Inyección directa", sub: "DI" },
    MIXTA: { main: "Inyección directa + indirecta", sub: "Mixta" },
    CR: { main: "Inyección common rail", sub: "CR" },
    PD: { main: "Bomba-inyector", sub: "PD" },
    VE: { main: "Bomba rotativa", sub: "VE" }
  };
  const FEED_ALIASES = { "INY MULTI": "MPI", "INY MULTIPLE": "MPI", "INY INDIRECTA": "MPI", "INY DIRCETA": "DI", "INY DIRECTA": "DI", "INY MIXTA": "MIXTA" };
  function feedInfo(raw) {
    const s = norm(raw); const up = s.toUpperCase();
    const code = FEED_ALIASES[up] || up;
    if (FEED[code]) return FEED[code];
    const m = s.match(/^(\d+)\s*carb\.?\s*(.*)$/i);
    if (m) {
      const n = Number(m[1]);
      let rest = m[2].trim();
      rest = rest.replace(/^dobles?$/i, "de doble cuerpo").replace(/^simples?$/i, "de cuerpo simple");
      return { main: `${n} ${n === 1 ? "carburador" : "carburadores"}${rest ? " " + rest : ""}` };
    }
    return { main: s };
  }

  const VALVE_SYSTEMS = {
    VVT: "distribución variable", CVVT: "distribución variable continua",
    VVA: "alzado variable", CVVA: "alzado variable continuo", VVL: "alzado variable", ACT: "desconexión de cilindros"
  };
  function headInfo(raw) {
    const tokens = norm(raw).split(" ").filter(Boolean);
    if (!tokens.length) return null;
    const out = [];
    let sub = [];
    tokens.forEach(t => {
      if (/^\d+$/.test(t)) out.push(`${t} válvulas/cil.`);
      else if (/^(DOHC|SOHC|OHC|OHV)$/i.test(t)) out.push(t.toUpperCase());
      else if (VALVE_SYSTEMS[t.toUpperCase()]) sub.push(`${t.toUpperCase()} (${VALVE_SYSTEMS[t.toUpperCase()]})`);
      else out.push(t);
    });
    return { main: out.join(" · "), sub: sub.join(" · ") };
  }

  const SUSPENSION_ALIASES = [
    [/^mac ?pherson/i, "McPherson"], [/^doble ho?quilla/i, "Doble horquilla"], [/^paralelogramo.*/i, "Doble horquilla"],
    [/^eje r[ií]g\w*o resorte$/i, "Eje rígido"], [/^eje r[ií]gdio$/i, "Eje rígido"], [/^eje r[ií]gido muelles$/i, "Eje rígido"],
    [/^ballestas$/i, "Eje rígido (ballestas)"], [/^brazos semitirados/i, "Brazos semitirados"]
  ];
  function suspensionInfo(raw) {
    let s = norm(raw);
    for (const [re, rep] of SUSPENSION_ALIASES) { if (re.test(s)) { s = s.replace(re, rep); break; } }
    const m = s.match(/^([^()]+?)\s*\((.+)\)\s*$/);
    return m ? { main: m[1], sub: m[2] } : { main: cap(s) };
  }

  function carBrakeLines(raw) {
    let lastType = "Disco", lastVent = "";
    const lines = [];
    for (const option of norm(raw).split(/\s+-\s+/)) {
      const m = option.match(/^(?:(Disco|Tambor)\s*)?([VS](?![a-z]))?\s*(\d+)?\s*(?:mm)?\s*(?:\/\s*(\d+))?$/i);
      if (!m || (!m[1] && !m[3])) return [{ main: norm(raw) }];
      const type = m[1] ? cap(m[1].toLowerCase()) : lastType;
      const vent = m[2] ? m[2].toUpperCase() : (m[1] ? "" : lastVent);
      lastType = type; lastVent = vent;
      const parts = [type + (vent === "V" ? " ventilado" : vent === "S" ? " sólido" : "")];
      if (m[3]) parts.push(`Ø ${m[3]} mm`);
      if (m[4]) parts.push(`${m[4]} ${m[4] === "1" ? "pistón" : "pistones"}`);
      lines.push({ main: parts.join(" · ") });
    }
    return lines;
  }

  function tyreText(raw) {
    return norm(raw).split(/\s*-\s+|\s+-\s*/).map(t => {
      const m = t.match(/^(\d{3})\/(\d{2})\/(\d{2})$/);
      return m ? `${m[1]}/${m[2]} R${m[3]}` : t;
    }).join(" · ");
  }

  // Campos "A | B | C" con etiqueta por posición. Las partes con "-" se omiten.
  function pipeItems(raw, labels, detect) {
    const s = norm(raw);
    if (!s.includes("|")) return null;
    const parts = splitTop(s, "|");
    return parts.map((p, i) => {
      if (!has(p)) return null;
      const found = detect ? detect(p, i) : null;
      if (found) return found;
      return { label: labels[i] || "", text: p };
    }).filter(Boolean);
  }
  function suspensionDetect(p, i) {
    if (/^Ø/.test(p)) return { label: "Diámetro", text: p.replace(/^Ø\s*/, "") };
    if (/^recorrido/i.test(p)) return { label: "Recorrido", text: p.replace(/^recorrido\s*/i, "") };
    if (i >= 2 && /regulab|semiactiv|ajust|electr|precarga/i.test(p)) return { label: "Ajustes", text: p };
    return null;
  }
  function motoBrakeDetect(p, i) {
    if (/pist[oó]n/i.test(p) && i > 0) {
      const n = p.match(/^(\d+)\s*pist/i);
      return { label: "Pistones", text: n ? n[1] : p };
    }
    if (/×|\bx\b|Ø|disco/i.test(p) && i > 0) return { label: "Discos", text: p };
    return null;
  }
  function differentialItems(raw) {
    const parts = splitTop(norm(raw), "|");
    if (parts.length !== 3) return null;
    const labels = ["Delantero", "Central", "Trasero"];
    return parts.map((p, i) => {
      if (!has(p)) return null;
      const options = splitTop(p, "/");
      const main = options[0].replace(/\(opc\.?\)/i, "").trim();
      const optional = options.slice(1).map(o => o.replace(/\(opc\.?\)/i, "").trim()).filter(Boolean);
      return { label: labels[i], text: main, sub: optional.length ? `Opcional: ${optional.join(" · ")}` : "" };
    }).filter(Boolean);
  }

  function lifeText(raw) {
    const nums = String(raw).match(/\d+(?:[.,]\d+)?/g);
    if (!nums) return norm(raw);
    const km = nums.map(n => Number(n.replace(",", "."))).map(n => n < 1000 ? n * 1000 : n);
    return km.length >= 2 ? `${grp(km[0])} – ${grp(km[1])} km` : `${grp(km[0])} km`;
  }

  function bcfInfo(raw) {
    if (!has(raw)) return null;
    const n = numericValue(raw) ?? numericValue(String(raw).match(/\d+(?:[.,]\d+)?/)?.[0]);
    if (n === null) return null;
    return { score: n, estimated: /est/i.test(String(raw)) };
  }
  const bcfTone = n => n >= 7.5 ? "high" : n >= 6 ? "mid" : "low";

  function lapSeconds(raw) {
    const m = norm(raw).match(/^(\d+):(\d{2})(?:[.,](\d+))?$/);
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number(`0.${m[3]}`) : 0);
  }

  function generationLabel(raw) {
    const s = norm(raw);
    if (!s || s === "Sin especificar") return "Primera generación";
    if (isDash(s)) return "Generación única";
    return s;
  }
  function productionText(v) {
    const t = norm(v?.yearText);
    if (!t) return "";
    if (/[–-]$/.test(t)) return `Desde ${t.replace(/\s*[–-]$/, "")}`;
    return t.replace(/\s*[–-]\s*/, " – ");
  }
  function a2Info(v) {
    const a2 = norm(v?.a2).toLowerCase();
    if (a2 === "factory") return { main: "Diseñada para A2", sub: "35 kW de fábrica", short: "A2" };
    if (a2 === "limitable") return { main: "Limitable a A2", sub: "Con kit o limitación a 35 kW", short: "A2 limitable" };
    if (a2 && !["no", "false", "0"].includes(a2)) return { main: "Compatible A2", short: "A2" };
    return null;
  }

  // ───────────────────────── Formato de valores ─────────────────────────
  const unit = (value, u, maxDec = 0, minDec = 0) => {
    const n = numericValue(value);
    if (n === null) return norm(value);
    return `${formatNumber(n, minDec, maxDec)}${u ? " " + u : ""}`;
  };
  const UNITS = {
    "Cilindrada": ["cc", 0], "Peso DIN": ["kg", 0], "Peso en marcha": ["kg", 0], "Peso en seco": ["kg", 0],
    "Batalla": ["mm", 0], "Longitud": ["mm", 0], "Anchura": ["mm", 0], "Altura": ["mm", 0], "Altura asiento": ["mm", 0],
    "Límite de revoluciones": ["rpm", 0], "0-100 km/h": ["s", 2], "80-120 km/h": ["s", 2], "400 m": ["s", 2],
    "Velocidad máxima": ["km/h", 0], "100-0 km/h": ["m", 1], "Consumo homologado": ["L/100 km", 2],
    "Consumo real": ["L/100 km", 2], "Autovía": ["L/100 km", 2], "Consumo": ["L/100 km", 2], "CO₂": ["g/km", 0],
    "SCx": ["m²", 3], "Cx": ["", 3], "Eficiencia": ["", 1], "ZePerfs": ["", 0], "Deportividad": ["", 0], "Pista": ["", 0]
  };
  // En los eléctricos el consumo de la base de datos está en kWh/100 km.
  const CONSUMPTION_KEYS = new Set(["Consumo homologado", "Consumo real", "Autovía"]);
  const isElectric = v => v?.type === "car" && norm(v?.fuel) === "E";
  const PRICE_KEYS = new Set(["Precio original", "Precio original España", "Precio nueva", "Precio actual", "Precio mínimo", "Precio máximo"]);

  const simple = (main, sub) => ({ html: `<span class="vMain">${esc(main)}</span>${sub ? `<span class="vSub">${esc(sub)}</span>` : ""}`, text: sub ? `${main} (${sub})` : String(main) });
  const lines = arr => arr.length === 1 ? simple(arr[0].main, arr[0].sub) : ({
    html: `<span class="vLines">${arr.map(l => `<span class="vLine"><span class="vMain">${esc(l.main)}</span>${l.sub ? `<span class="vSub">${esc(l.sub)}</span>` : ""}</span>`).join("")}</span>`,
    text: arr.map(l => l.sub ? `${l.main} (${l.sub})` : l.main).join(" / ")
  });
  const rich = items => ({
    rich: true,
    html: `<span class="richList">${items.map(it => `<span class="richItem">${it.label ? `<em>${esc(it.label)}</em>` : ""}<b>${esc(it.text)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ""}</span>`).join("")}</span>`,
    text: items.map(it => (it.label ? `${it.label}: ` : "") + it.text + (it.sub ? ` (${it.sub})` : "")).join(" · ")
  });

  function renderValue(key, value, v, context = "detail") {
    if (value === null || value === undefined || value === "") return simple("—");
    switch (key) {
      case "Potencia máxima":
      case "Par máximo": {
        const u = key === "Potencia máxima" ? "CV" : "Nm";
        const main = unit(value.value, u, 1);
        const rpm = numericValue(value.rpm);
        return simple(main, rpm !== null ? `a ${formatNumber(rpm, 0, 0)} rpm` : (has(value.rpm) ? `a ${norm(value.rpm)} rpm` : ""));
      }
      case "Generación": return simple(generationLabel(value));
      case "Segmento": {
        const info = segmentInfo(value);
        if (!info) return simple(norm(value));
        return info.letter ? simple(info.name, `Segmento ${norm(value)}`) : simple(info.name);
      }
      case "Carrocería": { const p = bodyParts(value); return simple(p.base, p.extra); }
      case "Categoría": case "Subcategoría": return simple(norm(value).toUpperCase() === norm(value) ? cap(norm(value).toLowerCase()) : norm(value));
      case "Carnet A2": { const a = a2Info(v); return a ? simple(a.main, a.sub) : simple(norm(value)); }
      case "Combustible": { const f = fuelInfo(value); return simple(f.main, f.sub); }
      case "Tracción": { const d = driveInfo(value); return simple(d.main, d.sub); }
      case "Arquitectura motor": { const e = engineArch(value); return simple(e.main, e.sub); }
      case "Cilindros": { const c = motoCylinders(value); return simple(c.main, c.sub); }
      case "Transmisión": return lines(transmissionLines(value));
      case "Alimentación": { const f = feedInfo(value); return simple(f.main, f.sub); }
      case "Culata": { const h = headInfo(value); return h ? simple(h.main, h.sub) : simple(norm(value)); }
      case "Código motor": {
        const m = norm(value).match(/^(.+?)\s+-\s+(.+)$/);
        return m ? simple(m[2], m[1]) : simple(norm(value));
      }
      case "Diferencial": { const items = differentialItems(value); return items && items.length ? rich(items) : simple(norm(value)); }
      case "Chasis": {
        const items = pipeItems(value, v?.type === "moto" ? ["Tipo", "Material"] : ["Estructura", "Material", "Plataforma"]);
        return items && items.length ? rich(items) : simple(cap(value));
      }
      case "Suspensión delantera": case "Suspensión trasera": {
        const items = pipeItems(value, ["Marca", "Tipo"], suspensionDetect);
        if (items && items.length) return rich(items);
        const s = suspensionInfo(value); return simple(s.main, s.sub);
      }
      case "Horquilla": case "Amortiguador trasero": {
        const items = pipeItems(value, ["Marca", "Tipo"], suspensionDetect);
        return items && items.length ? rich(items) : simple(cap(value));
      }
      case "Basculante": case "Llanta": {
        const items = pipeItems(value, ["Tipo", "Material"]);
        return items && items.length ? simple(items.map(i => i.text).join(" · ")) : simple(cap(value));
      }
      case "Freno delantero": case "Freno trasero": {
        if (v?.type === "moto") {
          const items = pipeItems(value, ["Marca", "Discos", "Pinza", "Pistones"], motoBrakeDetect);
          return items && items.length ? rich(items) : simple(cap(value));
        }
        return lines(carBrakeLines(value));
      }
      case "Neumático delantero": case "Neumático trasero":
        return simple(v?.type === "car" ? tyreText(value) : norm(value));
      case "Vida útil motor": return simple(lifeText(value));
      case "Fiabilidad BCF": {
        const b = bcfInfo(value);
        if (!b) return simple(norm(value));
        if (context === "compare") return simple(`${formatNumber(b.score, 1, 1)} / 10`, b.estimated ? "estimada" : "");
        const pct = Math.max(0, Math.min(100, b.score * 10));
        return {
          rich: true,
          html: `<span class="bcfGauge bcf-${bcfTone(b.score)}">
            <span class="bcfTop"><b>${esc(formatNumber(b.score, 1, 1))}</b><small>/ 10</small>${b.estimated ? `<i class="estTag">Estimada</i>` : ""}</span>
            <span class="bcfTrack"><span style="width:${pct.toFixed(1)}%"></span></span>
            <span class="bcfSource">Nota de fiabilidad de buscocochefiable.com${b.estimated ? " · sin ficha propia de esta versión" : ""}</span>
          </span>`,
          text: `${formatNumber(b.score, 1, 1)} / 10${b.estimated ? " (estimada)" : ""}`
        };
      }
      case "Valor de mercado": return simple(String(value));
      case "Producción": return simple(String(value));
      case "kg/CV": return simple(formatKgCv(value));
      case "Dimensiones": return simple(`${norm(value)} mm`);
    }
    if (PRICE_KEYS.has(key)) return simple(formatCurrency(value));
    if (UNITS[key]) {
      const [baseUnit, dec] = UNITS[key];
      const u = CONSUMPTION_KEYS.has(key) && isElectric(v) ? "kWh/100 km" : baseUnit;
      const range = norm(value).match(/^(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)$/);
      if (range && u) return simple(`${formatNumber(range[1], 0, dec)} – ${formatNumber(range[2], 0, dec)} ${u}`, key === "Altura asiento" ? "Regulable" : "");
      if (numericValue(value) === null) return simple(norm(value));
      return simple(unit(value, u, dec));
    }
    const s = norm(value);
    if (s.includes(" | ")) return simple(splitTop(s, "|").filter(has).join(" · "));
    const n = numericValue(value);
    return simple(n === null ? s : formatNumber(n, 0, 2));
  }

  // Compatibilidad: algunas funciones antiguas siguen pidiendo texto plano.
  const baseFormatSpecValue = formatSpecValue;
  formatSpecValue = function(key, value) {
    if (value === null || value === undefined || value === "") return "—";
    try { return renderValue(key, value, null, "compare").text; } catch (e) { return baseFormatSpecValue(key, value); }
  };

  // ───────────────────────── Bloques de la ficha ─────────────────────────
  const GROUPS = [
    { id: "identity", title: "Identificación", subtitle: "Modelo, producción y clasificación",
      keys: ["Marca", "Modelo", "Generación", "Versión", "Producción", "Segmento", "Carrocería", "Categoría", "Subcategoría", "Carnet A2"] },
    { id: "engine", title: "Motor", subtitle: "Arquitectura, alimentación y entrega de potencia",
      keys: ["Arquitectura motor", "Cilindros", "Cilindrada", "Aspiración", "Combustible", "Alimentación", "Culata", "Código motor", "Potencia máxima", "Par máximo", "Límite de revoluciones"] },
    { id: "drivetrain", title: "Transmisión", subtitle: "Caja de cambios, tracción y diferenciales",
      keys: ["Transmisión", "Tracción", "Diferencial"] },
    { id: "dimensions", title: "Dimensiones y peso", subtitle: "Masa, medidas exteriores y ergonomía",
      keys: ["Peso DIN", "Peso en marcha", "Peso en seco", "kg/CV", "Batalla", "Longitud", "Anchura", "Altura", "Dimensiones", "Altura asiento"] },
    { id: "chassis", title: "Chasis y suspensiones", subtitle: "Estructura y esquema de suspensión",
      keys: ["Chasis", "Suspensión delantera", "Suspensión trasera", "Horquilla", "Basculante", "Amortiguador trasero"] },
    { id: "wheels", title: "Frenos, llantas y neumáticos", subtitle: "Equipo de frenado y medidas de rueda",
      keys: ["Freno delantero", "Freno trasero", "Llanta", "Neumático delantero", "Neumático trasero"] },
    { id: "performance", title: "Prestaciones", subtitle: "Aceleración, recuperación, frenada y velocidad máxima",
      keys: ["0-100 km/h", "80-120 km/h", "400 m", "Velocidad máxima", "100-0 km/h"] },
    { id: "tests", title: "Índices y circuitos", subtitle: "Índices y tiempos por vuelta de zeperfs.com",
      keys: ["ZePerfs", "Deportividad", "Pista", "Tsukuba", "Hockenheim Short", "Balocco", "Auto Zeitung"] },
    { id: "efficiency", title: "Consumo y aerodinámica", subtitle: "Homologación, uso real, emisiones y resistencia al avance",
      keys: ["Consumo homologado", "Consumo real", "Autovía", "Consumo", "CO₂", "Eficiencia", "Cx", "SCx"] },
    { id: "reliability", title: "Fiabilidad", subtitle: "Nota de fiabilidad y durabilidad esperada del motor",
      keys: ["Fiabilidad BCF", "Vida útil motor"] },
    { id: "market", title: "Mercado", subtitle: "Valor de ocasión en España y precio de lanzamiento",
      keys: ["Valor de mercado", "Precio original", "Precio original España", "Precio nueva", "Precio actual"] }
  ];

  const LABELS = {
    "Potencia máxima": "Potencia", "Par máximo": "Par", "Arquitectura motor": "Arquitectura",
    "kg/CV": "Relación peso/potencia", "Peso DIN": "Peso DIN (sin conductor)",
    "0-100 km/h": "Aceleración 0-100 km/h", "80-120 km/h": "Recuperación 80-120 km/h",
    "400 m": "400 m desde parado", "100-0 km/h": "Frenada 100-0 km/h",
    "ZePerfs": "Índice ZePerfs", "Deportividad": "Índice de deportividad", "Pista": "Índice de pista",
    "Tsukuba": "Vuelta a Tsukuba", "Hockenheim Short": "Vuelta a Hockenheim (corto)", "Balocco": "Vuelta a Balocco",
    "Auto Zeitung": "Vuelta Auto Zeitung", "Autovía": "Consumo en autovía (120 km/h)",
    "Eficiencia": "Índice de eficiencia", "Cx": "Coeficiente aerodinámico (Cx)", "SCx": "Superficie aerodinámica (SCx)",
    "Fiabilidad BCF": "Nota de fiabilidad", "Vida útil motor": "Vida útil del motor",
    "Precio original": "Precio original (nuevo)", "Precio original España": "Precio original (nuevo)",
    "Precio nueva": "Precio de nueva", "Límite de revoluciones": "Corte de inyección", "Código motor": "Código de motor",
    "Altura asiento": "Altura del asiento", "Dimensiones": "Batalla-largo / ancho / alto"
  };
  const labelFor = key => LABELS[key] || key;

  const RATING_KEYS_V5 = new Set(["Valoración global", "Sensaciones", "Comodidad", "Facilidad", "Fiabilidad", "Mantenimiento", "Sonido", "Estética", "Ocupante", "Carga"]);
  const SKIP_KEYS = new Set([
    "Potencia", "RPM potencia", "Par", "RPM par", "Precio mínimo", "Precio máximo", "Segmento", "Carrocería",
    // Identidad y control (bases antiguas o columnas internas): nunca se publican desde specs.
    "Marca", "Modelo", "Generación", "Versión", "Inicio producción", "Fin producción", "Fecha de actualización",
    "Favorito", "Forza", "Categoría", "Subcategoría", "A2", "ID Motorpedia", "ID publicado", "ID Fotos",
    "Contrastado", "Revisado", "Completo", "Comentarios", "Pendiente", "Batalla / Largo / Ancho / Alto"
  ]);
  const isInternalKey = key => SKIP_KEYS.has(key) || /^(Revisado|Contrastado|Completo|Comentarios|Pendiente)\b/i.test(key);

  function detailEntries(v) {
    const s = v?.specs || {};
    const out = [];
    const add = (key, value, n = null) => {
      if (value === null || value === undefined) return;
      if (typeof value === "string" && !has(value)) return;
      out.push({ key, value, n });
    };
    add("Marca", v.brand);
    add("Modelo", v.model);
    add("Generación", v.generation || "-");
    if (has(v.version)) add("Versión", v.version);
    add("Producción", productionText(v));
    if (v.type === "car") {
      add("Segmento", s["Segmento"] ?? v.segment);
      add("Carrocería", s["Carrocería"] ?? v.body);
    } else {
      add("Categoría", v.category);
      add("Subcategoría", v.subcategory);
      if (a2Info(v)) add("Carnet A2", v.a2);
    }
    if (has(s["Potencia"])) add("Potencia máxima", { value: s["Potencia"], rpm: s["RPM potencia"] }, numericValue(s["Potencia"]));
    if (has(s["Par"])) add("Par máximo", { value: s["Par"], rpm: s["RPM par"] }, numericValue(s["Par"]));
    // Bases antiguas: "Batalla / Largo / Ancho / Alto" sin separar.
    if (has(s["Batalla / Largo / Ancho / Alto"]) && !has(s["Batalla"])) add("Dimensiones", s["Batalla / Largo / Ancho / Alto"]);
    Object.entries(s).forEach(([key, value]) => {
      if (isInternalKey(key) || RATING_KEYS_V5.has(key)) return;
      if (key === "Fiabilidad BCF") return add(key, value, bcfInfo(value)?.score ?? null);
      if (["Tsukuba", "Hockenheim Short", "Balocco", "Auto Zeitung"].includes(key)) return add(key, value, lapSeconds(value));
      add(key, value, numericValue(value));
    });
    const range = priceRangeText(v);
    if (range) add("Valor de mercado", range);
    return out;
  }

  function groupIdForKey(key) {
    for (const group of GROUPS) if (group.keys.includes(key)) return group.id;
    return "other";
  }

  groupedDetailSpecs = function(v) {
    const groups = new Map(GROUPS.map(g => [g.id, { ...g, entries: [] }]));
    groups.set("other", { id: "other", title: "Otros datos", subtitle: "Información adicional disponible en la base", keys: [], entries: [] });
    detailEntries(v).forEach(entry => groups.get(groupIdForKey(entry.key)).entries.push(entry));
    for (const group of groups.values()) {
      if (group.keys.length) group.entries.sort((a, b) => group.keys.indexOf(a.key) - group.keys.indexOf(b.key));
      else group.entries.sort((a, b) => a.key.localeCompare(b.key, "es"));
    }
    return [...groups.values()].filter(group => group.entries.length);
  };

  function specRowHtml(entry, v) {
    const r = renderValue(entry.key, entry.value, v, "detail");
    return `<div class="fSpecRow ${r.rich ? "isRich" : ""}" data-spec-key="${escapeAttr(entry.key)}">
      <span class="fSpecKey">${esc(labelFor(entry.key))}</span>
      <span class="fSpecVal">${r.html}</span>
    </div>`;
  }

  specGroupHtml = function(group, v) {
    const vehicle = (v && typeof v === "object") ? v : window.__motorpediaDetailVehicle;
    const richCount = group.entries.filter(e => renderValue(e.key, e.value, vehicle).rich).length;
    const wide = group.entries.length >= 6 || richCount >= 2 || ["engine", "chassis", "wheels"].includes(group.id);
    return `<section class="specGroup fSpecGroup ${wide ? "specGroupWide" : ""}" data-spec-group="${escapeAttr(group.id)}">
      <div class="specGroupHead">
        <div>
          <span class="specGroupKicker">${esc(group.title.toUpperCase())}</span>
          <h4>${esc(group.title)}</h4>
          <p>${esc(group.subtitle)}</p>
        </div>
        <span class="specGroupCount">${group.entries.length}</span>
      </div>
      <div class="fSpecRows">${group.entries.map(e => specRowHtml(e, vehicle)).join("")}</div>
    </section>`;
  };

  // ───────────────────────── Precio ─────────────────────────
  // El valor de mercado (intervalo de ocasión) es el dato principal. El precio original
  // (coches) o de nueva (motos) es secundario: nunca ocupa el bloque grande.
  function priceInfo(v) {
    const range = priceRangeText(v);
    const original = v?.specs?.["Precio original"] ?? v?.specs?.["Precio original España"];
    const newPrice = v?.specs?.["Precio nueva"];
    const extra = [];
    if (numericValue(original) !== null) extra.push({ label: "Precio original", text: formatCurrency(original) });
    if (numericValue(newPrice) !== null) extra.push({ label: "Precio de nueva", text: formatCurrency(newPrice) });
    return { range, extra };
  }
  priceBandParts = function(v) {
    const { range, extra } = priceInfo(v);
    if (range) return { label: "Valor de mercado", short: "Valor", text: range, extra, primary: true };
    if (extra.length) return { label: extra[0].label, short: extra[0].label, text: extra[0].text, extra: extra.slice(1), primary: false };
    return null;
  };
  const secondaryHtml = (items, cls) => items.length
    ? `<div class="${cls}">${items.map(x => `<span><em>${esc(x.label)}</em><b>${esc(x.text)}</b></span>`).join("")}</div>`
    : "";
  priceRangeHtml = function(v) {
    const { range, extra } = priceInfo(v);
    if (range) {
      return `<div class="priceBand priceBandV5">
        <div class="priceMain"><span>Valor de mercado</span><strong>${esc(range)}</strong></div>
        ${secondaryHtml(extra, "priceExtra")}
      </div>`;
    }
    return secondaryHtml(extra, "priceSecondary");
  };
  cardPriceHtml = function(v) {
    const { range, extra } = priceInfo(v);
    if (range) return `<div class="cardPrice"><span>Valor</span><strong>${esc(range)}</strong></div>`;
    return secondaryHtml(extra.slice(0, 1), "cardPriceSecondary");
  };

  // ───────────────────────── Datos rápidos de la cabecera ─────────────────────────
  function quickFactsHtml(v) {
    const s = v?.specs || {};
    const facts = [];
    const push = (label, value) => { if (value) facts.push([label, value]); };
    if (v.type === "car") {
      if (numericValue(s["0-100 km/h"]) !== null) push("0-100 km/h", unit(s["0-100 km/h"], "s", 2));
      if (numericValue(s["Velocidad máxima"]) !== null) push("Velocidad máx.", unit(s["Velocidad máxima"], "km/h"));
      const cons = numericValue(s["Consumo real"]) !== null ? ["Consumo real", s["Consumo real"]] : numericValue(s["Consumo homologado"]) !== null ? ["Consumo homol.", s["Consumo homologado"]] : null;
      if (cons) push(cons[0], unit(cons[1], isElectric(v) ? "kWh/100" : "L/100", 2));
      const b = bcfInfo(s["Fiabilidad BCF"]);
      if (b) push(b.estimated ? "Fiabilidad (est.)" : "Fiabilidad", `${formatNumber(b.score, 1, 1)} / 10`);
      if (facts.length < 4 && has(s["Transmisión"])) push("Cambio", transmissionLines(s["Transmisión"]).map(l => l.main.replace(/ de (\d+) velocidades/, " $1v")).join(" / "));
    } else {
      if (numericValue(s["Cilindrada"]) !== null) push("Cilindrada", unit(s["Cilindrada"], "cc"));
      if (has(s["Cilindros"])) push("Motor", motoCylinders(s["Cilindros"]).main);
      if (numericValue(s["Altura asiento"]) !== null) push("Altura asiento", unit(s["Altura asiento"], "mm"));
      else if (/^\d+\s*[-–]\s*\d+$/.test(norm(s["Altura asiento"]))) push("Altura asiento", `${norm(s["Altura asiento"]).replace(/\s*[-–]\s*/, "–")} mm`);
      if (numericValue(s["Consumo"]) !== null) push("Consumo", unit(s["Consumo"], "L/100", 2));
      const a2 = a2Info(v);
      if (a2) push("Carnet", a2.short);
    }
    if (!facts.length) return "";
    return `<div class="quickFacts">${facts.slice(0, 4).map(([l, val]) => `<div><span>${esc(l)}</span><strong>${esc(val)}</strong></div>`).join("")}</div>`;
  }

  function updatedHtml(v) {
    if (!v?.updated) return "";
    const d = new Date(`${v.updated}T12:00:00`);
    const text = Number.isNaN(d.getTime()) ? v.updated : d.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
    return `<p class="fichaUpdated">Ficha actualizada el ${esc(text)}</p>`;
  }

  // ───────────────────────── Comparador ─────────────────────────
  const BETTER_HIGH = new Set(["Potencia máxima", "Par máximo", "Velocidad máxima", "Fiabilidad BCF", "ZePerfs", "Deportividad", "Pista", "Eficiencia"]);
  const BETTER_LOW = new Set(["Peso DIN", "Peso en marcha", "Peso en seco", "kg/CV", "0-100 km/h", "80-120 km/h", "400 m", "100-0 km/h",
    "Consumo homologado", "Consumo real", "Autovía", "Consumo", "CO₂", "Cx", "SCx", "Tsukuba", "Hockenheim Short", "Balocco", "Auto Zeitung"]);

  renderCompare = function(list) {
    $("#compareEmpty").style.display = list.length ? "none" : "block";
    if (!list.length) { $("#compareTableWrap").innerHTML = ""; return; }
    const perVehicle = list.map(v => new Map(detailEntries(v).map(e => [e.key, e])));
    const keys = [...new Set(perVehicle.flatMap(m => [...m.keys()]))];
    const buckets = new Map(GROUPS.map(g => [g.id, { ...g, found: [] }]));
    buckets.set("other", { id: "other", title: "Otros datos", keys: [], found: [] });
    keys.forEach(k => buckets.get(groupIdForKey(k)).found.push(k));
    const groups = [...buckets.values()].filter(g => g.found.length);
    groups.forEach(g => g.found.sort((a, b) => g.keys.length ? g.keys.indexOf(a) - g.keys.indexOf(b) : a.localeCompare(b, "es")));

    const bestFor = key => {
      if (list.length < 2 || (!BETTER_HIGH.has(key) && !BETTER_LOW.has(key))) return null;
      // kWh y litros no se pueden comparar entre sí.
      if (CONSUMPTION_KEYS.has(key) && list.some(isElectric) && !list.every(isElectric)) return null;
      const nums = perVehicle.map(m => m.get(key)?.n).map(n => Number.isFinite(n) ? n : null);
      if (nums.filter(n => n !== null).length < 2) return null;
      const valid = nums.filter(n => n !== null);
      const target = BETTER_HIGH.has(key) ? Math.max(...valid) : Math.min(...valid);
      if (valid.every(n => n === target)) return null;
      return nums.map(n => n === target);
    };

    const body = groups.map(g => `
      <tr class="compareGroupRow"><td colspan="${list.length + 1}">${esc(g.title)}</td></tr>
      ${g.found.map(key => {
        const best = bestFor(key);
        return `<tr>
          <td>${esc(labelFor(key))}</td>
          ${list.map((v, i) => {
            const e = perVehicle[i].get(key);
            if (!e) return `<td class="isEmpty">—</td>`;
            const r = renderValue(key, e.value, v, "compare");
            return `<td class="${best?.[i] ? "isBest" : ""}">${r.html}</td>`;
          }).join("")}
        </tr>`;
      }).join("")}`).join("");

    $("#compareTableWrap").innerHTML = `<table class="compareTable compareTableV5">
      <thead><tr><th>Especificación</th>${list.map(v => `<th><span class="compareHeadType">${v.type === "car" ? "COCHE" : "MOTO"}${v.favorite ? `<span class="compareFav">★ Favorito</span>` : ""}</span>${esc(v.name)}<small>${esc([generationLabel(v.generation), v.yearText].filter(Boolean).join(" · "))}</small><button class="removeCompare" data-id="${escapeAttr(v.id)}">Quitar</button></th>`).join("")}</tr></thead>
      <tbody>${body}</tbody>
    </table>
    ${list.length > 1 ? `<p class="compareLegend"><span class="isBestDot"></span>Mejor valor de la comparación</p>` : ""}`;
    $$(".removeCompare").forEach(button => button.addEventListener("click", () => toggleCompare(button.dataset.id)));
  };

  window.MotorpediaSpecs = {
    version: "5.2", groups: GROUPS,
    segmentInfo, segmentLabel, segmentOrder, bodyBase, bodyLabel, bodyParts,
    fuelInfo, fuelGroupOrder: FUEL_GROUP_ORDER, driveInfo, a2Info, bcfInfo,
    generationLabel, productionText, quickFactsHtml, updatedHtml, renderValue, detailEntries, labelFor
  };
})();
