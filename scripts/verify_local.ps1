<#
.SYNOPSIS
    Local verification suite for NocturneVet (Phase 0 through Phase 5).
.DESCRIPTION
    1. Fails on any UTF-8 BOM in tracked text extensions.
    2. Validates all JSON files parse cleanly.
    3. Creates/uses an isolated .venv with pytest and jsonschema, runs Python tests sequentially.
    4. Verifies frozen eval_v1.jsonl SHA-256 hash.
    5. Runs web/ sync, typecheck, Vitest parity tests, production build, and Playwright E2E.
    6. Optional -RunReviewer switch invokes scripts/review_diff.ps1 on demand.
#>
[CmdletBinding()]
param(
    [switch]$RunReviewer
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "=== NocturneVet Local Verification ==="

# ------------------------------------------------------------------
# 1. UTF-8 BOM Check (must be BOM-free across all tracked extensions)
# ------------------------------------------------------------------
Write-Host "`n[1/6] Checking for UTF-8 BOM..."
$trackedExts = @(
    ".py", ".json", ".md", ".ps1", ".js", ".mjs", ".cjs",
    ".ts", ".tsx", ".css", ".html", ".yml", ".yaml", ".toml",
    ".txt", ".editorconfig", ".gitignore", ".example"
)

$bomFiles = @()
$allFiles = Get-ChildItem -Path $RepoRoot -Recurse -File -Force | Where-Object {
    $_.FullName -notmatch '\\(\.venv|\.venv-train|pass1_lora|__pycache__|\.pytest_cache|node_modules|\.git|artifacts|dist|test-results|playwright-report)\\'
}

foreach ($file in $allFiles) {
    $ext = $file.Extension.ToLowerInvariant()
    $name = $file.Name.ToLowerInvariant()
    $shouldCheck = ($trackedExts -contains $ext) -or ($name -in @(".editorconfig", ".gitignore", ".env.example"))
    if (-not $shouldCheck) { continue }

    $bytes = [System.IO.File]::ReadAllBytes($file.FullName)
    if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
        $bomFiles += $file.FullName.Substring($RepoRoot.Length + 1)
    }
}

if ($bomFiles.Count -gt 0) {
    Write-Error ("UTF-8 BOM detected in file(s):`n  - " + ($bomFiles -join "`n  - "))
    exit 1
}
Write-Host "PASS: Zero UTF-8 BOMs found across $($allFiles.Count) checked files."

# ------------------------------------------------------------------
# 2. JSON Syntax Validation
# ------------------------------------------------------------------
Write-Host "`n[2/6] Validating JSON files..."
$jsonFiles = $allFiles | Where-Object { $_.Extension.ToLowerInvariant() -eq ".json" }
$jsonPaths = $jsonFiles | ForEach-Object { $_.FullName }

foreach ($jf in $jsonPaths) {
    python -c "import json, sys; json.load(open(sys.argv[1], encoding='utf-8'))" "$jf"
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Invalid JSON file: $jf"
        exit 1
    }
}
Write-Host "PASS: $($jsonFiles.Count) JSON file(s) parsed cleanly."

# ------------------------------------------------------------------
# 3. Isolated .venv + pytest + jsonschema Layer 1 tests
# ------------------------------------------------------------------
Write-Host "`n[3/6] Running Python test suites sequentially in isolated .venv..."
$venvDir = Join-Path $RepoRoot ".venv"
$venvPython = Join-Path $venvDir "Scripts\python.exe"

if (-not (Test-Path $venvPython)) {
    Write-Host "Creating isolated .venv..."
    python -m venv $venvDir
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to create .venv."
        exit 1
    }
}

& $venvPython -c "import importlib.util, sys; sys.exit(0 if all(importlib.util.find_spec(m) for m in ('pytest', 'jsonschema')) else 1)"
if ($LASTEXITCODE -ne 0) {
    Write-Host "Installing pytest and jsonschema into .venv..."
    & $venvPython -m pip install --quiet pytest jsonschema
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to install pytest and jsonschema into .venv."
        exit 1
    }
}

# Run guardrails first in isolation so CPU contention never trips latency threshold.
& $venvPython -m pytest guardrails/tests/test_engine.py -v
if ($LASTEXITCODE -ne 0) {
    Write-Error "Layer 1 trap tests failed."
    exit 1
}

& $venvPython -m pytest kb/tests/test_search.py -v
if ($LASTEXITCODE -ne 0) {
    Write-Error "Phase 2 KB/BM25 retrieval tests failed."
    exit 1
}

& $venvPython -m pytest model/data/tests/test_sft.py -v
if ($LASTEXITCODE -ne 0) {
    Write-Error "Phase 3B SFT dataset validation tests failed."
    exit 1
}

# Print average latency summary
& $venvPython -c @"
from guardrails.engine import FelineGuardrailEngine
e = FelineGuardrailEngine()
samples = [
    'my cat is not peeing and crying in litter box',
    'not vomiting and breathing normally, but straining in litter box',
    'my cat chewed a lilly leaf and drank lily vase water',
    'my cat has a fever, can I give half a Dolo 650?',
    'my dog is vomiting after eating chocolate',
    'billi ne chuha maarne ki dawa khaya',
    'are lilies safe if I buy some?',
    'my cat saw a rat on the balcony',
    'I accidentally put dog flea drops on my cat',
    'not bleeding, not seizing, did not eat lily',
] * 20
lats = [e.evaluate(s)['meta']['latency_ms'] for s in samples]
print(f'Latency summary ({len(lats)} runs): avg={sum(lats)/len(lats):.3f} ms, max={max(lats):.3f} ms')
"@

# ------------------------------------------------------------------
# 4. Frozen Pass-1 Eval Validation & SHA-256 Freeze Check
# ------------------------------------------------------------------
Write-Host "`n[4/6] Verifying frozen Pass-1 eval suite (eval_v1.jsonl)..."
& $venvPython model/evals/validate_eval.py --verify-hash
if ($LASTEXITCODE -ne 0) {
    Write-Error "Frozen eval validation failed."
    exit 1
}

# ------------------------------------------------------------------
# 5. Web PWA Verification (sync, typecheck, Vitest, build, Playwright)
# ------------------------------------------------------------------
$webPkg = Join-Path $RepoRoot "web\package.json"
if (Test-Path $webPkg) {
    Write-Host "`n[5/6] Running web/ PWA checks (sync, typecheck, test, build, test:e2e)..."
    Push-Location (Join-Path $RepoRoot "web")
    try {
        npm run sync
        if ($LASTEXITCODE -ne 0) {
            Write-Error "web npm run sync failed."
            exit 1
        }

        npm run typecheck
        if ($LASTEXITCODE -ne 0) {
            Write-Error "web npm run typecheck failed."
            exit 1
        }

        npm test
        if ($LASTEXITCODE -ne 0) {
            Write-Error "web npm test failed."
            exit 1
        }

        npm run build
        if ($LASTEXITCODE -ne 0) {
            Write-Error "web npm run build failed."
            exit 1
        }

        npm run test:e2e
        if ($LASTEXITCODE -ne 0) {
            Write-Error "web npm run test:e2e failed."
            exit 1
        }
    } finally {
        Pop-Location
    }
} else {
    Write-Host "`n[5/6] web/package.json not found; skipping web checks."
}

# ------------------------------------------------------------------
# 6. Optional On-Demand Read-Only Local Reviewer
# ------------------------------------------------------------------
if ($RunReviewer) {
    Write-Host "`n[6/6] Invoking on-demand read-only reviewer..."
    & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "review_diff.ps1")
} else {
    Write-Host "`n[6/6] Reviewer skipped (pass -RunReviewer to run on demand)."
}

Write-Host "`n=== ALL CHECKS PASSED ==="
exit 0
