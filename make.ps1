<#
.SYNOPSIS
    PowerShell shim for the Makefile targets, for use on Windows where GNU make
    is absent and `python3` does not resolve.

.DESCRIPTION
    Mirrors Makefile targets and command order exactly. Keep the two files in
    sync — see CLAUDE.md "Fork status" for the drift risk this creates.

.USAGE
    .\make.ps1            # same as: .\make.ps1 all
    .\make.ps1 <target>    # all | regen | test | cockpit | check | excel | clean
#>

param(
    [Parameter(Position = 0)]
    [ValidateSet("all", "regen", "test", "cockpit", "check", "excel", "clean")]
    [string]$Target = "all"
)

$ErrorActionPreference = "Stop"

$PYTHON = if ($env:PYTHON) { $env:PYTHON } else { "python" }

function Invoke-Step {
    param([string]$Exe, [string[]]$CmdArgs)
    Write-Host "> $Exe $($CmdArgs -join ' ')"
    & $Exe @CmdArgs
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Command failed (exit $LASTEXITCODE): $Exe $($CmdArgs -join ' ')"
        exit $LASTEXITCODE
    }
}

function Step-Regen {
    Invoke-Step "node" @("build/regen_reference.js")
}

function Step-Test {
    Invoke-Step "node" @("tests/audit.js")
    Invoke-Step "node" @("tests/audit2.js")
    Invoke-Step "node" @("tests/reduction.js")
}

function Step-Check {
    Invoke-Step $PYTHON @("tests/check_consistency.py")
}

function Step-Cockpit {
    Invoke-Step $PYTHON @("build/assemble_cockpit.py")
}

function Step-Excel {
    Invoke-Step $PYTHON @("build/build_v2_p1.py")
    Invoke-Step $PYTHON @("build/build_v2_p2.py")
    Invoke-Step $PYTHON @("build/build_v2_p3.py")
    Invoke-Step $PYTHON @("build/build_v2_p4.py")
    Invoke-Step $PYTHON @("build/build_v2_p5.py")
}

function Step-Clean {
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue -Path ".build", "__pycache__", "src/__pycache__", "tests/__pycache__"
}

switch ($Target) {
    "all" {
        Step-Regen
        Step-Test
        Step-Cockpit
        Step-Check
    }
    "regen"   { Step-Regen }
    "test"    { Step-Test }
    "cockpit" { Step-Cockpit }
    "check"   { Step-Check }
    "excel"   { Step-Excel }
    "clean"   { Step-Clean }
}

exit 0
