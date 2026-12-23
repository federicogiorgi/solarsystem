#!/usr/bin/env python3
"""
Build static JSON datasets for the Outer Solar System Explorer from:
  1. Frozen TNO catalogue in D:/Drive/projects/exoplanets2
     (manuscript/version<N>/supp/Table_S1_catalogue.csv, Table_S2_new_objects_L2.csv,
      of the highest-numbered version folder,
      results/120_catalogue_objects.tsv, 120_new_objects.tsv, 120_catalogue_links.tsv,
      results/173_rare_earth_estimate.tsv, 174_surface_composition.tsv: model estimates, not measurements)
  2. NASA JPL SBDB API (full-precision osculating elements for 15 dwarf planets)
  3. JPL Standish (1992) / SSD Table 1 J2000 orbital elements + rates for the 8 planets.

Outputs:
  public/data/planets.json
  public/data/dwarfs.json
  public/data/tnos.json
"""

from __future__ import annotations

import csv
import json
import math
import os
import sys
import urllib.request
from pathlib import Path
from typing import Any

EXO_DIR = Path(r"D:\Drive\projects\exoplanets2")
EXO1_DIR = Path(r"D:\Drive\projects\exoplanets")
OUT_DIR = Path(r"D:\Drive\projects\solarsystem\public\data")

# Constants
EPS_J2000_RAD = math.radians(23.43929111111111)
# Gaussian gravitational constant squared * total Solar System mass (barycentric) in AU^3 / day^2
K_GAUSS = 0.01720209895
MU_HELIO = K_GAUSS ** 2
MU_BARY = MU_HELIO * 1.001342  # Sun + planets barycentric mass factor
MJD_J2000 = 51544.5  # JD 2451545.0 (2000-01-01 12:00 TDB)
JD_MJD_OFFSET = 2400000.5


def ffloat(val: str | None) -> float | None:
    if val is None:
        return None
    s = val.strip()
    if not s:
        return None
    if s.startswith("<"):
        s = s[1:].strip()
    try:
        v = float(s)
        return v if math.isfinite(v) else None
    except ValueError:
        return None


def fint(val: str | None) -> int | None:
    v = ffloat(val)
    return int(round(v)) if v is not None else None


def eq_to_ecl(ra_deg: float, dec_deg: float) -> tuple[float, float, float]:
    ra = math.radians(ra_deg)
    dec = math.radians(dec_deg)
    xe = math.cos(dec) * math.cos(ra)
    ye = math.cos(dec) * math.sin(ra)
    ze = math.sin(dec)
    c = math.cos(EPS_J2000_RAD)
    s = math.sin(EPS_J2000_RAD)
    return (xe, ye * c + ze * s, -ye * s + ze * c)


def perifocal_basis(i_deg: float, node_deg: float, argp_deg: float):
    inc = math.radians(i_deg)
    om = math.radians(node_deg)
    w = math.radians(argp_deg)
    cO, sO = math.cos(om), math.sin(om)
    ci, si = math.cos(inc), math.sin(inc)
    cw, sw = math.cos(w), math.sin(w)
    P = (cO * cw - sO * sw * ci, sO * cw + cO * sw * ci, sw * si)
    Q = (-cO * sw - sO * cw * ci, -sO * sw + cO * cw * ci, cw * si)
    W = (sO * si, -cO * si, ci)
    return P, Q, W


def dot(a: tuple[float, float, float], b: tuple[float, float, float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def nu_to_M_deg(nu_rad: float, e: float) -> float:
    if e >= 1.0:
        return 0.0
    E = 2.0 * math.atan2(
        math.sqrt(max(0.0, 1.0 - e)) * math.sin(nu_rad / 2.0),
        math.sqrt(1.0 + e) * math.cos(nu_rad / 2.0),
    )
    M = E - e * math.sin(E)
    return math.degrees(M) % 360.0


def propagate_M(M_deg: float, a_au: float, mjd_from: float, mjd_to: float, mu: float = MU_BARY) -> float:
    n_deg_day = math.degrees(math.sqrt(mu / (a_au ** 3)))
    return (M_deg + n_deg_day * (mjd_to - mjd_from)) % 360.0


def build_planets() -> dict[str, Any]:
    """
    JPL Standish (1992) / SSD Table 1 (1800 AD - 2050 AD / 3000 BC - 3000 AD)
    Keplerian elements and rates at J2000.0 (JD 2451545.0, MJD 51544.5 TDB),
    J2000 Ecliptic heliocentric.
    Angles in degrees, distances in AU, rates per Julian century (36525 days).
    """
    planets = [
        {
            "id": "mercury",
            "name": "Mercury",
            "type": "terrestrial",
            "color": "#a8a29e",
            "orbitColor": "#94a3b8",
            "radiusKm": 2439.7,
            "massEarth": 0.0553,
            "periodYr": 0.24085,
            "axialTiltDeg": 0.03,
            "poleRaDeg": 281.010, "poleDecDeg": 61.450,
            "moons": 0,
            "a": 0.38709927, "aDot": 0.00000037,
            "e": 0.20563593, "eDot": 0.00001906,
            "i": 7.00497902, "iDot": -0.00594749,
            "L": 252.25032350, "LDot": 149472.67411175,
            "wBar": 77.45779628, "wBarDot": 0.16047689,
            "node": 48.33076593, "nodeDot": -0.12534081,
            "description": "Innermost rocky planet with the most eccentric orbit of the eight major planets.",
        },
        {
            "id": "venus",
            "name": "Venus",
            "type": "terrestrial",
            "color": "#e7c98b",
            "orbitColor": "#d6b87a",
            "radiusKm": 6051.8,
            "massEarth": 0.815,
            "periodYr": 0.61520,
            "axialTiltDeg": 177.36,
            "poleRaDeg": 92.760, "poleDecDeg": -67.160,
            "moons": 0,
            "a": 0.72333566, "aDot": 0.00000390,
            "e": 0.00677672, "eDot": -0.00004107,
            "i": 3.39467605, "iDot": -0.00078890,
            "L": 181.97909950, "LDot": 58517.81538729,
            "wBar": 131.60246718, "wBarDot": 0.00268329,
            "node": 76.67984255, "nodeDot": -0.27769418,
            "description": "Cloud-shrouded terrestrial world orbiting on a nearly circular path inside Earth's orbit.",
        },
        {
            "id": "earth",
            "name": "Earth",
            "type": "terrestrial",
            "color": "#4f9cf9",
            "orbitColor": "#3b82f6",
            "radiusKm": 6371.0,
            "massEarth": 1.0,
            "periodYr": 1.00002,
            "axialTiltDeg": 23.44,
            "poleRaDeg": 0.000, "poleDecDeg": 90.000,
            "moons": 1,
            "a": 1.00000261, "aDot": 0.00000562,
            "e": 0.01671123, "eDot": -0.00004392,
            "i": -0.00001531, "iDot": -0.01294668,
            "L": 100.46457166, "LDot": 35999.37244981,
            "wBar": 102.93768193, "wBarDot": 0.32327364,
            "node": 0.0, "nodeDot": 0.0,
            "description": "Reference plane of the ecliptic (1.00 AU) and home observatory platform for the DECam and Subaru TNO surveys.",
        },
        {
            "id": "mars",
            "name": "Mars",
            "type": "terrestrial",
            "color": "#e07348",
            "orbitColor": "#ea580c",
            "radiusKm": 3389.5,
            "massEarth": 0.107,
            "periodYr": 1.88085,
            "axialTiltDeg": 25.19,
            "poleRaDeg": 317.681, "poleDecDeg": 52.887,
            "moons": 2,
            "a": 1.52371034, "aDot": 0.00001847,
            "e": 0.09339410, "eDot": 0.00007882,
            "i": 1.84969142, "iDot": -0.00813131,
            "L": -4.55343205, "LDot": 19140.30268499,
            "wBar": -23.94362959, "wBarDot": 0.44441088,
            "node": 49.55953891, "nodeDot": -0.29257343,
            "description": "Outermost terrestrial planet, bordering the inner edge of the main asteroid belt.",
        },
        {
            "id": "jupiter",
            "name": "Jupiter",
            "type": "gas_giant",
            "color": "#d9a973",
            "orbitColor": "#d97706",
            "radiusKm": 69911.0,
            "massEarth": 317.8,
            "periodYr": 11.862,
            "axialTiltDeg": 3.13,
            "poleRaDeg": 268.057, "poleDecDeg": 64.495,
            "moons": 95,
            "a": 5.20288700, "aDot": -0.00011607,
            "e": 0.04838624, "eDot": -0.00013253,
            "i": 1.30439695, "iDot": -0.00183714,
            "L": 34.39644051, "LDot": 3034.74612775,
            "wBar": 14.72847983, "wBarDot": 0.21252668,
            "node": 100.47390909, "nodeDot": 0.20469106,
            "b": -0.00012452, "c": 0.06064060, "s": -0.35635438, "f": 38.35125000,
            "description": "Dominant giant planet whose gravity shifts the Solar System barycenter and shapes outer-system scattering.",
        },
        {
            "id": "saturn",
            "name": "Saturn",
            "type": "gas_giant",
            "color": "#e8cf97",
            "orbitColor": "#eab308",
            "radiusKm": 58232.0,
            "massEarth": 95.16,
            "periodYr": 29.457,
            "axialTiltDeg": 26.73,
            "poleRaDeg": 40.589, "poleDecDeg": 83.537,
            "moons": 146,
            "rings": {"inner": 1.24, "outer": 2.32, "color": "#e5d3a6", "opacity": 0.78},
            "a": 9.53667594, "aDot": -0.00125060,
            "e": 0.05386179, "eDot": -0.00050991,
            "i": 2.48599187, "iDot": 0.00193609,
            "L": 49.95424423, "LDot": 1222.49362201,
            "wBar": 92.59887831, "wBarDot": -0.41897216,
            "node": 113.66242448, "nodeDot": -0.28867794,
            "b": 0.00025899, "c": -0.13434469, "s": 0.87320147, "f": 38.35125000,
            "description": "Ringed gas giant orbiting near 9.5 AU, anchoring the middle giant-planet architecture.",
        },
        {
            "id": "uranus",
            "name": "Uranus",
            "type": "ice_giant",
            "color": "#7dd3e8",
            "orbitColor": "#22d3ee",
            "radiusKm": 25362.0,
            "massEarth": 14.54,
            "periodYr": 84.02,
            "axialTiltDeg": 97.77,
            "poleRaDeg": 77.311, "poleDecDeg": 15.175,
            "moons": 28,
            "rings": {"inner": 1.55, "outer": 2.02, "color": "#a5e8f7", "opacity": 0.32},
            "a": 19.18916464, "aDot": -0.00196176,
            "e": 0.04725744, "eDot": -0.00004397,
            "i": 0.77263783, "iDot": -0.00242939,
            "L": 313.23810451, "LDot": 428.48202785,
            "wBar": 170.95427630, "wBarDot": 0.40805281,
            "node": 74.01692503, "nodeDot": 0.04240589,
            "b": 0.00058331, "c": -0.97731848, "s": 0.17689245, "f": 7.67025000,
            "description": "Sideways-spinning ice giant at 19.2 AU, separating the centaur zone from the Kuiper Belt.",
        },
        {
            "id": "neptune",
            "name": "Neptune",
            "type": "ice_giant",
            "color": "#3b76f6",
            "orbitColor": "#3b82f6",
            "radiusKm": 24622.0,
            "massEarth": 17.15,
            "periodYr": 164.79,
            "axialTiltDeg": 28.32,
            "poleRaDeg": 299.360, "poleDecDeg": 43.460,
            "moons": 16,
            "a": 30.06992276, "aDot": 0.00026291,
            "e": 0.00859048, "eDot": 0.00005105,
            "i": 1.77004347, "iDot": 0.00035372,
            "L": -55.12002969, "LDot": 218.45945325,
            "wBar": 44.96476227, "wBarDot": -0.32241464,
            "node": 131.78422574, "nodeDot": -0.00508664,
            "b": -0.00041348, "c": 0.68346318, "s": -0.10162547, "f": 7.67025000,
            "description": "Outermost major planet at 30.07 AU; its mean-motion resonances (3:2, 2:1, 5:2) sculpt the entire trans-Neptunian belt.",
        },
    ]
    return {
        "epochMjd": MJD_J2000,
        "reference": "JPL Standish (1992) / SSD Table 1 (J2000 Ecliptic)",
        "sun": {
            "id": "sun",
            "name": "Sun",
            "radiusKm": 696340.0,
            "spectralType": "G2V",
            "description": "G-type main-sequence star containing 99.86% of the Solar System's mass.",
        },
        "planets": planets,
    }


DWARF_SPECS = [
    {
        "id": "ceres", "name": "Ceres", "sstr": "1", "iau": True,
        "designation": "(1) Ceres", "dynClass": "Main Belt",
        "diameterKm": 939.4, "moons": 0, "discovered": 1801,
        "color": "#c7c2b8", "orbitColor": "#a8a29e",
        "description": "The only dwarf planet in the inner Solar System, orbiting inside the main asteroid belt at 2.77 AU.",
    },
    {
        "id": "pluto", "name": "Pluto", "sstr": "134340", "iau": True,
        "designation": "(134340) Pluto", "dynClass": "Resonant (3:2)",
        "diameterKm": 2376.6, "moons": 5, "discovered": 1930,
        "color": "#e3c4a8", "orbitColor": "#f59e0b",
        "description": "Archetypal Plutino in 3:2 mean-motion resonance with Neptune, featuring nitrogen-ice plains and five moons.",
    },
    {
        "id": "haumea", "name": "Haumea", "sstr": "Haumea", "iau": True,
        "designation": "(136108) Haumea", "dynClass": "Hot Classical (Haumea family)",
        "diameterKm": 1560.0, "moons": 2, "discovered": 2004,
        "color": "#e2eef8", "orbitColor": "#38bdf8",
        "oblate": True,
        "description": "Rapidly spinning (3.9 h) triaxial ellipsoid with crystalline water-ice surface, a narrow ring, and a collisional family.",
    },
    {
        "id": "makemake", "name": "Makemake", "sstr": "Makemake", "iau": True,
        "designation": "(136472) Makemake", "dynClass": "Hot Classical",
        "diameterKm": 1430.0, "moons": 1, "discovered": 2005,
        "color": "#d99272", "orbitColor": "#fb923c",
        "description": "Second-brightest Kuiper Belt object after Pluto, covered in methane and ethane frosts.",
    },
    {
        "id": "eris", "name": "Eris", "sstr": "Eris", "iau": True,
        "designation": "(136199) Eris", "dynClass": "Scattered / Detached",
        "diameterKm": 2326.0, "moons": 1, "discovered": 2005,
        "color": "#f1f5f9", "orbitColor": "#e2e8f0",
        "catalogueMatch": "NSC0722",
        "description": "Most massive known dwarf planet (~1.27x Pluto's mass) on a high-inclination (44°) orbit reaching 97.5 AU. Also recovered in this catalogue as NSC0722.",
    },
    {
        "id": "gonggong", "name": "Gonggong", "sstr": "Gonggong", "iau": False,
        "designation": "(225088) Gonggong", "dynClass": "Resonant (10:3)",
        "diameterKm": 1230.0, "moons": 1, "discovered": 2007,
        "color": "#cf6c53", "orbitColor": "#f87171",
        "catalogueMatch": "NSC0515",
        "description": "Very red scattered-disk dwarf planet candidate in a 10:3 resonance with Neptune, with moon Xiangliu. Recovered in this catalogue as NSC0515.",
    },
    {
        "id": "quaoar", "name": "Quaoar", "sstr": "Quaoar", "iau": False,
        "designation": "(50000) Quaoar", "dynClass": "Hot Classical",
        "diameterKm": 1090.0, "moons": 1, "discovered": 2002,
        "color": "#c97c63", "orbitColor": "#fb7185",
        "description": "Large classical Kuiper Belt dwarf planet candidate with moon Weywot and rings orbiting outside its Roche limit.",
    },
    {
        "id": "sedna", "name": "Sedna", "sstr": "Sedna", "iau": False,
        "designation": "(90377) Sedna", "dynClass": "Inner Oort / Sednoid",
        "diameterKm": 995.0, "moons": 0, "discovered": 2003,
        "color": "#d45542", "orbitColor": "#ef4444",
        "description": "Extreme detached dwarf planet candidate (q = 76 AU, Q ≈ 1000 AU) completely decoupled from Neptune's gravity.",
    },
    {
        "id": "orcus", "name": "Orcus", "sstr": "Orcus", "iau": False,
        "designation": "(90482) Orcus", "dynClass": "Resonant (3:2)",
        "diameterKm": 910.0, "moons": 1, "discovered": 2004,
        "color": "#b8c7d4", "orbitColor": "#60a5fa",
        "description": "Pluto's 'anti-Pluto' counterpart in 3:2 Neptune resonance with a nearly opposite orbital phase and large moon Vanth.",
    },
    {
        "id": "salacia", "name": "Salacia", "sstr": "Salacia", "iau": False,
        "designation": "(120347) Salacia", "dynClass": "Hot Classical",
        "diameterKm": 846.0, "moons": 1, "discovered": 2004,
        "color": "#9ca3af", "orbitColor": "#94a3b8",
        "catalogueMatch": "NSC0281",
        "description": "Low-albedo, low-density classical TNO binary with moon Actaea. Recovered in this catalogue as NSC0281.",
    },
    {
        "id": "varuna", "name": "Varuna", "sstr": "Varuna", "iau": False,
        "designation": "(20000) Varuna", "dynClass": "Hot Classical",
        "diameterKm": 668.0, "moons": 0, "discovered": 2000,
        "color": "#c28267", "orbitColor": "#d97706",
        "catalogueMatch": "NSC0183",
        "description": "Fast-rotating elongated classical Kuiper Belt object. Recovered in this catalogue as NSC0183.",
    },
    {
        "id": "ixion", "name": "Ixion", "sstr": "Ixion", "iau": False,
        "designation": "(28978) Ixion", "dynClass": "Resonant (3:2)",
        "diameterKm": 710.0, "moons": 0, "discovered": 2001,
        "color": "#b98a6f", "orbitColor": "#c084fc",
        "description": "Moderately red, dark-surfaced Plutino orbiting in 3:2 mean-motion resonance with Neptune.",
    },
    {
        "id": "varda", "name": "Varda", "sstr": "Varda", "iau": False,
        "designation": "(174567) Varda", "dynClass": "Hot Classical",
        "diameterKm": 740.0, "moons": 1, "discovered": 2003,
        "color": "#bc8b7a", "orbitColor": "#a78bfa",
        "description": "High-inclination classical TNO paired with a large satellite, Ilmarë.",
    },
    {
        "id": "2014_uz224", "name": "2014 UZ224 (DeeDee)", "sstr": "2014 UZ224", "iau": False,
        "designation": "2014 UZ224", "dynClass": "Detached / Scattered",
        "diameterKm": 635.0, "moons": 0, "discovered": 2014,
        "color": "#b09684", "orbitColor": "#2dd4bf",
        "catalogueMatch": "NSC0314",
        "description": "Distant trans-Neptunian dwarf planet candidate discovered by DES at >90 AU. Recovered in this catalogue as NSC0314.",
    },
    {
        "id": "2015_rr245", "name": "2015 RR245", "sstr": "2015 RR245", "iau": False,
        "designation": "(523794) 2015 RR245", "dynClass": "Resonant (9:2)",
        "diameterKm": 670.0, "moons": 0, "discovered": 2015,
        "color": "#c6a38d", "orbitColor": "#34d399",
        "catalogueMatch": "NSC0142",
        "description": "Large resonant TNO on a highly eccentric orbit spanning 34–130 AU. Recovered in this catalogue as NSC0142.",
    },
]


def build_dwarfs() -> dict[str, Any]:
    out = []
    for spec in DWARF_SPECS:
        url = f"https://ssd-api.jpl.nasa.gov/sbdb.api?sstr={urllib.request.quote(spec['sstr'])}&full-prec=1&phys-par=1"
        with urllib.request.urlopen(url, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        el = {e["name"]: float(e["value"]) for e in data["orbit"]["elements"]}
        ep_jd = float(data["orbit"]["epoch"])
        ep_mjd = ep_jd - JD_MJD_OFFSET
        phys = {p["name"]: p["value"] for p in data.get("phys_par", [])}
        a = el["a"]
        e_val = el["e"]
        inc = el["i"]
        node = el["om"]
        argp = el["w"]
        ma_ep = el["ma"]
        # Propagate Mean Anomaly to J2000.0 (heliocentric for Ceres, barycentric/heliocentric consistent)
        mu = MU_HELIO if spec["id"] == "ceres" else MU_BARY
        M0 = propagate_M(ma_ep, a, ep_mjd, MJD_J2000, mu=mu)
        H_val = ffloat(phys.get("H"))
        entry = {
            "id": spec["id"],
            "name": spec["name"],
            "designation": spec["designation"],
            "iau": spec["iau"],
            "dynClass": spec["dynClass"],
            "diameterKm": spec["diameterKm"],
            "moons": spec["moons"],
            "discovered": spec["discovered"],
            "H": round(H_val, 2) if H_val is not None else None,
            "color": spec["color"],
            "orbitColor": spec["orbitColor"],
            "oblate": spec.get("oblate", False),
            "catalogueMatch": spec.get("catalogueMatch"),
            "description": spec["description"],
            "a": round(a, 6),
            "e": round(e_val, 6),
            "i": round(inc, 5),
            "node": round(node, 5),
            "argp": round(argp, 5),
            "M0": round(M0, 5),
            "q": round(a * (1.0 - e_val), 5),
            "Q": round(a * (1.0 + e_val), 5),
            "periodYr": round(a ** 1.5, 2),
            "jplEpochJd": round(ep_jd, 2),
        }
        out.append(entry)
        print(f"  Dwarf {spec['name']:20s}: a={entry['a']:8.3f} e={entry['e']:.4f} i={entry['i']:6.2f} M0={entry['M0']:7.3f}")
    return {
        "epochMjd": MJD_J2000,
        "reference": "NASA/JPL Small-Body Database (full-prec, propagated to J2000.0 Ecliptic)",
        "dwarfs": out,
    }


L2_STATUS_BY_REPORT_CLASS = {
    "not_reported_before": "l2_n",
    "first_orbit_of_reported_tracklets": "l2_t",
    "also_in_other_search": "l2_o",
}

DETACHED_DAGGER_NOTE = (
    "Perihelion beyond 45 au: listed as Detached in Table 4 of the paper; "
    "the fixed 10-Myr classification rule gives Scattering."
)


def paper_counts(s1_rows: list[dict[str, str]]) -> dict[str, int]:
    """
    Counts of the catalogue as the manuscript gives them (abstract, Tables 2 and 3):
    an object linked in two data sets is counted once (cross_dataset_matches); entries
    of one data set are not merged further.
    """
    parent = {r["catalogue_name"]: r["catalogue_name"] for r in s1_rows}

    def find(x: str) -> str:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for r in s1_rows:
        for m in r["cross_dataset_matches"].split(","):
            m = m.strip()
            if m and m in parent:
                parent[find(r["catalogue_name"])] = find(m)

    comps: dict[str, list[dict[str, str]]] = {}
    for r in s1_rows:
        comps.setdefault(find(r["catalogue_name"]), []).append(r)

    ident = {"designated": 0, "otherLists": 0, "tracklets": 0, "unmatched": 0}
    for comp in comps.values():
        cats = {x["category_catalogue"].strip() for x in comp}
        if "known" in cats:
            ident["designated"] += 1
        elif cats & {"other_search", "giorgi2026_candidate", "giorgi2026_validation_object"}:
            ident["otherLists"] += 1
        elif "itf" in cats:
            ident["tracklets"] += 1
        else:
            ident["unmatched"] += 1

    new_l2 = [r for r in s1_rows if r["is_new_l2"] == "True"]
    rc = [r["report_class"].strip() for r in new_l2]
    out = {
        "entries": len(s1_rows),
        "distinctObjects": len(comps),
        "entriesWithoutOrbit": sum(1 for r in s1_rows if not r["a_au"]),
        **ident,
        "paper1Candidates": sum(
            1 for r in s1_rows
            if r["category_catalogue"].strip() in ("giorgi2026_candidate", "giorgi2026_validation_object")
        ),
        "l2": len(new_l2),
        "l2New": rc.count("not_reported_before"),
        "l2Tracklets": rc.count("first_orbit_of_reported_tracklets"),
        "l2OtherLists": rc.count("also_in_other_search"),
        "l1": sum(1 for r in s1_rows if r["evidence_level"].strip() == "L1"),
    }
    # Numbers printed in the manuscript (version 2): abstract, Table 2 and Table 3.
    expected = {
        "entries": 2230, "distinctObjects": 2175, "entriesWithoutOrbit": 29,
        "designated": 1253, "otherLists": 143, "tracklets": 369, "unmatched": 410,
        "paper1Candidates": 7, "l2": 126, "l2New": 34, "l2Tracklets": 76, "l2OtherLists": 16, "l1": 474,
    }
    assert out == expected, f"Catalogue counts differ from the manuscript: {out} != {expected}"
    return out


def build_tnos() -> dict[str, Any]:
    supp_dirs = [d for d in (EXO_DIR / "manuscript").glob("version*/supp")
                 if d.parent.name[7:].isdigit() and (d / "Table_S1_catalogue.csv").is_file()]
    assert supp_dirs, "No manuscript/version<N>/supp/Table_S1_catalogue.csv found"
    supp_dir = max(supp_dirs, key=lambda d: int(d.parent.name[7:]))
    print(f"Supplementary tables from {supp_dir}")
    s1_path = supp_dir / "Table_S1_catalogue.csv"
    s2_path = supp_dir / "Table_S2_new_objects_L2.csv"
    c120_path = EXO_DIR / "results" / "120_catalogue_objects.tsv"
    n120_path = EXO_DIR / "results" / "120_new_objects.tsv"
    l120_path = EXO_DIR / "results" / "120_catalogue_links.tsv"

    with open(s1_path, encoding="utf-8") as f:
        s1_rows = list(csv.DictReader(f))
    with open(s2_path, encoding="utf-8") as f:
        s2_map = {r["catalogue_name"]: r for r in csv.DictReader(f)}
    with open(c120_path, encoding="utf-8") as f:
        c120 = {r["catalogue_name"]: r for r in csv.DictReader(f, delimiter="\t")}
    with open(n120_path, encoding="utf-8") as f:
        n120 = {r["catalogue_name"]: r for r in csv.DictReader(f, delimiter="\t")}

    # Rare-earth content expected for chondritic rock (model; the same concentration for every object)
    with open(EXO_DIR / "results" / "173_rare_earth_estimate.tsv", encoding="utf-8") as f:
        ree = {r["catalogue_name"]: r for r in csv.DictReader(f, delimiter="\t")}
    assert set(ree) == {r["catalogue_name"] for r in s1_rows}, "Rare-earth table and Table S1 differ"
    ree_common = {tuple(r[k] for k in ("P_contains_ree", "ree_ppm_med", "ree_ppm_p16", "ree_ppm_p84"))
                  for r in ree.values()}
    assert len(ree_common) == 1, "Concentration is expected to be common to all objects"
    ree_p, ree_med, ree_lo, ree_hi = (float(x) for x in ree_common.pop())

    # Surface composition estimated from the colours (new objects and Paper I candidates only)
    comp_elements = ["O", "C", "Fe", "Si", "Mg", "S", "H", "Ni", "Ca", "Al", "N"]
    with open(EXO_DIR / "results" / "174_surface_composition.tsv", encoding="utf-8") as f:
        surface = {r["catalogue_name"]: r for r in csv.DictReader(f, delimiter="\t")}

    # Also collect first_paper (exoplanets/) internal_link_id aliases for every catalogue_name
    link_radec: dict[str, tuple[float, float, float]] = {}
    first_paper_ids: dict[str, list[str]] = {}
    with open(l120_path, encoding="utf-8") as f:
        for r in csv.DictReader(f, delimiter="\t"):
            cn = r["catalogue_name"]
            if cn not in link_radec and r.get("ra_epoch_deg") and r.get("dec_epoch_deg") and r.get("epoch_mjd_tdb"):
                link_radec[cn] = (float(r["ra_epoch_deg"]), float(r["dec_epoch_deg"]), float(r["epoch_mjd_tdb"]))
            if r.get("run_tag") == "first_paper" and r.get("internal_link_id"):
                first_paper_ids.setdefault(cn, [])
                if r["internal_link_id"] not in first_paper_ids[cn]:
                    first_paper_ids[cn].append(r["internal_link_id"])

    # Load Giorgi (2026) Table S4 from D:\Drive\projects\exoplanets for Paper 1 names, link_ids & metadata
    exo1_table_s4: dict[str, dict[str, str]] = {}
    exo1_s4_path = EXO1_DIR / "manuscript" / "supplementary" / "Table_S4.tsv"
    if exo1_s4_path.exists():
        with open(exo1_s4_path, encoding="utf-8") as f:
            for r in csv.DictReader(f, delimiter="\t"):
                exo1_table_s4[r["object_id"].strip()] = r

    # Informal names & MPC ADES trkSub identifiers from D:\Drive\projects\exoplanets (Giorgi 2026)
    exo1_extra_aliases: dict[str, list[str]] = {
        "decam_north_0030": ["Enyo", "LNK0030"],
        "decam_north_0060": ["LNK0060"],
        "decam_north_0032": ["LNK0032"],
        "decam_north_0018": ["LNK0018"],
        "decam_north_0056": ["LNK0055"],
        "decam_north_0057": ["LNK0056"],
        "decam_known_answer_0002": ["LNK0003"],
        "decam_north_0024": ["DECam north #29", "LNK0029"],
        "decam_north_0029": ["DECam north #27", "LNK0027"],
    }

    # Map dwarf planet catalogue matches
    dwarf_by_cn = {spec["catalogueMatch"]: spec["id"] for spec in DWARF_SPECS if spec.get("catalogueMatch")}

    # Deduplicate connected components across cross_dataset_matches and same_dataset_other_names
    parent = {r["catalogue_name"]: r["catalogue_name"] for r in s1_rows}

    def find(x: str) -> str:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: str, b: str) -> None:
        if a in parent and b in parent:
            ra, rb = find(a), find(b)
            if ra != rb:
                parent[ra] = rb

    for r in s1_rows:
        cn = r["catalogue_name"]
        for col in ("cross_dataset_matches", "same_dataset_other_names"):
            if r[col]:
                for m in r[col].split(","):
                    m = m.strip()
                    if m:
                        union(cn, m)

    comps: dict[str, list[dict[str, str]]] = {}
    for r in s1_rows:
        comps.setdefault(find(r["catalogue_name"]), []).append(r)

    # Choose canonical representative for each distinct physical object
    def score_row(r: dict[str, str]) -> tuple:
        has_orb = 1 if r["a_au"] else 0
        is_l2 = 2 if r["is_new_l2"] == "True" else (1 if r["evidence_level"] == "L2" else 0)
        is_l1 = 1 if r["evidence_level"] == "L1" else 0
        has_fmg = 1 if r["fmg_name"] else 0
        joint = 1 if r["orbit_basis"] == "joint_with_indep_archive" else 0
        audit_ok = 1 if r["audit_rule1_kept"] != "False" else 0
        has_dyn = 1 if r["dyn_class"] else 0
        ndet = ffloat(r["n_detections_union"]) or 0.0
        arc = ffloat(r["arc_yr"]) or 0.0
        return (has_orb, is_l2, is_l1, has_fmg, joint, audit_ok, has_dyn, ndet, arc)

    tnos = []
    oop_errors = []
    skipped_no_orbit = 0

    for comp in comps.values():
        comp_sorted = sorted(comp, key=score_row, reverse=True)
        r = comp_sorted[0]
        if not r["a_au"]:
            skipped_no_orbit += 1
            continue

        cn = r["catalogue_name"]
        other_cns = [x["catalogue_name"] for x in comp_sorted[1:]]
        # Merge datasets & regions across duplicates
        all_datasets = sorted(set(x["data_set"] for x in comp if x["data_set"]))
        all_regions = sorted(set(
            reg.strip()
            for x in comp
            for reg in (x["regions"] or x["region"] or "").split(",")
            if reg.strip()
        ))
        # Check if any duplicate matches a dwarf planet
        dwarf_match = None
        for x in comp:
            if x["catalogue_name"] in dwarf_by_cn:
                dwarf_match = dwarf_by_cn[x["catalogue_name"]]
                break

        o = c120.get(cn, {})
        n = n120.get(cn, {})
        s2 = s2_map.get(cn, {})

        # Objects confirmed in independent archives: the joint fit, complete. Elements at full
        # precision from 120_new_objects (a, e, i, node, argument of perihelion); epoch, position
        # at the epoch and mean anomaly of the same fit from Table S1. (Until 22 Dec 2026 the node,
        # the argument of perihelion, the epoch and the position were those of the linking orbit.)
        use_joint = r["orbit_basis"] == "joint_with_indep_archive"

        if use_joint:
            assert n, f"No joint orbit in 120_new_objects for {cn}"
            a = float(n["a_au"])
            e_val = float(n["e"])
            inc = float(n["i_deg"])
            node = float(n["node_deg"])
            argp = float(n["argp_deg"])
            r_bary = ffloat(n.get("r_bary_au")) or ffloat(r.get("r_bary_au"))
            # Table S1 and 120_new_objects must describe the same fit
            assert abs(float(n["orbit_epoch_mjd_tdb"]) - float(r["epoch_mjd_tdb"])) < 1e-3, f"Epoch mismatch for {cn}"
            assert abs((node - float(r["node_deg"]) + 180.0) % 360.0 - 180.0) < 2e-5, f"Node mismatch for {cn}"
            assert abs((argp - float(r["argp_deg"]) + 180.0) % 360.0 - 180.0) < 2e-5, f"Argument of perihelion mismatch for {cn}"
        else:
            a = ffloat(o.get("a_au"))
            if a is None or a <= 0:
                a = ffloat(o.get("pub_a_au")) or ffloat(r.get("a_au"))
            e_val = ffloat(o.get("e"))
            if e_val is None:
                e_val = ffloat(r.get("e"))
            inc = ffloat(o.get("i_deg"))
            if inc is None:
                inc = ffloat(r.get("i_deg"))
            node = ffloat(o.get("node_deg"))
            argp = ffloat(o.get("argp_deg"))
            r_bary = ffloat(o.get("r_bary_au")) or ffloat(r.get("r_bary_au"))

        assert a is not None and a > 0 and e_val is not None and e_val < 1.0, f"Invalid orbit for {cn}: a={a}, e={e_val}"
        assert inc is not None and node is not None and argp is not None, f"Missing angles for {cn}"

        # Recover exact Mean Anomaly at epoch from barycentric (ra_epoch_deg, dec_epoch_deg)
        # Table S1 gives, for every row, the position on the listed orbit at its epoch. (The position
        # in 120_catalogue_objects is that of the linker's own fit, which differs from the listed
        # orbit by up to 51 arcsec for poorly constrained links; it is used only as a fallback.)
        ra_ep = ffloat(r.get("ra_epoch_deg"))
        dec_ep = ffloat(r.get("dec_epoch_deg"))
        mjd_ep = ffloat(n.get("orbit_epoch_mjd_tdb")) if use_joint else ffloat(r.get("epoch_mjd_tdb"))
        from_s1 = ra_ep is not None and dec_ep is not None and mjd_ep is not None
        if not from_s1:
            ra_ep = ffloat(o.get("ra_epoch_deg"))
            dec_ep = ffloat(o.get("dec_epoch_deg"))
            mjd_ep = ffloat(o.get("epoch_mjd_tdb"))
        if ra_ep is None or dec_ep is None or mjd_ep is None:
            if cn in link_radec:
                ra_ep, dec_ep, mjd_ep = link_radec[cn]
            else:
                # Try any other row in the same component
                for alt in comp_sorted[1:]:
                    ao = c120.get(alt["catalogue_name"], {})
                    if ffloat(ao.get("ra_epoch_deg")) is not None and ffloat(ao.get("epoch_mjd_tdb")) is not None:
                        ra_ep = float(ao["ra_epoch_deg"])
                        dec_ep = float(ao["dec_epoch_deg"])
                        mjd_ep = float(ao["epoch_mjd_tdb"])
                        break

        assert ra_ep is not None and dec_ep is not None and mjd_ep is not None, f"Missing epoch sky pos for {cn}"

        u_ecl = eq_to_ecl(ra_ep, dec_ep)
        P, Q, W = perifocal_basis(inc, node, argp)
        oop_deg = math.degrees(math.asin(max(-1.0, min(1.0, abs(dot(u_ecl, W))))))
        oop_errors.append((oop_deg, cn))

        nu_rad = math.atan2(dot(u_ecl, Q), dot(u_ecl, P))
        M_ep = nu_to_M_deg(nu_rad, e_val)
        if from_s1 and ffloat(r.get("mean_anomaly_deg")) is not None:
            # the position must lie on the orbit, and give the mean anomaly of Table S1
            assert oop_deg < 1e-4, f"Position of {cn} is {oop_deg * 3600:.1f} arcsec off its orbit plane"
            dM = (M_ep - float(r["mean_anomaly_deg"]) + 180.0) % 360.0 - 180.0
            assert abs(dM) < 1e-2, f"Mean anomaly of {cn} differs from Table S1 by {dM:.5f} deg"
        M0 = propagate_M(M_ep, a, mjd_ep, MJD_J2000, mu=MU_BARY)

        # Discovery status bucket (used for default color mode & filters)
        ev = r["evidence_level"].strip()
        cat = r["category_catalogue"].strip()
        # Buckets follow the manuscript: the 126 L2 objects of this work are split by
        # report class (N: reported nowhere before, T: first orbit of reported isolated
        # tracklets, O: also in a candidate list of another search); the seven candidates
        # of Paper I (Giorgi 2026) are kept apart and are not counted as new.
        if r["is_new_l2"] == "True":
            status = L2_STATUS_BY_REPORT_CLASS[r["report_class"].strip()]
        elif cat in ("giorgi2026_candidate", "giorgi2026_validation_object"):
            status = "paper1"
        elif ev == "L1":
            status = "l1"
        elif cat == "known":
            status = "known"
        elif cat == "other_search":
            status = "other_search"
        else:
            status = "itf_unmatched"

        # Coarse dynamical class bucket for clean coloring
        raw_dyn = r["dyn_class"].strip()
        dyn_note = ""
        q_s1 = ffloat(r.get("q_au"))
        if raw_dyn == "Scattering" and q_s1 is not None and q_s1 > 45.0:
            # Table 4 of the manuscript: perihelion beyond 45 au, listed as Detached with a
            # dagger; the fixed 10-Myr classification rule gives "scattering".
            raw_dyn = "Detached"
            dyn_note = DETACHED_DAGGER_NOTE
        if raw_dyn.startswith("Resonant"):
            dyn_group = "Resonant"
        elif raw_dyn in ("Cold Classical", "Hot Classical", "Detached", "Scattering"):
            dyn_group = raw_dyn
        elif raw_dyn:
            dyn_group = "Unconstrained"
        else:
            dyn_group = "Unclassified"

        mpc = r["mpc_designation"].strip() or r["post_link_designation"].strip()
        fmg = r["fmg_name"].strip()

        # Collect Paper 1 (D:\Drive\projects\exoplanets) aliases across all members of this component
        aliases: list[str] = []
        exo1_s4_row: dict[str, str] | None = None
        for member in comp_sorted:
            for pid in first_paper_ids.get(member["catalogue_name"], []):
                if pid not in aliases:
                    aliases.append(pid)
                if pid in exo1_table_s4:
                    exo1_s4_row = exo1_table_s4[pid]
                    lid = exo1_s4_row.get("link_id", "").strip()
                    if lid and lid not in aliases:
                        aliases.append(lid)
                for ex in exo1_extra_aliases.get(pid, []):
                    if ex not in aliases:
                        aliases.append(ex)

        # Put informal name "Enyo" first in aliases & feature it in display label
        is_enyo = "Enyo" in aliases
        if is_enyo:
            aliases = ["Enyo"] + [a for a in aliases if a != "Enyo"]

        # Human-friendly display label
        if is_enyo and fmg:
            label = f"{fmg} (Enyo)"
        elif fmg and mpc:
            label = f"{fmg} ({mpc})"
        elif fmg:
            label = fmg
        elif mpc:
            label = mpc
        elif exo1_s4_row:
            label = f"{cn} ({exo1_s4_row['object_id']})"
        else:
            label = cn

        # Enrich Paper 1 (Giorgi 2026) objects with Table S4 dynamical class if missing in S1
        if not raw_dyn and exo1_s4_row and exo1_s4_row.get("dynamical_class"):
            s4_dyn = exo1_s4_row["dynamical_class"].strip()
            if s4_dyn.startswith("Resonant"):
                raw_dyn = s4_dyn.replace("Resonant ", "Resonant (") + ")" if "(" not in s4_dyn else s4_dyn
                dyn_group = "Resonant"
            elif s4_dyn.startswith("Main Classical"):
                raw_dyn = "Hot Classical" if inc >= 5.0 else "Cold Classical"
                dyn_group = raw_dyn
            elif s4_dyn == "Detached":
                raw_dyn = "Detached"
                dyn_group = "Detached"

        audit_ok = r["audit_rule1_kept"].strip() != "False"

        q_val = a * (1.0 - e_val)
        Q_val = a * (1.0 + e_val)

        # Compact object dict — omit empty optional keys to keep JSON lean!
        item: dict[str, Any] = {
            "id": cn,
            "lbl": label,
            "st": status,
            "ds": r["data_set"].strip(),
            "cat": cat,
            "dg": dyn_group,
            "ok": audit_ok,
            # Exact J2000 osculating orbital elements (barycentric ecliptic)
            "a": round(a, 4),
            "e": round(e_val, 5),
            "i": round(inc, 4),
            "om": round(node, 4),
            "w": round(argp, 4),
            "M0": round(M0, 4),
            "q": round(q_val, 3),
            "Q": round(Q_val, 2),
        }

        # Optional enriched fields (only set when populated)
        if fmg:
            item["fmg"] = fmg
        if mpc:
            item["mpc"] = mpc
        if ev:
            item["ev"] = ev
        if raw_dyn:
            item["dyn"] = raw_dyn
        if dyn_note:
            item["dynNote"] = dyn_note
        if r["report_class"].strip():
            item["rc"] = r["report_class"].strip()
        if r["region"].strip():
            item["reg"] = r["region"].strip()
        if len(all_datasets) > 1:
            item["dsAll"] = all_datasets
        if len(all_regions) > 1:
            item["regAll"] = all_regions
        if other_cns:
            item["altIds"] = other_cns
        if aliases:
            item["aliases"] = aliases
        if r["other_search_id"].strip():
            item["osId"] = r["other_search_id"].strip()
        if r["unlinked_tracklet"].strip():
            item["itf"] = r["unlinked_tracklet"].strip()
        if r["orbit_basis"].strip():
            item["ob"] = r["orbit_basis"].strip()

        hv = ffloat(r.get("H_V"))
        if hv is not None:
            item["H"] = round(hv, 2)
        hve = ffloat(r.get("H_V_err"))
        if hve is not None:
            item["He"] = round(hve, 2)
        mag_r = ffloat(r.get("mag_r_est"))
        if mag_r is not None:
            item["mr"] = round(mag_r, 2)

        ae = ffloat(r.get("a_err_au"))
        if ae is not None:
            item["ae"] = round(ae, 4) if ae < 10 else round(ae, 1)
        ee = ffloat(r.get("e_err"))
        if ee is not None:
            item["ee"] = round(ee, 5)
        ie = ffloat(r.get("i_err_deg"))
        if ie is not None:
            item["ie"] = round(ie, 4)
        qe = ffloat(r.get("q_err_au"))
        if qe is not None:
            item["qe"] = round(qe, 3)

        nd = fint(r.get("n_detections_union"))
        if nd is not None:
            item["nd"] = nd
        nn = fint(r.get("n_nights"))
        if nn is not None:
            item["nn"] = nn
        ns = fint(r.get("n_seasons"))
        if ns is not None:
            item["ns"] = ns
        arc = ffloat(r.get("arc_yr"))
        if arc is not None:
            item["arc"] = round(arc, 2)
        rms = ffloat(r.get("rms_arcsec"))
        if rms is not None:
            item["rms"] = round(rms, 3)

        gr = ffloat(r.get("g_minus_r"))
        if gr is not None:
            item["gr"] = round(gr, 3)
        ri = ffloat(r.get("r_minus_i"))
        if ri is not None:
            item["ri"] = round(ri, 3)
        rz = ffloat(r.get("r_minus_z"))
        if rz is not None:
            item["rz"] = round(rz, 3)

        dm = ffloat(r.get("D_med_km"))
        if dm is not None:
            item["D"] = round(dm, 1)
            d16 = ffloat(r.get("D_p16_km"))
            d84 = ffloat(r.get("D_p84_km"))
            if d16 is not None and d84 is not None:
                item["D16"] = round(d16, 1)
                item["D84"] = round(d84, 1)

        ree_row = next((ree[x["catalogue_name"]] for x in comp_sorted
                        if ffloat(ree[x["catalogue_name"]].get("ree_mass_kg_med")) is not None), None)
        if ree_row:
            item["reeM"] = [float(f"{float(ree_row[k]):.2g}")
                            for k in ("ree_mass_kg_med", "ree_mass_kg_p16", "ree_mass_kg_p84")]
            item["reeB"] = ree_row["size_basis"]

        sc = next((surface[x["catalogue_name"]] for x in comp_sorted if x["catalogue_name"] in surface), None)
        if sc:
            triple = lambda k, nd: [round(float(sc[f"{k}_{s}"]), nd) for s in ("pct", "p16", "p84")]
            item["comp"] = {
                "basis": sc["basis"],
                "types": [round(float(sc[k]), 2) for k in ("p_bowl", "p_double_dip", "p_cliff")],
                "mix": [triple(k, 0) for k in ("silicates", "organics", "ices")],
                "el": [triple(k, 1) for k in comp_elements],
            }
            if sc["colours_used"]:
                item["comp"]["colours"] = sc["colours_used"].split(";")
            if ffloat(sc["family_fit_p"]) is not None and float(sc["family_fit_p"]) < 0.003:
                item["comp"]["odd"] = 1

        if s2:
            if s2.get("indep_archives", "").strip():
                item["arch"] = s2["indep_archives"].strip()
            p400 = ffloat(s2.get("P_D_ge_400km"))
            if p400 is not None and p400 > 0:
                item["p400"] = round(p400, 3)
        elif exo1_s4_row:
            if exo1_s4_row.get("archives", "").strip():
                item["arch"] = exo1_s4_row["archives"].strip()
            p400 = ffloat(exo1_s4_row.get("p_gt_400km"))
            if p400 is not None and p400 > 0:
                item["p400"] = round(p400, 3)
            if item.get("arc") is None:
                arc_s4 = ffloat(exo1_s4_row.get("arc_years"))
                if arc_s4 is not None:
                    item["arc"] = round(arc_s4, 2)

        if dwarf_match:
            item["dw"] = dwarf_match

        note = r["note"].strip()
        if note:
            item["note"] = note

        tnos.append(item)

    # Sort so notable L2 discoveries come first, then L1, then known (good draw order & search ranking)
    st_rank = {"l2_n": 0, "l2_t": 1, "l2_o": 2, "paper1": 3, "l1": 4, "known": 5, "other_search": 6, "itf_unmatched": 7}
    tnos.sort(key=lambda x: (st_rank.get(x["st"], 9), x.get("H", 99.0), x["id"]))

    oop_errors.sort(reverse=True)
    print(f"TNOs exported: {len(tnos)} (skipped {skipped_no_orbit} without orbits)")
    print(f"  Max out-of-plane error: {oop_errors[0][0]:.5f} deg ({oop_errors[0][1]})")
    print(f"  Median out-of-plane error: {oop_errors[len(oop_errors)//2][0]:.5f} deg")
    status_counts: dict[str, int] = {}
    audit_fail = 0
    for t in tnos:
        status_counts[t["st"]] = status_counts.get(t["st"], 0) + 1
        if not t["ok"]:
            audit_fail += 1
    print(f"  Status counts: {status_counts}")
    print(f"  Audit Rule 1 failed (hidden by default): {audit_fail}")

    paper = paper_counts(s1_rows)
    print(f"  Catalogue counts as in the manuscript: {paper}")

    return {
        "meta": {
            "catalogueVersion": "1.0",
            "frozenDate": "2026-12-13",
            "epochMjd": MJD_J2000,
            "totalEntries": len(s1_rows),
            "distinctWithOrbits": len(tnos),
            "auditFailedCount": audit_fail,
            "statusCounts": status_counts,
            "paper": paper,
            "ree": {"pContains": ree_p, "ppm": ree_med, "ppm16": ree_lo, "ppm84": ree_hi},
            "compElements": comp_elements,
            "source": "Giorgi (2026), catalogue of trans-Neptunian objects from NSC DR2, DECaPS2, HSC-SSP PDR3 Wide and Mosaic3 (Table S1, version 1.0)",
        },
        "tnos": tnos,
    }


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    # --tnos-only rebuilds tnos.json from the catalogue tables and leaves planets.json and
    # dwarfs.json (fetched from the JPL Small-Body Database) as they are.
    tnos_only = "--tnos-only" in sys.argv[1:]
    if not tnos_only:
        print("1) Writing planets.json...")
        planets = build_planets()
        (OUT_DIR / "planets.json").write_text(json.dumps(planets, separators=(",", ":")), encoding="utf-8")

        print("2) Fetching & writing dwarfs.json (15 dwarf planets via JPL SBDB)...")
        dwarfs = build_dwarfs()
        (OUT_DIR / "dwarfs.json").write_text(json.dumps(dwarfs, separators=(",", ":")), encoding="utf-8")

    print("3) Compiling & writing tnos.json...")
    tnos = build_tnos()
    (OUT_DIR / "tnos.json").write_text(json.dumps(tnos, separators=(",", ":")), encoding="utf-8")

    for fn in (("tnos.json",) if tnos_only else ("planets.json", "dwarfs.json", "tnos.json")):
        sz = (OUT_DIR / fn).stat().st_size
        print(f"  -> {fn}: {sz / 1024:.1f} KB")


if __name__ == "__main__":
    main()
