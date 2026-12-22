param(
    [Parameter(Mandatory = $true)]
    [string]$MobilePath
)

$expoPackage = Join-Path $MobilePath "node_modules/expo/package.json"
$routerPlugin = Join-Path $MobilePath "node_modules/expo-router/app.plugin.js"
if ((Test-Path -LiteralPath $expoPackage -PathType Leaf) -and
    (Test-Path -LiteralPath $routerPlugin -PathType Leaf)) {
    return
}

$npmCommand = Get-Command npm.cmd, npm -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $npmCommand) {
    throw "O npm não foi encontrado. Instale o Node.js e confirme que ele está disponível no PATH."
}

Write-Host "Restaurando as dependências do app a partir do package-lock.json..."
& $npmCommand ci --include=dev --no-audit --no-fund
if ($LASTEXITCODE -ne 0) {
    throw "A instalação das dependências do app falhou com o código $LASTEXITCODE."
}
if ((-not (Test-Path -LiteralPath $expoPackage -PathType Leaf)) -or
    (-not (Test-Path -LiteralPath $routerPlugin -PathType Leaf))) {
    throw "A instalação terminou, mas o Expo ou o plugin do Expo Router ainda está ausente."
}
