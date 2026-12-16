param([switch]$TestHost)
$ErrorActionPreference = "Stop"
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$compiler = Join-Path $framework 'csc.exe'
$flags = @('/nologo', '/optimize+', '/platform:x64', '/target:winexe', '/codepage:65001',
    '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll', '/r:System.Web.Extensions.dll')
$sources = @(Get-ChildItem -LiteralPath "$PSScriptRoot/native" -Filter '*.cs' | ForEach-Object FullName)
$exe = Join-Path $PSScriptRoot 'PiVoice.exe'
if ($TestHost) {
    New-Item -ItemType Directory -Force -Path "$PSScriptRoot/.work" | Out-Null
    $flags += '/define:FIXTURE'
    $sources += Join-Path $PSScriptRoot 'test\Fixture.cs'
    $exe = Join-Path $PSScriptRoot '.work/PiVoiceTest.exe'
    $speech = Get-ChildItem "$env:WINDIR/Microsoft.NET/assembly/GAC_MSIL/System.Speech" -Filter 'System.Speech.dll' -Recurse | Select-Object -First 1
    $audioTest = Join-Path $PSScriptRoot '.work\AudioTest.exe'
    & $compiler /nologo /target:exe /codepage:65001 "/r:$($speech.FullName)" "/out:$audioTest" (Join-Path $PSScriptRoot 'test\Audio.cs')
    if ($LASTEXITCODE) {throw '无法编译本地语音测试工具'}
}
& $compiler @flags "/out:$exe" @sources
if ($LASTEXITCODE) { throw '编译失败' }
Write-Output $exe
