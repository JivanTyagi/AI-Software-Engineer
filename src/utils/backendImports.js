import { isBuiltin } from "node:module";
import { posix as path } from "node:path";

// Check static ESM imports against the production manifest and generated scaffold.
export function backendImportErrors(file, source, manifest, registry) {
  const errors = [];
  const imports = /^\s*import\s+(?:(.*?)\s+from\s+)?['"]([^'"]+)['"]/gm;
  for (const [, binding, specifier] of source.matchAll(imports)) {
    if (specifier.startsWith(".")) {
      const target = path.join(path.dirname(file), specifier);
      const entry = registry.find(item => item.path === target);
      if (binding && /^[\w$]/.test(binding) && entry?.defaultExport === null) {
        errors.push(`${file}: ${target} has no default export. Use ${entry.importStatement || "a named import"}`);
      }
      continue;
    }
    if (isBuiltin(specifier) || specifier.startsWith("#")) continue;
    const name = specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
    if (!Object.hasOwn(manifest.dependencies || {}, name) && !Object.hasOwn(manifest.optionalDependencies || {}, name)) {
      const hint = name === "bcrypt" && manifest.dependencies?.bcryptjs ? " Use bcryptjs." : "";
      errors.push(`${file}: "${name}" is missing from backend production dependencies.${hint}`);
    }
  }
  return errors;
}
