# Use Nuxt 4 in SPA mode with Node 24 via nvm

> **Status:** Accepted. Nuxt 4 SPA/Node 24 remains the frontend foundation for the Practice app.

We use Nuxt 4.7.1 with Vue 3 and TypeScript in SPA mode (`ssr: false`), running on Node 24.23.0 through nvm. The original brief named Nuxt 3, but Nuxt 4 is current and the machine already has Node 24.23.0 via nvm, satisfying Nuxt 4.7.1's engine range `>=24.15.0`. SPA mode avoids hydration complexity for browser-only audio and SVG rendering libraries (wavesurfer.js, alphaTab).

**Considered Options**: Nuxt 3.21.11 would work with the previously active Node 22.20.0 without nvm, but the team chose Nuxt 4 and the Node upgrade. Nuxt UI v4 was avoided because its dependency chain targets Nuxt 4 tooling and its component styling would compete with our custom token layer; Tailwind CSS v4 + Reka UI primitives provide accessibility with full visual control.
