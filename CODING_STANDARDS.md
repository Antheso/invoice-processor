# Coding standards

How code in this repository is written. The code review's Standards check reads this file. The hard rules (money, tenancy, evals, secrets) are in [AGENTS.md](AGENTS.md).

- TypeScript strict. Zod schemas are the source of truth for types (`z.infer`).
- Idiomatic React: function components and hooks; MUI only for styling (theme and `sx`, no Tailwind).
- Test behavior through public interfaces. Rules: Vitest unit tests. API: Fastify `inject`. UI: React Testing Library. One Playwright test covers the main demo path.
- Keep modules small and deep; avoid speculative abstractions.
