import { dirname } from 'path';
import { fileURLToPath } from 'url';
import { FlatCompat } from '@eslint/eslintrc';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  // Límites de Clean Architecture (ver docs/01-ARQUITECTURA.md):
  // domain no depende de nadie; application solo de domain; presentation no
  // conoce infrastructure (las implementaciones se inyectan desde src/app).
  {
    files: ['src/domain/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/application/*',
                '@/infrastructure/*',
                '@/presentation/*',
                '@/app/*',
                '**/application/**',
                '**/infrastructure/**',
                '**/presentation/**',
              ],
              message: 'domain no puede importar de otras capas.',
            },
            {
              group: ['next', 'next/*', 'react', 'react-dom', '@supabase/*'],
              message: 'domain debe ser TypeScript puro, sin frameworks.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/application/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/infrastructure/*',
                '@/presentation/*',
                '@/app/*',
                '**/infrastructure/**',
                '**/presentation/**',
              ],
              message:
                'application solo puede depender de domain (usa las interfaces de domain/repositories).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/presentation/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/infrastructure/*', '**/infrastructure/**'],
              message: 'presentation no puede importar infrastructure: usa useServices() o un Server Action.',
            },
          ],
        },
      ],
    },
  },
  {
    ignores: ['android/**', '.next/**', 'out/**', 'node_modules/**', 'next-env.d.ts'],
  },
];

export default eslintConfig;
