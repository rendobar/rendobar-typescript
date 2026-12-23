/**
 * Type-checks every ```ts block in every package README, against the package's
 * own source and the real types of the frameworks the block imports. A README
 * example that stops compiling fails CI here instead of in a user's editor.
 *
 *   pnpm readmes
 *
 * Each block is compiled as its own file, with the package's tsconfig, in a
 * scratch folder inside the package so imports resolve from its node_modules.
 * A block whose first line is a file name comment (`// app.module.ts`) is
 * compiled under that name, so one block can import another (`./app.module`).
 * The package's own name resolves to its src, so no build is needed first.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FILE_NAME = /^\/\/ ([\w.-]+\.ts)\r?\n/;
const BLOCK = /```ts\r?\n([\s\S]*?)```/g;

function snippets(readme: string): Array<{ name: string; code: string }> {
  return [...readme.matchAll(BLOCK)].map((m, i) => {
    const code = m[1] ?? "";
    return { name: FILE_NAME.exec(code)?.[1] ?? `snippet-${i + 1}.ts`, code };
  });
}

let failed = false;
for (const entry of readdirSync(join(root, "packages"), { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const dir = join(root, "packages", entry.name);
  const { name } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const blocks = snippets(readFileSync(join(dir, "README.md"), "utf8"));
  if (blocks.length === 0) {
    console.error(`${name}: README has no ts blocks to check`);
    failed = true;
    continue;
  }

  // The package's own compiler, run as a CLI (TypeScript 7 has no stable JS API),
  // so the check uses the version its tests use.
  const tsc = join(dir, "node_modules", "typescript", "bin", "tsc");
  const scratch = join(dir, ".readme-snippets");
  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(scratch);
  try {
    const files = blocks.map((b) => {
      writeFileSync(join(scratch, b.name), b.code);
      return b.name;
    });
    writeFileSync(
      join(scratch, "tsconfig.json"),
      JSON.stringify({
        extends: "../tsconfig.json",
        compilerOptions: {
          noEmit: true,
          rootDir: "..",
          paths: { [name]: ["../src/index.ts"], [`${name}/*`]: ["../src/*.ts"] },
        },
        include: [],
        files,
      }),
    );
    // Type libraries (`types: ["node"]`) resolve from the package's own folder.
    const run = spawnSync(process.execPath, [tsc, "-p", join(scratch, "tsconfig.json"), "--pretty", "false"], { cwd: dir, encoding: "utf8" });
    const output = (run.stdout + run.stderr).trim();
    const errors = output.split("\n").filter((l) => / error TS\d+/.test(l)).length;
    if (run.status !== 0) {
      failed = true;
      console.error(output);
    }
    console.log(`${name}: ${blocks.length} README blocks, ${errors} errors`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
process.exit(failed ? 1 : 0);
