# Outer Solar System Explorer

An interactive 3D WebGL explorer of the Solar System and the trans-Neptunian belt, built with Three.js, TypeScript, and Vite.

## What's Inside

- **The Sun & 8 Major Planets** (Mercury through Neptune): procedural planetary textures, Saturn's & Uranus's rings, and JPL Standish (1992) J2000 secular Keplerian orbits.
- **15 Known Dwarf Planets & Major Candidates**: the 5 IAU dwarf planets (Ceres, Pluto, Haumea, Makemake, Eris) plus 10 consensus candidates (Gonggong, Quaoar, Sedna, Orcus, Salacia, Varuna, Ixion, Varda, 2014 UZ224, and 2015 RR245), using full-precision NASA/JPL Small-Body Database orbits cross-linked to catalogue recoveries.
- **2,128 Distinct Trans-Neptunian Objects (TNOs)** with complete 3D J2000 barycentric orbits compiled from the frozen multi-survey catalogue (Version 1.0, 13 December 2026) spanning **NSC DR2**, **HSC-SSP PDR3 Wide**, and **DECaPS2**:
  - **126** new L2 independent-archive confirmed discoveries (`FMG1001–FMG1603`)
  - **6** L2 discoveries from Giorgi (2026) (`FMG0001–FMG0006`)
  - **474** L1 image-verified candidates
  - **1,522** designated / other-search / ITF TNOs (including 108 entries failing the post-audit Rule 1 guard, hidden by default behind a toggle)

## Interactive Features

- **Real-time 3D WebGL viewport** with free orbital camera, presets (`Outer`, `Inner`, `Extreme`, `Top`, `Edge`), hover orbit preview, selection orbit with perihelion/aphelion markers & ecliptic drop-line, and multi-orbit pinning.
- **Smooth Radial Scale Morph**: toggle between **Linear AU** (true physical geometry) and **Log View** (compressed radial view showing Mercury through extreme TNOs like Sedna and `FMG1089` at `a = 1,426 AU` simultaneously).
- **Keplerian Time Playback**: scrub across 1950–2150 or play forward/reverse from `1 day/s` up to `100 yr/s`.
- **Linked 2D Orbital Diagram**: `a vs e` (with Neptune 3:2, 2:1, 5:2, 3:1 resonances and `q = 30 / 40 AU` curves), `a vs i`, `a vs q`, and `a vs H_V`, bidirectionally synced with 3D hover, selection, and filters.
- **5 Color Modes & Filters**: color by Discovery Status, Dynamical Class, Survey Dataset, Absolute Magnitude ($H_V$), or Surface Color ($g - r$), plus orbital range sliders and Omni-Search (`/`).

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
