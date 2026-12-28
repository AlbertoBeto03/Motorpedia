# Motorpedia V5.0

Motorpedia es una enciclopedia estática de coches y motos construida sobre GitHub Pages.

La fuente maestra es el Google Sheet **Base_de_Datos** (hojas `Coches`, `Motos`, `Categorías moto`, `Categorías coche` y `Leyenda`). Para publicar cambios se descarga como Excel y se sube a la raíz del repo:

```text
Base_de_Datos.xlsx      (Archivo → Descargar → Microsoft Excel)
```

`tools/import_excel.py` convierte ese archivo en JSON. La web no usa backend ni base de datos SQL.

`tools/auditar.py` revisa la base de datos en busca de errores antes de publicarla (uso en `README_IMPORTAR_VEHICULOS.md`).

## V5.0 — adaptación a la nueva base de datos

Novedades de la base de datos que ya se muestran en la web:

- **Coches**: `Segmento`, `Carrocería`, `BCF` (nota de fiabilidad, con aviso si es estimada), `Diferencial` (delantero · central · trasero), `Cilindrada` separada de `Aspiración`, combustibles híbridos (`G-MHEV`, `G-HEV`, `G-PHEV`…), `Chasis` como `Tipo | Material | Plataforma`, dimensiones separadas (batalla, longitud, anchura, altura) y `Precio Original`.
- **Motos**: `Horquilla` y `Amortiguador trasero` desglosados (marca, tipo, Ø, recorrido, ajustes), `Basculante`, `Frenada` (marca, discos, pinza, pistones), `Llanta`, `Precio nueva` y carnet A2 (diseñada para A2 o limitable).
- Filtros nuevos en el explorador de coches (segmento, carrocería, combustible, tracción, favoritos ⭐) y de motos (A2 de serie / limitable), y órdenes por fiabilidad, 0-100 y precio de ocasión.
- Comparador con los mismos bloques que la ficha y el mejor valor de cada fila resaltado.

**Columnas internas que nunca se publican**: `ID Fotos` (solo se usa para buscar fotos), `Contrastado`, `Revisado`, `Completo`, `Comentarios` y `Pendiente`. El importador trabaja con una lista blanca de columnas, así que una columna interna nueva tampoco llegaría a la web.

Detalle de cambios: `README_V5.0.md`.

## Navegación

La portada separa cuatro áreas:

- **Coches**
- **Motos**
- **Marcas**
- **Comparador**

Los exploradores de coches y motos son independientes, por lo que las categorías específicas de moto no aparecen en coches.

## V4.4 — ficha técnica completa

La principal novedad de V4.4 es que la ficha ya no muestra una selección reducida de datos: publica todos los campos técnicos con contenido y los ordena en bloques coherentes.

```text
Identificación
Motor y transmisión
Dimensiones y peso
Chasis y parte ciclo
Prestaciones
Consumo, eficiencia y aerodinámica
Mercado y valor
Pruebas y referencias
```

Se muestran, cuando existen, datos como:

- cilindrada y aspiración por separado;
- arquitectura y código de motor;
- potencia y rpm de potencia;
- par y rpm de par;
- límite de revoluciones;
- transmisión y tracción;
- pesos y dimensiones;
- aceleración, recuperación, frenada y velocidad máxima;
- consumo homologado, real y de autovía;
- CO₂, Cx y SCx;
- chasis, suspensiones, frenos y neumáticos;
- precios;
- tiempos e índices de referencia;
- fecha de actualización.

El comparador utiliza el mismo orden de bloques.

## Base de datos V4.4

La hoja `Coches` utiliza ahora como formato de referencia:

```text
Inicio | Fin
CC / Asp | Aspiración
```

`CC / Asp` mantiene el nombre histórico de la columna, pero contiene únicamente la cilindrada.

Cuando un modelo solo tiene una generación, `Generación` utiliza `-` en lugar de `Gen 1`.

La hoja `Motos` conserva su estructura actual.

## Fotos y artículos

Fotos organizadas:

```text
assets/vehicles/<marca>/<ID>/1.webp
assets/vehicles/<marca>/<ID>/2.webp
```

Carga rápida:

```text
assets/vehicles/_quick/<ID>-1.webp
assets/vehicles/_quick/<ID>-2.webp
```

Artículos:

```text
content/articles/<marca>/<ID>.md
```

Consulta:

- `README_IMPORTAR_VEHICULOS.md`
- `README_FOTOS_VEHICULOS.md`
- `README_ARQUITECTURA_MOTORPEDIA.md`
- `CONTENT_GUIDE.md`

## Actualización automática

Al modificar `Base_de_Datos.xlsx`, fotografías, artículos o el importador, GitHub Actions ejecuta:

```text
.github/workflows/update-motorpedia-data.yml
```

y regenera:

```text
data/vehicles.json
data/stats.json
data/content-index.csv
```

No edites esos tres archivos manualmente para cambiar una ficha.
