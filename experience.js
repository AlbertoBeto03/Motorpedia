/* Motorpedia V5.2 — portada y exploradores independientes de coches/motos
 * Filtros rápidos (★ favoritos, con foto, con artículo) bajo el buscador.
 * Coches: filtros de segmento, carrocería, combustible y tracción.
 * Motos: categoría, subcategoría y carnet A2 (de serie o limitable).
 */
(() => {
  const explorerState = {
    car: { visible: 48, locked: null, quick: { fav: false, photo: false, article: false } },
    moto: { visible: 48, locked: null, quick: { fav: false, photo: false, article: false } }
  };
  let initialized = false;

  const cfg = {
    car: {
      view: "cars", search: "carSearch", brand: "carBrandFilter",
      category: "carSegmentFilter", subcategory: "carBodyFilter", fuel: "carFuelFilter", drive: "carDriveFilter", quick: "carQuickFilters",
      minPower: "carMinPower", minYear: "carMinYear", sort: "carSort",
      grid: "carGrid", count: "carResultCount", context: "carResultContext", load: "carLoadMore", clear: "clearCarFilters", lock: "carExplorerContext", total: "carsTotal"
    },
    moto: {
      view: "motos", search: "motoSearch", brand: "motoBrandFilter", category: "motoCategoryFilter", subcategory: "motoSubcategoryFilter", a2: "motoA2Filter",
      quick: "motoQuickFilters", minPower: "motoMinPower", minYear: "motoMinYear", sort: "motoSort",
      grid: "motoGrid", count: "motoResultCount", context: "motoResultContext", load: "motoLoadMore", clear: "clearMotoFilters", lock: "motoExplorerContext", total: "motosTotal"
    }
  };

  const el = id => id ? document.getElementById(id) : null;
  const value = id => el(id)?.value || "";
  const normalize = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
  const S = () => window.MotorpediaSpecs || {};
  const C = () => window.MotorpediaClassification || {};
  const hasPhoto = v => Array.isArray(v?.media?.images) && v.media.images.some(Boolean);
  const hasArticle = v => Boolean(v?.article || v?.articleGeneration);
  const levelA = v => C().levelA ? C().levelA(v) : String(v?.category || "");
  const levelB = v => C().levelB ? C().levelB(v) : String(v?.subcategory || "");
  const fuelGroup = v => v?.fuel && S().fuelInfo ? S().fuelInfo(v.fuel).group : "";
  const driveGroup = v => v?.drivetrain && S().driveInfo ? (S().driveInfo(v.drivetrain)?.group || "") : "";

  const a2Kind = v => {
    const raw = normalize(v?.a2 ?? v?.specs?.A2);
    if (raw === "factory") return "factory";
    if (!raw || ["no", "n", "false", "0", "-", "—", "no apta", "no apto"].includes(raw)) return "";
    return "limitable";
  };
  const isA2 = v => Boolean(a2Kind(v));

  const SORT_GETTERS = {
    favFirst: [v => (v.favorite ? 1 : 0), -1],
    powerDesc: [v => num(v.power), -1],
    weightAsc: [v => num(v.weight), 1],
    kgcvAsc: [v => num(v.kgcv), 1],
    yearDesc: [v => v.yearStart, -1],
    zero100Asc: [v => num(v.zero100 ?? v.specs?.["0-100 km/h"]), 1],
    bcfDesc: [v => num(v.bcf), -1],
    priceAsc: [v => num(v.price ?? v.specs?.["Precio mínimo"]), 1],
    seatAsc: [v => num(v.specs?.["Altura asiento"]), 1]
  };
  function sortVehicles(arr, sort) {
    const rule = SORT_GETTERS[sort];
    return arr.sort((a, b) => {
      if (rule) {
        const [get, dir] = rule;
        const x = get(a), y = get(b);
        const xa = Number.isFinite(x), ya = Number.isFinite(y);
        if (xa && ya && x !== y) return (x - y) * dir;
        if (xa !== ya) return xa ? -1 : 1; // los que no tienen dato, al final
      }
      return a.name.localeCompare(b.name, "es", { numeric: true });
    });
  }

  function fillOptions(select, rows, selected, allLabel, labelFn = x => x) {
    if (!select) return "";
    const values = new Set(rows.map(([v]) => v));
    const keep = values.has(selected) ? selected : "";
    select.innerHTML = `<option value="">${escapeHtml(allLabel)}</option>` + rows.map(([v, n]) => `<option value="${escapeAttr(v)}">${escapeHtml(labelFn(v))} (${n})</option>`).join("");
    select.value = keep;
    select.disabled = !rows.length;
    return keep;
  }

  function counts(source, getter, order) {
    const map = new Map();
    source.forEach(v => {
      const val = String(getter(v) ?? "").trim();
      if (val) map.set(val, (map.get(val) || 0) + 1);
    });
    const rows = [...map.entries()];
    if (order) return rows.sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0], "es"));
    return rows.sort((a, b) => a[0].localeCompare(b[0], "es"));
  }

  function populateBrands(type) {
    const c = cfg[type], select = el(c.brand);
    const old = select.value;
    const rows = counts(vehicles.filter(v => v.type === type), v => v.brand);
    fillOptions(select, rows, old, "Todas");
  }

  // Selects dependientes: el primer nivel depende de la marca; el segundo, también del primero.
  function syncClassification(type) {
    const c = cfg[type];
    const brand = value(c.brand);
    const source = vehicles.filter(v => v.type === type && (!brand || v.brand === brand));
    const catSel = el(c.category), subSel = el(c.subcategory);
    const isCar = type === "car";
    const labelA = isCar ? (x => x) : (C().prettyCategory || (x => x));
    const cat = fillOptions(catSel, counts(source, levelA, isCar && S().segmentOrder ? S().segmentOrder : null), catSel.value, "Todos", labelA);
    const subSource = cat ? source.filter(v => levelA(v) === cat) : source;
    fillOptions(subSel, counts(subSource, levelB), subSel.value, "Todas");
    if (isCar) {
      const order = S().fuelGroupOrder || [];
      fillOptions(el(c.fuel), counts(source, fuelGroup, x => { const i = order.indexOf(x); return i < 0 ? 99 : i; }), value(c.fuel), "Todos");
      const dOrder = ["Delantera", "Trasera", "Total"];
      fillOptions(el(c.drive), counts(source, driveGroup, x => { const i = dOrder.indexOf(x); return i < 0 ? 99 : i; }), value(c.drive), "Todas", x => x === "Total" ? "Total (4x4)" : x);
    }
  }

  // Filtros rápidos (botones bajo el buscador). Se combinan entre sí: ★ + foto = favoritos con foto.
  const QUICK_TESTS = { fav: v => Boolean(v.favorite), photo: hasPhoto, article: hasArticle };
  const QUICK_LABELS = { fav: "★ Favoritos", photo: "Con foto", article: "Con artículo" };
  function quickMatches(v, quick, skip) {
    for (const [key, on] of Object.entries(quick)) {
      if (on && key !== skip && !QUICK_TESTS[key](v)) return false;
    }
    return true;
  }

  function lockedMatches(v, locked) {
    if (!locked) return true;
    if (locked.brand && v.brand !== locked.brand) return false;
    if (locked.model && v.model !== locked.model) return false;
    if (locked.generation && String(v.generation) !== String(locked.generation)) return false;
    if (locked.category && levelA(v) !== locked.category) return false;
    if (locked.subcategory && levelB(v) !== locked.subcategory) return false;
    return true;
  }

  function haystack(v) {
    const extra = v.type === "car"
      ? [levelA(v), v.segment, v.body, S().bodyLabel ? S().bodyLabel(v.body) : "", fuelGroup(v), driveGroup(v)]
      : [v.category, v.subcategory, a2Kind(v) ? "A2" : ""];
    return normalize([v.name, v.brand, v.model, v.generation, v.version, v.yearText, ...extra].filter(Boolean).join(" "));
  }

  function filtered(type, ignoreQuick = false) {
    const c = cfg[type], state = explorerState[type];
    const terms = normalize(value(c.search)).split(/\s+/).filter(Boolean);
    const brand = value(c.brand);
    const minP = Number(value(c.minPower)) || 0, minY = Number(value(c.minYear)) || 0;
    const sort = value(c.sort) || "name";
    const category = value(c.category), subcategory = value(c.subcategory);
    const a2 = type === "moto" ? value(c.a2) : "";
    const fuel = type === "car" ? value(c.fuel) : "";
    const drive = type === "car" ? value(c.drive) : "";

    const result = vehicles.filter(v => {
      if (v.type !== type) return false;
      if (!lockedMatches(v, state.locked)) return false;
      if (brand && v.brand !== brand) return false;
      if (category && levelA(v) !== category) return false;
      if (subcategory && levelB(v) !== subcategory) return false;
      if (fuel && fuelGroup(v) !== fuel) return false;
      if (drive && driveGroup(v) !== drive) return false;
      if (a2 === "yes" && !isA2(v)) return false;
      if (a2 === "factory" && a2Kind(v) !== "factory") return false;
      if (a2 === "limitable" && a2Kind(v) !== "limitable") return false;
      if (a2 === "no" && isA2(v)) return false;
      if (!ignoreQuick && !quickMatches(v, state.quick)) return false;
      if (terms.length) {
        const text = haystack(v);
        if (!terms.every(t => text.includes(t))) return false;
      }
      const p = num(v.power); if (minP && (p === null || p < minP)) return false;
      if (minY && (!v.yearEnd || v.yearEnd < minY)) return false;
      return true;
    });
    return sortVehicles(result, sort);
  }

  const A2_LABELS = { yes: "Apta A2", factory: "Diseñada para A2", limitable: "Limitable a A2", no: "No A2" };
  function contextText(type) {
    const c = cfg[type], state = explorerState[type];
    const parts = [];
    if (state.locked) {
      [state.locked.brand, state.locked.model, S().generationLabel ? S().generationLabel(state.locked.generation) : state.locked.generation].filter(Boolean).forEach(x => parts.push(x));
    } else {
      parts.push(value(c.brand) || (type === "car" ? "Todos los coches" : "Todas las motos"));
    }
    const category = value(c.category), subcategory = value(c.subcategory);
    if (category && !(state.locked && state.locked.category)) parts.push(type === "moto" && C().prettyCategory ? C().prettyCategory(category) : category);
    if (subcategory) parts.push(subcategory);
    if (type === "car") {
      if (value(c.fuel)) parts.push(value(c.fuel));
      if (value(c.drive)) parts.push(`Tracción ${value(c.drive).toLowerCase()}`);
    } else if (value(c.a2)) {
      parts.push(A2_LABELS[value(c.a2)]);
    }
    Object.entries(state.quick).forEach(([key, on]) => { if (on) parts.push(QUICK_LABELS[key]); });
    return parts.join(" · ");
  }

  function renderLock(type) {
    const c = cfg[type], box = el(c.lock), locked = explorerState[type].locked;
    if (!box) return;
    if (!locked) { box.classList.add("hidden"); box.innerHTML = ""; return; }
    const gen = S().generationLabel ? S().generationLabel(locked.generation) : locked.generation;
    const path = [locked.brand, locked.model, gen].filter(Boolean).join(" › ");
    box.innerHTML = `<div><span>VISTA DE GENERACIÓN</span><strong>${escapeHtml(path)}</strong></div><button type="button" data-clear-explorer-lock>Ver toda la sección</button>`;
    box.classList.remove("hidden");
    box.querySelector("[data-clear-explorer-lock]").addEventListener("click", () => {
      explorerState[type].locked = null;
      renderExplorer(type, true);
    });
  }

  function bindExplorerCards(type) {
    const c = cfg[type], scope = el(c.grid);
    scope.querySelectorAll(".vehicleCard").forEach(card => {
      const id = card.dataset.id;
      card.querySelectorAll(".openDetail,.detailBtn").forEach(btn => btn.addEventListener("click", () => openDetail(id)));
      card.querySelector(".compareBtn")?.addEventListener("click", () => {
        toggleCompare(id);
        renderExplorer(type, false);
      });
    });
    bindVehicleImages(scope);
    bindLogoFallbacks(scope);
  }

  function renderExplorer(type, resetVisible = false) {
    const c = cfg[type], state = explorerState[type];
    if (resetVisible) state.visible = 48;
    syncClassification(type);
    renderQuickChips(type);
    const result = filtered(type);
    const slice = result.slice(0, state.visible);
    el(c.count).textContent = result.length.toLocaleString("es-ES");
    el(c.context).textContent = contextText(type);
    el(c.grid).innerHTML = slice.length ? slice.map(cardHtml).join("") : `<div class="empty explorerEmpty">No hay ${type === "car" ? "coches" : "motos"} que coincidan con estos filtros.</div>`;
    el(c.load).style.display = state.visible < result.length ? "block" : "none";
    renderLock(type);
    bindExplorerCards(type);
  }

  // Cada botón muestra cuántos resultados quedarían al activarlo (con el resto de filtros aplicados).
  function renderQuickChips(type) {
    const c = cfg[type], box = el(c.quick), state = explorerState[type];
    if (!box) return;
    const base = filtered(type, true);
    const all = vehicles.filter(v => v.type === type);
    box.querySelectorAll("[data-quick]").forEach(btn => {
      const key = btn.dataset.quick;
      // ★ solo aparece si la hoja tiene favoritos para ese tipo; foto y artículo siempre (aunque sea con 0).
      const available = key !== "fav" || all.some(QUICK_TESTS[key]);
      btn.classList.toggle("hidden", !available);
      if (!available && state.quick[key]) state.quick[key] = false;
      const n = base.filter(v => QUICK_TESTS[key](v) && quickMatches(v, state.quick, key)).length;
      const on = Boolean(state.quick[key]);
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.classList.toggle("isEmpty", !on && n === 0);
      const count = btn.querySelector("[data-quick-count]");
      if (count) count.textContent = n.toLocaleString("es-ES");
    });
  }

  function resetQuick(type) {
    Object.keys(explorerState[type].quick).forEach(k => { explorerState[type].quick[k] = false; });
  }

  function clearExplorer(type) {
    const c = cfg[type];
    [c.search, c.brand, c.minPower, c.minYear, c.category, c.subcategory, c.a2, c.fuel, c.drive].forEach(id => { if (el(id)) el(id).value = ""; });
    resetQuick(type);
    if (el(c.sort)) el(c.sort).value = "name";
    explorerState[type].locked = null;
    renderExplorer(type, true);
  }

  function bindExplorer(type) {
    const c = cfg[type];
    const rerender = () => renderExplorer(type, true);
    el(c.search)?.addEventListener("input", rerender);
    el(c.brand)?.addEventListener("change", () => {
      explorerState[type].locked = null;
      rerender();
    });
    [c.minPower, c.minYear, c.sort, c.subcategory, c.a2, c.fuel, c.drive].forEach(id => el(id)?.addEventListener("change", rerender));
    el(c.quick)?.querySelectorAll("[data-quick]").forEach(btn => btn.addEventListener("click", () => {
      const key = btn.dataset.quick;
      explorerState[type].quick[key] = !explorerState[type].quick[key];
      rerender();
    }));
    el(c.category)?.addEventListener("change", () => { if (el(c.subcategory)) el(c.subcategory).value = ""; rerender(); });
    el(c.clear)?.addEventListener("click", () => clearExplorer(type));
    el(c.load)?.addEventListener("click", () => { explorerState[type].visible += 48; renderExplorer(type, false); });
  }

  function resetBrandsLanding() {
    $("#brandBrowser")?.classList.add("hidden");
    $("#brandsLanding")?.classList.remove("hidden");
  }

  function openExplorerGeneration(brand, model, generation) {
    const matches = vehicles.filter(v => v.brand === brand && v.model === model && String(v.generation) === String(generation));
    if (!matches.length) return false;
    const brandContext = window.motorpediaBrandFilterContext || {};
    let type = (brandContext.type === "car" || brandContext.type === "moto") ? brandContext.type : matches[0].type;
    if (!matches.some(v => v.type === type)) type = matches[0].type;
    const c = cfg[type];
    const sameType = brandContext.type === type;
    explorerState[type].locked = {
      brand, model, generation,
      category: sameType ? (brandContext.category || "") : "",
      subcategory: sameType ? (brandContext.subcategory || "") : ""
    };
    [c.search, c.minPower, c.minYear, c.category, c.subcategory, c.a2, c.fuel, c.drive].forEach(id => { if (el(id)) el(id).value = ""; });
    resetQuick(type);
    el(c.brand).value = brand;
    syncClassification(type);
    if (sameType && brandContext.category) { el(c.category).value = brandContext.category; syncClassification(type); }
    if (sameType && brandContext.subcategory) el(c.subcategory).value = brandContext.subcategory;
    showView(c.view);
    renderExplorer(type, true);
    return true;
  }

  const legacyOpenGeneration = openGeneration;
  openGeneration = function(brand, model, generation) {
    if (!initialized || !openExplorerGeneration(brand, model, generation)) legacyOpenGeneration(brand, model, generation);
  };

  function renderHomeStats() {
    const cars = vehicles.filter(v => v.type === "car"), motos = vehicles.filter(v => v.type === "moto");
    const carsPhotos = cars.filter(hasPhoto).length, motosPhotos = motos.filter(hasPhoto).length;
    const segments = new Set(cars.map(v => v.segment).filter(Boolean)).size;
    const bodies = new Set(cars.map(v => S().bodyBase ? S().bodyBase(v.body) : v.body).filter(Boolean)).size;
    const motoCats = new Set(motos.map(v => v.category).filter(Boolean)).size;
    const motoSubs = new Set(motos.map(v => v.subcategory).filter(Boolean)).size;
    el("homeCarsMeta").textContent = `${cars.length.toLocaleString("es-ES")} fichas · ${segments} segmentos · ${bodies} carrocerías · ${carsPhotos.toLocaleString("es-ES")} con fotos`;
    el("homeMotosMeta").textContent = `${motos.length.toLocaleString("es-ES")} fichas · ${motoCats} categorías · ${motoSubs} subcategorías · ${motosPhotos.toLocaleString("es-ES")} con fotos`;
    el("homeBrandsMeta").textContent = `${new Set(vehicles.map(v => v.brand)).size.toLocaleString("es-ES")} fabricantes`;
    el("homePhotoCount").textContent = vehicles.filter(hasPhoto).length.toLocaleString("es-ES");
    el("homeArticleCount").textContent = vehicles.filter(hasArticle).length.toLocaleString("es-ES");
    el("carsTotal").textContent = cars.length.toLocaleString("es-ES");
    el("motosTotal").textContent = motos.length.toLocaleString("es-ES");
    const updated = el("homeUpdated");
    if (updated && stats?.updated) {
      const d = new Date(`${stats.updated}T12:00:00`);
      updated.textContent = Number.isNaN(d.getTime()) ? stats.updated : d.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
    }
  }

  function init() {
    if (initialized || !Array.isArray(vehicles) || !vehicles.length) return false;
    initialized = true;
    populateBrands("car"); populateBrands("moto");
    bindExplorer("car"); bindExplorer("moto");
    renderHomeStats(); renderExplorer("car", true); renderExplorer("moto", true);

    document.querySelectorAll("[data-home-target]").forEach(btn => btn.addEventListener("click", () => {
      const target = btn.dataset.homeTarget;
      if (target === "brands") resetBrandsLanding();
      showView(target);
    }));
    document.querySelectorAll('.nav[data-view="cars"]').forEach(btn => btn.addEventListener("click", () => renderExplorer("car", false)));
    document.querySelectorAll('.nav[data-view="motos"]').forEach(btn => btn.addEventListener("click", () => renderExplorer("moto", false)));
    document.querySelectorAll('.nav[data-view="brands"]').forEach(btn => btn.addEventListener("click", resetBrandsLanding));
    $("#homeBtn")?.addEventListener("click", () => showView("home"));
    showView("home");
    return true;
  }

  if (!init()) {
    const timer = setInterval(() => { if (init()) clearInterval(timer); }, 50);
    setTimeout(() => clearInterval(timer), 15000);
  }

  window.MotorpediaExplorers = { renderExplorer, clearExplorer, openExplorerGeneration, isA2, a2Kind, state: explorerState };
})();
