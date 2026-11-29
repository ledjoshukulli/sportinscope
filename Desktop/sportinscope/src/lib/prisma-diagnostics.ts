import { AsyncLocalStorage } from "node:async_hooks";

type Metrics = { label: string; count: number; durationMs: number };
const scopes = new AsyncLocalStorage<Metrics>();

export function prismaDiagnosticsEnabled(): boolean {
  return process.env.NODE_ENV === "development" && process.env.PRISMA_QUERY_DIAGNOSTICS === "1";
}

export async function measurePrismaOperation<T>(
  model: string | undefined,
  operation: string,
  run: () => Promise<T>,
): Promise<T> {
  const scope = scopes.getStore();
  const start = performance.now();
  try {
    return await run();
  } finally {
    const durationMs = performance.now() - start;
    if (scope) {
      scope.count += 1;
      scope.durationMs += durationMs;
    }
    console.info("[prisma-operation]", {
      scope: scope?.label ?? "unscoped",
      model: model ?? "raw",
      operation,
      durationMs: Math.round(durationMs * 100) / 100,
    });
  }
}

export async function withPrismaDiagnostics<T>(label: string, run: () => Promise<T>): Promise<T> {
  if (!prismaDiagnosticsEnabled()) return run();
  const metrics: Metrics = { label, count: 0, durationMs: 0 };
  const start = performance.now();
  return scopes.run(metrics, async () => {
    try {
      return await run();
    } finally {
      console.info("[prisma-scope]", {
        scope: label,
        operations: metrics.count,
        operationDurationMs: Math.round(metrics.durationMs * 100) / 100,
        elapsedMs: Math.round((performance.now() - start) * 100) / 100,
      });
    }
  });
}
