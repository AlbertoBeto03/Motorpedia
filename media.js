/* Motorpedia V4.3 — robust image rendering + detail hero carousel (V5: cabecera de ficha ampliada)
   V5.4: la foto se ve entera (fondo difuminado de la propia foto) y lleva su crédito (autor y licencia). */
(() => {
  const MEDIA_VERSION = "5.4";

  // Créditos de las fotos (Wikimedia Commons, etc.): data/photoCredits.json, clave = ruta de la foto.
  let photoCredits = {};
  fetch("data/photoCredits.json?v=5.4")
    .then(r => (r.ok ? r.json() : {}))
    .then(j => { photoCredits = j || {}; refreshCredits(); })
    .catch(() => {});

  function creditFor(path) {
    const raw = String(path || "").replace(/^\.?\//, "");
    try { return photoCredits[raw] || photoCredits[decodeURIComponent(raw)] || null; } catch (e) { return photoCredits[raw] || null; }
  }

  function creditHtml(c) {
    if (!c) return "";
    const lic = c.licenseUrl
      ? `<a href="${escapeAttr(c.licenseUrl)}" target="_blank" rel="noopener">${escapeHtml(c.license || "")}</a>`
      : escapeHtml(c.license || "");
    const src = c.source
      ? `<a href="${escapeAttr(c.source)}" target="_blank" rel="noopener">${escapeHtml(c.site || "Fuente")}</a>`
      : escapeHtml(c.site || "");
    return `Foto: ${escapeHtml(c.author || "Desconocido")}${lic ? ` · ${lic}` : ""}${src ? ` · ${src}` : ""}`;
  }

  function refreshCredits(scope = document) {
    scope.querySelectorAll("[data-detail-media]").forEach(viewer => {
      const active = viewer.querySelector("[data-detail-slide].is-active");
      const el = viewer.querySelector("[data-detail-credit]");
      if (!el) return;
      const html = active ? creditHtml(creditFor(active.dataset.mediaPath)) : "";
      el.innerHTML = html;
      el.hidden = !html;
    });
  }

  function mediaAssetUrl(path) {
    const raw = String(path || "").trim();
    if (!raw) return "";
    try {
      if (/^https?:\/\//i.test(raw)) return raw;
      const clean = raw.replace(/^\.?\//, "");
      const url = new URL(clean, document.baseURI);
      // Cache-busting only for the media renderer version. It does not alter the file path.
      url.searchParams.set("mpv", MEDIA_VERSION);
      return url.href;
    } catch (err) {
      return raw;
    }
  }

  function v43MediaImages(v) {
    return Array.isArray(v?.media?.images)
      ? v.media.images.filter(Boolean).slice(0, 2)
      : [];
  }

  // Replace the V4 image URL helper with a version that resolves paths explicitly
  // against the current GitHub Pages base URL.
  vehicleCoverHtml = function(v) {
    const images = v43MediaImages(v);

    if (!images.length) {
      return `<span class="vehicleMark">${escapeHtml(initials(v.brand))}</span>`;
    }

    const src = mediaAssetUrl(images[0]);

    return `<img
      class="vehicleCover"
      src="${escapeAttr(src)}"
      alt="${escapeAttr(v.name)}"
      loading="lazy"
      decoding="async"
      data-vehicle-image
      data-vehicle-image-path="${escapeAttr(images[0])}">
      <span class="vehicleMark vehicleMediaFallback" hidden>${escapeHtml(initials(v.brand))}</span>`;
  };

  // V4 could mark a lazy image as failed immediately if naturalWidth was still 0.
  // V4.3 only falls back after a real browser "error" event.
  bindVehicleImages = function(scope = document) {
    if (!scope) return;

    scope.querySelectorAll("img[data-vehicle-image]").forEach(img => {
      if (img.dataset.mediaBound === "1") return;
      img.dataset.mediaBound = "1";

      const markLoaded = () => {
        img.classList.add("is-loaded");
        img.classList.remove("is-failed");
        img.style.display = "block";
        const fallback = img.nextElementSibling;
        if (fallback?.classList?.contains("vehicleMediaFallback")) {
          fallback.hidden = true;
          fallback.style.display = "none";
        }
      };

      img.addEventListener("load", markLoaded);

      img.addEventListener("error", () => {
        img.classList.add("is-failed");
        img.style.display = "none";

        const fallback = img.nextElementSibling;
        if (fallback?.classList?.contains("vehicleMediaFallback")) {
          fallback.hidden = false;
          fallback.style.display = "flex";
        }
      });

      // A cached image may already be fully loaded before the listener is attached.
      // Positive naturalWidth is safe; V4.3 deliberately never treats naturalWidth=0
      // as an error until the browser fires the real "error" event.
      if (img.complete && img.naturalWidth > 0) {
        markLoaded();
      }
    });
  };

  function detailHeroMediaHtml(v) {
    const images = v43MediaImages(v);
    if (!images.length) return "";

    return `<div class="detailHeroMediaPanel" data-detail-media>
      <div class="detailHeroMediaStage">
        ${images.map((path, index) => `
          <img
            class="detailHeroBackdrop ${index === 0 ? "is-active" : ""}"
            src="${escapeAttr(mediaAssetUrl(path))}"
            alt=""
            aria-hidden="true"
            ${index === 0 ? "" : 'loading="lazy"'}
            decoding="async"
            data-backdrop-index="${index}">
        `).join("")}
        ${images.map((path, index) => `
          <img
            class="detailHeroSlide ${index === 0 ? "is-active" : ""}"
            src="${escapeAttr(mediaAssetUrl(path))}"
            alt="${escapeAttr(`${v.name} — foto ${index + 1}`)}"
            ${index === 0 ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"'}
            decoding="async"
            data-detail-slide
            data-media-path="${escapeAttr(path)}"
            data-slide-index="${index}">
        `).join("")}

        <span class="detailMediaCredit" data-detail-credit hidden></span>

        ${images.length > 1 ? `
          <button
            type="button"
            class="detailMediaNext"
            data-detail-media-next
            aria-label="Ver siguiente fotografía"
            title="Siguiente fotografía">›</button>
          <span class="detailMediaCounter" data-detail-media-counter>1 / ${images.length}</span>
        ` : ""}
      </div>
    </div>`;
  }

  function bindDetailMediaViewer(scope = document) {
    if (!scope) return;

    scope.querySelectorAll("[data-detail-media]").forEach(viewer => {
      if (viewer.dataset.viewerBound === "1") return;
      viewer.dataset.viewerBound = "1";

      const allSlides = [...viewer.querySelectorAll("[data-detail-slide]")];
      const nextButton = viewer.querySelector("[data-detail-media-next]");
      const counter = viewer.querySelector("[data-detail-media-counter]");
      let current = 0;

      const validSlides = () => allSlides.filter(slide => !slide.classList.contains("is-failed"));

      const activate = index => {
        const available = validSlides();
        if (!available.length) {
          viewer.classList.add("mediaUnavailable");
          if (nextButton) nextButton.hidden = true;
          if (counter) counter.hidden = true;
          return;
        }

        viewer.classList.remove("mediaUnavailable");
        current = ((index % available.length) + available.length) % available.length;

        allSlides.forEach(slide => slide.classList.remove("is-active"));
        available[current].classList.add("is-active");
        const activeIndex = available[current].dataset.slideIndex;
        viewer.querySelectorAll("[data-backdrop-index]").forEach(b => {
          b.classList.toggle("is-active", b.dataset.backdropIndex === activeIndex);
        });
        refreshCredits(viewer.parentElement || document);

        if (counter) {
          const absoluteIndex = Number(available[current].dataset.slideIndex || 0) + 1;
          counter.textContent = `${absoluteIndex} / ${allSlides.length}`;
          counter.hidden = available.length < 2;
        }

        if (nextButton) {
          nextButton.hidden = available.length < 2;
          nextButton.setAttribute(
            "aria-label",
            current === available.length - 1 ? "Volver a la primera fotografía" : "Ver siguiente fotografía"
          );
        }
      };

      allSlides.forEach(slide => {
        slide.addEventListener("load", () => {
          slide.classList.add("is-loaded");
        });

        slide.addEventListener("error", () => {
          viewer.querySelector(`[data-backdrop-index="${slide.dataset.slideIndex}"]`)?.remove();
          slide.classList.add("is-failed");
          slide.classList.remove("is-active");
          activate(current);
        });
      });

      nextButton?.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        activate(current + 1);
      });

      activate(0);
    });
  }

  // V4.3 puts photo 1 directly inside the main identity/specification area.
  // Photo 2 is reached with one discreet arrow instead of a second full-width gallery.
  // V5: datos rápidos, favorito, banda de precio completa y fecha de la ficha.
  openDetail = function(id) {
    const v = vehicles.find(x => x.id === id);
    if (!v) return;
    window.__motorpediaDetailVehicle = v;

    const images = v43MediaImages(v);
    const S = window.MotorpediaSpecs || {};
    const key = [
      ["Potencia", v.power],
      ["Par", v.torque],
      [v.type === "moto" ? "Peso en marcha" : "Peso", v.weight],
      ["kg/CV", v.kgcv],
    ];

    const keyValue = (label, value) => {
      if (value == null || value === "") return "—";
      if (label === "Potencia") return `${formatNumber(value, 0, 1)} CV`;
      if (label === "Par") return `${formatNumber(value, 0, 1)} Nm`;
      if (label.startsWith("Peso")) return `${formatNumber(value, 0, 0)} kg`;
      return formatKgCv(value);
    };

    const specGroups = groupedDetailSpecs(v);
    const crumb = [v.model || "", S.generationLabel ? S.generationLabel(v.generation) : displayGeneration(v), v.yearText || "Año sin especificar"]
      .filter(Boolean).join(" · ");

    $("#dialogContent").innerHTML = `
      <div class="detailHero detailHeroV43 ${images.length ? "hasVehicleMedia" : "noVehicleMedia"}">
        <div class="detailHeroCopy">
          <span class="badge">${v.type === "car" ? "COCHE" : "MOTO"} · ${escapeHtml(v.brand)}${v.favorite ? `<span class="favBadge" title="Vehículo destacado">★ Favorito</span>` : ""}</span>
          <h2>${escapeHtml(v.name)}</h2>
          <p>${escapeHtml(crumb)}</p>
          <div class="keySpecs">
            ${key.map(([label, value]) => `
              <div>
                <strong>${escapeHtml(keyValue(label, value))}</strong>
                <span>${escapeHtml(label)}</span>
              </div>
            `).join("")}
          </div>
          ${S.quickFactsHtml ? S.quickFactsHtml(v) : ""}
          ${priceRangeHtml(v)}
        </div>

        ${detailHeroMediaHtml(v)}
      </div>

      <div class="details">
        ${articleSectionHtml(v)}
        ${ratingHtml(v)}
        <section class="specsSection">
          <div class="detailsSectionHead">
            <div>
              <span class="detailKicker">FICHA TÉCNICA</span>
              <h3>Especificaciones</h3>
            </div>
            <span class="specSectionHint">${specGroups.length} bloques</span>
          </div>
          <div class="specGroups">
            ${specGroups.map(group => specGroupHtml(group, v)).join("")}
          </div>
        </section>
        ${S.updatedHtml ? S.updatedHtml(v) : ""}
      </div>`;

    const dialog = $("#vehicleDialog");
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    bindDetailMediaViewer(dialog);
    bindArticleLoader(dialog);
  };

  window.MotorpediaMedia = {
    version: MEDIA_VERSION,
    mediaAssetUrl,
    mediaImages: v43MediaImages,
    bindVehicleImages,
    bindDetailMediaViewer,
    photoCredit: creditFor,
  };
})();
