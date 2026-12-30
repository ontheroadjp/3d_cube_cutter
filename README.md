# 3D Cube Cutter (Solid Cutting Simulator)

A 3D simulation tool designed to help students preparing for middle school entrance exams understand the concept of "Solid Cutting" (cutting cubes and cuboids) in arithmetic geometry.

## Overview

This application allows users to interactively define cut points on a cuboid and visualize the resulting cross-section and the remaining solid shape in real-time. It is built to enhance spatial reasoning skills required for solving geometry problems.

## Features

*   **Interactive Cutting:** Select 3 points on the edges of a cube/cuboid to cut it.
*   **Real-time Visualization:** Instantly see the cross-section (red surface) and the cut-off part (e.g., triangular pyramid).
*   **Net (Unfold):** Choose a base face and unfold the solid, automatically or step by step.
*   **Presets:** Apply built-in cuts, or save your own in the browser.
*   **Learning Mode:** Solve cutting problems one step at a time, from marking the given points to making the cut.
*   **Volume and Area:** See the volumes of both parts, their ratio, the section area and the name of its shape.
*   **Measurement Labels:** Toggle vertex labels (A-H) and edge lengths. Supports "Pop-up" mode for checking lengths by hovering over edges.
*   **Transparency Control:** Make the solid transparent to see internal structures.
*   **CSG Implementation:** Accurately models the shape change using Constructive Solid Geometry (three-bvh-csg).

## Installation

### Docker Compose

Run `docker compose up -d --build` and open http://127.0.0.1:18080.
Refresh after TypeScript changes. JS libraries are bundled by Vite; CSS/font links still use CDNs.

To also serve on Tailscale, connect the Linux host and run the following once.
Update existing keys in `.env` instead of appending duplicates.

```sh
printf 'COMPOSE_FILE=compose.yaml:compose.tailscale.yaml\nTAILSCALE_IP=%s\n' "$(tailscale ip -4)" >> .env
docker compose up -d --build
```

Open `http://<host Tailscale IPv4>:18080` from an authorized peer.
The app has no login. Restrict access through Tailscale rules.
Stop with `docker compose down`. Run tests with `docker compose exec app npm test`.

Compose mounts the checkout read-only, including `.git` and any `.env`. Use a checkout without `node_modules` so host packages do not override image dependencies. Only the build output is served.

### Host build

Run `npm install`, then:
- `npm run dev` to start the Vite dev server
- `npm run build` to bundle the app into `dist/` (`npm run preview` serves `dist/` locally)
- `npm run typecheck` to run TypeScript type checking
- `npm test` to run Vitest unit/integration tests
- `npm run test:browser` to check startup with external JS blocked, then test touch and mouse selection, net folding, preset camera views and learning mode in headless Chrome against `dist/`

## Usage

1.  Start the app with Docker Compose and open http://127.0.0.1:18080.
2.  **Select Points:** Choose 切断 (Cut), then tap or click vertices or edges to place points I, J and K. Taps near a vertex select it first.
3.  **Cut:** Once 3 points are selected, the cut is performed automatically.
4.  **Controls:**
    *   **Rotate:** Left-click drag
    *   **Zoom:** Mouse wheel / Pinch
    *   **Pan:** Right-click drag
5.  **Sidebar:** Use the left sidebar icons to open Preset/Learning/Settings panels. Starting a learning problem replaces the solid with an 8 cm cube labeled A-H.
6.  **Actions:** Use the bottom sidebar buttons for Flip Cut, Net (unfold), and Reset.

## Design Principles

*   **Learning first:** This is a learning tool. 3D rendering is a means, not the goal.
*   **Structure is the source of truth:** Vertices, edges, and faces define the solid. Coordinates are derived for display.
*   **Reference points by structural ID:** Cut points use IDs such as `E:0-1@1/2`, not coordinates.

See [docs/L0_concept/](docs/L0_concept/) for the reasoning and [the implementation summary](docs/L3_implementation/specification_summary.md) for the architecture.

## Tech Stack

*   TypeScript (ES modules)
*   [Vite](https://vite.dev/)
*   [React](https://react.dev/)
*   [Three.js](https://threejs.org/)
*   [three-bvh-csg](https://github.com/gkjohnson/three-bvh-csg)

## License

MIT License
