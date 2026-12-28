#3D Cube Cutter (Solid Cutting Simulator)

A 3D simulation tool designed to help students preparing for middle school entrance exams understand the concept of "Solid Cutting" (cutting cubes and cuboids) in arithmetic geometry.

## Overview

This application allows users to interactively define cut points on a cuboid and visualize the resulting cross-section and the remaining solid shape in real-time. It is built to enhance spatial reasoning skills required for solving geometry problems.

## Features

*   **Interactive Cutting:** Select 3 points on the edges of a cube/cuboid to cut it.
*   **Real-time Visualization:** Instantly see the cross-section (red surface) and the cut-off part (e.g., triangular pyramid).
*   **Custom Dimensions:** Configure the width, height, and depth of the cuboid.
*   **Measurement Labels:** Toggle vertex labels (A-H) and edge lengths. Supports "Pop-up" mode for checking lengths by hovering over edges.
*   **Transparency Control:** Make the solid transparent to see internal structures.
*   **CSG Implementation:** Accurately models the shape change using Constructive Solid Geometry (three-bvh-csg).

## Docker Compose

Run `docker compose up -d --build` and open http://127.0.0.1:18080.
Refresh after TypeScript changes. CDN assets require internet access.

To also serve on Tailscale, connect the Linux host and run the following once.
Update existing keys in `.env` instead of appending duplicates.

```sh
printf 'COMPOSE_FILE=compose.yaml:compose.tailscale.yaml\nTAILSCALE_IP=%s\n' "$(tailscale ip -4)" >> .env
docker compose up -d --build
```

Open `http://<host Tailscale IPv4>:18080` from an authorized peer.
The app has no login. Restrict access through Tailscale rules.
Stop with `docker compose down`. Run tests with `docker compose exec app npm test`.

## How to Use

1.  Install dependencies: `npm install`
2.  Build the TypeScript output: `npm run build`
3.  Open `index.html` in a modern web browser.
4.  **Select Points:** Click on any edge of the cube to place a cut point (Points I, J, K).
5.  **Cut:** Once 3 points are selected, the cut is performed automatically.
6.  **Controls:**
    *   **Rotate:** Left-click drag
    *   **Zoom:** Mouse wheel / Pinch
    *   **Pan:** Right-click drag
7.  **Sidebar:** Use the left sidebar icons to open Preset/Learning/Settings panels.
8.  **Actions:** Use the bottom sidebar buttons for Flip Cut, Net (unfold), and Reset.

## Tech Stack

*   JavaScript (ESM)
*   [Three.js](https://threejs.org/)
*   [three-bvh-csg](https://github.com/gkjohnson/three-bvh-csg)

## License

MIT License
