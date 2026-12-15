# Logos locales en Motorpedia V2.2.2

Motorpedia usa únicamente logos guardados dentro del propio repositorio.

## Método recomendado
Sube el archivo a `assets/brand-logos/` usando el nombre de la marca en minúsculas y sustituyendo espacios por guiones.

Ejemplos:
- BMW → `bmw.svg`
- Alfa Romeo → `alfa-romeo.svg`
- Aston Martin → `aston-martin.png`
- Royal Enfield → `royal-enfield.webp`
- Ascari → `ascari.png`
- Alpina → `alpina.png`

Motorpedia prueba automáticamente, en este orden:
1. `.svg`
2. `.png`
3. `.webp`
4. `.jpg`

Si no encuentra ninguno, muestra las iniciales de la marca.

## Cómo subir un logo nuevo desde GitHub
1. Abre tu repositorio `Motorpedia`.
2. Entra en `assets/brand-logos`.
3. Pulsa `Add file` → `Upload files`.
4. Arrastra el logo.
5. Pulsa `Commit changes`.
6. Espera a que GitHub Pages vuelva a desplegar la web.
7. Recarga con `Ctrl + F5`.

No necesitas modificar `app.js`, `styles.css` ni el Excel.

## Si quieres un nombre de archivo especial
Edita `data/brandLogos.json`.

Ejemplo:
```json
"Ascari": {
  "file": "assets/brand-logos/logo-ascari-oficial.png",
  "slug": "ascari"
}
```

La propiedad `file` tiene prioridad absoluta.

## Recomendaciones
- Preferible SVG: mantiene calidad a cualquier tamaño y pesa poco.
- PNG/WebP: usa fondo transparente.
- Para imágenes raster, 256–512 px suele ser suficiente.
- Usa nombres en minúsculas.
- Evita fondos blancos y márgenes enormes.

## Convención recomendada
```text
assets/
└── brand-logos/
    ├── abarth.svg
    ├── alfa-romeo.svg
    ├── alpina.png
    ├── alpine.svg
    ├── aprilia.svg
    ├── ascari.png
    ├── aston-martin.svg
    ├── audi.svg
    ├── bmw.svg
    ├── ducati.svg
    ├── ferrari.svg
    ├── ford.svg
    └── ...
```

## Tema del logo (fondo oscuro)
En `data/brandLogos.json`, la clave debe ser el nombre de la marca tal como aparece en la base de datos (si no coincide exactamente, Motorpedia la busca ignorando tildes y mayúsculas). La propiedad `theme` admite:
- `normal`: el logo tal cual (por defecto).
- `invert`: lo pinta entero en blanco. Para logos negros o muy oscuros (MINI, Citroën, SEAT, Volkswagen…).
- `light-bg`: lo pone sobre una placa clara. Para logos con detalles oscuros que deben conservar su color (Indian, Jeep, Yamaha…).

## Origen de los logos añadidos en V5.3
- `harley-davidson.svg`: Wikimedia Commons, «File:Harley Davidson orange logo.svg» (dominio público), sin el marco exterior.
- `indian.svg`: Wikimedia Commons, «File:Indian Motorcycle logo.svg» (dominio público).
- `kove.png`: web oficial kovemoto.com.
- `mitt.svg`: web oficial mittmotors.com.
