param([string]$AgentDir = $(if($env:PI_CODING_AGENT_DIR){$env:PI_CODING_AGENT_DIR}else{Join-Path $HOME '.pi\agent'}))
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSVersion.Major -lt 7 -or !$IsWindows) { throw '请在 Windows PowerShell 7 (pwsh) 下安装' }
$target = Join-Path $AgentDir 'extensions\pi-voice'
$files = @('engine.mjs','controller.mjs','speech.mjs','recognizer.mjs','bridge.mjs','PiVoice.exe','index.ts')
if (Test-Path -LiteralPath $target) {
    $entry=Join-Path $target 'index.ts'
    if (!(Test-Path -LiteralPath $entry) -or !(Select-String -SimpleMatch -LiteralPath $entry -Pattern 'pi-voice.windows.active' -Quiet)) {
        throw "同名目录已存在，未改动 $target"
    }
    if ((Get-Item -LiteralPath $target).LinkType) { throw '安装目录是链接，已停止' }
}
& "$PSScriptRoot/setup.ps1" | Out-Null
New-Item -ItemType Directory -Force -Path $target | Out-Null
foreach ($subDir in @('models','node_modules\sherpa-onnx-node','node_modules\sherpa-onnx-win-x64')) {
    $dest=Join-Path $target $subDir
    if ((Test-Path -LiteralPath $dest) -and (Get-Item -LiteralPath $dest).LinkType) {throw "安装目录是链接 $subDir"}
    New-Item -ItemType Directory -Path $dest -Force | Out-Null
    $runtime=@(Get-ChildItem -File -LiteralPath (Join-Path $PSScriptRoot $subDir) | Where-Object {
        if ($subDir -eq 'models') { $_.Name -in @('encoder.int8.onnx','decoder.onnx','joiner.int8.onnx','tokens.txt') }
        else { $_.Extension -in @('.node','.js','.json','.dll') }
    } | ForEach-Object {Join-Path $subDir $_.Name})
    $files=$runtime+$files
}
foreach ($name in $files) {
    $file=Join-Path $PSScriptRoot $name
    $to=Join-Path $target $name
    if ((Test-Path -LiteralPath $to) -and (Get-Item -LiteralPath $to).LinkType) {throw "安装文件是链接 $name"}
    if ((Test-Path -LiteralPath $to) -and (Get-FileHash -LiteralPath $file).Hash -eq (Get-FileHash -LiteralPath $to).Hash) {continue}
    Copy-Item -LiteralPath $file -Destination $to -ErrorAction Stop
    if ((Get-FileHash -LiteralPath $file).Hash -ne (Get-FileHash -LiteralPath $to).Hash) { throw "校验失败 $name" }
}
Write-Output "已安装 $target"
