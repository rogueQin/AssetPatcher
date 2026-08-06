#!/usr/bin/env bash
# Idempotent bootstrap for the AssetPatcher Unreal Engine plugin.
#
# The repository is a bare UE5 plugin (editor module "AssetPatcher" + runtime
# module "AssetLoader"). Compiling the C++ requires a full Unreal Engine 5
# install, which is not provisioned here. This script installs the toolchains
# needed to work on the plugin source and validates that the repository
# structure is internally consistent.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

log() { printf '\n\033[1;34m==>\033[0m %s\n' "$*"; }

# --- System packages (idempotent) -----------------------------------------
# .NET SDK is the language/runtime of Unreal's build tooling (UnrealBuildTool,
# AutomationTool, and every .Build.cs / .Target.cs file). jq is a convenience
# for reading the .uplugin manifest. libstdc++-14-dev provides the C++ standard
# library headers that the system clang-18 (which defaults to the gcc-14
# toolchain) needs to compile C++.
NEED_PKGS=()
command -v dotnet >/dev/null 2>&1 || NEED_PKGS+=("dotnet-sdk-8.0")
command -v jq     >/dev/null 2>&1 || NEED_PKGS+=("jq")
dpkg -s libstdc++-14-dev >/dev/null 2>&1 || NEED_PKGS+=("libstdc++-14-dev")

if [ "${#NEED_PKGS[@]}" -gt 0 ]; then
	log "Installing system packages: ${NEED_PKGS[*]}"
	export DEBIAN_FRONTEND=noninteractive
	sudo apt-get update -qq
	sudo apt-get install -y --no-install-recommends "${NEED_PKGS[@]}"
else
	log "System packages already present (dotnet, jq)"
fi

# Keep .NET from phoning home / writing first-run noise during CI-style runs.
export DOTNET_CLI_TELEMETRY_OPTOUT=1
export DOTNET_NOLOGO=1

# --- Validate the plugin repository ---------------------------------------
log "Validating plugin structure"
python3 "$REPO_ROOT/.cursor/validate_plugin.py"

log "Environment ready"
