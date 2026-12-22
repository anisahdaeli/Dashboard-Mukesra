<#
.SYNOPSIS
  Meratakan (flatten) struktur folder bertingkat src/ ke folder staging dist/
  agar siap dipush ke Google Apps Script menggunakan clasp.

.DESCRIPTION
  Google Apps Script tidak mendukung subfolder di editor. Skrip ini:
  1. Membersihkan/membuat ulang direktori staging (default: dist/).
  2. Menyalin appsscript.json ke direktori staging.
  3. Mengumpulkan seluruh file *.gs dan *.html dari src/ (dan opsional tests/).
  4. Memvalidasi keunikan nama file global (mencegah file saling menimpa).
  5. Menyalin seluruh file yang valid ke direktori staging.

.PARAMETER SourceDir
  Direktori sumber kode aplikasi (default: src).

.PARAMETER OutputDir
  Direktori staging hasil flatten (default: dist).

.PARAMETER IncludeTests
  Sertakan file *.gs dari direktori tests/ (opsional untuk environment DEV/STG).
#>

[CmdletBinding()]
param(
  [string]$SourceDir = "src",
  [string]$OutputDir = "dist",
  [switch]$IncludeTests
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$ResolvedSource = Join-Path $RepoRoot $SourceDir
$ResolvedOutput = Join-Path $RepoRoot $OutputDir
$ManifestPath = Join-Path $RepoRoot "appsscript.json"

if (-not (Test-Path $ManifestPath)) {
  Write-Error "Manifest tidak ditemukan: $ManifestPath"
  exit 1
}

if (-not (Test-Path $ResolvedSource)) {
  Write-Error "Direktori sumber tidak ditemukan: $ResolvedSource"
  exit 1
}

# Kumpulkan seluruh file .gs dan .html dari src/ (dan opsional tests/)
$SearchRoots = @($ResolvedSource)
if ($IncludeTests) {
  $ResolvedTests = Join-Path $RepoRoot "tests"
  if (Test-Path $ResolvedTests) {
    $SearchRoots += $ResolvedTests
  } else {
    Write-Warning "Direktori tests/ tidak ditemukan, dilewati."
  }
}

$CollectedFiles = @()
foreach ($Root in $SearchRoots) {
  $Found = Get-ChildItem -Path $Root -Recurse -File | Where-Object {
    $_.Extension -in @(".gs", ".html")
  }
  $CollectedFiles += $Found
}

# Validasi keunikan nama file global
$NameMap = @{}
$Duplicates = @()
foreach ($File in $CollectedFiles) {
  $Key = $File.Name.ToLowerInvariant()
  if ($NameMap.ContainsKey($Key)) {
    $Duplicates += "Duplikat nama file '$($File.Name)':`n  - $($NameMap[$Key])`n  - $($File.FullName)"
  } else {
    $NameMap[$Key] = $File.FullName
  }
}

if ($Duplicates.Count -gt 0) {
  Write-Error ("Validasi gagal! Ditemukan nama file duplikat yang akan saling menimpa di Apps Script:`n" + ($Duplicates -join "`n"))
  exit 1
}

# Bersihkan dan buat ulang folder staging
if (Test-Path $ResolvedOutput) {
  Remove-Item -Path $ResolvedOutput -Recurse -Force
}
New-Item -ItemType Directory -Path $ResolvedOutput -Force | Out-Null

# Salin appsscript.json
Copy-Item -Path $ManifestPath -Destination (Join-Path $ResolvedOutput "appsscript.json") -Force

# Salin seluruh file .gs dan .html ke folder staging
$GsCount = 0
$HtmlCount = 0
foreach ($File in $CollectedFiles) {
  Copy-Item -Path $File.FullName -Destination (Join-Path $ResolvedOutput $File.Name) -Force
  if ($File.Extension -eq ".gs") { $GsCount++ }
  if ($File.Extension -eq ".html") { $HtmlCount++ }
}

Write-Output "Flatten selesai -> $ResolvedOutput"
Write-Output "Ringkasan: 1 manifest (appsscript.json), $GsCount file .gs, $HtmlCount file .html"
exit 0
