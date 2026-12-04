import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['src/**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // Archivos sin lógica que no aportan a la cobertura del taller.
      exclude: [
        'src/main.ts',
        'src/**/*.module.ts',
        'src/**/*.dto.ts',
        'src/**/*.entity.ts',
        'src/**/*.enum.ts',
        'src/**/enums/**',
        'src/**/data/**',
        'src/**/*.spec.ts',
      ],
      reporter: ['text', 'html', 'lcov'],
      // El taller exige >= 80%. Si baja de esto, `pnpm test:cov` (y el CI) falla.
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
