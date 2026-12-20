#!/usr/bin/env python3
"""
Build public/data/satellites.json for the major natural satellites of the
major planets using NASA/JPL Horizons API J2000 Ecliptic elements (at epoch
2026-12-18 00:00 TDB = MJD 61392.0) paired with JPL SSD mean orbital periods
and physical metadata.
"""

from __future__ import annotations

import json
import math
import urllib.request
from pathlib import Path
from typing import Any

OUT_PATH = Path(r"D:\Drive\projects\solarsystem\public\data\satellites.json")
EPOCH_MJD = 61392.0  # 2026-12-18 00:00 TDB (matches app MJD_TODAY)
EPOCH_STR = "2026-12-18 00:00"
STOP_STR = "2026-12-19 00:00"
EPS_J2000_RAD = math.radians(23.43929111111111)

# Positive rotation poles (right-hand rule spin axis) in J2000 ICRF (RA, Dec deg)
# Derived from IAU WGCCRE 2015 (Archinal et al. 2018); Uranus flipped 180 deg to match prograde regular moons.
PLANET_SPIN_POLES: dict[str, tuple[float, float]] = {
    "mercury": (281.010, 61.450),
    "venus": (92.760, -67.160),
    "earth": (0.000, 90.000),
    "mars": (317.681, 52.887),
    "jupiter": (268.057, 64.495),
    "saturn": (40.589, 83.537),
    "uranus": (77.311, 15.175),
    "neptune": (299.360, 43.460),
}

# Curated major natural satellites across all 6 moon-bearing major planets (29 moons):
# All 18 planetary-mass (hydrostatic equilibrium) moons of the major planets,
# both Martian moons, plus major inner and irregular outer satellites.
SATELLITE_SPECS: list[dict[str, Any]] = [
    # Earth (1)
    {
        "id": "moon", "name": "Moon", "designation": "Earth I", "planetId": "earth",
        "horizonsId": 301, "centerId": 399, "group": "Major Regular", "rounded": True,
        "radiusKm": 1737.4, "periodDays": 27.321661, "meanAKm": 384400.0, "meanE": 0.0549,
        "discovered": None, "discoverer": "Prehistoric",
        "color": "#cbd5e1", "orbitColor": "#94a3b8",
        "description": "Earth's only natural satellite and the fifth-largest moon in the Solar System; its unusually high mass ratio stabilizes Earth's axial tilt.",
    },
    # Mars (2)
    {
        "id": "phobos", "name": "Phobos", "designation": "Mars I", "planetId": "mars",
        "horizonsId": 401, "centerId": 499, "group": "Inner Regular", "rounded": False,
        "radiusKm": 11.27, "periodDays": 0.318910, "meanAKm": 9376.0, "meanE": 0.0151,
        "discovered": 1877, "discoverer": "Asaph Hall",
        "color": "#a89888", "orbitColor": "#fb923c",
        "description": "Innermost Martian moon orbiting below synchronous altitude faster than Mars rotates, slowly spiraling inward toward tidal disruption.",
    },
    {
        "id": "deimos", "name": "Deimos", "designation": "Mars II", "planetId": "mars",
        "horizonsId": 402, "centerId": 499, "group": "Inner Regular", "rounded": False,
        "radiusKm": 6.2, "periodDays": 1.262441, "meanAKm": 23463.2, "meanE": 0.00033,
        "discovered": 1877, "discoverer": "Asaph Hall",
        "color": "#b8a99a", "orbitColor": "#fdba74",
        "description": "Small, smooth-regolith outer moon of Mars on a nearly circular equatorial orbit.",
    },
    # Jupiter (7)
    {
        "id": "amalthea", "name": "Amalthea", "designation": "Jupiter V", "planetId": "jupiter",
        "horizonsId": 505, "centerId": 599, "group": "Inner Regular", "rounded": False,
        "radiusKm": 83.5, "periodDays": 0.498179, "meanAKm": 181366.0, "meanE": 0.00319,
        "discovered": 1892, "discoverer": "Edward E. Barnard",
        "color": "#c96f53", "orbitColor": "#f59e0b",
        "description": "Largest of Jupiter's inner moons, a porous reddish rubble pile feeding Jupiter's gossamer ring.",
    },
    {
        "id": "io", "name": "Io", "designation": "Jupiter I", "planetId": "jupiter",
        "horizonsId": 501, "centerId": 599, "group": "Galilean", "rounded": True,
        "radiusKm": 1821.6, "periodDays": 1.769138, "meanAKm": 421700.0, "meanE": 0.0041,
        "discovered": 1610, "discoverer": "Galileo Galilei",
        "color": "#f4d35e", "orbitColor": "#fbbf24",
        "description": "Innermost Galilean moon and the most volcanically active body in the Solar System, heated by tidal flexing in the 1:2:4 Laplace resonance.",
    },
    {
        "id": "europa", "name": "Europa", "designation": "Jupiter II", "planetId": "jupiter",
        "horizonsId": 502, "centerId": 599, "group": "Galilean", "rounded": True,
        "radiusKm": 1560.8, "periodDays": 3.551181, "meanAKm": 671034.0, "meanE": 0.009,
        "discovered": 1610, "discoverer": "Galileo Galilei",
        "color": "#e2d4be", "orbitColor": "#f59e0b",
        "description": "Ice-crusted Galilean world harboring a global subsurface saltwater ocean warmed by Jovian tidal heating.",
    },
    {
        "id": "ganymede", "name": "Ganymede", "designation": "Jupiter III", "planetId": "jupiter",
        "horizonsId": 503, "centerId": 599, "group": "Galilean", "rounded": True,
        "radiusKm": 2634.1, "periodDays": 7.154553, "meanAKm": 1070412.0, "meanE": 0.0013,
        "discovered": 1610, "discoverer": "Galileo Galilei",
        "color": "#b8ad9e", "orbitColor": "#d97706",
        "description": "Largest moon in the Solar System (larger than Mercury) and the only known satellite with an intrinsic dipolar magnetic field.",
    },
    {
        "id": "callisto", "name": "Callisto", "designation": "Jupiter IV", "planetId": "jupiter",
        "horizonsId": 504, "centerId": 599, "group": "Galilean", "rounded": True,
        "radiusKm": 2410.3, "periodDays": 16.689018, "meanAKm": 1882709.0, "meanE": 0.0074,
        "discovered": 1610, "discoverer": "Galileo Galilei",
        "color": "#8b8378", "orbitColor": "#b45309",
        "description": "Outermost Galilean moon with the most heavily cratered ancient icy surface in the Solar System, orbiting outside Jupiter's main radiation belts.",
    },
    {
        "id": "himalia", "name": "Himalia", "designation": "Jupiter VI", "planetId": "jupiter",
        "horizonsId": 506, "centerId": 599, "group": "Irregular (Prograde)", "rounded": False,
        "radiusKm": 69.8, "periodDays": 250.56, "meanAKm": 11461000.0, "meanE": 0.1623,
        "discovered": 1904, "discoverer": "Charles D. Perrine",
        "color": "#9ca3af", "orbitColor": "#fbbf24",
        "description": "Largest irregular satellite of Jupiter and namesake of the prograde Himalia collisional group orbiting near 11.5 million km.",
    },
    {
        "id": "pasiphae", "name": "Pasiphae", "designation": "Jupiter VIII", "planetId": "jupiter",
        "horizonsId": 508, "centerId": 599, "group": "Irregular (Retrograde)", "rounded": False,
        "radiusKm": 28.9, "periodDays": 743.63, "meanAKm": 23624000.0, "meanE": 0.409,
        "discovered": 1908, "discoverer": "Philibert J. Melotte",
        "color": "#94a3b8", "orbitColor": "#f472b6",
        "description": "Largest retrograde irregular moon of Jupiter, orbiting on a wide, highly eccentric captured trajectory 23.6 million km from Jupiter.",
    },
    # Saturn (9)
    {
        "id": "mimas", "name": "Mimas", "designation": "Saturn I", "planetId": "saturn",
        "horizonsId": 601, "centerId": 699, "group": "Major Regular", "rounded": True,
        "radiusKm": 198.2, "periodDays": 0.942422, "meanAKm": 185539.0, "meanE": 0.0196,
        "discovered": 1789, "discoverer": "William Herschel",
        "color": "#d4d8df", "orbitColor": "#eab308",
        "description": "Smallest known astronomical body rounded by self-gravity; its 2:1 orbital resonance clears the Cassini Division in Saturn's rings.",
    },
    {
        "id": "enceladus", "name": "Enceladus", "designation": "Saturn II", "planetId": "saturn",
        "horizonsId": 602, "centerId": 699, "group": "Major Regular", "rounded": True,
        "radiusKm": 252.1, "periodDays": 1.370218, "meanAKm": 237948.0, "meanE": 0.0047,
        "discovered": 1789, "discoverer": "William Herschel",
        "color": "#f1f5f9", "orbitColor": "#fde047",
        "description": "Bright, fresh-ice moon venting hydrothermal water plumes from its south polar tiger stripes, feeding Saturn's E ring.",
    },
    {
        "id": "tethys", "name": "Tethys", "designation": "Saturn III", "planetId": "saturn",
        "horizonsId": 603, "centerId": 699, "group": "Major Regular", "rounded": True,
        "radiusKm": 531.1, "periodDays": 1.887802, "meanAKm": 294619.0, "meanE": 0.0001,
        "discovered": 1684, "discoverer": "Giovanni D. Cassini",
        "color": "#e2e8f0", "orbitColor": "#eab308",
        "description": "Low-density, nearly pure water-ice moon marked by the giant Odysseus impact basin and the 2,000 km Ithaca Chasma canyon.",
    },
    {
        "id": "dione", "name": "Dione", "designation": "Saturn IV", "planetId": "saturn",
        "horizonsId": 604, "centerId": 699, "group": "Major Regular", "rounded": True,
        "radiusKm": 561.4, "periodDays": 2.736915, "meanAKm": 377396.0, "meanE": 0.0022,
        "discovered": 1684, "discoverer": "Giovanni D. Cassini",
        "color": "#d8dee6", "orbitColor": "#eab308",
        "description": "Dense icy Saturnian moon scarred by bright tectonic ice cliffs on its trailing hemisphere, sharing its orbit with Trojans Helene and Polydeuces.",
    },
    {
        "id": "rhea", "name": "Rhea", "designation": "Saturn V", "planetId": "saturn",
        "horizonsId": 605, "centerId": 699, "group": "Major Regular", "rounded": True,
        "radiusKm": 763.8, "periodDays": 4.518212, "meanAKm": 527108.0, "meanE": 0.00126,
        "discovered": 1672, "discoverer": "Giovanni D. Cassini",
        "color": "#cfd6df", "orbitColor": "#eab308",
        "description": "Second-largest moon of Saturn, an ancient heavily cratered icy world with bright wispy fracture terrains.",
    },
    {
        "id": "titan", "name": "Titan", "designation": "Saturn VI", "planetId": "saturn",
        "horizonsId": 606, "centerId": 699, "group": "Major Regular", "rounded": True,
        "radiusKm": 2574.7, "periodDays": 15.945421, "meanAKm": 1221870.0, "meanE": 0.0288,
        "discovered": 1655, "discoverer": "Christiaan Huygens",
        "color": "#e4a84e", "orbitColor": "#f59e0b",
        "description": "Saturn's largest moon and the only satellite with a dense nitrogen atmosphere and surface seas of liquid methane and ethane.",
    },
    {
        "id": "hyperion", "name": "Hyperion", "designation": "Saturn VII", "planetId": "saturn",
        "horizonsId": 607, "centerId": 699, "group": "Outer Regular", "rounded": False,
        "radiusKm": 135.0, "periodDays": 21.276609, "meanAKm": 1481010.0, "meanE": 0.123,
        "discovered": 1848, "discoverer": "Bond & Lassell",
        "color": "#c5b59d", "orbitColor": "#ca8a04",
        "description": "Sponge-like, low-density irregular-shaped moon locked in a 4:3 resonance with Titan that drives chaotic tumbling rotation.",
    },
    {
        "id": "iapetus", "name": "Iapetus", "designation": "Saturn VIII", "planetId": "saturn",
        "horizonsId": 608, "centerId": 699, "group": "Major Regular", "rounded": True,
        "radiusKm": 734.5, "periodDays": 79.3215, "meanAKm": 3560820.0, "meanE": 0.0286,
        "discovered": 1671, "discoverer": "Giovanni D. Cassini",
        "color": "#c9c2b8", "orbitColor": "#eab308",
        "description": "Two-toned icy moon with a 20 km equatorial ridge, orbiting far from Saturn on a plane tilted 15.5° to Saturn's rings.",
    },
    {
        "id": "phoebe", "name": "Phoebe", "designation": "Saturn IX", "planetId": "saturn",
        "horizonsId": 609, "centerId": 699, "group": "Irregular (Retrograde)", "rounded": False,
        "radiusKm": 106.5, "periodDays": 550.31, "meanAKm": 12947780.0, "meanE": 0.1635,
        "discovered": 1899, "discoverer": "William H. Pickering",
        "color": "#7c756d", "orbitColor": "#f472b6",
        "description": "Dark retrograde outer moon of Saturn, widely considered a captured Kuiper Belt object that coats Iapetus's leading face in dark dust.",
    },
    # Uranus (7)
    {
        "id": "puck", "name": "Puck", "designation": "Uranus XV", "planetId": "uranus",
        "horizonsId": 715, "centerId": 799, "group": "Inner Regular", "rounded": False,
        "radiusKm": 81.0, "periodDays": 0.761833, "meanAKm": 86004.0, "meanE": 0.00012,
        "discovered": 1985, "discoverer": "Voyager 2",
        "color": "#9cb0ba", "orbitColor": "#67e8f9",
        "description": "Largest of Uranus's inner moons, orbiting between the planetary ring system and Miranda in Uranus's 98°-tilted equatorial plane.",
    },
    {
        "id": "miranda", "name": "Miranda", "designation": "Uranus V", "planetId": "uranus",
        "horizonsId": 705, "centerId": 799, "group": "Major Regular", "rounded": True,
        "radiusKm": 235.8, "periodDays": 1.413479, "meanAKm": 129390.0, "meanE": 0.0013,
        "discovered": 1948, "discoverer": "Gerard P. Kuiper",
        "color": "#cbd5e1", "orbitColor": "#22d3ee",
        "description": "Innermost of Uranus's five major moons, displaying extreme patchy coronae and the 20 km Verona Rupes ice cliff.",
    },
    {
        "id": "ariel", "name": "Ariel", "designation": "Uranus I", "planetId": "uranus",
        "horizonsId": 701, "centerId": 799, "group": "Major Regular", "rounded": True,
        "radiusKm": 578.9, "periodDays": 2.520379, "meanAKm": 191020.0, "meanE": 0.0012,
        "discovered": 1851, "discoverer": "William Lassell",
        "color": "#d6e2ea", "orbitColor": "#22d3ee",
        "description": "Brightest and geologically youngest of Uranus's major moons, crisscrossed by deep graben canyons and smooth cryovolcanic plains.",
    },
    {
        "id": "umbriel", "name": "Umbriel", "designation": "Uranus II", "planetId": "uranus",
        "horizonsId": 702, "centerId": 799, "group": "Major Regular", "rounded": True,
        "radiusKm": 584.7, "periodDays": 4.144177, "meanAKm": 266000.0, "meanE": 0.0039,
        "discovered": 1851, "discoverer": "William Lassell",
        "color": "#7f8c96", "orbitColor": "#06b6d4",
        "description": "Darkest of the five major Uranian moons, preserving an ancient heavily cratered surface with little resurfacing.",
    },
    {
        "id": "titania", "name": "Titania", "designation": "Uranus III", "planetId": "uranus",
        "horizonsId": 703, "centerId": 799, "group": "Major Regular", "rounded": True,
        "radiusKm": 788.4, "periodDays": 8.705872, "meanAKm": 435910.0, "meanE": 0.0011,
        "discovered": 1787, "discoverer": "William Herschel",
        "color": "#c9cfd6", "orbitColor": "#22d3ee",
        "description": "Largest moon of Uranus and eighth-largest in the Solar System, composed of roughly equal parts water ice and rock.",
    },
    {
        "id": "oberon", "name": "Oberon", "designation": "Uranus IV", "planetId": "uranus",
        "horizonsId": 704, "centerId": 799, "group": "Major Regular", "rounded": True,
        "radiusKm": 761.4, "periodDays": 13.463234, "meanAKm": 583520.0, "meanE": 0.0014,
        "discovered": 1787, "discoverer": "William Herschel",
        "color": "#b8b3b0", "orbitColor": "#0891b2",
        "description": "Outermost major moon of Uranus, heavily cratered with dark carbonaceous deposits on crater floors.",
    },
    {
        "id": "sycorax", "name": "Sycorax", "designation": "Uranus XVII", "planetId": "uranus",
        "horizonsId": 717, "centerId": 799, "group": "Irregular (Retrograde)", "rounded": False,
        "radiusKm": 78.5, "periodDays": 1288.38, "meanAKm": 12179000.0, "meanE": 0.5224,
        "discovered": 1997, "discoverer": "Gladman et al.",
        "color": "#c08474", "orbitColor": "#f472b6",
        "description": "Largest irregular moon of Uranus, a reddish captured outer-Solar-System body on a distant eccentric retrograde orbit.",
    },
    # Neptune (3)
    {
        "id": "proteus", "name": "Proteus", "designation": "Neptune VIII", "planetId": "neptune",
        "horizonsId": 808, "centerId": 899, "group": "Inner Regular", "rounded": False,
        "radiusKm": 210.0, "periodDays": 1.122315, "meanAKm": 117647.0, "meanE": 0.00053,
        "discovered": 1989, "discoverer": "Voyager 2",
        "color": "#7b8492", "orbitColor": "#60a5fa",
        "description": "Second-largest moon of Neptune and the largest known irregularly shaped (non-spherical) icy satellite.",
    },
    {
        "id": "triton", "name": "Triton", "designation": "Neptune I", "planetId": "neptune",
        "horizonsId": 801, "centerId": 899, "group": "Major Irregular (Retrograde)", "rounded": True,
        "radiusKm": 1353.4, "periodDays": 5.876854, "meanAKm": 354759.0, "meanE": 0.000016,
        "discovered": 1846, "discoverer": "William Lassell",
        "color": "#e6d5cc", "orbitColor": "#f472b6",
        "description": "Neptune's largest moon and the only large moon in a retrograde orbit — a captured Kuiper Belt dwarf-planet sibling with active nitrogen geysers.",
    },
    {
        "id": "nereid", "name": "Nereid", "designation": "Neptune II", "planetId": "neptune",
        "horizonsId": 802, "centerId": 899, "group": "Irregular (Prograde)", "rounded": False,
        "radiusKm": 178.5, "periodDays": 360.1362, "meanAKm": 5513818.0, "meanE": 0.7507,
        "discovered": 1949, "discoverer": "Gerard P. Kuiper",
        "color": "#9eb4cf", "orbitColor": "#38bdf8",
        "description": "Third-largest Neptunian moon with one of the most eccentric orbits in the Solar System (e = 0.75), perturbed during Triton's capture.",
    },
]


def eq_to_ecl(ra_deg: float, dec_deg: float) -> tuple[float, float, float]:
    ra, dec = math.radians(ra_deg), math.radians(dec_deg)
    xe = math.cos(dec) * math.cos(ra)
    ye = math.cos(dec) * math.sin(ra)
    ze = math.sin(dec)
    c, s = math.cos(EPS_J2000_RAD), math.sin(EPS_J2000_RAD)
    return (xe, ye * c + ze * s, -ye * s + ze * c)


def orb_normal_ecl(i_deg: float, om_deg: float) -> tuple[float, float, float]:
    inc, om = math.radians(i_deg), math.radians(om_deg)
    return (math.sin(om) * math.sin(inc), -math.cos(om) * math.sin(inc), math.cos(inc))


def angle_deg(u: tuple[float, float, float], v: tuple[float, float, float]) -> float:
    dp = max(-1.0, min(1.0, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))
    return math.degrees(math.acos(dp))


def fetch_horizons_elements(target_id: int, center_id: int) -> dict[str, float]:
    start_q = urllib.request.quote(EPOCH_STR)
    stop_q = urllib.request.quote(STOP_STR)
    url = (
        f"https://ssd.jpl.nasa.gov/api/horizons.api?format=json"
        f"&COMMAND='{target_id}'&CENTER='500@{center_id}'"
        f"&MAKE_EPHEM=YES&EPHEM_TYPE=ELEMENTS"
        f"&START_TIME='{start_q}'&STOP_TIME='{stop_q}'&STEP_SIZE='1d'"
        f"&REF_PLANE=ECLIPTIC&REF_SYSTEM=ICRF&OUT_UNITS=KM-S&CSV_FORMAT=YES"
    )
    with urllib.request.urlopen(url, timeout=20) as resp:
        raw = json.loads(resp.read().decode("utf-8"))["result"]
    lines = raw.split("$$SOE")[1].split("$$EOE")[0].strip().splitlines()
    p = [x.strip() for x in lines[0].split(",")]
    # CSV columns: JDTDB, Calendar, EC, QR, IN, OM, W, Tp, N, MA, TA, A, AD, PR
    return {
        "e": float(p[2]),
        "i": float(p[4]),
        "node": float(p[5]),
        "argp": float(p[6]),
        "M0": float(p[9]),
        "ta": float(p[10]),
        "aKm": float(p[11]),
        "periodDays": float(p[13]) / 86400.0,
    }


def main() -> None:
    satellites: list[dict[str, Any]] = []
    for spec in SATELLITE_SPECS:
        el = fetch_horizons_elements(spec["horizonsId"], spec["centerId"])
        pole_ecl = eq_to_ecl(*PLANET_SPIN_POLES[spec["planetId"]])
        norm = orb_normal_ecl(el["i"], el["node"])
        incl_eq = angle_deg(norm, pole_ecl)

        # For the Moon, Solar perturbation makes instantaneous osculating a/e deviate visibly from
        # canonical mean elements; use mean a/e while preserving the exact Horizons epoch true anomaly.
        if spec["id"] == "moon":
            a_km = spec["meanAKm"]
            e_val = spec["meanE"]
            ta_rad = math.radians(el["ta"])
            E_rad = 2.0 * math.atan2(
                math.sqrt(1.0 - e_val) * math.sin(ta_rad / 2.0),
                math.sqrt(1.0 + e_val) * math.cos(ta_rad / 2.0),
            )
            M0_deg = (math.degrees(E_rad - e_val * math.sin(E_rad))) % 360.0
        else:
            a_km = el["aKm"]
            e_val = el["e"]
            M0_deg = el["M0"] % 360.0

        retrograde = "Retrograde" in spec["group"]

        entry = {
            "id": spec["id"],
            "name": spec["name"],
            "designation": spec["designation"],
            "planetId": spec["planetId"],
            "group": spec["group"],
            "rounded": spec["rounded"],
            "retrograde": retrograde,
            "radiusKm": spec["radiusKm"],
            "discovered": spec["discovered"],
            "discoverer": spec["discoverer"],
            "color": spec["color"],
            "orbitColor": spec["orbitColor"],
            "description": spec["description"],
            "aKm": round(a_km, 1),
            "e": round(e_val, 6),
            "i": round(el["i"], 4),
            "node": round(el["node"], 4),
            "argp": round(el["argp"], 4),
            "M0": round(M0_deg, 4),
            "periodDays": round(spec["periodDays"], 6),
            "inclEqDeg": round(incl_eq, 2),
        }
        satellites.append(entry)
        print(
            f"  {spec['planetId']:8s} {spec['name']:10s} a={entry['aKm']:10.1f} km "
            f"e={entry['e']:.5f} i_ecl={entry['i']:7.2f} i_eq={entry['inclEqDeg']:6.2f} "
            f"P={entry['periodDays']:9.4f}d retro={retrograde}"
        )

    payload = {
        "epochMjd": EPOCH_MJD,
        "reference": "NASA/JPL Horizons J2000 Ecliptic osculating elements (2026-12-18 TDB) & JPL SSD sidereal periods",
        "satellites": satellites,
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"\nWrote {len(satellites)} satellites to {OUT_PATH}")


if __name__ == "__main__":
    main()
