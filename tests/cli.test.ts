import { execFileSync } from "node:child_process";
import { closeSync, openSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { program } from "../src/cli.js";
import { workspace } from "./workspace.js";

function runNode(...args: string[]) {
  const output = join(workspace(), "stdout");
  const fd = openSync(output, "w");
  try {
    execFileSync(process.execPath, ["--import", "tsx", ...args], { stdio: ["ignore", fd, "inherit"] });
  } finally {
    closeSync(fd);
  }
  return readFileSync(output, "utf8").trim();
}

it("can be imported when argv[1] does not name a file", () => {
  const output = runNode("--input-type=module", "-e",
    'process.argv[1] = "[eval]"; await import("./src/cli.ts"); console.log("imported");',
  );
  expect(output).toBe("imported");
});

it("runs through a symlink with --preserve-symlinks-main", () => {
  const project = join(workspace(), "project");
  symlinkSync(process.cwd(), project, "junction");
  const output = runNode("--preserve-symlinks-main", join(project, "src/cli.ts"), "--version");
  expect(output).toBe(program.version());
});

const invalid = async (name: string, args: string[]) => {
  const action = vi.fn();
  const command = program.commands.find(c => c.name() === name)!;
  command.exitOverride().configureOutput({ writeErr: () => {} }).action(action);
  await expect(command.parseAsync(args, { from: "user" })).rejects.toMatchObject({
    exitCode: 1, code: "commander.invalidArgument",
  });
  expect(action).not.toHaveBeenCalled();
};

it.each([
  ["run", "--since-days"], ["run", "--max-pages"], ["fetch", "--max-pages"],
  ["run", "--concurrency"], ["analyze", "--concurrency"], ["fetch", "--parallel"],
  ["analyze", "--parallel"], ["aggregate", "--parallel"], ["aggregate", "--min-cluster-size"],
  ["run", "--min-cluster-size"], ["verify", "--max-age-hours"], ["generate", "--max-age-hours"],
])("%s validates %s before starting a command", async (name, option) => {
  for (const value of ["0", "-1", "1.5", "NaN", "Infinity", "1x", "1e2", "", "9007199254740992"]) {
    await invalid(name, [option, value]);
  }
});

it("rejects unsafe names and invalid dates or thresholds", async () => {
  for (const name of ["run", "fetch", "analyze", "aggregate", "generate"]) {
    await invalid(name, ["../test"]);
    await invalid(name, [""]);
  }
  for (const name of ["fetch", "analyze"]) await invalid(name, ["--since", "2026-02-30"]);
  for (const value of ["", "NaN", "-1", "1.1", ".5x"]) await invalid("aggregate", ["--similarity", value]);
});
