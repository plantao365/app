import { readFileSync } from 'node:fs';

/** Arquivos do projeto criado por `plantao-plugin create <id>`. */
export function scaffold(id: string, kernelApi: string): Record<string, string> {
  // plugin-sdk e web-sdk são publicados com a mesma versão: a faixa sai da deste pacote.
  const pkg = new URL('../package.json', import.meta.url);
  const sdkRange = `^${(JSON.parse(readFileSync(pkg, 'utf8')) as { version: string }).version}`;
  const remote = `plugin_${id.replace(/-/g, '_')}`;
  const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
  return {
    'plantao365.plugin.json': json({
      id,
      name: id,
      version: '0.1.0',
      description: '',
      kernelApi,
      // Declarar não concede acesso: só o Admin recebe; o resto é configurado em Papéis.
      permissions: [
        {
          resource: 'note',
          action: 'view',
          label: 'Ver notas',
          description: `Ver as notas do plugin ${id}.`,
        },
        {
          resource: 'note',
          action: 'create',
          label: 'Criar notas',
          description: `Criar notas no plugin ${id}.`,
        },
      ],
      // Rotas oferecidas a assistentes de IA. As de alteração nascem desligadas em Plugins → Editar.
      mcpTools: [
        {
          name: 'list_notes',
          description: 'Lista as notas.',
          path: '/notes',
          permission: { resource: 'note', action: 'view' },
        },
      ],
      mcpWriteTools: [
        {
          name: 'create_note',
          description: 'Cria uma nota.',
          method: 'POST',
          path: '/notes',
          permission: { resource: 'note', action: 'create' },
          input: [{ name: 'body', type: 'string', required: true, description: 'Texto da nota' }],
        },
      ],
      settingsSchema: {
        type: 'object',
        properties: {
          greeting: { type: 'string', title: 'Saudação', maxLength: 80, default: 'Olá' },
        },
      },
    }),
    'package.json': json({
      name: `plantao365-plugin-${id}`,
      private: true,
      type: 'module',
      scripts: { build: 'plantao-plugin build', pack: 'plantao-plugin pack' },
      devDependencies: {
        '@plantao365/plugin-sdk': sdkRange,
        '@plantao365/web-sdk': sdkRange,
        '@module-federation/vite': '1.23.11',
        '@vitejs/plugin-react': '^6.3.0',
        esbuild: '^0.28.0',
        react: '^19.3.1',
        'react-router': '^7.18.6',
        typescript: '^6.0.3',
        vite: '^8.3.8',
      },
    }),
    '.gitignore': 'node_modules\ndist\n*.p365\n*.sig\n*.pem\n',
    'server/index.ts': `import { definePlugin } from '@plantao365/plugin-sdk';

export default definePlugin({
  setup(ctx) {
    // Rotas em /api/extensions/${id}/...
    ctx.router.get('/hello', ctx.auth.requireAuth(), (c) =>
      c.json({ message: String(ctx.settings.greeting ?? 'Olá') }),
    );
    // Permissão declarada em plantao365.plugin.json (\`permissions\`), prefixada com o id do plugin.
    ctx.router.get('/notes', ctx.auth.requirePermission('${id}.note:view'), async (c) =>
      c.json(await ctx.withSchema((tx) => tx\`select id, body from notes order by id\`)),
    );
    ctx.router.post('/notes', ctx.auth.requirePermission('${id}.note:create'), async (c) => {
      const input: unknown = await c.req.json().catch(() => null);
      const body = (input as { body?: unknown } | null)?.body;
      if (typeof body !== 'string' || body.trim() === '') {
        return c.json({ error: 'validation_error', message: 'Informe o texto da nota.' }, 400);
      }
      const [note] = await ctx.withSchema(
        (tx) => tx\`insert into notes (body) values (\${body.trim()}) returning id, body\`,
      );
      return c.json(note, 201);
    });
  },
});
`,
    'web/index.tsx': `import { useEffect, useState } from 'react';
import { api, definePluginWeb, pluginApi, PluginPage } from '@plantao365/web-sdk';
import './styles.css';

const url = pluginApi('${id}');

function Home() {
  const [message, setMessage] = useState('');
  useEffect(() => {
    api.get<{ message: string }>(url('/hello')).then((r) => setMessage(r.message));
  }, []);
  return (
    <PluginPage title="${id}" description="Tela do plugin.">
      <p className="greeting">{message}</p>
    </PluginPage>
  );
}

export default definePluginWeb({
  routes: [{ path: '', component: Home, permission: '${id}.note:view' }],
  nav: [
    {
      label: '${id}',
      group: 'schedule',
      icon: ['M12 3v18', 'M3 12h18'],
      permission: '${id}.note:view',
    },
  ],
});
`,
    // Todo seletor começa por .plg-<id> (o host aplica essa classe) e só usa tokens semânticos.
    'web/styles.css': `.plg-${id} .greeting {
  color: var(--muted);
  margin-block: var(--space);
}
`,
    'web/index.html': `<!doctype html>
<html lang="pt-BR">
  <body>
    <!-- Entrada mínima exigida pelo vite build; o plugin é servido via remoteEntry.js. -->
  </body>
</html>
`,
    'web/vite.config.ts': `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { federation } from '@module-federation/vite';
import { fileURLToPath } from 'node:url';

// PLUGIN_ID e PLUGIN_VERSION vêm do \`plantao-plugin build\`; os assets são servidos pela API.
const id = process.env.PLUGIN_ID ?? '${id}';
const version = process.env.PLUGIN_VERSION ?? '0.0.0';

export default defineConfig({
  // \`root\` precisa ser absoluto. Com 'web' relativo o Module Federation não lê os exports do React
  // e o plugin usa a cópia própria em vez do singleton do host (hooks quebram na tela).
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: \`/plugins-assets/\${id}/\${version}/web/\`,
  plugins: [
    react(),
    federation({
      name: '${remote}',
      filename: 'remoteEntry.js',
      exposes: { './web': './index.tsx' },
      // Mesmos singletons do host: o plugin usa o React, o router e o web-sdk do app.
      shared: {
        react: { singleton: true },
        'react-dom': { singleton: true },
        'react-router': { singleton: true },
        '@plantao365/web-sdk': { singleton: true },
      },
      dts: false,
    }),
  ],
  build: {
    target: 'esnext',
    outDir: '../dist/web',
    emptyOutDir: true,
    // A entrada é o web/index.html mínimo; o plugin é servido pelo remoteEntry.js.
    rollupOptions: {
      // Nomes curtos: os chunks do MF repetem o id e os shared e o kernel limita o caminho a 200.
      output: { chunkFileNames: 'assets/[hash].js', assetFileNames: 'assets/[hash][extname]' },
    },
  },
});
`,
    // Rodam no schema plugin_<id>, uma vez (advisory lock entre réplicas).
    'migrations/0001_init.up.sql':
      'create table notes (id serial primary key, body text not null);\n',
    'migrations/0001_init.down.sql': 'drop table notes;\n',
    'tsconfig.json': json({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        jsx: 'react-jsx',
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        // import de CSS nos componentes
        types: ['vite/client'],
      },
      include: ['server', 'web'],
    }),
    'README.md': `# Plugin ${id}

\`\`\`sh
npm install
npx plantao-plugin build      # server (esbuild), web (Vite + MF) e lint de estilo
npx plantao-plugin pack       # ${id}-<versão>.p365
npx plantao-plugin install ${id}-0.1.0.p365 --url https://plantao.exemplo --token $PLANTAO365_PLUGIN_TOKEN --accept-risk
\`\`\`

Siga o checklist visual do web-sdk: CSS sob \`.plg-${id}\`, só tokens semânticos.
`,
  };
}
