<#
.SYNOPSIS
    Setzt OPENROUTER_API_KEY (und optional OPENROUTER_MODEL) sicher lokal in .env
    oder direkt in einem Kubernetes-Secret für nyxta-blog.

.EXAMPLE
    .\scripts\set-openrouter-key.ps1
.EXAMPLE
    .\scripts\set-openrouter-key.ps1 -Target local -Model "anthropic/claude-sonnet-4.5"
.EXAMPLE
    .\scripts\set-openrouter-key.ps1 -Target k8s -Namespace blog -SecretName nyxta-blog-env -Deployment nyxta-blog
#>

[CmdletBinding()]
param(
    [ValidateSet('', 'local', 'k8s')]
    [string]$Target = '',

    [string]$Model = '',

    [string]$Namespace = '',
    [string]$SecretName = '',
    [string]$Deployment = '',

    [switch]$SkipVerify
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$EnvPath = Join-Path $RepoRoot '.env'
$EnvExamplePath = Join-Path $RepoRoot '.env.example'
$DefaultModel = 'google/gemini-2.5-flash'

function Read-PlainSecret {
    param([string]$Prompt)
    $secure = Read-Host -Prompt $Prompt -AsSecureString
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {
        return [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    } finally {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

function Test-OpenRouterKey {
    param([string]$ApiKey)
    Write-Host 'Prüfe API-Key gegen OpenRouter ...' -ForegroundColor Cyan
    try {
        $resp = Invoke-RestMethod -Method Get -Uri 'https://openrouter.ai/api/v1/auth/key' -Headers @{
            Authorization = "Bearer $ApiKey"
        } -TimeoutSec 15
        $label = $null
        if ($resp -and $resp.data -and $resp.data.label) {
            $label = $resp.data.label
        }
        if ($label) {
            Write-Host "OK: OpenRouter-Key gültig (Label: $label)." -ForegroundColor Green
        } else {
            Write-Host 'OK: OpenRouter-Key gültig.' -ForegroundColor Green
        }
        return $true
    } catch {
        Write-Warning "OpenRouter-Prüfung fehlgeschlagen: $($_.Exception.Message)"
        $cont = Read-Host 'Trotzdem speichern? [j/N]'
        return ($cont -match '^(j|ja|y|yes)$')
    }
}

function Set-EnvVarInFile {
    param(
        [string]$FilePath,
        [string]$Key,
        [string]$Value
    )

    $lines = New-Object System.Collections.Generic.List[string]
    if (Test-Path -LiteralPath $FilePath) {
        foreach ($line in [System.IO.File]::ReadAllLines($FilePath)) {
            $lines.Add($line)
        }
    }

    $activePattern = "^\s*$([regex]::Escape($Key))\s*="
    $commentedPattern = "^\s*#\s*$([regex]::Escape($Key))\s*="
    $newLine = "$Key=$Value"

    $updated = $false
    for ($i = 0; $i -lt $lines.Count; $i++) {
        if ($lines[$i] -match $activePattern) {
            $lines[$i] = $newLine
            $updated = $true
            break
        }
    }

    if (-not $updated) {
        for ($i = 0; $i -lt $lines.Count; $i++) {
            if ($lines[$i] -match $commentedPattern) {
                $lines[$i] = $newLine
                $updated = $true
                break
            }
        }
    }

    if (-not $updated) {
        if ($lines.Count -gt 0 -and $lines[$lines.Count - 1] -ne '') {
            $lines.Add('')
        }
        $lines.Add($newLine)
    }

    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($FilePath, ($lines -join "`n") + "`n", $utf8NoBom)
}

Write-Host ''
Write-Host 'nyxta-blog — OpenRouter API-Key einrichten' -ForegroundColor White
Write-Host '------------------------------------------' -ForegroundColor DarkGray

if (-not $Target) {
    Write-Host 'Ziel auswählen:'
    Write-Host '  [1] Lokal in .env (Standard)'
    Write-Host '  [2] Kubernetes-Secret patchen (kubectl)'
    $choice = Read-Host 'Auswahl [1]'
    if ($choice -eq '2') {
        $Target = 'k8s'
    } else {
        $Target = 'local'
    }
}

$apiKey = (Read-PlainSecret -Prompt 'OpenRouter API-Key (sk-or-v1-...)').Trim()
if (-not $apiKey) {
    Write-Error 'Kein API-Key eingegeben. Abbruch.'
    exit 1
}

if (-not $apiKey.StartsWith('sk-or-')) {
    Write-Warning 'Hinweis: OpenRouter-Keys beginnen normalerweise mit "sk-or-".'
}

if (-not $SkipVerify) {
    if (-not (Test-OpenRouterKey -ApiKey $apiKey)) {
        Write-Host 'Abgebrochen, nichts geändert.' -ForegroundColor Yellow
        exit 1
    }
}

if (-not $Model) {
    $modelInput = (Read-Host "OpenRouter-Modell (Enter für Standard: $DefaultModel)").Trim()
    if ($modelInput) {
        $Model = $modelInput
    } else {
        $Model = $DefaultModel
    }
}

if ($Target -eq 'local') {
    if (-not (Test-Path -LiteralPath $EnvPath)) {
        if (Test-Path -LiteralPath $EnvExamplePath) {
            Copy-Item -LiteralPath $EnvExamplePath -Destination $EnvPath
            Write-Host "Neue .env aus .env.example erstellt: $EnvPath" -ForegroundColor DarkGray
        } else {
            New-Item -ItemType File -Path $EnvPath | Out-Null
        }
    }

    Set-EnvVarInFile -FilePath $EnvPath -Key 'OPENROUTER_API_KEY' -Value $apiKey
    Set-EnvVarInFile -FilePath $EnvPath -Key 'OPENROUTER_MODEL' -Value $Model

    Write-Host ''
    Write-Host "Gespeichert in $EnvPath" -ForegroundColor Green
    Write-Host "  OPENROUTER_API_KEY = ******** (gesetzt)"
    Write-Host "  OPENROUTER_MODEL   = $Model"
    Write-Host 'Hinweis: Starte den Dev-Server (npm run dev) neu, damit die neue .env geladen wird.' -ForegroundColor DarkGray
    exit 0
}

# Kubernetes-Modus
if (-not (Get-Command kubectl -ErrorAction SilentlyContinue)) {
    Write-Error 'kubectl wurde nicht im PATH gefunden.'
    exit 1
}

if (-not $Namespace) {
    $Namespace = (Read-Host 'Kubernetes Namespace (z. B. tenant-root oder nyxta-blog)').Trim()
}
if (-not $SecretName) {
    $SecretName = (Read-Host 'Secret-Name (z. B. nyxta-blog-env)').Trim()
}
if (-not $Namespace -or -not $SecretName) {
    Write-Error 'Namespace und Secret-Name müssen angegeben werden.'
    exit 1
}

$keyB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($apiKey))
$modelB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($Model))
$patchObj = @{
    data = @{
        OPENROUTER_API_KEY = $keyB64
        OPENROUTER_MODEL   = $modelB64
    }
}
$patchJson = $patchObj | ConvertTo-Json -Compress

Write-Host "Patche Secret $Namespace/$SecretName ..." -ForegroundColor Cyan
& kubectl -n $Namespace patch secret $SecretName --type=merge -p $patchJson
if ($LASTEXITCODE -ne 0) {
    Write-Error 'kubectl patch fehlgeschlagen.'
    exit $LASTEXITCODE
}

Write-Host "OK: Secret $Namespace/$SecretName aktualisiert (OPENROUTER_MODEL=$Model)." -ForegroundColor Green

if (-not $Deployment) {
    $Deployment = (Read-Host 'Optionales Deployment zum Neustarten (Enter zum Überspringen, z. B. nyxta-blog)').Trim()
}
if ($Deployment) {
    & kubectl -n $Namespace rollout restart "deployment/$Deployment"
    if ($LASTEXITCODE -eq 0) {
        Write-Host "Rollout für deployment/$Deployment ausgelöst." -ForegroundColor Green
    }
}
