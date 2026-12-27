import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';

const parseBody = (req) => {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      if (!body.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        resolve({});
      }
    });
  });
};

const parseQuery = (url = '') => {
  const query: Record<string, string | string[]> = {};
  try {
    const parsed = new URL(url, 'http://localhost');
    parsed.searchParams.forEach((value, key) => {
      if (key in query) {
        const existing = query[key];
        query[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
      } else {
        query[key] = value;
      }
    });
  } catch {
    // Ignore malformed query string
  }
  return query;
};

const apiMiddleware = () => {
  return {
    name: 'api-middleware',
    configureServer(server: {
      middlewares: {
        use: (
          handler: (
            req: {
              url?: string;
              method?: string;
              body?: unknown;
              query?: Record<string, string | string[]>;
              headers?: Record<string, string | string[] | undefined>;
              on: (event: string, callback: (chunk: Buffer) => void) => void;
            },
            res: {
              statusCode: number;
              setHeader: (name: string, value: string) => void;
              end: (data: string) => void;
              status?: (code: number) => unknown;
              json?: (data: unknown) => void;
            },
            next: () => void
          ) => Promise<void>
        ) => void;
      };
    }) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.startsWith('/api/')) {
          const apiPath = req.url.split('?')[0];
          const relativeApiPath = apiPath.replace(/^\/api\//, '');
          // Mirror Vercel behavior: files under _lib or non-flat private helpers are not public endpoints.
          if (!relativeApiPath || relativeApiPath.startsWith('_') || relativeApiPath.includes('..')) {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: 'Not Found' }));
            return;
          }

          const fileName = relativeApiPath + '.js';
          const filePath = path.join(process.cwd(), 'api', fileName);

          if (fs.existsSync(filePath)) {
            try {
              req.query = parseQuery(req.url);
              if (req.method && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
                req.body = await parseBody(req);
              }

              res.status = (statusCode: number) => {
                res.statusCode = statusCode;
                return res;
              };
              res.json = (data: unknown) => {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(data));
                return res;
              };

              const handlerModule = await import(`file://${filePath}?t=${Date.now()}`);
              await handlerModule.default(req, res);
            } catch (error) {
              console.error(`API Error ${apiPath}:`, error);
              res.statusCode = 500;
              res.end(JSON.stringify({ error: 'Internal Server Error' }));
            }
            return;
          }
        }
        next();
      });
    },
  };
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Load env file based on `mode` in the current working directory.
  // Set the third parameter to '' to load all env regardless of the `VITE_` prefix.
  const env = loadEnv(mode, process.cwd(), '');

  // Expose env variables to process.env for API handlers
  process.env = { ...process.env, ...env };

  return {
    plugins: [react(), apiMiddleware()],
    optimizeDeps: {
      include: ['lucide-react'],
    },
  };
});
