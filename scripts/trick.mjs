// Tricks with a Svelte + Vite + TypeScript GUI (docs/svelte.md).
//
//   npm run new-trick -- com.you.mytrick "My trick" [--dir .]
//   npm run trick:dev -- <trick folder> [--port 5173]     ui/ with the mock SDK
//   npm run trick:build -- <trick folder>                 svelte-check, then ui/ → gui/
//   npm run trick:test -- <trick folder>                  vitest + backend tests
//   npm run trick:preview -- <trick folder> [--port 8766] built gui/ served like Pana, real handlers
//   npm run trick:verify -- <trick folder>                lint + format check, fails if the committed gui/ is stale
//
// <trick folder> is a path (examples/com.example.svelte-notes) or an id at the repo root.
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, relative, resolve } from 'node:path';
import { ROOT } from './lib/paths.mjs';
import { mypy } from './lib/python.mjs';

const TEMPLATE = join(ROOT, 'templates', 'svelte-trick');
const BIN = join(ROOT, 'node_modules', '.bin');
const [cmd, ...rest] = process.argv.slice(2);
const flags = {};
const args = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) flags[rest[i].slice(2)] = rest[++i];
  else args.push(rest[i]);
}

function die(msg) {
  console.error(msg);
  process.exit(1);
}

function trickDir(arg) {
  if (!arg) die(`Usage: npm run trick:${cmd} -- <trick folder>`);
  for (const dir of [resolve(process.cwd(), arg), resolve(ROOT, arg)]) {
    if (existsSync(join(dir, 'manifest.json')) && existsSync(join(dir, 'ui', 'vite.config.ts')))
      return dir;
  }
  die(`${arg}: not a Svelte trick folder (needs manifest.json and ui/vite.config.ts)`);
}

function run(bin, argv, opts = {}) {
  const r = spawnSync(bin, argv, { stdio: 'inherit', ...opts });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const viteOpts = (dir) => ({
  root: join(dir, 'ui'),
  configFile: join(dir, 'ui', 'vite.config.ts'),
});

async function build(dir) {
  console.log(`Type-checking ${relative(ROOT, dir)}/ui`);
  run(join(BIN, 'svelte-check'), [
    '--workspace',
    join(dir, 'ui'),
    '--tsconfig',
    join(dir, 'ui', 'tsconfig.json'),
    '--fail-on-warnings',
  ]);
  const { build: viteBuild } = await import('vite');
  await viteBuild({ ...viteOpts(dir), logLevel: 'info' });
  console.log(`Built ${relative(ROOT, join(dir, 'gui'))}/. Commit it: Pana serves gui/ as is.`);
}

// ESLint and Prettier on ui/ (root configs), Ruff and mypy on the Python backend and tests.
function lint(dir) {
  const rel = relative(ROOT, dir);
  console.log(`Linting ${rel}`);
  run(join(BIN, 'eslint'), [join(rel, 'ui')], { cwd: ROOT });
  run(join(BIN, 'prettier'), ['--check', join(rel, 'ui')], { cwd: ROOT });
  const py = ['backend', 'tests'].map((d) => join(rel, d)).filter((d) => existsSync(join(ROOT, d)));
  if (!py.length) return;
  if (spawnSync('uvx', ['--version'], { stdio: 'ignore' }).status !== 0) {
    console.warn('uvx not found: skipping Ruff (install uv: https://docs.astral.sh/uv/).');
    return;
  }
  run('uvx', ['ruff', 'check', ...py], { cwd: ROOT });
  run('uvx', ['ruff', 'format', '--check', ...py], { cwd: ROOT });
  if (mypy(dir) !== 0) process.exit(1);
}

const commands = {
  async new() {
    const [id, name = id?.split('.').pop()] = args;
    if (!id || !/^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(id))
      die('Usage: npm run new-trick -- com.you.mytrick "My trick" [--dir .]');
    const dest = resolve(ROOT, flags.dir || '.', id);
    if (existsSync(dest)) die(`${relative(ROOT, dest)} already exists`);
    cpSync(TEMPLATE, dest, {
      recursive: true,
      filter: (src) =>
        !/[/\\](gui|node_modules|__pycache__)([/\\]|$)/.test(
          relative(TEMPLATE, src).replace(/^/, '/'),
        ),
    });
    const walk = (d) =>
      readdirSync(d).flatMap((f) =>
        statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)],
      );
    for (const file of walk(dest)) {
      const text = readFileSync(file, 'utf8');
      if (text.includes('__ID__') || text.includes('__NAME__')) {
        // The id is safe everywhere (checked above); the name is escaped for where it lands.
        const ext = extname(file);
        const safeName =
          ext === '.json'
            ? JSON.stringify(name).slice(1, -1)
            : ext === '.html'
              ? name.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
              : name;
        writeFileSync(
          file,
          text.replaceAll('__ID__', id).replaceAll('__NAME__', () => safeName),
        );
      }
      if (file.endsWith('.sh')) chmodSync(file, 0o755);
    }
    console.log(`Created ${relative(ROOT, dest)}/`);
    await build(dest);
    console.log(
      `\nNext:\n  npm run trick:dev -- ${relative(ROOT, dest)}\n  npm run trick:test -- ${relative(ROOT, dest)}`,
    );
    console.log(
      `Backstage installs trick folders at the root of the repo it watches (docs/getting-started.md §6).`,
    );
  },

  async dev() {
    const dir = trickDir(args[0]);
    const { createServer: viteServer } = await import('vite');
    const server = await viteServer({
      ...viteOpts(dir),
      server: { port: Number(flags.port) || 5173, host: '127.0.0.1' },
    });
    await server.listen();
    server.printUrls();
    console.log(
      'Mock SDK: localStorage.mockMode = empty | error | slow, mock.add("text") in the console.',
    );
  },

  async build() {
    await build(trickDir(args[0]));
  },

  async test() {
    const dir = trickDir(args[0]);
    run(join(BIN, 'vitest'), ['run', '--root', join(dir, 'ui')]);
    if (existsSync(join(dir, 'tests', 'run.sh'))) run('bash', [join(dir, 'tests', 'run.sh')]);
  },

  async verify() {
    const dir = trickDir(args[0]);
    lint(dir);
    await build(dir);
    const gui = relative(ROOT, join(dir, 'gui'));
    const r = spawnSync('git', ['status', '--porcelain', '--', gui], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    if (r.stdout.trim())
      die(`${gui}/ is out of date with ui/. Commit the rebuilt files:\n${r.stdout}`);
    console.log(`${gui}/ matches ui/.`);
  },

  async preview() {
    const dir = trickDir(args[0]);
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    const id = manifest.id;
    const gui = join(dir, 'gui');
    if (!existsSync(join(gui, 'index.html'))) die('No gui/index.html: run trick:build first');
    const data = join(tmpdir(), `pana-preview-${id}`);
    mkdirSync(data, { recursive: true });
    const env = {
      ...process.env,
      TRICK_ID: id,
      TRICK_APP_SUPPORT: data,
      TRICK_CALLER_ROLE: 'owner',
    };
    if (existsSync(join(dir, 'install.sh')))
      run('bash', [join(dir, 'install.sh')], { cwd: dir, env });
    const port = Number(flags.port) || 8766;
    const origin = `http://127.0.0.1:${port}`;

    const handlerRun = (handler, extra) =>
      new Promise((ok) => {
        const child = spawn('bash', [join(dir, handler)], {
          cwd: dir,
          env: { ...env, ...extra },
          timeout: 30_000,
        });
        let out = '';
        let err = '';
        child.stdout.on('data', (d) => (out += d));
        child.stderr.on('data', (d) => (err += d));
        child.on('close', (code) => {
          if (err) process.stderr.write(err);
          try {
            ok(code === 0 ? [200, JSON.parse(out)] : [500, { error: `handler exited ${code}` }]);
          } catch {
            ok([500, { error: 'handler printed invalid JSON' }]);
          }
        });
      });

    const TYPES = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css',
      '.js': 'text/javascript',
      '.json': 'application/json',
      '.svg': 'image/svg+xml',
      '.woff2': 'font/woff2',
      '.png': 'image/png',
      '.webp': 'image/webp',
    };
    const json = (res, status, body) =>
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    const prefix = `/tricks/${id}/`;
    // Param and payload keys become TRICK_PARAM_<KEY> / TRICK_PAYLOAD_<KEY> env names.
    const ENV_KEY = /^\w+$/;

    createServer(async (req, res) => {
      try {
        await respond(req, res);
      } catch (error) {
        console.error(error);
        if (!res.headersSent) json(res, 500, { error: 'preview server error' });
        else res.end();
      }
    }).listen(port, '127.0.0.1', () => {
      console.log(`Preview of the built gui/: ${origin}${prefix}?theme=light`);
      console.log(`Handlers run for real, with data in ${data}`);
      console.log(
        `Add a note like the agent would: curl -X POST -d '{"text":"hi"}' ${origin}${prefix}_api/events/note_added`,
      );
    });

    async function respond(req, res) {
      const url = new URL(req.url, origin);
      if (url.pathname === '/') return res.writeHead(302, { location: prefix }).end();
      if (url.pathname === '/sdk/trick.v3.js')
        return res.writeHead(200, { 'content-type': 'text/javascript' }).end(PREVIEW_SDK);
      if (!url.pathname.startsWith(prefix)) return res.writeHead(404).end('not found');
      const sub = url.pathname.slice(prefix.length);

      const api = sub.match(/^_api\/(queries|events)\/([\w-]+)$/);
      if (api) {
        const [, kind, name] = api;
        const def = manifest[kind]?.[name];
        if (!def)
          return json(res, 404, {
            error: `unknown ${kind === 'queries' ? 'query' : 'event'} ${name}`,
          });
        const extra = {};
        if (kind === 'queries') {
          extra.TRICK_QUERY = name;
          for (const [k, v] of url.searchParams) {
            if (!ENV_KEY.test(k) || v.includes('\0'))
              return json(res, 400, { error: `bad param ${JSON.stringify(k)}` });
            extra[`TRICK_PARAM_${k.toUpperCase()}`] = v;
          }
        } else {
          if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
          let body = '';
          for await (const chunk of req) body += chunk;
          let payload;
          try {
            payload = JSON.parse(body || '{}');
          } catch {
            return json(res, 400, { error: 'bad JSON' });
          }
          if (!payload || typeof payload !== 'object' || Array.isArray(payload))
            return json(res, 400, { error: 'the payload must be a JSON object' });
          const badKey = Object.keys(payload).find((k) => !ENV_KEY.test(k));
          if (badKey !== undefined)
            return json(res, 400, { error: `bad payload key ${JSON.stringify(badKey)}` });
          const missing = Object.keys(def.schema || {}).filter((k) => !(k in payload));
          if (missing.length) return json(res, 400, { error: `missing ${missing.join(', ')}` });
          extra.TRICK_EVENT = name;
          for (const [k, v] of Object.entries(payload))
            extra[`TRICK_PAYLOAD_${k.toUpperCase()}`] = JSON.stringify(v);
        }
        const [status, out] = await handlerRun(def.handler, extra);
        console.log(`${kind === 'queries' ? 'query' : 'event'} ${name} → ${status}`);
        return json(res, status, out);
      }

      let file = normalize(join(gui, sub || 'index.html'));
      if (!file.startsWith(gui)) return res.writeHead(403).end();
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
      if (!existsSync(file)) return res.writeHead(404).end('not found');
      let body = readFileSync(file);
      // Like Pana: {{CP_BASE_URL}} is substituted in .html files only.
      if (extname(file) === '.html')
        body = body.toString('utf8').replaceAll('{{CP_BASE_URL}}', `http://${req.headers.host}`);
      res
        .writeHead(200, {
          'content-type': TYPES[extname(file)] || 'application/octet-stream',
          'cache-control': 'no-cache',
        })
        .end(body);
    }
  },
};

// A stand-in for trick.v3.js: same four members and failure modes, no token,
// history bridge or media tickets (check those on a real Pana).
const PREVIEW_SDK = `export function Trick({ id } = {}) {
  if (!id) throw new Error('Trick: id is required');
  const base = '/tricks/' + id + '/_api';
  async function request(url, init) {
    const r = await fetch(url, init);
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error || 'Request failed: ' + r.status);
    return body;
  }
  return {
    id,
    query: (name, params = {}) => request(base + '/queries/' + name + '?' + new URLSearchParams(params)),
    sendEvent: (name, payload = {}) => request(base + '/events/' + name, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
    }),
    notify: async (msg) => console.info('[preview notify]', msg),
  };
}
`;

if (!commands[cmd]) die(`Unknown command "${cmd}". Use: ${Object.keys(commands).join(', ')}`);
await commands[cmd]();
