param([switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSVersion.Major -lt 7 -or !$IsWindows -or [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') {
    throw '需要 Windows x64 和 PowerShell 7'
}
Push-Location -LiteralPath $PSScriptRoot
try {
    if ([version](node -p 'process.versions.node') -lt [version]'22.19.0') { throw '需要 Node.js 22.19 或更新版本' }
    $version=(Get-Content -LiteralPath ./package.json -Raw | ConvertFrom-Json).dependencies.'sherpa-onnx-node'
    $packages = @('sherpa-onnx-node','sherpa-onnx-win-x64')
    $missing = $packages | Where-Object {
        $file=Join-Path $PSScriptRoot "node_modules\$_\package.json"
        !(Test-Path -LiteralPath $file) -or (Get-Content $file -Raw | ConvertFrom-Json).version -ne $version
    }
    if ($missing) {
        npm ci --ignore-scripts --no-fund --no-audit --include=optional
        if ($LASTEXITCODE) { throw '无法安装 Windows 语音识别依赖' }
    }
    node -e "if (!require('sherpa-onnx-node').OnlineRecognizer) process.exit(1)"
    if ($LASTEXITCODE) { throw '无法载入语音识别库。请检查 x64 Node.js 与 Visual C++ 运行库。' }
    $model='sherpa-onnx-streaming-zipformer-zh-int8-2025-06-30'
    $archive='.work\model.tar.bz2'
    $digest='5A2832047EA1F97DD0DC595B816C230C4BAFAD65CFC0341FA57517CADC50AFD0'
    $hashes=@{
        'decoder.onnx'='06522AD63CEC0FDF6809F4E1DB9BB4F7D710C34582E3B35DB62AC60ECCAFAC7E'
        'encoder.int8.onnx'='5AC51E27981BB4DAB01BB9BE4958453BA50C3B61C063DDDA0EAB23FD3671AA4F'
        'joiner.int8.onnx'='B34584DC6F561089E1D747FEDEBB3765F2CAA72C927EF54D7CA55E5AE40A814B'
        'tokens.txt'='6193C7EA1C96D0D9A1E9652789B40D13A8A913B434A5451E93158F5A09FD6652'
    }
    function Test-VoiceFileHash([string]$File,[string]$Expected) {
        (Test-Path -LiteralPath $File) -and ((Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash -eq $Expected)
    }
    New-Item -ItemType Directory -Force -Path '.work','models' | Out-Null
    $needed=@($hashes.Keys | Where-Object { !(Test-VoiceFileHash "models\$_" $hashes[$_]) })
    if($needed.Count) {
        if(!(Test-VoiceFileHash $archive $digest)) {
            curl.exe --proto '=https' --proto-redir '=https' -fLSs --retry 2 -o $archive "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/$model.tar.bz2"
            if($LASTEXITCODE -or !(Test-VoiceFileHash $archive $digest)) { throw '中文识别模型下载或校验失败' }
        }
        $members=@($needed | ForEach-Object { "$model/$_" })
        tar.exe -xf $archive -C models --strip-components 1 @members
        if($LASTEXITCODE) { throw '模型解压失败' }
        foreach($name in $needed) {
            if(!(Test-VoiceFileHash "models\$name" $hashes[$name])) { throw "模型校验失败 $name" }
        }
    }
    if(!$SkipBuild) { & "$PSScriptRoot/build.ps1" }
} finally { Pop-Location }
