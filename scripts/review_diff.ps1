<#
.SYNOPSIS
    On-demand, read-only local Qwen reviewer gatekeeper for NocturneVet.
.DESCRIPTION
    Checks if Ollama (127.0.0.1:11434) or OmniRoute (127.0.0.1:20128) is awake.
    If reachable, sends the current diff or workspace summary to the read-only
    local reviewer (qwen2.5-coder:7b primary, qwen3.5:9b fallback) to flag
    safety edge cases, schema bugs, or UTF-8/architecture violations.
    Never modifies any files. Exits 0 cleanly if services are offline.
#>
[CmdletBinding()]
param(
    [string]$OllamaBaseUrl = "http://127.0.0.1:11434",
    [string]$OmniRouteBaseUrl = "http://127.0.0.1:20128/v1",
    [string]$PrimaryModel = "qwen2.5-coder:7b",
    [string]$FallbackModel = "qwen3.5:9b"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

function Test-Endpoint {
    param([string]$Url)
    try {
        $req = [System.Net.WebRequest]::Create($Url)
        $req.Method = "GET"
        $req.Timeout = 2000
        $resp = $req.GetResponse()
        $resp.Close()
        return $true
    } catch {
        return $false
    }
}

$ollamaAlive = Test-Endpoint -Url "$OllamaBaseUrl/api/tags"
$omniRouteAlive = Test-Endpoint -Url "$OmniRouteBaseUrl/models"

if (-not $ollamaAlive -and -not $omniRouteAlive) {
    Write-Host "[review_diff] SKIPPED: Neither Ollama ($OllamaBaseUrl) nor OmniRoute ($OmniRouteBaseUrl) is running. Services are on-demand only."
    exit 0
}

# Build read-only review payload (never mutates repository files).
$diffContent = ""
if (Test-Path (Join-Path $RepoRoot ".git")) {
    try {
        $gitDiff = git diff --stat 2>$null
        $gitPatch = git diff --unified=2 2>$null
        if ($gitPatch) {
            $diffContent = ($gitDiff -join "`n") + "`n`n" + ($gitPatch -join "`n")
        }
    } catch {
        $diffContent = ""
    }
}

if ([string]::IsNullOrWhiteSpace($diffContent)) {
    $fileList = Get-ChildItem -Path $RepoRoot -Recurse -File |
        Where-Object { $_.FullName -notmatch '\\(\.venv|__pycache__|\.pytest_cache|node_modules|\.git)\\' } |
        ForEach-Object { $_.FullName.Substring($RepoRoot.Length + 1) } |
        Sort-Object
    $diffContent = "No active git diff. Workspace files:`n" + ($fileList -join "`n")
}

if ($diffContent.Length -gt 12000) {
    $diffContent = $diffContent.Substring(0, 12000) + "`n... [truncated]"
}

$systemPrompt = @"
You are a strictly READ-ONLY code and safety reviewer for NocturneVet (100% feline late-night triage).
Do NOT suggest writing files automatically. Review the provided diff/summary and concisely flag only:
1. Feline safety or negation/exposure edge cases
2. JSON schema or strict validation bugs
3. BOM-free UTF-8, PowerShell 5.1, or architecture violations (no LLM in Layer 1, on-demand services only)
If everything looks clean, respond with: PASS - No blocking issues found.
"@

$userPrompt = "Review this NocturneVet change summary:`n`n$diffContent"

if ($ollamaAlive) {
    try {
        $tags = Invoke-RestMethod -Uri "$OllamaBaseUrl/api/tags" -Method Get -TimeoutSec 5
        $installed = @()
        if ($tags -and $tags.models) {
            $installed = $tags.models | ForEach-Object { $_.name }
        }

        $selectedModel = $null
        if ($installed -contains $PrimaryModel) {
            $selectedModel = $PrimaryModel
        } elseif ($installed -contains $FallbackModel) {
            $selectedModel = $FallbackModel
        } elseif ($installed | Where-Object { $_ -like "$PrimaryModel*" }) {
            $selectedModel = ($installed | Where-Object { $_ -like "$PrimaryModel*" } | Select-Object -First 1)
        } elseif ($installed | Where-Object { $_ -like "$FallbackModel*" }) {
            $selectedModel = ($installed | Where-Object { $_ -like "$FallbackModel*" } | Select-Object -First 1)
        }

        if ($selectedModel) {
            Write-Host "[review_diff] Using read-only local Ollama reviewer: $selectedModel"
            $body = @{
                model = $selectedModel
                stream = $false
                messages = @(
                    @{ role = "system"; content = $systemPrompt },
                    @{ role = "user"; content = $userPrompt }
                )
            } | ConvertTo-Json -Depth 5

            $utf8Bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
            $response = Invoke-RestMethod -Uri "$OllamaBaseUrl/api/chat" -Method Post -Body $utf8Bytes -ContentType "application/json; charset=utf-8" -TimeoutSec 60
            Write-Host "----- READ-ONLY REVIEWER FEEDBACK ($selectedModel) -----"
            Write-Host $response.message.content
            Write-Host "--------------------------------------------------------"
            exit 0
        } else {
            Write-Host "[review_diff] Ollama is online, but neither $PrimaryModel nor $FallbackModel is pulled locally."
        }
    } catch {
        Write-Host "[review_diff] WARNING: Ollama reviewer call failed: $($_.Exception.Message)"
    }
}

if ($omniRouteAlive) {
    try {
        Write-Host "[review_diff] Attempting read-only reviewer via OmniRoute ($OmniRouteBaseUrl)..."
        $body = @{
            model = $PrimaryModel
            messages = @(
                @{ role = "system"; content = $systemPrompt },
                @{ role = "user"; content = $userPrompt }
            )
            temperature = 0
        } | ConvertTo-Json -Depth 5

        $utf8Bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
        $response = Invoke-RestMethod -Uri "$OmniRouteBaseUrl/chat/completions" -Method Post -Body $utf8Bytes -ContentType "application/json; charset=utf-8" -TimeoutSec 60
        Write-Host "----- READ-ONLY REVIEWER FEEDBACK (OmniRoute) -----"
        Write-Host $response.choices[0].message.content
        Write-Host "---------------------------------------------------"
        exit 0
    } catch {
        Write-Host "[review_diff] WARNING: OmniRoute reviewer call failed: $($_.Exception.Message)"
    }
}

Write-Host "[review_diff] SKIPPED: No configured reviewer model responded."
exit 0
