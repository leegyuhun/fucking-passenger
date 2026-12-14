# Fucking Passenger

모바일 웹 3D 물리 난장판 시뮬레이터. 비행기·열차·선박의 진상 승객이 되어 부수고 던지고 연쇄 사고를 터뜨린다. 기획: [PRD.md](PRD.md).

- Engine: PlayCanvas + TypeScript + Vite; tests: Vitest (unit), Playwright (browser smoke)
- Rules: [AGENTS.md](AGENTS.md) · workflow: [docs/HARNESS_WORKFLOW.md](docs/HARNESS_WORKFLOW.md) · roadmap: [ROADMAP.md](ROADMAP.md)
- Controls and camera: [docs/design/CONTROLS.md](docs/design/CONTROLS.md) · modules and data tables: [docs/architecture/MODULES.md](docs/architecture/MODULES.md)

```sh
npm ci
npm run dev            # http://localhost:5173/ (phone: http://<PC LAN address>:5173/)
npm run check          # typecheck, unit tests, dependency/purity/data checks, tool tests, build
npm run test:browser   # build + headless Chromium smoke check
```
