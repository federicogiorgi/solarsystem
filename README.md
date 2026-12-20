# Outer Solar System Explorer

An interactive 3D WebGL explorer of the Solar System and the trans-Neptunian belt, built with Three.js, TypeScript, and Vite.

## What's Inside

- **The Sun & 8 Major Planets** (Mercury through Neptune): procedural planetary textures, Saturn's & Uranus's rings oriented to their J2000 spin poles, and JPL Standish (1992) J2000 secular Keplerian orbits.
- **Major Planet Satellites Overlay** *(off by default)*: 29 natural satellites across Earth, Mars, Jupiter, Saturn, Uranus, and Neptune (all 18 planetary-mass moons, Phobos & Deimos, plus notable inner and captured irregular moons such as Amalthea, Himalia, Pasiphae, Hyperion, Phoebe, Puck, Sycorax, Proteus, and Nereid), using NASA/JPL Horizons J2000 Ecliptic elements on an adaptive planet-centric visual radial scale.
- **15 Known Dwarf Planets & Major Candidates**: the 5 IAU dwarf planets (Ceres, Pluto, Haumea, Makemake, Eris) plus 10 consensus candidates (Gonggong, Quaoar, Sedna, Orcus, Salacia, Varuna, Ixion, Varda, 2014 UZ224, and 2015 RR245), using full-precision NASA/JPL Small-Body Database orbits cross-linked to catalogue recoveries.
- **A catalogue of 2,175 distinct trans-Neptunian objects (TNOs)** (2,230 entries; Version 1.0, 13 December 2026) compiled from four public data sets: **NSC DR2**, **DECaPS2**, **HSC-SSP PDR3 Wide**, and **Mosaic3** *z*-band images (whose links consist of NSC DR2 detections and are listed under their NSC name):
  - **1,253** bodies with a Minor Planet Center designation
  - **126** objects without designation confirmed in independent archives (L2, `FMG1001–FMG1603`): **34** reported nowhere before (N), **76** first orbits for detections reported by others only as isolated tracklets (T), **16** also in a candidate list of another search (O); all remain candidates until designated
  - **474** objects verified on the survey images only (L1)
  - the **7** candidates of Giorgi (2026) (`FMG0001–FMG0006` and its validation-field object), shown for completeness and not counted as new
  - the remaining entries: in candidate lists of other searches, matching only isolated tracklets, or unmatched, and not vetted
- **2,128 bodies are drawn**: every catalogue entry that has an orbit (all but 29), with the entries of one body merged into one point. The 108 of them whose link does not keep rule 1 after the detection audit are hidden by default behind a toggle. Positions are for display: two-body motion from the epoch of each orbit, ignoring planetary perturbations after it.

## Interactive Features

- **Real-time 3D WebGL viewport** with free orbital camera, presets (`Outer`, `Inner`, `Extreme`, `Top`, `Edge`), hover orbit preview, selection orbit with perihelion/aphelion markers & ecliptic drop-line, and multi-orbit pinning.
- **Smooth Radial Scale Morph**: toggle between **Linear AU** (true physical geometry) and **Log View** (compressed radial view showing Mercury through extreme TNOs like Sedna and `FMG1089` at `a = 1,426 AU` simultaneously).
- **Keplerian Time Playback**: scrub across 1950–2150 or play forward/reverse from `1 day/s` up to `100 yr/s`.
- **Linked 2D Orbital Diagram**: `a vs e` (with Neptune 3:2, 2:1, 5:2, 3:1 resonances and `q = 30 / 40 AU` curves), `a vs i`, `a vs q`, and `a vs H_V`, bidirectionally synced with 3D hover, selection, and filters.
- **5 Color Modes & Filters**: color by Evidence Level, Dynamical Class, Data Set, Absolute Magnitude ($H_V$), or Surface Color ($g - r$), plus orbital range sliders and Omni-Search (`/`).

## Local Development

```bash
npm install
npm run dev
```

To rebuild the production bundle:

```bash
npm run build
npm run preview
```

## Free Deployment on GitHub Pages

This repository includes an automated GitHub Actions workflow (`.github/workflows/deploy.yml`).

1. Ensure the repository `federicogiorgi/solarsystem` is **public** (GitHub Pages is free for all public repositories).
2. Push to the `main` branch.
3. In your GitHub repository, open **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
4. Your site will automatically deploy to `https://federicogiorgi.github.io/solarsystem/`.

## Acknowledgments

We acknowledge support from Gemini Neon
