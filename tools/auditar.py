#!/usr/bin/env python3
"""Motorpedia — auditor de la base de datos.

Busca errores mecánicos en las hojas Coches y Motos. Solo lee: nunca modifica
la base de datos ni los archivos de la web.

    python tools/auditar.py                                    # Base_de_Datos.xlsx, Coches
    python tools/auditar.py --marca Volvo --modelo S60
    python tools/auditar.py coches.json --marca "Mercedes-Benz" --generacion W203
    python tools/auditar.py --hoja Motos --marca Aprilia
    python tools/auditar.py --resumen                          # solo el recuento

Entrada: el .xlsx descargado de Google Sheets o un .json con los valores de la
hoja ({"range": …, "values": [[…]]} o directamente [[…]]), con la cabecera en la
primera fila.

Niveles:
    ERROR  incumple una regla: hay que corregirlo.
    AVISO  es raro o está incompleto: hay que mirarlo; puede estar bien.

Los IDs repetidos se buscan siempre en toda la hoja, aunque se filtre por marca.
El programa termina con código 1 si hay algún ERROR, 0 si no y 2 si no ha podido
auditar. Que no salga nada no significa que los datos sean ciertos: no compara
con km77 ni con zeperfs.

Reglas: criterios-motorpedia, diccionario-coches y la hoja Leyenda.
Sin dependencias externas.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from import_excel import (  # noqa: E402
    DATA_DIR, ERROR_VALUES, IMAGE_EXTS, MEDIA_ROOT, ExcelDate, col_to_idx,
    database_file, iso_date, media_key, normalize_header, number, read_date_styles,
)

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
GUION = {"-", "–", "—"}

# --------------------------------------------------------------------------
# Lectura
# --------------------------------------------------------------------------


class Fila:
    """Una fila de la hoja, con las celdas accesibles por el nombre de la cabecera."""

    def __init__(self, num, cabeceras, valores):
        self.num = num
        self._idx = cabeceras
        self._val = valores

    def crudo(self, columna):
        i = self._idx.get(normalize_header(columna))
        if i is None:
            # "Revisado" → "Revisado (pot/par/peso/dim/prest)"
            clave = normalize_header(columna) + " "
            i = next((v for k, v in self._idx.items() if k.startswith(clave)), None)
        return self._val[i] if i is not None and i < len(self._val) else None

    def txt(self, columna):
        """Texto tal cual (con sus espacios); "" si la celda está vacía."""
        v = self.crudo(columna)
        if v is None:
            return ""
        if isinstance(v, bool):
            return "TRUE" if v else "FALSE"
        if isinstance(v, float) and v.is_integer():
            return str(int(v))
        return str(v)

    def dato(self, columna):
        """Texto sin espacios sobrantes; "" si está vacía o lleva un guion."""
        t = self.txt(columna).strip()
        return "" if t in GUION else t

    def num_(self, columna):
        v = self.crudo(columna)
        return None if isinstance(v, str) and v.strip() in ERROR_VALUES else number(v)

    def vacia(self, columna):
        return not self.txt(columna).strip()

    def marcada(self, columna):
        return self.txt(columna).strip().upper() in {"TRUE", "VERDADERO", "X", "SÍ"}


def leer_xlsx(ruta, hoja):
    """[(nº de fila, valores)] de una hoja. Conserva los errores de fórmula (#DIV/0!…)."""
    with zipfile.ZipFile(ruta) as zf:
        compartidas = []
        if "xl/sharedStrings.xml" in zf.namelist():
            for si in ET.fromstring(zf.read("xl/sharedStrings.xml")).iter(NS + "si"):
                partes = [t.text or "" for t in si.findall(NS + "t")]
                partes += [t.text or "" for r in si.findall(NS + "r") for t in r.findall(NS + "t")]
                compartidas.append("".join(partes))
        fechas = read_date_styles(zf, NS)
        libro = ET.fromstring(zf.read("xl/workbook.xml"))
        rels = {r.attrib["Id"]: r.attrib["Target"]
                for r in ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))}
        hojas = {s.attrib["name"]: rels[s.attrib[REL]].lstrip("/") for s in libro.iter(NS + "sheet")}
        if hoja not in hojas:
            raise ValueError(f"no existe la hoja {hoja!r}; hay: {', '.join(hojas)}")
        destino = hojas[hoja] if hojas[hoja].startswith("xl/") else "xl/" + hojas[hoja]

        filas = []
        for row in ET.fromstring(zf.read(destino)).iter(NS + "row"):
            vals = {}
            for c in row.findall(NS + "c"):
                tipo, v = c.attrib.get("t"), c.find(NS + "v")
                if tipo == "inlineStr":
                    valor = "".join(t.text or "" for t in c.iter(NS + "t"))
                elif v is None or v.text is None:
                    continue
                elif tipo == "s":
                    valor = compartidas[int(v.text)]
                elif tipo in ("str", "e"):
                    valor = v.text
                elif tipo == "b":
                    valor = v.text == "1"
                else:
                    valor = float(v.text)
                    estilo = int(c.attrib.get("s", 0))
                    if estilo in fechas:
                        valor = ExcelDate(valor, fechas[estilo])
                vals[col_to_idx(c.attrib["r"])] = valor
            filas.append((int(row.attrib["r"]), [vals.get(i) for i in range(max(vals, default=-1) + 1)]))
        return filas


def leer_json(ruta):
    datos = json.loads(Path(ruta).read_text(encoding="utf-8"))
    inicio = 1
    if isinstance(datos, dict):
        m = re.search(r"![A-Z]+(\d+)", str(datos.get("range", "")))
        inicio = int(m.group(1)) if m else 1
        datos = datos.get("values")
    if not isinstance(datos, list) or not datos or not isinstance(datos[0], list):
        raise ValueError('el JSON no tiene filas: se espera {"values": [[…], …]} o [[…], …]')
    return [(inicio + i, f) for i, f in enumerate(datos)]


def cargar(ruta, hoja):
    filas = leer_json(ruta) if str(ruta).lower().endswith(".json") else leer_xlsx(ruta, hoja)
    if not filas:
        raise ValueError("la hoja está vacía")
    cab = {}
    for i, h in enumerate(filas[0][1]):
        if h is None:
            continue
        # «Motor» (arquitectura) y «MOTOR» (código) se distinguen solo por las mayúsculas.
        clave = "codigo motor" if str(h).strip() == "MOTOR" else normalize_header(h)
        cab.setdefault(clave, i)
    minimas = {"marca", "modelo", "generacion", "version", "id motorpedia"}
    faltan = minimas - cab.keys()
    if faltan:
        raise ValueError("la primera fila no es la cabecera de la hoja; faltan: " + ", ".join(sorted(faltan)))
    if ("inicio" if hoja == "Coches" else "ano") not in cab:
        raise ValueError(f"las columnas no son las de la hoja {hoja}; revisa --hoja")
    # Las filas de reserva del final (solo fórmulas) no llevan Marca ni Modelo.
    filas_ok = [Fila(n, cab, v) for n, v in filas[1:]]
    return [f for f in filas_ok if f.dato("Marca") or f.dato("Modelo")], cab


def leer_combustible(ruta):
    """Precios de la hoja Leyenda e IDs con gasolina 98, para recalcular el Coste anual."""
    if str(ruta).lower().endswith(".json"):
        return None
    precios, lista98 = {}, set()
    try:
        for n, v in leer_xlsx(ruta, "Leyenda"):
            v = v + [None] * (7 - len(v))
            etiqueta = normalize_header(v[1])
            for clave, texto in (("G95", "precio gasolina 95"), ("G98", "precio gasolina 98"), ("D", "precio gasoleo")):
                if etiqueta.startswith(texto):
                    precios[clave] = number(v[2])
            if n > 1 and v[6]:
                lista98.add(str(v[6]).strip())
    except ValueError:
        return None
    return (precios, lista98) if len(precios) == 3 and all(precios.values()) else None


# --------------------------------------------------------------------------
# Formatos de Coches (diccionario-coches y Leyenda)
# --------------------------------------------------------------------------

PAR = r"(?: \([^()]+\))?"
MED = r"\d{2,3}(?:[.,]\d+)?/\d{2,3}/\d{2}(?:[.,]\d)?"
DISCO = r"\d{3}(?:[.,]\d+)?(?:/\d+)?"
CARROCERIAS = ("Hatchback|Sedán|Liftback|Gran coupé|Familiar|Shooting brake|Coupé|Cabrio|Roadster|Targa|"
               "Speedster|SUV coupé|SUV|Todoterreno|Monovolumen|Furgoneta combi|Van|Pick-up")
COMPLEMENTOS = (r"3p|5p|3p / 5p|2 puertas|campero|techo duro retráctil|lona corredizo|T-top|"
                r"cabina (?:simple|extra|doble)")
DIF = (r"(?:-|Abierto(?: \+ freno \([^()]+\))?|Bloqueable|Multidisco \([^()]+\)|"
       r"(?:Autoblocante (?:helicoidal|de discos|viscoso|activo)|Vectorización)(?: \([^()]+\))?)")
CAJA = r"(?:\d{1,2}(?:M|A|DC|AM)|\d*CVT)" + PAR

FORMATOS = {
    "Segmento": (r"A|B|C|D|E|F|Pick-up|S|GT|Superdeportivo|Hiperdeportivo|Competición", "D"),
    "Carrocería": (rf"(?:{CARROCERIAS})(?: \((?:{COMPLEMENTOS})\))*", "Hatchback (3p)"),
    "Aspiración": (r"Atmosférico|Turbo|Twin Turbo|Compresor|Turbo \+ Compresor|Eléctrico", "Turbo"),
    "Motor": (r"(?:I[2-8]|V(?:2|4|5|6|8|10|12|16)|VR[56]|W(?:8|12|16)|B(?:2|4|6|8|12)|R[1-4])(?: \d+º.*)?(?: \+ E)?|E", "I4 + E"),
    "Comb": (r"[GD]|E|GNC|GLP|[GD]-MHEV|[GD]-HEV|[GD]-PHEV|G-EREV", "G-PHEV"),
    "Tracción": (r"M[DCTE]T[DT4]", "MDTD"),
    "BCF": (r"\d{1,2}(?:[.,]\d+)?(?: \(est\.\))?", "7,1 (est.)"),
    "Bat./Largo/Anch/Alto": (r"\d{4}-\d{4}/\d{4}/\d{3,4}", "2300-3657/1627/1480"),
    "Vida útil motor": (r"\d{2,3}(?:-\d{2,3})?", "200-250, en miles de km"),
    "Culata": (r"[2-5] (?:DOHC|SOHC|OHC|OHV)(?: (?:VVT|CVVT|VVA|CVVA|VVL|ACT))*", "4 DOHC VVT"),
    "Chasis": (r"[^|]*[^| ] \| [^|]*[^| ] \| [^|]*[^| ]", "Monocasco | Acero | PQ35 (VAG)"),
    "Susp del": (r"(?:McPherson|Doble horquilla|Multibrazo|Eje de torsión|Eje rígido|Eje De Dion|Brazos semitirados)" + PAR, "McPherson"),
    "Freno del": (rf"Disco [VS] {DISCO}(?: - {DISCO})*{PAR}|Tambor(?: \d+(?:-\d+)?(?: ?mm)?)?", "Disco V 284/1"),
    "Neum del": (rf"{MED}(?: - {MED})*", "195/45/16 - 205/40/17"),
    "Transmisión": (rf"{CAJA}(?: / {CAJA})*", "6M / 7DC (DSG)"),
    "Diferencial": (rf"{DIF}(?: / {DIF} \(opc\.\))*(?: \| {DIF}(?: / {DIF} \(opc\.\))*){{2}}", "Abierto | - | -"),
    "Alimentación": (r"MPI|DI|Mixta|CR|PD|VE|\d+ carb.*", "MPI"),
}
FORMATOS["Susp tras"] = FORMATOS["Susp del"]
FORMATOS["Freno tras"] = FORMATOS["Freno del"]
FORMATOS["Neum tras"] = FORMATOS["Neum del"]
FORMATOS = {c: (re.compile(p), ej) for c, (p, ej) in FORMATOS.items()}

# Freno sin acabar: falta el tipo o el diámetro. Los pistones son opcionales (28/12/2026).
FRENO_CORTO = re.compile(r"Disco(?: [VS])?(?: \d{3})?(?: - \d{3})*")

# Márgenes amplios: fuera de ellos casi siempre es una errata o una columna cambiada.
RANGOS = {
    "Inicio": (1880, date.today().year + 2), "Fin": (1880, date.today().year + 2),
    "Cilindrada": (300, 9000), "Potencia": (8, 2100), "Par (Nm)": (20, 2500),
    "Limite rpm": (3000, 13000), "Peso (DIN)": (400, 3500),
    "0-100": (1.5, 45), "80-120": (1, 45), "400m": (8, 30), "Vmax": (70, 500), "100-0 (m)": (27, 65),
    "Consumo homologado": (0.2, 45), "Consumo real": (1, 45), "Autovía": (1, 40), "CO2 g/km": (0, 900),
    "Cx": (0.15, 0.7), "SCx": (0.3, 1.6), "Precio Original": (300, 5_000_000), "Mantenimiento": (100, 20_000),
}
CONTROL = {"id fotos", "estrella", "", "fecha", "completo", "contrastado", "approved", "comentarios", "pendiente"}
FORMULAS_CON_HUECO = {
    # Fórmula → datos que necesita: si falta alguno, el error de la celda es normal.
    "Kg/Hp": ("Peso (DIN)", "Potencia"), "Eficiencia": ("Potencia", "Consumo real", "0-100"),
    "Kg/cv": ("Peso (marcha)", "Potencia"),
}


def natural(texto):
    """Orden natural sin distinguir mayúsculas: «180» < «200 K 1.8» < «200 K 2.0»."""
    return [(0, int(p), "") if p.isdigit() else (1, 0, p)
            for p in re.findall(r"\d+|\D+", texto.lower())]


def es(n):
    return f"{n:g}".replace(".", ",")


class Auditor:
    def __init__(self, filas, cabeceras, combustible=None):
        self.filas, self.cab, self.combustible = filas, cabeceras, combustible
        self.hallazgos = []

    def add(self, nivel, regla, fila, mensaje):
        self.hallazgos.append((nivel, regla, fila, mensaje))

    def error(self, *a):
        self.add("ERROR", *a)

    def aviso(self, *a):
        self.add("AVISO", *a)

    def tiene(self, columna):
        return normalize_header(columna) in self.cab

    # ---- comunes ---------------------------------------------------------

    def comunes(self, f, id_esperado, columnas_obligatorias):
        for c in columnas_obligatorias:
            if f.vacia(c):
                self.error("falta-dato-base", f, f"{c} vacío")
        actual = f.txt("ID Motorpedia")
        if actual != id_esperado:
            self.error("id-no-coincide", f, f"el ID no sale de Marca, Modelo, Generación y Versión: se esperaba «{id_esperado}»")
        for clave, i in self.cab.items():
            v = f._val[i] if i < len(f._val) else None
            if not isinstance(v, str) or not v:
                continue
            nombre = self.nombres.get(clave, clave)
            if v.strip() in ERROR_VALUES:
                necesarios = FORMULAS_CON_HUECO.get(nombre)
                if not necesarios or all(f.num_(c) for c in necesarios):
                    self.error("formula-rota", f, f"{nombre} da {v.strip()}")
            elif v != v.strip() or (clave not in {"comentarios", "pendiente"} and "  " in v):
                self.aviso("espacios", f, f"{nombre} tiene espacios de más: «{v}»" if len(v) < 80 else f"{nombre} tiene espacios de más")
        lo, hi = f.num_("Precio min"), f.num_("Precio max")
        if lo is not None and hi is not None:
            if lo > hi:
                self.error("precio-invertido", f, f"Precio min {es(lo)} mayor que Precio max {es(hi)}")
            elif lo == hi:
                self.aviso("precio-rango", f, f"Precio min y max iguales ({es(lo)})")
            elif lo > 0 and hi / lo > 1.75:
                self.aviso("precio-rango", f, f"rango ancho: {es(lo)}-{es(hi)} (max/min = {es(round(hi / lo, 2))})")
        elif (lo is None) != (hi is None):
            self.aviso("precio-rango", f, "solo está uno de los dos precios de mercado")
        fecha = iso_date(f.crudo("Fecha"))
        if fecha:
            if not re.fullmatch(r"\d{4}-\d\d-\d\d", str(fecha)):
                self.error("fecha", f, f"Fecha no válida: «{fecha}»")
            elif fecha > date.today().isoformat():
                self.error("fecha", f, f"Fecha futura: {fecha}")

    def preparar_nombres(self, columnas):
        self.nombres = {normalize_header(c): c for c in columnas}

    def duplicados(self):
        grupos = defaultdict(list)
        for f in self.filas:
            grupos[f.txt("ID Motorpedia").strip()].append(f)
        for vid, fs in grupos.items():
            if len(fs) > 1:
                for f in fs:
                    otras = ", ".join(str(o.num) for o in fs if o is not f)
                    self.error("id-duplicado", f, f"mismo ID que la fila {otras}")

    def orden(self):
        """Generaciones en un solo bloque y versiones en orden natural dentro de cada una."""
        bloques = []
        for f in self.filas:
            clave = tuple(f.txt(c).strip() for c in ("Marca", "Modelo", "Generación"))
            if not bloques or bloques[-1][0] != clave:
                bloques.append((clave, []))
            bloques[-1][1].append(f)
        vistos = {}
        for clave, fs in bloques:
            if clave in vistos:
                self.aviso("orden", fs[0], f"la generación está partida: ya había filas suyas en la {vistos[clave]}")
            vistos.setdefault(clave, fs[0].num)
            for a, b in zip(fs, fs[1:]):
                ka = (natural(a.txt("Versión").strip()), a.num_("Inicio") or 0)
                kb = (natural(b.txt("Versión").strip()), b.num_("Inicio") or 0)
                if ka > kb:
                    self.aviso("orden", b, f"«{b.txt('Versión').strip()}» debería ir antes de «{a.txt('Versión').strip()}» (solo se señala el primer caso de la generación)")
                    break

    # ---- Coches ----------------------------------------------------------

    def coches(self):
        self.preparar_nombres(list(FORMATOS) + list(RANGOS) + [
            "ID Motorpedia", "ID Fotos", "Marca", "Modelo", "Generación", "Versión", "Kg/Hp", "Eficiencia",
            "Coste anual", "Precio min", "Precio max", "Pot rpm", "Par rpm", "Comentarios", "Pendiente",
            "ZePerfs", "Deportividad", "Pista", "Tsukuba", "Hockenheim S", "Balocco", "Auto Zeitung"])
        self.nombres["codigo motor"] = "MOTOR"
        self.duplicados()
        self.orden()
        self.peso_hermanas()
        for f in self.filas:
            partes = [f.txt(c) for c in ("Marca", "Modelo", "Generación", "Versión")]
            self.comunes(f, "car-" + "-".join(p for p in partes if p),
                         ("Marca", "Modelo", "Generación", "Versión", "Inicio"))
            self.formatos(f)
            self.rangos(f)
            self.coherencia(f)
            self.mantenimiento(f)
            self.control(f)

    def formatos(self, f):
        for c, (patron, ejemplo) in FORMATOS.items():
            v = re.sub(r"\s+", " ", f.dato(c))
            if not v or v in ERROR_VALUES or patron.fullmatch(v):
                continue
            if c.startswith("Freno") and FRENO_CORTO.fullmatch(v):
                self.aviso("freno-incompleto", f, f"{c} «{v}»: faltan datos (ej.: {ejemplo})")
            else:
                self.error("formato", f, f"{c} «{v}» no sigue el formato (ej.: {ejemplo})")
        for c in ("Pot rpm", "Par rpm"):
            v = f.dato(c)
            if v and number(v) is None and not re.fullmatch(r"[\d.]+ ?- ?[\d.]+", v):
                self.error("formato", f, f"{c} «{v}» no sigue el formato (ej.: 1750 - 4500)")
        for c in ("Tsukuba", "Hockenheim S", "Balocco", "Auto Zeitung"):
            v = f.dato(c)
            if v and not re.fullmatch(r"\d{1,2}:\d{2},\d{1,3}", v):
                self.error("formato", f, f"{c} «{v}» no sigue el formato (ej.: 1:12,98)")

    def rangos(self, f):
        for c, (lo, hi) in RANGOS.items():
            v = f.dato(c)
            if not v or v in ERROR_VALUES:
                continue
            n = f.num_(c)
            if n is None and re.fullmatch(r"[\d.,-]+\*", v):
                self.aviso("asterisco", f, f"{c} «{v}»: con el asterisco no cuenta como número en la web")
            elif n is None:
                self.error("no-es-numero", f, f"{c} «{v}» no es un número")
            elif not lo <= n <= hi:
                self.aviso("valor-raro", f, f"{c} = {es(n)}, fuera de lo normal ({es(lo)}-{es(hi)})")
        ini, fin = f.num_("Inicio"), f.num_("Fin")
        if ini and fin and fin < ini:
            self.error("fechas-invertidas", f, f"Fin {fin} anterior a Inicio {ini}")

    def coherencia(self, f):
        comb = f.dato("Comb")
        pot, par, peso = f.num_("Potencia"), f.num_("Par (Nm)"), f.num_("Peso (DIN)")
        kg = f.num_("Kg/Hp")
        if pot and peso and kg is not None and abs(peso / pot - kg) > 0.02:
            self.error("kg-hp", f, f"Kg/Hp {es(round(kg, 2))} no es Peso / Potencia ({es(round(peso / pot, 2))}): ¿fórmula pisada?")

        # Potencia (CV) = par (Nm) × rpm / 7023,5. Solo térmicos puros: en los híbridos se suma el eléctrico.
        if comb in {"G", "D", "GNC", "GLP", "G-MHEV", "D-MHEV"} and pot and par:
            rpm_pot = [number(x) for x in re.findall(r"[\d.]+", f.dato("Pot rpm"))]
            rpm_par = [number(x) for x in re.findall(r"[\d.]+", f.dato("Par rpm"))]
            if rpm_pot and all(rpm_pot):
                necesario = pot * 7023.5 / max(rpm_pot)
                if necesario > par * 1.04:
                    self.aviso("potencia-par", f, f"{es(pot)} CV a {es(max(rpm_pot))} rpm piden {necesario:.0f} Nm, más que el par máximo ({es(par)})")
            if rpm_par and all(rpm_par):
                en_par = par * max(rpm_par) / 7023.5
                if en_par > pot * 1.04:
                    self.aviso("potencia-par", f, f"{es(par)} Nm a {es(max(rpm_par))} rpm ya son {en_par:.0f} CV, más que la potencia máxima ({es(pot)})")

        homol, real, autovia = (f.num_(c) for c in ("Consumo homologado", "Consumo real", "Autovía"))
        co2 = f.num_("CO2 g/km")
        if "PHEV" not in comb and comb != "G-EREV":
            if homol and real and real < homol:
                self.aviso("consumo", f, f"Consumo real {es(real)} por debajo del homologado {es(homol)}")
            if real and autovia and comb != "E" and autovia >= real:
                self.aviso("consumo", f, f"Autovía {es(autovia)} iguala o supera al Consumo real {es(real)}")
            factor = 23.8 if comb in {"G", "G-MHEV", "G-HEV"} else 26.5 if comb in {"D", "D-MHEV"} else None
            if factor and homol and co2 and abs(co2 / (homol * factor) - 1) > 0.10:
                self.aviso("co2", f, f"CO2 {es(co2)} no cuadra con {es(homol)} l/100 km (saldrían ~{homol * factor:.0f})")
        cx, scx = f.num_("Cx"), f.num_("SCx")
        if cx and scx and not 1.4 <= scx / cx <= 3.6:
            self.aviso("aerodinamica", f, f"SCx {es(scx)} / Cx {es(cx)} da una superficie frontal de {es(round(scx / cx, 2))} m²")

        # Peso UE (DIN + 75) escrito como DIN: el propio comentario suele citar el peso UE.
        if peso:
            for nota in f.txt("Comentarios").split("|"):
                m = re.search(r"\b(\d{3,4}|\d\.\d{3})(?: ?kg)?(?: de \w+)?(?: son| es| \(| parece)? ?(?:peso )?(?:UE|EC|CE)\b", nota)
                if m and number(m.group(1)) == peso:
                    self.aviso("peso-ue", f, f"Peso (DIN) {es(peso)} es el que Comentarios llama UE: ¿falta restar 75?")
                    break

    def peso_hermanas(self):
        """Filas con la misma mecánica y carrocería cuyo peso difiere exactamente 75 kg."""
        grupos = defaultdict(list)
        for f in self.filas:
            if f.num_("Peso (DIN)") and f.num_("Potencia") and f.dato("Cilindrada"):
                clave = tuple(f.txt(c).strip() for c in (
                    "Marca", "Modelo", "Generación", "Carrocería", "Cilindrada", "Potencia", "Comb", "Tracción"))
                grupos[clave].append(f)
        for fs in grupos.values():
            for f in fs:
                hermana = next((o for o in fs if f.num_("Peso (DIN)") - o.num_("Peso (DIN)") == 75), None)
                if hermana:
                    self.aviso("peso-ue", f, f"pesa justo 75 kg más que su hermana «{hermana.txt('Versión')}» (fila {hermana.num}): ¿peso UE?")

    def mantenimiento(self, f):
        mant, coste = f.num_("Mantenimiento"), f.num_("Coste anual")
        if mant is None:
            return
        if mant % 10:
            self.aviso("mantenimiento", f, f"Mantenimiento {es(mant)} sin redondear a 10 €")
        consumo = f.num_("Consumo real") or f.num_("Consumo homologado")
        comb = f.dato("Comb")
        if coste is not None and consumo and self.combustible:
            precios, lista98 = self.combustible
            precio = (precios["D"] if comb == "D" or comb.startswith("D-") else
                      precios["G98"] if f.txt("ID Motorpedia") in lista98 else precios["G95"])
            esperado = mant + consumo * 75 * precio
            if abs(coste - esperado) > 6:
                self.error("coste-anual", f, f"Coste anual {es(coste)} no sale de la fórmula ({esperado:.0f})")
        elif coste is not None and coste <= mant:
            self.error("coste-anual", f, f"Coste anual {es(coste)} no supera al Mantenimiento {es(mant)}")
        elif coste is None and consumo and comb not in {"E", "GNC", "GLP"}:
            self.error("coste-anual", f, "Coste anual vacío con Mantenimiento y consumo rellenos: ¿falta la fórmula?")

        notas = re.findall(r"Mant\. [^|]*?: ([\d.]+) €/año = ([^|]*)", f.txt("Comentarios"))
        if notas:
            total, desglose = number(notas[-1][0]), notas[-1][1]
            if total != mant:
                self.aviso("mantenimiento", f, f"Mantenimiento {es(mant)}, pero el desglose de Comentarios dice {es(total)}")
            partidas = {}
            for nombre, n in re.findall(
                    r"\b(revisión|distribución|neumáticos|frenos|embrague|batería(?: y escobillas)?|escobillas|(?:rep\.|reparaciones) menores) (\d+)",
                    desglose):
                partidas.setdefault(nombre, int(n))
            if len(partidas) >= 6 and abs(sum(partidas.values()) - total) > 10:
                self.aviso("mantenimiento", f, f"las partidas del desglose suman {sum(partidas.values())}, no {es(total)}")

    def control(self, f):
        faltan = [self.nombres.get(k, k) for k, i in self.cab.items()
                  if k not in CONTROL and not k.startswith("revisado")
                  and (i >= len(f._val) or f._val[i] is None or not str(f._val[i]).strip())]
        # Una nota que solo pide los pistones de los frenos no impide marcar Completo.
        pendiente = [n for n in f.txt("Pendiente").split("|")
                     if n.strip() and not re.fullmatch(r"\s*Freno[^:|]*:[^|:;,]*\bpistones\b[^|:;,]*", n, re.I)]
        if f.marcada("Completo"):
            if faltan:
                self.error("completo", f, f"marcada Completo con {len(faltan)} celdas vacías: {', '.join(faltan[:6])}{'…' if len(faltan) > 6 else ''}")
            if pendiente:
                self.error("completo", f, "marcada Completo con notas en Pendiente")
        elif not faltan and not pendiente and self.tiene("Completo"):
            self.aviso("completo", f, "no le falta nada: se podría marcar Completo")
        if f.marcada("Revisado"):
            base = [c for c in ("Potencia", "Par (Nm)", "Peso (DIN)", "Bat./Largo/Anch/Alto", "0-100") if f.vacia(c)]
            if base:
                self.aviso("revisado", f, f"marcada Revisado sin {', '.join(base)}")

    # ---- Motos -----------------------------------------------------------

    def motos(self):
        self.preparar_nombres(["ID Motorpedia", "Marca", "Modelo", "Generación", "Versión", "Año", "Categoría",
                               "Subcategoría", "Cilindros", "Potencia", "Par", "Kg/cv", "Peso (marcha)", "Peso (seco)",
                               "Chasis", "Horquilla", "Basculante", "Amortiguador trasero", "Frenada del",
                               "Frenada tras", "Neum del", "Neum tras", "Llanta", "Comentarios", "Pendiente"])
        self.duplicados()
        for f in self.filas:
            partes = [f.txt(c) for c in ("Marca", "Modelo", "Generación", "Versión")]
            vid = "moto-" + "-".join(re.sub(r"[ /.]", "-", p.lower()) for p in partes if p)
            self.comunes(f, vid, ("Marca", "Modelo", "Generación", "Versión", "Año", "Categoría", "Subcategoría"))
            marcha, seco = f.num_("Peso (marcha)"), f.num_("Peso (seco)")
            if marcha and seco and seco >= marcha:
                self.error("pesos-moto", f, f"Peso en seco {es(seco)} no es menor que en marcha {es(marcha)}")
            pot, kg = f.num_("Potencia"), f.num_("Kg/cv")
            if marcha and pot and kg and abs(marcha / pot - kg) > 0.02:
                self.error("kg-hp", f, f"Kg/cv {es(round(kg, 2))} no es Peso (marcha) / Potencia ({es(round(marcha / pot, 2))})")
            for c, lo, hi in (("Potencia", 3, 330), ("Par", 4, 250), ("Peso (marcha)", 70, 500),
                              ("Peso (seco)", 60, 480), ("Cilindrada", 50, 2600), ("Consumo", 1, 15)):
                v = f.dato(c)
                if not v or v in ERROR_VALUES:
                    continue
                n = f.num_(c)
                if n is None:
                    self.aviso("no-es-numero", f, f"{c} «{v}» no es un número")
                elif not lo <= n <= hi:
                    self.aviso("valor-raro", f, f"{c} = {es(n)}, fuera de lo normal ({es(lo)}-{es(hi)})")


def fotos_sin_ficha(coches, motos):
    """Fotos rápidas del repo que no enlaza ninguna fila (p. ej. por un cambio de ID)."""
    claves = {media_key(f.txt(c)) for f in coches + motos for c in ("ID Motorpedia", "ID Fotos") if f.txt(c)}
    indice = DATA_DIR / "content-index.csv"
    if indice.exists():
        with indice.open(encoding="utf-8", newline="") as fh:
            claves |= {media_key(r["id"]) for r in csv.DictReader(fh)}
    carpeta = MEDIA_ROOT / "_quick"
    if not carpeta.is_dir():
        return []
    return sorted(p.name for p in carpeta.iterdir()
                  if p.suffix.lower() in IMAGE_EXTS
                  and media_key(re.sub(r"(?:__\d+)?-[12]$", "", p.stem)) not in claves)


def main():
    ap = argparse.ArgumentParser(description="Audita la base de datos de Motorpedia. Solo lee.")
    ap.add_argument("archivo", nargs="?", help=".xlsx o .json (por defecto, Base_de_Datos.xlsx del repo)")
    ap.add_argument("--hoja", choices=("Coches", "Motos"), help="por defecto Coches; Motos si el archivo se llama moto…")
    ap.add_argument("--marca")
    ap.add_argument("--modelo")
    ap.add_argument("--generacion")
    ap.add_argument("--regla", help="solo esta regla, p. ej. id-duplicado")
    ap.add_argument("--solo-errores", action="store_true", help="no lista los AVISO")
    ap.add_argument("--resumen", action="store_true", help="solo el recuento por regla")
    ap.add_argument("--max", type=int, default=25, help="líneas por regla (0 = todas; por defecto 25)")
    a = ap.parse_args()

    try:
        ruta = Path(a.archivo) if a.archivo else database_file()
        hoja = a.hoja or ("Motos" if ruta.name.lower().startswith("moto") else "Coches")
        filas, cab = cargar(ruta, hoja)
        combustible = leer_combustible(ruta) if hoja == "Coches" else None
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as e:
        print(f"No se ha podido auditar: {e}", file=sys.stderr)
        return 2

    auditor = Auditor(filas, cab, combustible)
    auditor.coches() if hoja == "Coches" else auditor.motos()

    elegidas = filas
    for columna, valor in (("Marca", a.marca), ("Modelo", a.modelo), ("Generación", a.generacion)):
        if valor:
            previas = elegidas
            elegidas = [f for f in previas if normalize_header(f.txt(columna)) == normalize_header(valor)]
            if not elegidas:
                hay = sorted({f.txt(columna).strip() for f in previas})
                print(f"No hay filas con {columna} «{valor}». Hay: {', '.join(hay)}", file=sys.stderr)
                return 2
    nums = {f.num for f in elegidas}
    hallazgos = [h for h in auditor.hallazgos if h[2].num in nums and (not a.regla or h[1] == a.regla)]

    recuento = Counter((n, r) for n, r, _, _ in hallazgos)
    errores = sum(v for (n, _), v in recuento.items() if n == "ERROR")
    completas = sum(f.marcada("Completo") for f in elegidas)
    print(f"{ruta.name} · {hoja}: {len(elegidas)} filas auditadas, {completas} en Completo. "
          f"{errores} ERROR y {sum(recuento.values()) - errores} AVISO.")
    if combustible is None and hoja == "Coches":
        print("Nota: sin la hoja Leyenda no se recalcula el Coste anual.")

    for (nivel, regla), total in sorted(recuento.items(), key=lambda x: (x[0][0] != "ERROR", -x[1], x[0][1])):
        print(f"\n{nivel} · {regla}: {total}" if not a.resumen else f"  {nivel}  {regla:<20} {total}")
        if a.resumen or (a.solo_errores and nivel != "ERROR"):
            continue
        lineas = sorted(((f.num, f.txt("ID Motorpedia"), m) for n, r, f, m in hallazgos if (n, r) == (nivel, regla)))
        for num, vid, m in lineas[:a.max or None]:
            print(f"  fila {num} [{vid}]: {m}")
        if a.max and total > a.max:
            print(f"  … y {total - a.max} más (--max 0 para verlas todas)")

    # Las fotos se comparan con las dos hojas, así que solo con el .xlsx entero.
    if ruta.suffix.lower() != ".json" and not (a.marca or a.modelo or a.generacion or a.regla):
        try:
            otra, _ = cargar(ruta, "Motos" if hoja == "Coches" else "Coches")
        except ValueError:
            otra = []
        huerfanas = fotos_sin_ficha(filas, otra)
        if huerfanas:
            print(f"\nAVISO · fotos sin ficha: {len(huerfanas)} (ninguna fila las enlaza por ID Motorpedia ni ID Fotos)")
            for nombre in huerfanas[:a.max or None]:
                print(f"  {nombre}")
    return 1 if errores else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except BrokenPipeError:  # salida cortada, p. ej. con "| head"
        sys.stderr.close()
        sys.exit(1)
