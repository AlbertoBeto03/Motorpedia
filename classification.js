/* Motorpedia V5.2 — clasificación informativa + filtros coherentes dentro de marcas
 * Coches: Segmento y Carrocería. Motos: Categoría, Subcategoría y carnet A2.
 */
(() => {
  let currentBrand = "";
  let brandTypeFilter = "all";
  let brandCategoryFilter = "";
  let brandSubcategoryFilter = "";

  const originalCardHtml = cardHtml;
  const originalOpenDetail = openDetail;
  const originalOpenBrand = openBrand;
  const S = () => window.MotorpediaSpecs || {};

  const classValue = value => String(value ?? "").trim();
  const prettyCategory = value => {
    const s = classValue(value);
    return s && s === s.toUpperCase() ? s[0] + s.slice(1).toLowerCase() : s;
  };

  // Primer y segundo nivel de clasificación según el tipo de vehículo.
  const levelA = v => v?.type === "car" ? (S().segmentLabel ? S().segmentLabel(v.segment) : classValue(v.segment)) : classValue(v?.category);
  const levelB = v => v?.type === "car" ? (S().bodyBase ? S().bodyBase(v.body) : classValue(v.body)) : classValue(v?.subcategory);
  const levelNames = type => type === "car" ? ["Segmento", "Carrocería"] : ["Categoría", "Subcategoría"];

  const hasClassification = v => Boolean(levelA(v) || levelB(v));
  const matchesClassification = (v, category, subcategory) => {
    if (category && levelA(v) !== category) return false;
    if (subcategory && levelB(v) !== subcategory) return false;
    return true;
  };

  function optionCounts(source, getter, type) {
    const counts = new Map();
    source.forEach(v => {
      const value = getter(v);
      if (!value) return;
      counts.set(value, (counts.get(value) || 0) + 1);
    });
    const rows = [...counts.entries()];
    if (type === "car" && getter === levelA && S().segmentOrder) {
      return rows.sort((a, b) => S().segmentOrder(a[0]) - S().segmentOrder(b[0]));
    }
    return rows.sort((a, b) => a[0].localeCompare(b[0], "es"));
  }

  function fillSelect(select, rows, selected, allLabel, labelFn = prettyCategory) {
    if (!select) return "";
    const values = new Set(rows.map(([value]) => value));
    const keep = values.has(selected) ? selected : "";
    select.innerHTML = `<option value="">${escapeHtml(allLabel)}</option>` + rows.map(([value, count]) =>
      `<option value="${escapeAttr(value)}">${escapeHtml(labelFn(value))} (${count})</option>`
    ).join("");
    select.value = keep;
    select.disabled = rows.length === 0;
    return keep;
  }

  function classificationTagsHtml(v, context = "card") {
    const tags = [];
    if (v?.type === "car") {
      const seg = levelA(v);
      const body = S().bodyLabel ? S().bodyLabel(v.body) : classValue(v.body);
      if (seg) tags.push(["categoryTag", seg]);
      if (body) tags.push(["subcategoryTag", body]);
      if (context === "detail" && v.fuel && S().fuelInfo) tags.push(["fuelTag", S().fuelInfo(v.fuel).group]);
    } else {
      if (classValue(v?.category)) tags.push(["categoryTag", prettyCategory(v.category)]);
      if (classValue(v?.subcategory)) tags.push(["subcategoryTag", v.subcategory]);
      const a2 = S().a2Info ? S().a2Info(v) : null;
      if (a2) tags.push(["a2Tag", a2.short]);
    }
    if (!tags.length) return "";
    return `<div class="classificationTags classificationTags-${context}">
      ${tags.map(([cls, label]) => `<span class="classificationTag ${cls}">${escapeHtml(label)}</span>`).join("")}
    </div>`;
  }

  function buildHierarchyForList(source) {
    const genName = raw => S().generationLabel ? S().generationLabel(raw) : raw;
    const tree = new Map();
    source.forEach(v => {
      const brand = v.brand || "Sin marca", model = v.model || "Otros", raw = String(v.generation || "Sin especificar");
      if (!tree.has(brand)) tree.set(brand, new Map());
      const models = tree.get(brand);
      if (!models.has(model)) models.set(model, new Map());
      const gens = models.get(model);
      if (!gens.has(raw)) gens.set(raw, []);
      gens.get(raw).push(v);
    });
    const result = [];
    for (const [brand, models] of tree) {
      const modelItems = [];
      for (const [model, gens] of models) {
        const genItems = [];
        for (const [raw, members] of gens) {
          const starts = members.map(v => v.yearStart).filter(Number.isFinite);
          const ends = members.map(v => Number.isFinite(v.yearEnd) ? v.yearEnd : v.yearStart).filter(Number.isFinite);
          genItems.push({
            name: genName(raw),
            rawName: raw,
            count: members.length,
            vehicleIds: members.map(v => v.id),
            yearStart: starts.length ? Math.min(...starts) : null,
            yearEnd: ends.length ? Math.max(...ends) : null
          });
        }
        genItems.sort((a, b) => (a.yearStart ?? 9999) - (b.yearStart ?? 9999) || (a.yearEnd ?? 9999) - (b.yearEnd ?? 9999) || a.name.localeCompare(b.name, "es"));
        modelItems.push({ name: model, count: genItems.reduce((n, g) => n + g.count, 0), generations: genItems });
      }
      modelItems.sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }));
      result.push({ brand, count: modelItems.reduce((n, m) => n + m.count, 0), models: modelItems });
    }
    return result;
  }

  function brandVehicles() { return vehicles.filter(v => v.brand === currentBrand); }

  function availableBrandTypes() {
    const source = brandVehicles();
    return { cars: source.some(v => v.type === "car"), motos: source.some(v => v.type === "moto") };
  }

  function ensureBrandFilters() {
    let wrap = $("#brandBrowseFilters");
    if (wrap) return wrap;
    const header = $("#brandHeader");
    if (!header) return null;
    wrap = document.createElement("div");
    wrap.id = "brandBrowseFilters";
    wrap.className = "brandBrowseFilters";
    wrap.innerHTML = `
      <div class="brandBrowseIntro"><span>Gama visible</span><small id="brandBrowseCount"></small></div>
      <div class="brandVehicleTypeTabs" id="brandVehicleTypeTabs">
        <button type="button" data-brand-type="all">Todo</button>
        <button type="button" data-brand-type="car">Coches</button>
        <button type="button" data-brand-type="moto">Motos</button>
      </div>
      <div class="brandMotoClassification hidden" id="brandMotoClassification">
        <label><span id="brandCategoryLabel">Categoría</span><select id="brandCategoryFilter"><option value="">Todas</option></select></label>
        <label><span id="brandSubcategoryLabel">Subcategoría</span><select id="brandSubcategoryFilter"><option value="">Todas</option></select></label>
      </div>
      <button type="button" class="brandBrowseClear" id="clearBrandBrowseFilters">Limpiar</button>`;
    header.insertAdjacentElement("afterend", wrap);

    wrap.querySelectorAll("[data-brand-type]").forEach(btn => btn.addEventListener("click", () => {
      brandTypeFilter = btn.dataset.brandType;
      brandCategoryFilter = "";
      brandSubcategoryFilter = "";
      syncBrandFilters();
      renderBrandFilteredContent();
    }));
    $("#brandCategoryFilter").addEventListener("change", () => {
      brandCategoryFilter = $("#brandCategoryFilter").value;
      syncBrandFilters();
      renderBrandFilteredContent();
    });
    $("#brandSubcategoryFilter").addEventListener("change", () => {
      brandSubcategoryFilter = $("#brandSubcategoryFilter").value;
      renderBrandFilteredContent();
    });
    $("#clearBrandBrowseFilters").addEventListener("click", () => {
      const types = availableBrandTypes();
      brandTypeFilter = types.cars && types.motos ? "all" : types.motos ? "moto" : "car";
      brandCategoryFilter = "";
      brandSubcategoryFilter = "";
      syncBrandFilters();
      renderBrandFilteredContent();
    });
    return wrap;
  }

  function syncBrandFilters() {
    const wrap = ensureBrandFilters();
    if (!wrap) return;
    const types = availableBrandTypes();
    const typeTabs = $("#brandVehicleTypeTabs");
    typeTabs.classList.toggle("singleType", !(types.cars && types.motos));
    typeTabs.querySelector('[data-brand-type="all"]').classList.toggle("hidden", !(types.cars && types.motos));
    typeTabs.querySelector('[data-brand-type="car"]').classList.toggle("hidden", !types.cars);
    typeTabs.querySelector('[data-brand-type="moto"]').classList.toggle("hidden", !types.motos);

    if (brandTypeFilter === "all" && !(types.cars && types.motos)) brandTypeFilter = types.motos ? "moto" : "car";
    if (brandTypeFilter === "car" && !types.cars) brandTypeFilter = types.motos ? "moto" : "all";
    if (brandTypeFilter === "moto" && !types.motos) brandTypeFilter = types.cars ? "car" : "all";
    typeTabs.querySelectorAll("[data-brand-type]").forEach(btn => btn.classList.toggle("active", btn.dataset.brandType === brandTypeFilter));

    const controls = $("#brandMotoClassification");
    const typed = brandTypeFilter === "car" || brandTypeFilter === "moto";
    const source = typed ? brandVehicles().filter(v => v.type === brandTypeFilter) : [];
    const show = typed && source.some(hasClassification);
    controls.classList.toggle("hidden", !show);
    if (show) {
      const [nameA, nameB] = levelNames(brandTypeFilter);
      $("#brandCategoryLabel").textContent = nameA;
      $("#brandSubcategoryLabel").textContent = nameB;
      const labelFn = brandTypeFilter === "car" ? (x => x) : prettyCategory;
      brandCategoryFilter = fillSelect($("#brandCategoryFilter"), optionCounts(source, levelA, brandTypeFilter), brandCategoryFilter, "Todos", labelFn);
      const subSource = brandCategoryFilter ? source.filter(v => levelA(v) === brandCategoryFilter) : source;
      brandSubcategoryFilter = fillSelect($("#brandSubcategoryFilter"), optionCounts(subSource, levelB, brandTypeFilter), brandSubcategoryFilter, "Todas", labelFn);
    } else {
      brandCategoryFilter = "";
      brandSubcategoryFilter = "";
    }
  }

  function filteredBrandVehicles() {
    return brandVehicles().filter(v => {
      if (brandTypeFilter !== "all" && v.type !== brandTypeFilter) return false;
      if (!matchesClassification(v, brandCategoryFilter, brandSubcategoryFilter)) return false;
      return true;
    });
  }

  function renderBrandFilteredContent() {
    if (!currentBrand) return;
    const all = brandVehicles();
    const filtered = filteredBrandVehicles();
    const h = buildHierarchyForList(filtered).find(x => x.brand === currentBrand) || { brand: currentBrand, count: 0, models: [] };
    const count = $("#brandBrowseCount");
    if (count) count.textContent = `${filtered.length} de ${all.length} versiones`;

    window.motorpediaBrandFilterContext = {
      brand: currentBrand,
      type: brandTypeFilter,
      category: brandCategoryFilter,
      subcategory: brandSubcategoryFilter
    };

    $("#brandTimeline").innerHTML = renderBrandTimeline(h, timelineMode);
    const favIds = new Set(filtered.filter(v => v.favorite).map(v => v.id));
    const favCount = ids => ids.reduce((n, id) => n + (favIds.has(id) ? 1 : 0), 0);
    const favBadge = n => n ? `<span class="genFav" title="${n} ${n === 1 ? "versión favorita" : "versiones favoritas"}">★ ${n}</span>` : "";
    $("#modelGrid").innerHTML = h.models.length ? h.models.map(m => `
      <article class="modelCard" id="model-${escapeAttr(slugifyDomId(m.name))}" data-model-card="${escapeAttr(m.name)}">
        <div class="modelTop"><h3>${escapeHtml(m.name)}${favBadge(favCount(m.generations.flatMap(g => g.vehicleIds)))}</h3><span>${m.count} ${m.count === 1 ? "versión" : "versiones"} · ${m.generations.length} ${m.generations.length === 1 ? "generación" : "generaciones"}</span></div>
        <div class="generations">${m.generations.map(g => `
          <button class="generationBtn" data-brand="${escapeAttr(h.brand)}" data-model="${escapeAttr(m.name)}" data-generation="${escapeAttr(g.rawName || g.name)}">
            <span class="generationLeft"><strong>${escapeHtml(g.name)}</strong><small>${escapeHtml(genYears(g))}</small></span>
            <span class="generationRight">${favBadge(favCount(g.vehicleIds))}<span>${g.count} ${g.count === 1 ? "versión" : "versiones"}</span><b>→</b></span>
          </button>`).join("")}</div>
      </article>`).join("") : `<div class="brandFilterEmpty">No hay vehículos que coincidan con los filtros de esta marca.</div>`;
    $$(".generationBtn").forEach(btn => btn.addEventListener("click", () => openGeneration(btn.dataset.brand, btn.dataset.model, btn.dataset.generation)));
    bindTimelineInteractions(h);
    bindLogoFallbacks($("#brandBrowser"));
  }

  openBrand = function(brand) {
    currentBrand = brand;
    const source = vehicles.filter(v => v.brand === brand);
    const hasCars = source.some(v => v.type === "car"), hasMotos = source.some(v => v.type === "moto");
    brandTypeFilter = hasCars && hasMotos ? "all" : hasMotos ? "moto" : "car";
    brandCategoryFilter = "";
    brandSubcategoryFilter = "";
    originalOpenBrand(brand);
    ensureBrandFilters();
    syncBrandFilters();
    renderBrandFilteredContent();
  };

  cardHtml = function(v) {
    const html = originalCardHtml(v);
    const tags = classificationTagsHtml(v, "card");
    if (!tags) return html;
    return html.replace('<div class="miniSpecs">', `${tags}<div class="miniSpecs">`);
  };

  openDetail = function(id) {
    originalOpenDetail(id);
    const v = vehicles.find(x => x.id === id);
    const tags = classificationTagsHtml(v, "detail");
    if (!tags) return;
    const hierarchyLine = $("#dialogContent .detailHero")?.querySelector("p");
    if (hierarchyLine) hierarchyLine.insertAdjacentHTML("afterend", tags);
  };

  window.MotorpediaClassification = { classValue, prettyCategory, levelA, levelB, hasClassification, matchesClassification, classificationTagsHtml, optionCounts };
})();
