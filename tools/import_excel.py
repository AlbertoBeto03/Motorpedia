#!/usr/bin/env python3
"""Motorpedia V5 — importador de la base de datos.

Lee la base de datos exportada de Google Sheets (Base_de_Datos.xlsx, hojas
"Coches" y "Motos") y genera los JSON que usa la web:

    data/vehicles.json · data/stats.json · data/content-index.csv

Las columnas se leen por el nombre de la cabecera, no por la letra.

Las columnas de control interno de la base de datos NO se publican nunca:
ID Fotos (solo se usa para buscar fotos), Contrastado, Revisado, Completo,
Comentarios y Pendiente. El importador trabaja con una lista blanca de
columnas, así que cualquier columna interna nueva tampoco llega a la web.

No necesita dependencias externas (solo la librería estándar de Python).
"""
from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path
import csv
import hashlib
import json
import re
import sys
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
MEDIA_ROOT = ROOT / "assets" / "vehicles"
ARTICLE_ROOT = ROOT / "content" / "articles"
DATA_DIR.mkdir(parents=True, exist_ok=True)

SHEET_CARS = "Coches"
SHEET_MOTOS = "Motos"
SHEET_MOTOS_FALLBACK = "Copia de Motos"
CURRENT_YEAR = date.today().year
VERSION = "5.5"

# Valores de error que Google Sheets / Excel escriben cuando falla una fórmula
# (p. ej. Kg/cv sin potencia). Nunca se publican.
ERROR_VALUES = {"#DIV/0!", "#N/A", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#NULL!", "#ERROR!"}


class ExcelDate:
    """Celda con formato de fecha.

    Guarda el número de serie y el formato para poder devolver tanto la fecha
    ISO (columna Fecha) como el texto tal y como se ve en la hoja (p. ej. una
    Versión "2.8" que Google Sheets ha convertido en fecha con formato "d.m").
    """

    def __init__(self, serial, code):
        self.serial = float(serial)
        self.code = code or "d/m/yyyy"

    def as_date(self):
        return date(1899, 12, 30) + timedelta(days=int(self.serial))

    def iso(self):
        return self.as_date().isoformat()

    def as_text(self):
        d = self.as_date()
        code = re.sub(r'"[^"]*"|\[[^\]]*\]|\\.', "", self.code)
        tokens = {
            "yyyy": f"{d.year:04d}", "yy": f"{d.year % 100:02d}",
            "dd": f"{d.day:02d}", "d": str(d.day),
            "mm": f"{d.month:02d}", "m": str(d.month),
        }
        out = re.sub(r"yyyy|yy|dd|d|mm|m", lambda m: tokens[m.group(0)], code, flags=re.I)
        return out.strip() or self.iso()

    def __str__(self):
        return self.as_text()


def clean(value):
    if value is None:
        return None
    if isinstance(value, str):
        value = re.sub(r"\s+", " ", value).strip()
        if not value or value in ERROR_VALUES:
            return None
        return value
    return value


def meaningful(value):
    value = clean(value)
    if value is None:
        return False
    if isinstance(value, str) and value.strip() in {"-", "–", "—"}:
        return False
    return True


def text(value):
    """Texto de una celda (números enteros sin ".0", fechas como se ven en la hoja)."""
    value = clean(value)
    if value is None:
        return None
    if isinstance(value, ExcelDate):
        return value.as_text()
    if isinstance(value, bool):
        return "Sí" if value else "No"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def number(value):
    """Número de una celda o de un texto numérico ("4,9", "23.500 €"). None si no lo es."""
    value = clean(value)
    if value is None or isinstance(value, (bool, ExcelDate)):
        return None
    if isinstance(value, (int, float)):
        return int(value) if float(value).is_integer() else value
    s = str(value).replace("€", "").replace(" ", " ").strip()
    if re.fullmatch(r"-?\d{1,3}(\.\d{3})+(,\d+)?", s):
        s = s.replace(".", "")
    s = s.replace(",", ".")
    if not re.fullmatch(r"-?\d+(\.\d+)?", s):
        return None
    n = float(s)
    return int(n) if n.is_integer() else n


def spec(value):
    """Valor listo para la ficha: número si lo es, si no texto limpio."""
    value = clean(value)
    if value is None:
        return None
    n = number(value)
    if n is not None:
        return n
    if isinstance(value, ExcelDate):
        return value.iso()
    return text(value)


def strip_accents(text_value):
    return "".join(ch for ch in unicodedata.normalize("NFD", str(text_value))
                   if unicodedata.category(ch) != "Mn")


def slugify(text_value):
    text_value = strip_accents(text_value).lower()
    return re.sub(r"[^a-z0-9]+", "-", text_value).strip("-") or "vehicle"


def normalize_header(value):
    if value is None:
        return ""
    return re.sub(r"[^a-z0-9]+", " ", strip_accents(value).lower()).strip()


def database_file():
    # V5: la base de datos maestra es el Google Sheet "Base_de_Datos". Se descarga
    # como .xlsx (Archivo → Descargar → Microsoft Excel) y se sube a la raíz del repo.
    preferred = [
        "Base_de_Datos.xlsx",
        "Base_de_Datos.xlsm",
        "Base de Datos.xlsx",
        "Base de Datos.xlsm",
    ]
    found = [ROOT / name for name in preferred if (ROOT / name).exists()]
    if len(found) > 1:
        print(f"AVISO: hay varias bases de datos en la raíz ({', '.join(p.name for p in found)}); "
              f"se usa {found[0].name}. Borra las antiguas para evitar confusiones.", file=sys.stderr)
    if found:
        return found[0]
    candidates = sorted(list(ROOT.glob("*.xlsx")) + list(ROOT.glob("*.xlsm")))
    candidates = [p for p in candidates if not p.name.startswith("~$")]
    if not candidates:
        raise FileNotFoundError("No se encontró Base_de_Datos.xlsx ni otra base .xlsx/.xlsm en la raíz.")
    return candidates[0]


def col_to_idx(ref):
    match = re.match(r"([A-Z]+)", ref)
    if not match:
        return 0
    n = 0
    for ch in match.group(1):
        n = n * 26 + ord(ch) - 64
    return n - 1


BUILTIN_DATE_FORMATS = {14: "d/m/yyyy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 22: "d/m/yyyy h:mm"}


def is_date_format(code):
    if not code:
        return False
    cleaned = re.sub(r'"[^"]*"|\[[^\]]*\]|\\.', "", code)
    return bool(re.search(r"[dy]", cleaned, re.I))


def read_date_styles(zf, ns0):
    """Índices de estilo (atributo s de la celda) que tienen formato de fecha → código de formato."""
    if "xl/styles.xml" not in zf.namelist():
        return {}
    root = ET.fromstring(zf.read("xl/styles.xml"))
    custom = {}
    numfmts = root.find(ns0 + "numFmts")
    if numfmts is not None:
        for nf in numfmts.findall(ns0 + "numFmt"):
            custom[int(nf.attrib["numFmtId"])] = nf.attrib.get("formatCode", "")
    styles = {}
    xfs = root.find(ns0 + "cellXfs")
    if xfs is None:
        return styles
    for i, xf in enumerate(xfs.findall(ns0 + "xf")):
        fid = int(xf.attrib.get("numFmtId", 0))
        code = custom.get(fid) or BUILTIN_DATE_FORMATS.get(fid)
        if fid in BUILTIN_DATE_FORMATS or is_date_format(custom.get(fid)):
            styles[i] = code
    return styles


def read_workbook(path):
    with zipfile.ZipFile(path) as zf:
        ns0 = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
        shared = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root.iter(ns0 + "si"):
                # Solo el texto propio de la celda (no las anotaciones fonéticas).
                parts = [t.text or "" for t in si.findall(ns0 + "t")]
                for r in si.findall(ns0 + "r"):
                    parts.extend(t.text or "" for t in r.findall(ns0 + "t"))
                shared.append("".join(parts))
        date_styles = read_date_styles(zf, ns0)

        wbxml = ET.fromstring(zf.read("xl/workbook.xml"))
        ns = {
            "a": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
            "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        }
        sheets = [
            (s.attrib["name"], s.attrib["{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"])
            for s in wbxml.find("a:sheets", ns)
        ]
        rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
        relmap = {r.attrib["Id"]: r.attrib["Target"] for r in rels}
        paths = {}
        for name, rid in sheets:
            target = relmap[rid].lstrip("/")
            paths[name] = target if target.startswith("xl/") else "xl/" + target

        def read_sheet(sheet_name):
            if sheet_name not in paths:
                raise RuntimeError(f"No existe la hoja {sheet_name!r}. Hojas disponibles: {', '.join(paths)}")
            root = ET.fromstring(zf.read(paths[sheet_name]))
            rows = []
            for row in root.iter(ns0 + "row"):
                vals = {}
                for cell in row.findall(ns0 + "c"):
                    idx = col_to_idx(cell.attrib.get("r", "A1"))
                    cell_type = cell.attrib.get("t")
                    value_node = cell.find(ns0 + "v")
                    inline_node = cell.find(ns0 + "is")
                    value = None
                    if cell_type == "e":
                        value = None  # #DIV/0!, #N/A…
                    elif cell_type == "s" and value_node is not None:
                        value = shared[int(value_node.text)]
                    elif cell_type == "inlineStr" and inline_node is not None:
                        value = "".join((t.text or "") for t in inline_node.iter(ns0 + "t"))
                    elif cell_type == "str" and value_node is not None:
                        value = value_node.text
                    elif cell_type == "b" and value_node is not None:
                        value = value_node.text == "1"
                    elif value_node is not None:
                        raw = value_node.text
                        try:
                            num = float(raw)
                            style = int(cell.attrib.get("s", 0))
                            if style in date_styles:
                                value = ExcelDate(num, date_styles[style])
                            else:
                                value = int(num) if num.is_integer() else num
                        except Exception:
                            value = raw
                    vals[idx] = value
                if vals:
                    arr = [None] * (max(vals) + 1)
                    for idx, value in vals.items():
                        arr[idx] = value
                    rows.append(arr)
            max_len = max((len(r) for r in rows), default=0)
            return [r + [None] * (max_len - len(r)) for r in rows]

        moto_sheet = SHEET_MOTOS if SHEET_MOTOS in paths else SHEET_MOTOS_FALLBACK
        return read_sheet(SHEET_CARS), read_sheet(moto_sheet)


class RowReader:
    def __init__(self, headers, row):
        self.row = row
        self.exact = {}
        self.normalized = {}
        for i, header in enumerate(headers):
            if clean(header) is None or isinstance(header, ExcelDate):
                continue
            label = str(header).strip()
            self.exact.setdefault(label, i)
            self.normalized.setdefault(normalize_header(label), i)

    def get(self, *names):
        for name in names:
            if name in self.exact:
                idx = self.exact[name]
                return clean(self.row[idx]) if idx < len(self.row) else None
        for name in names:
            idx = self.normalized.get(normalize_header(name))
            if idx is not None:
                return clean(self.row[idx]) if idx < len(self.row) else None
        return None

    def startswith(self, prefix):
        """Primera columna cuya cabecera empieza por prefix (p. ej. "Revisado (…)")."""
        key = normalize_header(prefix)
        for name, idx in self.normalized.items():
            if name.startswith(key):
                return clean(self.row[idx]) if idx < len(self.row) else None
        return None


YEAR_RE = r"\b(18\d{2}|19\d{2}|20\d{2}|21\d{2})\b"


def int_year(value):
    if isinstance(value, ExcelDate):
        return value.as_date().year
    if isinstance(value, (int, float)):
        y = int(value)
        return y if 1800 <= y <= 2200 else None
    if value is None:
        return None
    match = re.search(YEAR_RE, str(value))
    return int(match.group(1)) if match else None


def year_text(start, end):
    s = text(start)
    e = text(end) if meaningful(end) else None
    if s is None and e is None:
        return ""
    if s is not None and e is None:
        return f"{s}–"
    if s is None:
        return str(e)
    if str(s) == str(e):
        return str(s)
    return f"{s}–{e}"


def moto_years(value):
    """'2017 - 2020' → (2017, 2020, '2017–2020'); '2025 -' → (2025, año actual, '2025–')."""
    raw = text(value)
    if not raw:
        return None, None, ""
    years = [int(x) for x in re.findall(YEAR_RE, raw)]
    if not years:
        return None, None, raw
    start, end = min(years), max(years)
    open_ended = len(years) == 1 and bool(re.search(r"[-–—]\s*$", raw))
    if open_ended:
        return start, max(CURRENT_YEAR, start), f"{start}–"
    if len(years) == 1:
        return start, start, str(start)
    return start, end, f"{start}–{end}"


def iso_date(value):
    if isinstance(value, ExcelDate):
        return value.iso()
    if isinstance(value, (int, float)) and 20000 <= float(value) <= 80000:
        return (date(1899, 12, 30) + timedelta(days=int(value))).isoformat()
    value = text(value)
    if not value:
        return None
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", value)
    if m:
        return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
    return value


def display_name(brand, model, generation, version):
    parts = [str(brand).strip(), str(model).strip()]
    version_text = str(version).strip() if version is not None else ""
    if version_text and version_text not in {"-", "–", "—"}:
        model_text = str(model).strip().lower()
        if version_text.lower() != model_text:
            parts.append(version_text)
    return " ".join(p for p in parts if p)


def stable_signature(record):
    raw = "|".join(str(record.get(k) or "").strip().lower() for k in (
        "type", "brand", "model", "generation", "version", "yearText"
    ))
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()


def identity_generation(value):
    n = normalize_header(value)
    if n in {"", "-", "gen 1", "primera generacion", "sin especificar"}:
        return ""
    return n


def identity_key(record):
    return "|".join([
        normalize_header(record.get("type")),
        normalize_header(record.get("brand")),
        normalize_header(record.get("model")),
        identity_generation(record.get("generation")),
        normalize_header(record.get("version")),
    ])


def generated_id(record, signature):
    core = slugify("-".join(str(record.get(k) or "") for k in (
        "brand", "model", "generation", "version", "yearText"
    )))
    return f"{record['type']}-{core[:82].strip('-')}-{signature[:8]}"


def previous_state():
    path = DATA_DIR / "content-index.csv"
    by_signature = {}
    by_identity = {}
    if not path.exists():
        return by_signature, by_identity
    try:
        with path.open("r", encoding="utf-8", newline="") as fh:
            for row in csv.DictReader(fh):
                vid = clean(row.get("id"))
                if not vid:
                    continue
                sig = clean(row.get("signature"))
                if sig:
                    by_signature.setdefault(sig, []).append(vid)
                fake = {
                    "type": row.get("type"),
                    "brand": row.get("brand"),
                    "model": row.get("model"),
                    "generation": row.get("generation"),
                    "version": row.get("version"),
                }
                key = identity_key(fake)
                if key:
                    by_identity.setdefault(key, []).append(vid)
    except Exception:
        pass
    return by_signature, by_identity


# V4.4.3: columna "ID Fotos" (grupos de fotos compartidos). V4.4.2: fotos y artículos se enlazan por el ID del Excel ("ID Motorpedia"),
# p. ej. "car-BMW-Serie 1-F20-114i". El ID publicado (car-00684) sigue valiendo
# como alternativa para no romper lo ya subido.
UNSAFE_NAME_CHARS = re.compile(r'[\\/:*?"<>|#%]')
IMAGE_EXTS = (".webp", ".png", ".jpg", ".jpeg")
_DIR_INDEX = {}


def media_key(name):
    """Clave para comparar nombres de archivo con el ID del Excel.

    Tolera: acentos NFC/NFD (macOS), caracteres que no pueden ir en un nombre de
    archivo ni en una URL (/ \\ : * ? " < > | # %, que valen "-") y espacios
    (que valen "-"). Distingue mayúsculas de minúsculas.
    """
    text = unicodedata.normalize("NFC", str(name))
    text = UNSAFE_NAME_CHARS.sub("-", text)
    text = re.sub(r"\s+", "-", text)
    return text.rstrip(". ")


def safe_filename(name):
    """Nombre de archivo esperado para un ID del Excel (solo sustituye lo imposible)."""
    return UNSAFE_NAME_CHARS.sub("-", unicodedata.normalize("NFC", str(name))).strip()


def _dir_index(directory, dirs=False):
    cache_key = (directory, dirs)
    if cache_key not in _DIR_INDEX:
        index = {}
        if directory.is_dir():
            for entry in sorted(directory.iterdir()):
                if dirs:
                    if entry.is_dir():
                        index.setdefault(media_key(entry.name), entry)
                elif entry.is_file():
                    index.setdefault((media_key(entry.stem), entry.suffix.lower()), entry)
        _DIR_INDEX[cache_key] = index
    return _DIR_INDEX[cache_key]


def media_names(vehicle_id, excel_id=None, occurrence=0):
    """Nombres propios de un vehículo, por orden de prioridad.

    Varios vehículos pueden compartir el mismo ID del Excel (misma versión en
    años distintos). El primero usa el ID tal cual; los siguientes, "__2", "__3"...
    en el orden de la hoja. Siempre se acepta también el ID publicado.
    """
    names = []
    if excel_id:
        names.append(f"{excel_id}__{occurrence + 1}" if occurrence else str(excel_id))
    names.append(vehicle_id)
    return names


def clean_photo_group(group, excel_id=None):
    """Grupo de fotos de la columna "ID Fotos" del Excel.

    Solo cuenta si es un grupo real: se ignora si está vacío, si es el marcador
    "car-" de las filas sin datos o si coincide con el propio ID del vehículo.
    """
    group = clean(group)
    if not group:
        return None
    group = str(group).strip()
    if group in ("car-", "moto-") or (excel_id and media_key(group) == media_key(excel_id)):
        return None
    return group


def find_photos(name, folders, quick):
    """Fotos 1 y 2 de un nombre: carpeta (1.webp, 2.webp) o archivos rápidos (<nombre>-1.webp)."""
    images, sources = [], []
    for number in (1, 2):
        found = found_mode = None
        folder = folders.get(media_key(name))
        if folder is not None:
            for ext in IMAGE_EXTS:
                p = folder / f"{number}{ext}"
                if p.exists():
                    found, found_mode = p, "folder"
                    break
        if found is None:
            for ext in IMAGE_EXTS:
                p = quick.get((f"{media_key(name)}-{number}", ext))
                if p is not None:
                    found, found_mode = p, "quick"
                    break
        if found is not None:
            images.append(found.relative_to(ROOT).as_posix())
            sources.append(found_mode)
    return images, sources


def media_for(brand, vehicle_id, excel_id=None, occurrence=0, photo_group=None):
    """Fotos y artículo de un vehículo.

    Fotos, por orden: las propias (ID del Excel, luego ID publicado) y, si no hay
    ninguna, las del grupo ("ID Fotos"). Se usa un solo origen para las dos fotos.
    El artículo de versión es siempre propio de cada vehículo (el de generación
    se busca aparte, con find_generation_article).
    """
    brand_slug = slugify(brand)
    names = media_names(vehicle_id, excel_id, occurrence)
    folders = _dir_index(MEDIA_ROOT / brand_slug, dirs=True)
    quick = _dir_index(MEDIA_ROOT / "_quick")

    images, sources, photo_from = [], [], ""
    candidates = [(name, "own") for name in names]
    if photo_group:
        candidates.append((photo_group, "group"))
    for name, origin in candidates:
        images, sources = find_photos(name, folders, quick)
        if images:
            photo_from = origin
            break

    if not sources:
        photo_mode = ""
    elif len(set(sources)) == 1:
        photo_mode = sources[0]
    else:
        photo_mode = "mixed"

    articles = _dir_index(ARTICLE_ROOT / brand_slug)
    article = None
    for name in names:
        p = articles.get((media_key(name), ".md"))
        if p is not None:
            article = p.relative_to(ROOT).as_posix()
            break
    return images, article, brand_slug, photo_mode, photo_from


# V5.5: artículo de generación (o "de gama"). Un solo texto con lo común a todas
# las versiones de una generación: content/articles/<marca>/<ID de generación>.md.
# El ID de generación es el ID Motorpedia sin la Versión, con la misma fórmula
# que la hoja:
#   coches → car-Marca-Modelo-Generación          (car-BMW-Serie 1-F20)
#   motos  → moto-marca-modelo-generación         (moto-honda-cb500x-gen-2-(pc44))
# Cada versión puede tener además su propio artículo, más corto, con lo que cambia.
def _moto_id_part(value):
    return re.sub(r"[\s/.]", "-", str(value).lower())


def generation_article_id(record):
    """ID del artículo de generación de un vehículo (ID Motorpedia sin la Versión)."""
    parts = [record.get("brand"), record.get("model"), record.get("generation")]
    if any(p in (None, "") for p in parts):
        return None
    if record.get("type") == "moto":
        return "moto-" + "-".join(_moto_id_part(p) for p in parts)
    return "car-" + "-".join(str(p) for p in parts)


def find_generation_article(brand_slug, generation_id):
    """Ruta del artículo de generación, si existe."""
    if not generation_id:
        return None
    p = _dir_index(ARTICLE_ROOT / brand_slug).get((media_key(generation_id), ".md"))
    return p.relative_to(ROOT).as_posix() if p is not None else None


def web_path(path):
    """Ruta lista para usar como URL (espacios, acentos y & codificados)."""
    return quote(path, safe="/") if path else path




def split_legacy_displacement(value, aspiration):
    """Bases antiguas: "CC / Asp" = "1998 T". Hoy Cilindrada y Aspiración van separadas."""
    if aspiration is not None or not isinstance(value, str):
        return value, aspiration
    m = re.fullmatch(r"\s*(\d+(?:[.,]\d+)?)\s*(NA|TT|T\+C|T|C)\s*", value, re.I)
    if not m:
        return value, aspiration
    num = float(m.group(1).replace(",", "."))
    if num.is_integer():
        num = int(num)
    labels = {
        "NA": "Atmosférico",
        "T": "Turbo",
        "TT": "Twin Turbo",
        "C": "Compresor",
        "T+C": "Turbo + Compresor",
    }
    return num, labels.get(m.group(2).upper(), m.group(2))


DIM_PART = r"(\d+|[-—–])"
DIM_RE = re.compile(rf"^\s*{DIM_PART}\s*-\s*{DIM_PART}\s*/\s*{DIM_PART}\s*/\s*{DIM_PART}\s*$")


def split_dimensions(value):
    """'2300-3657/1627/1480' (batalla-largo/ancho/alto, mm) → cuatro datos separados.

    Si la celda no sigue el formato, se publica tal cual en "Dimensiones" para no perderla.
    """
    raw = text(value)
    if not raw or not meaningful(raw):
        return {}
    m = DIM_RE.match(raw)
    if not m:
        return {"Dimensiones": raw}
    out = {}
    for key, part in zip(("Batalla", "Longitud", "Anchura", "Altura"), m.groups()):
        if part.isdigit():
            out[key] = int(part)
    return out


def bcf_value(value):
    """Nota de buscocochefiable: 7.3 o "7,3 (est.)". Devuelve (nota, estimada)."""
    raw = clean(value)
    if raw is None or not meaningful(raw):
        return None, False
    n = number(raw)
    if n is None:
        m = re.search(r"\d+(?:[.,]\d+)?", str(raw))
        n = float(m.group(0).replace(",", ".")) if m else None
    estimated = bool(re.search(r"\(\s*est", str(raw), re.I))
    return n, estimated


def is_marked(value):
    value = text(value)
    return bool(value) and value not in {"_", "-", "–", "—", "No", "no", "FALSE", "False"}


def compact_specs(data):
    return {key: value for key, value in data.items() if meaningful(value)}


def car_record(headers, row):
    r = RowReader(headers, row)
    brand = text(r.get("Marca"))
    model = text(r.get("Modelo"))
    if not brand or not model:
        return None

    generation = text(r.get("Generación", "Generacion")) or "-"
    version = text(r.get("Versión", "Version")) or "-"
    start, end = r.get("Inicio"), r.get("Fin")
    ys = int_year(start)
    explicit_end = int_year(end) if meaningful(end) else None
    if ys is None and start is not None:
        # Inicio con texto libre: se publica tal cual.
        ye, ytext, source_end = explicit_end, year_text(start, end), text(end) if meaningful(end) else None
    else:
        ye = explicit_end if explicit_end is not None else (max(CURRENT_YEAR, ys) if ys is not None else None)
        ytext = year_text(ys, explicit_end)
        source_end = explicit_end if explicit_end is not None else ("Actualidad" if ys is not None else None)

    displacement, aspiration = split_legacy_displacement(
        r.get("Cilindrada", "CC / Asp"), r.get("Aspiración", "Aspiracion")
    )
    bcf, bcf_estimated = bcf_value(r.get("BCF"))
    power = number(r.get("Potencia"))
    weight = number(r.get("Peso (DIN)"))
    kgcv = number(r.get("Kg/Hp", "Kg/cv", "kg/CV"))
    if kgcv is None and power and weight:
        kgcv = weight / power

    specs = compact_specs({
        "Segmento": text(r.get("Segmento")),
        "Carrocería": text(r.get("Carrocería", "Carroceria")),
        "Cilindrada": spec(displacement),
        "Aspiración": text(aspiration),
        "Arquitectura motor": text(r.get("Motor")),
        "Combustible": text(r.get("Comb", "Combustible")),
        "Potencia": spec(r.get("Potencia")),
        "RPM potencia": spec(r.get("Pot rpm", "cv rpm")),
        "Par": spec(r.get("Par (Nm)", "Par")),
        "RPM par": spec(r.get("Par rpm", "Nm rpm")),
        "Límite de revoluciones": spec(r.get("Limite rpm", "Límite rpm")),
        "Tracción": text(r.get("Tracción", "Traccion")),
        "Peso DIN": spec(r.get("Peso (DIN)")),
        **split_dimensions(r.get("Bat./Largo/Anch/Alto")),
        "kg/CV": kgcv,
        "0-100 km/h": spec(r.get("0-100")),
        "80-120 km/h": spec(r.get("80-120")),
        "400 m": spec(r.get("400m")),
        "Velocidad máxima": spec(r.get("Vmax")),
        "100-0 km/h": spec(r.get("100-0 (m)")),
        "Precio mínimo": spec(r.get("Precio min", "Precio Actual")),
        "Precio máximo": spec(r.get("Precio max")),
        "Precio original": spec(r.get("Precio Original", "Precio Original España")),
        "Consumo homologado": spec(r.get("Consumo homologado")),
        "Consumo real": spec(r.get("Consumo real")),
        "Autovía": spec(r.get("Autovía", "Autovia")),
        "CO₂": spec(r.get("CO2 g/km")),
        "Eficiencia": spec(r.get("Eficiencia")),
        "Cx": spec(r.get("Cx")),
        "SCx": spec(r.get("SCx")),
        "ZePerfs": spec(r.get("ZePerfs")),
        "Deportividad": spec(r.get("Deportividad", "DeportivDIad")),
        "Pista": spec(r.get("Pista")),
        "Tsukuba": text(r.get("Tsukuba")),
        "Hockenheim Short": text(r.get("Hockenheim S")),
        "Balocco": text(r.get("Balocco")),
        "Auto Zeitung": text(r.get("Auto Zeitung")),
        "Código motor": text(r.get("MOTOR")),
        "Vida útil motor": spec(r.get("Vida útil motor", "Vida util motor", "VDIa util motor")),
        "Culata": text(r.get("Culata")),
        "Chasis": text(r.get("Chasis")),
        "Suspensión delantera": text(r.get("Susp del")),
        "Suspensión trasera": text(r.get("Susp tras")),
        "Freno delantero": text(r.get("Freno del")),
        "Freno trasero": text(r.get("Freno tras")),
        "Neumático delantero": text(r.get("Neum del")),
        "Neumático trasero": text(r.get("Neum tras")),
        "Transmisión": text(r.get("Transmisión", "Transmision")),
        "Diferencial": text(r.get("Diferencial")),
        "Alimentación": text(r.get("Alimentación", "Alimentacion")),
        "Fiabilidad BCF": (f"{bcf} (est.)" if bcf_estimated else bcf) if bcf is not None else None,
    })

    price_min = number(r.get("Precio min", "Precio Actual"))
    return {
        "type": "car",
        "brand": brand,
        "model": model,
        "generation": generation,
        "version": version,
        "name": display_name(brand, model, generation, version),
        "yearStart": ys,
        "yearEnd": ye,
        "yearText": ytext,
        "favorite": is_marked(r.get("⭐")),
        "segment": text(r.get("Segmento")),
        "body": text(r.get("Carrocería", "Carroceria")),
        "fuel": text(r.get("Comb", "Combustible")),
        "drivetrain": text(r.get("Tracción", "Traccion")),
        "bcf": bcf,
        "power": power,
        "torque": number(r.get("Par (Nm)", "Par")),
        "weight": weight,
        "kgcv": kgcv,
        "zero100": number(r.get("0-100")),
        "vmax": number(r.get("Vmax")),
        "price": price_min,
        "updated": iso_date(r.get("Fecha")),
        "specs": specs,
        "sourceId": text(r.get("ID Motorpedia")),
        "photoGroup": text(r.get("ID Fotos")) or text(r.get("Grupo fotos")),
        "sourceStart": ys if ys is not None else text(start),
        "sourceEnd": source_end,
    }


def a2_status(a2, subcategory):
    """'factory' = diseñada para A2 (subcategoría "… A2"), 'limitable' = X en la columna A2."""
    if subcategory and re.search(r"\bA2\b", str(subcategory)):
        return "factory"
    if is_marked(a2):
        return "limitable"
    return None


def moto_record(headers, row):
    r = RowReader(headers, row)
    brand = text(r.get("Marca"))
    model = text(r.get("Modelo"))
    if not brand or not model:
        return None

    generation = text(r.get("Generación", "Generacion")) or "-"
    version = text(r.get("Versión", "Version")) or "-"
    ys, ye, ytext = moto_years(r.get("Año", "Ano"))
    category = text(r.get("Categoría", "Categoria"))
    subcategory = text(r.get("Subcategoría", "Subcategoria"))
    power = number(r.get("Potencia"))
    weight = number(r.get("Peso (marcha)"))
    kgcv = number(r.get("Kg/cv", "Kg/CV"))
    if kgcv is None and power and weight:
        kgcv = weight / power
    if kgcv == 0:
        kgcv = None

    specs = compact_specs({
        "Cilindrada": spec(r.get("Cilindrada")),
        "Cilindros": text(r.get("Cilindros")),
        "Potencia": spec(r.get("Potencia")),
        "RPM potencia": spec(r.get("cv rpm")),
        "Par": spec(r.get("Par")),
        "RPM par": spec(r.get("Nm rpm")),
        "Chasis": text(r.get("Chasis")),
        "Horquilla": text(r.get("Horquilla")),
        "Basculante": text(r.get("Basculante")),
        "Amortiguador trasero": text(r.get("Amortiguador trasero", "Amortiguador")),
        "Freno delantero": text(r.get("Frenada del", "Frrenada del", "Freno del")),
        "Freno trasero": text(r.get("Frenada tras", "Frrenada tras", "Freno tras")),
        "Peso en marcha": spec(r.get("Peso (marcha)")),
        "Peso en seco": spec(r.get("Peso (seco)")),
        "kg/CV": kgcv,
        "Altura asiento": spec(r.get("Altura de asiento")),
        "Precio mínimo": spec(r.get("Precio min")),
        "Precio máximo": spec(r.get("Precio max")),
        "Precio nueva": spec(r.get("Precio nueva", "Precio nuevo")),
        "Consumo": spec(r.get("Consumo")),
        "Neumático delantero": text(r.get("Neum del")),
        "Neumático trasero": text(r.get("Neum tras")),
        "Llanta": text(r.get("Llanta")),
        # Columnas opcionales de valoración (bloque visual propio en la ficha).
        "Valoración global": spec(r.get("Valoración global", "Valoracion global")),
        "Sensaciones": spec(r.get("Sensaciones")),
        "Comodidad": spec(r.get("Comodidad")),
        "Facilidad": spec(r.get("Facilidad")),
        "Fiabilidad": spec(r.get("Fiabilidad")),
        "Mantenimiento": spec(r.get("Mantenimiento")),
        "Sonido": spec(r.get("Sonido")),
        "Estética": spec(r.get("Estética", "Estetica")),
        "Ocupante": spec(r.get("Ocupante")),
        "Carga": spec(r.get("Carga")),
    })

    return {
        "type": "moto",
        "brand": brand,
        "model": model,
        "generation": generation,
        "version": version,
        "name": display_name(brand, model, generation, version),
        "yearStart": ys,
        "yearEnd": ye,
        "yearText": ytext,
        "favorite": is_marked(r.get("⭐")),
        "category": category,
        "subcategory": subcategory,
        "a2": a2_status(r.get("A2"), subcategory),
        "power": power,
        "torque": number(r.get("Par")),
        "weight": weight,
        "kgcv": kgcv,
        "price": number(r.get("Precio min")),
        "updated": iso_date(r.get("Fecha")),
        "taxonomyLocked": True,
        "specs": specs,
        "sourceId": text(r.get("ID Motorpedia")),
        "photoGroup": text(r.get("ID Fotos")) or text(r.get("Grupo fotos")),
        "sourceStart": ys,
        "sourceEnd": ye,
    }


def prune(record):
    """Quita los campos vacíos del registro para que vehicles.json pese menos."""
    keep_always = {"type", "brand", "model", "generation", "version", "name", "id", "specs", "media"}
    return {k: v for k, v in record.items() if k in keep_always or v not in (None, "", False, [])}


def choose_id(record, explicit, signature, old_by_signature, old_by_identity,
              sig_occurrences, identity_occurrences):
    # Published IDs are preserved first so existing photos/articles never break
    # when the spreadsheet structure changes (e.g. Gen 1 -> "-" or split years).
    ikey = identity_key(record)
    iocc = identity_occurrences.get(ikey, 0)
    identity_occurrences[ikey] = iocc + 1
    if ikey in old_by_identity and iocc < len(old_by_identity[ikey]):
        return old_by_identity[ikey][iocc], "preserved-identity"

    if explicit:
        return slugify(explicit), "excel"

    socc = sig_occurrences.get(signature, 0)
    sig_occurrences[signature] = socc + 1
    if signature in old_by_signature and socc < len(old_by_signature[signature]):
        return old_by_signature[signature][socc], "preserved-signature"

    base = generated_id(record, signature)
    return base if socc == 0 else f"{base}-{socc + 1}", "generated"




def main():
    db = database_file()
    car_rows, moto_rows = read_workbook(db)
    car_headers = car_rows[0]
    moto_headers = moto_rows[0]
    old_by_signature, old_by_identity = previous_state()

    sig_occurrences = {}
    identity_occurrences = {}
    excel_occurrences = {}
    seen = {}
    vehicles = []
    index_rows = []

    for rows, headers, builder in (
        (car_rows[1:], car_headers, car_record),
        (moto_rows[1:], moto_headers, moto_record),
    ):
        for row in rows:
            record = builder(headers, row)
            if not record:
                continue

            raw_photo_group = record.pop("photoGroup", None)
            record.pop("sourceStart", None)
            record.pop("sourceEnd", None)
            signature = stable_signature(record)
            explicit = clean(record.pop("sourceId", None))
            vehicle_id, id_source = choose_id(
                record, explicit, signature,
                old_by_signature, old_by_identity,
                sig_occurrences, identity_occurrences,
            )

            if vehicle_id in seen:
                n = 2
                base = vehicle_id
                while f"{base}-{n}" in seen:
                    n += 1
                vehicle_id = f"{base}-{n}"
            seen[vehicle_id] = record["name"]

            media_occurrence = 0
            if explicit:
                ekey = media_key(explicit)
                media_occurrence = excel_occurrences.get(ekey, 0)
                excel_occurrences[ekey] = media_occurrence + 1
            photo_group = clean_photo_group(raw_photo_group, explicit)
            images, article, brand_slug, photo_mode, photo_from = media_for(
                record["brand"], vehicle_id, explicit, media_occurrence, photo_group
            )
            expected = safe_filename(media_names(vehicle_id, explicit, media_occurrence)[0])
            generation_id = generation_article_id(record)
            generation_article = find_generation_article(brand_slug, generation_id)
            record["id"] = vehicle_id
            record["media"] = {"images": [web_path(i) for i in images]}
            record["article"] = web_path(article)
            record["articleGeneration"] = web_path(generation_article)
            vehicles.append(prune(record))

            index_rows.append({
                "signature": signature,
                "id": vehicle_id,
                "excel_id": explicit or "",
                "id_source": id_source,
                "type": record["type"],
                "brand": record["brand"],
                "category": record.get("category") or record.get("segment") or "",
                "subcategory": record.get("subcategory") or record.get("body") or "",
                "model": record["model"],
                "generation": record["generation"],
                "version": record["version"],
                "name": record["name"],
                "years": record["yearText"],
                "photo_folder": f"assets/vehicles/{brand_slug}/{expected}/",
                "quick_photo_1": f"assets/vehicles/_quick/{expected}-1.webp",
                "quick_photo_2": f"assets/vehicles/_quick/{expected}-2.webp",
                "photo_group": photo_group or "",
                "photo_from": photo_from,
                "photo_mode": photo_mode,
                "photo_1": images[0] if len(images) > 0 else "",
                "photo_2": images[1] if len(images) > 1 else "",
                "article_file": f"content/articles/{brand_slug}/{expected}.md",
                "article_exists": "yes" if article else "no",
                "generation_article_file": (
                    f"content/articles/{brand_slug}/{safe_filename(generation_id)}.md" if generation_id else ""
                ),
                "generation_article_exists": "yes" if generation_article else "no",
                "spec_count": len(record.get("specs", {})),
            })

    motos = [v for v in vehicles if v["type"] == "moto"]
    cars = [v for v in vehicles if v["type"] == "car"]
    stats = {
        "version": VERSION,
        "source": db.name,
        "total": len(vehicles),
        "cars": len(cars),
        "motos": len(motos),
        "brands": len({v["brand"] for v in vehicles}),
        "carSegments": len({v["segment"] for v in cars if v.get("segment")}),
        "carBodies": len({v["body"] for v in cars if v.get("body")}),
        "categories": len({v["category"] for v in motos if v.get("category")}),
        "subcategories": len({v["subcategory"] for v in motos if v.get("subcategory")}),
        "yearMin": min((v["yearStart"] for v in vehicles if v.get("yearStart")), default=None),
        "yearMax": max((v["yearEnd"] for v in vehicles if v.get("yearEnd")), default=None),
        "withPhotos": sum(bool(v["media"]["images"]) for v in vehicles),
        # Fichas con algo que leer (artículo propio o de generación).
        "withArticles": sum(bool(v.get("article") or v.get("articleGeneration")) for v in vehicles),
        "withVersionArticles": sum(bool(v.get("article")) for v in vehicles),
        "generationArticles": len({v["articleGeneration"] for v in vehicles if v.get("articleGeneration")}),
        "updated": max((v["updated"] for v in vehicles if v.get("updated")), default=None),
    }

    (DATA_DIR / "vehicles.json").write_text(
        json.dumps(vehicles, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    (DATA_DIR / "stats.json").write_text(
        json.dumps(stats, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    fields = [
        "signature", "id", "excel_id", "id_source", "type", "brand", "category", "subcategory",
        "model", "generation", "version", "name", "years",
        "photo_folder", "quick_photo_1", "quick_photo_2", "photo_group", "photo_from", "photo_mode",
        "photo_1", "photo_2", "article_file", "article_exists",
        "generation_article_file", "generation_article_exists", "spec_count",
    ]
    with (DATA_DIR / "content-index.csv").open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fields)
        writer.writeheader()
        writer.writerows(index_rows)

    print(
        f"Motorpedia V{VERSION} actualizada desde {db.name}: {stats['total']} vehículos "
        f"({stats['cars']} coches + {stats['motos']} motos), "
        f"{stats['withPhotos']} fichas con fotos y {stats['withArticles']} con artículo "
        f"({stats['withVersionArticles']} propios, {stats['generationArticles']} de generación)."
    )


if __name__ == "__main__":
    main()
