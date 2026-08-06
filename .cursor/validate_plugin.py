#!/usr/bin/env python3
"""End-to-end sanity check for the AssetPatcher Unreal Engine plugin.

This does NOT compile the plugin (that needs a full Unreal Engine 5 install).
It verifies that the checked-out repository is internally consistent and that
the development toolchain is functional, which is the meaningful thing we can
prove for a bare UE plugin inside a Cloud Agent VM:

  1. The .uplugin manifest is valid JSON and declares modules.
  2. Every declared module has a matching <Name>.Build.cs and Private/Public dirs.
  3. Every module dependency that resolves to a sibling module actually exists.
  4. The C++ toolchain can compile and run a trivial program.
  5. The .NET SDK (Unreal's build-tooling runtime) is available.

Exits non-zero on the first hard failure so the install step fails loudly.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
GREEN, RED, YELLOW, BOLD, RESET = "\033[32m", "\033[31m", "\033[33m", "\033[1m", "\033[0m"

errors: list[str] = []
warnings: list[str] = []


def ok(msg: str) -> None:
    print(f"  {GREEN}\u2713{RESET} {msg}")


def fail(msg: str) -> None:
    errors.append(msg)
    print(f"  {RED}\u2717 {msg}{RESET}")


def warn(msg: str) -> None:
    warnings.append(msg)
    print(f"  {YELLOW}! {msg}{RESET}")


def section(title: str) -> None:
    print(f"\n{BOLD}{title}{RESET}")


def find_uplugin() -> Path | None:
    matches = sorted(REPO.glob("*.uplugin"))
    return matches[0] if matches else None


def validate_manifest() -> list[str]:
    """Return the list of declared module names."""
    section("Plugin manifest")
    uplugin = find_uplugin()
    if uplugin is None:
        fail("no .uplugin file found at repository root")
        return []

    try:
        data = json.loads(uplugin.read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError as exc:
        fail(f"{uplugin.name} is not valid JSON: {exc}")
        return []

    ok(f"{uplugin.name} is valid JSON")

    modules = data.get("Modules") or []
    if not modules:
        fail(f"{uplugin.name} declares no Modules")
        return []

    names: list[str] = []
    for mod in modules:
        name = mod.get("Name")
        mtype = mod.get("Type", "?")
        phase = mod.get("LoadingPhase", "?")
        if not name:
            fail("a module entry is missing its 'Name'")
            continue
        names.append(name)
        ok(f"module '{name}' (Type={mtype}, LoadingPhase={phase})")
    return names


BUILD_CLASS_RE = re.compile(r"class\s+(\w+)\s*:\s*ModuleRules")
DEP_RE = re.compile(r'"([A-Za-z_][A-Za-z0-9_]*)"')


def module_deps(build_cs: Path) -> set[str]:
    """Best-effort extraction of module names from *DependencyModuleNames blocks."""
    text = build_cs.read_text(encoding="utf-8", errors="replace")
    deps: set[str] = set()
    for block in re.finditer(
        r"DependencyModuleNames\.AddRange\s*\(\s*new\s+string\[\]\s*{(.*?)}",
        text,
        re.DOTALL,
    ):
        deps.update(DEP_RE.findall(block.group(1)))
    return deps


def validate_modules(declared: list[str]) -> None:
    section("Module layout")
    src = REPO / "Source"
    if not src.is_dir():
        fail("Source/ directory is missing")
        return

    found_on_disk = {p.name for p in src.iterdir() if p.is_dir()}

    for name in declared:
        mod_dir = src / name
        if not mod_dir.is_dir():
            fail(f"module '{name}' declared in .uplugin but Source/{name}/ is missing")
            continue

        build_cs = mod_dir / f"{name}.Build.cs"
        if not build_cs.is_file():
            fail(f"missing {name}/{name}.Build.cs")
        else:
            m = BUILD_CLASS_RE.search(build_cs.read_text(encoding="utf-8", errors="replace"))
            if not m:
                fail(f"{name}.Build.cs has no 'class ... : ModuleRules' declaration")
            elif m.group(1) != name:
                warn(f"{name}.Build.cs class is '{m.group(1)}', expected '{name}'")
            else:
                ok(f"{name}.Build.cs defines ModuleRules class '{name}'")

        for sub in ("Private", "Public"):
            if not (mod_dir / sub).is_dir():
                warn(f"module '{name}' has no {sub}/ directory")

        cpp = list(mod_dir.rglob("*.cpp"))
        hdr = list(mod_dir.rglob("*.h"))
        ok(f"module '{name}': {len(cpp)} .cpp, {len(hdr)} .h files")

    # Cross-check: modules on disk vs declared.
    for extra in sorted(found_on_disk - set(declared)):
        warn(f"Source/{extra}/ exists on disk but is not declared in .uplugin")

    # Cross-module dependency resolution.
    section("Module dependency resolution")
    declared_set = set(declared)
    for name in declared:
        build_cs = src / name / f"{name}.Build.cs"
        if not build_cs.is_file():
            continue
        for dep in sorted(module_deps(build_cs)):
            if dep in declared_set and dep != name:
                ok(f"'{name}' -> '{dep}' (resolved to sibling module)")


def validate_dotnet() -> None:
    section(".NET SDK (Unreal build-tooling runtime)")
    exe = shutil.which("dotnet")
    if not exe:
        fail("dotnet not found on PATH")
        return
    try:
        ver = subprocess.run(
            ["dotnet", "--version"], capture_output=True, text=True, timeout=120
        ).stdout.strip()
        ok(f"dotnet {ver} available at {exe}")
    except Exception as exc:  # noqa: BLE001
        fail(f"failed to run dotnet: {exc}")


def validate_cpp_toolchain() -> None:
    section("C++ toolchain (compile + run)")
    compilers = [c for c in ("clang++", "g++") if shutil.which(c)]
    if not compilers:
        fail("no C++ compiler (clang++/g++) found")
        return

    src = (
        "#include <cstdio>\n"
        "int main(){ std::printf(\"cpp-toolchain-ok\\n\"); return 0; }\n"
    )
    working = 0
    for name in compilers:
        compiler = shutil.which(name)
        with tempfile.TemporaryDirectory() as tmp:
            cpp = Path(tmp) / "probe.cpp"
            binf = Path(tmp) / "probe"
            cpp.write_text(src)
            try:
                subprocess.run(
                    [compiler, "-std=c++17", str(cpp), "-o", str(binf)],
                    check=True,
                    capture_output=True,
                    text=True,
                    timeout=120,
                )
                out = subprocess.run(
                    [str(binf)], capture_output=True, text=True, timeout=30
                ).stdout.strip()
            except subprocess.CalledProcessError as exc:
                warn(f"{name} could not compile a C++17 probe: {exc.stderr.strip()}")
                continue
            if out == "cpp-toolchain-ok":
                ok(f"{name} compiled and ran a C++17 program")
                working += 1
            else:
                warn(f"{name} probe produced unexpected output: {out!r}")

    if working == 0:
        fail("no C++ compiler could build and run a C++17 program")


def main() -> int:
    print(f"{BOLD}AssetPatcher environment validation{RESET}")
    print(f"repository: {REPO}")

    declared = validate_manifest()
    if declared:
        validate_modules(declared)
    validate_dotnet()
    validate_cpp_toolchain()

    section("Summary")
    if errors:
        print(f"  {RED}{len(errors)} error(s), {len(warnings)} warning(s){RESET}")
        for e in errors:
            print(f"    - {e}")
        return 1
    print(f"  {GREEN}all checks passed{RESET} ({len(warnings)} warning(s))")
    return 0


if __name__ == "__main__":
    sys.exit(main())
