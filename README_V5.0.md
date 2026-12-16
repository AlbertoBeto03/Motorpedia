# Motorpedia V5.0

Adaptación de la web a la base de datos con las columnas nuevas (diciembre de 2026).

## Fuente de datos

- La base maestra es el Google Sheet **Base_de_Datos**. Se publica descargándolo como `Base_de_Datos.xlsx` y subiéndolo a la raíz del repo; el workflow regenera `data/` solo.
- El antiguo `Base_de_Datos.xlsm` se retira (sigue en el historial de git).
- El importador sigue sin dependencias externas y ahora además:
  - ignora las celdas con error de fórmula (`#DIV/0!`, `#N/A`…);
  - lee las fechas de verdad (columna `Fecha`) y recupera el texto de celdas que Google Sheets convirtió en fecha (p. ej. versiones `1.8` o `2.8` del Audi A6);
  - separa `Bat./Largo/Anch/Alto` en Batalla, Longitud, Anchura y Altura;
  - publica solo las columnas de una lista blanca: `ID Fotos`, `Contrastado`, `Revisado`, `Completo`, `Comentarios` y `Pendiente` no llegan a la web.

## Ficha

- Cabecera: potencia, par, peso y kg/CV; datos rápidos (0-100, velocidad máxima, consumo y fiabilidad en coches; cilindrada, motor, altura de asiento, consumo y A2 en motos); valor de mercado con precio original o de nueva; etiqueta ⭐ Favorito.
- Bloques: Identificación · Motor · Transmisión · Dimensiones y peso · Chasis y suspensiones · Frenos, llantas y neumáticos · Prestaciones · Índices y circuitos · Consumo y aerodinámica · Fiabilidad · Mercado.
- Los códigos se traducen a texto (`MDTT` → Tracción trasera · motor delantero; `7DC (DSG)` → Doble embrague de 7 velocidades; `G-PHEV` → Híbrido enchufable; `I4` → 4 cilindros en línea…), mostrando el código original debajo.
- Los campos con formato `A | B | C` se muestran desglosados en casillas con su etiqueta.
- `Generación = -` se muestra como «Generación única».

## Exploradores, marcas y comparador

- Coches: filtros de segmento, carrocería, combustible, tracción y favoritos; órdenes «Más rápidos (0-100)», «Más fiables» y «Más baratos (ocasión)».
- Motos: filtro A2 con «Diseñadas para A2» (subcategoría A2) y «Limitables a A2» (X en la columna A2); orden «Asiento más bajo».
- Marcas: en coches, los filtros de la gama pasan a ser Segmento y Carrocería.
- Comparador: mismos bloques que la ficha y el mejor valor de cada fila en verde.

## V5.1

- El valor de mercado (intervalo de ocasión) es el único precio destacado. El precio original (coches) o de nueva (motos) pasa a ser un dato secundario, en pequeño, tanto en la tarjeta como en la cabecera de la ficha.
- Las alturas de asiento con rango (asiento regulable, p. ej. `770-800`) se muestran como «770 – 800 mm · Regulable».
- Base de datos actualizada tras corregir en el Sheet: versiones del Audi A6 convertidas en fecha, años del 911 Turbo Cabrio (996), 8 celdas de dimensiones de coches mal escritas y 51 alturas de asiento de motos que tenían dimensiones completas.

## V5.2

- Filtros rápidos bajo el buscador de coches y motos: **★ Favoritos**, **Con foto** y **Con artículo**. Se pueden combinar y cada botón indica cuántos resultados quedan al activarlo. Sustituyen a los desplegables «Selección» y «Contenido» del panel lateral.
- Los coches con ⭐ en la hoja llevan la etiqueta «★ Favorito» en la tarjeta, un borde dorado y la estrella sobre la foto. También salen marcados en el comparador y en la página de cada marca (★ con el número de versiones favoritas por modelo y generación).
- Nueva ordenación «Favoritos primero».
- El botón ★ de motos solo aparece si la hoja Motos tiene alguna moto marcada con ⭐.

## V5.3

- Logos nuevos: Harley-Davidson y Indian (Wikimedia Commons, dominio público), Kove y MITT (webs oficiales de cada marca).
- Mercedes-Benz, Volkswagen y De Tomaso ya tenían logo en el repo pero no se encontraba por el nombre de la marca; ahora se muestran.
- MINI, Citroën, SEAT y Volkswagen (negro o azul oscuro sobre fondo negro) se pintan en blanco. Se ha limpiado un halo casi transparente de `citroen.png` y `seat.png` que se veía como un recuadro al pasarlos a blanco.
- `data/brandLogos.json` usa ya los nombres exactos de la base de datos (Citroën, MINI, SEAT, Škoda, RUF…). Además, si una marca no coincide exactamente, se busca ignorando tildes y mayúsculas.

## V5.4

- Fotos de coches: se retiran las 7 fotos de coches anteriores (las de motos se mantienen) y se añaden 154 fotos nuevas que cubren 126 de los 135 coches favoritos (⭐).
- Todas proceden de **Wikimedia Commons** con licencia libre; se han elegido contrastando varias fotos por modelo (coche entero, sin gente ni otros coches delante) y se han recortado y pasado a WebP (máx. 1920 px de ancho).
- Las fotos se comparten por generación o versión con la columna `ID Fotos` del Excel (p. ej. `car-Mazda-3-Gen 1`, `car-BMW-Serie 1-E87N`).
- Créditos: `data/photoCredits.json` (lo lee la web) y `assets/vehicles/CREDITOS.md` (listado completo). La ficha muestra autor, licencia y enlace al original sobre cada foto.
- Visor de la ficha: la foto se ve entera (sin recortar) sobre un fondo desenfocado de la propia foto.
- Los favoritos sin foto, o con una sola, quedan anotados en la columna `Pendiente` («Foto: …»).
