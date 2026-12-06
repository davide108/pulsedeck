# Contributing to PulseDeck

Thank you for your interest in contributing to **PulseDeck**! Whether you're reporting a bug, suggesting a feature, improving documentation, or submitting a pull request, your help is appreciated.

By participating in this project, you agree to abide by our [Code of Conduct](CODE_OF_CONDUCT.md).

---

## Ways to Contribute

- **Report Bugs:** Open a [Bug Report](https://github.com/davide108/pulsedeck/issues/new?template=bug_report.yml) with your OS, PulseDeck version, and reproduction steps.
- **Suggest Features:** Open a [Feature Request](https://github.com/davide108/pulsedeck/issues/new?template=feature_request.yml) explaining the use case and expected behavior.
- **Improve Documentation:** Help clarify the [Wiki](https://github.com/davide108/pulsedeck/wiki) or `README.md`.
- **Submit Pull Requests:** Fix bugs or add focused improvements with tests.

---

## Local Development Setup

### Prerequisites
- **Node.js 22+** and `npm`
- Native build tools for `better-sqlite3` (if prebuilt binaries are unavailable for your platform)

### Setup Steps
```bash
git clone https://github.com/davide108/pulsedeck.git
cd pulsedeck
npm ci
npm run rebuild
```

### Useful Scripts
- `npm run dev` — Start Electron + Vite in development mode with hot reload
- `npm run typecheck` — Type-check both Node/main (`tsconfig.node.json`) and web/renderer (`tsconfig.web.json`)
- `npm test` — Run the full Vitest unit & integration test suite
- `npm run build` — Run typecheck and build production bundles (`out/`)

---

## Pull Request Guidelines

1. **Fork & Branch:** Create a descriptive branch from `main` (e.g. `fix/crossfader-drag` or `feat/midi-mapping`).
2. **Keep Changes Focused:** Avoid unrelated refactors or formatting churn.
3. **Add or Update Tests:** Include Vitest tests in `tests/` for bug fixes or new behavior where practical.
4. **Verify Before Opening:** Make sure all three checks pass locally:
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```
5. **Security & Privacy:** Never bundle external binaries, expose `ipcRenderer` directly to the renderer, or spawn subprocesses with `shell: true`.

---

## Questions?

Check the [PulseDeck Wiki](https://github.com/davide108/pulsedeck/wiki) first, or open an issue if you need help getting set up.
