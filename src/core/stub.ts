// Placeholder API used until a module is implemented: every method is a no-op that warns once.

export function stubApi<T extends object>(moduleName: string): T {
  const warned = new Set<string>();
  return new Proxy({} as T, {
    get(_target, prop) {
      return (..._args: unknown[]) => {
        const key = String(prop);
        if (!warned.has(key)) {
          warned.add(key);
          console.warn(`[stub] ${moduleName}.${key}() is not implemented yet`);
        }
        return undefined;
      };
    },
  });
}
