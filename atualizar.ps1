# Atualiza a extensao Configurador Next Fit a partir do GitHub.
# Baixa a versao mais recente do repositorio escrito em repo.txt e substitui os arquivos desta pasta.
# As regras e configuracoes NAO sao apagadas (ficam salvas no Chrome, nao nesta pasta).

$ErrorActionPreference = 'Stop'
$pasta = $PSScriptRoot
$tmp = $null
try {
    $repo = (Get-Content -Path (Join-Path $pasta 'repo.txt') -Raw -Encoding UTF8).Trim()
    if ($repo -notmatch '^[\w.-]+/[\w.-]+$' -or $repo.StartsWith('SEU-USUARIO/')) {
        throw "O arquivo repo.txt ainda nao tem o seu repositorio. Escreva nele: seu-usuario/freshchat-destaques"
    }

    $manifestAtual = Join-Path $pasta 'manifest.json'
    $versaoAtual = (Get-Content $manifestAtual -Raw -Encoding UTF8 | ConvertFrom-Json).version

    Write-Host ""
    Write-Host "Configurador Next Fit - atualizador" -ForegroundColor Magenta
    Write-Host "Repositorio: $repo"
    Write-Host "Versao instalada: $versaoAtual"
    Write-Host "Baixando a versao mais recente..."

    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $tmp = Join-Path $env:TEMP ("nfconfigurador-" + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tmp | Out-Null
    $zip = Join-Path $tmp 'ext.zip'
    Invoke-WebRequest -Uri "https://github.com/$repo/archive/refs/heads/main.zip" -OutFile $zip -UseBasicParsing
    Expand-Archive -Path $zip -DestinationPath (Join-Path $tmp 'x') -Force

    # acha a pasta que tem o manifest.json (na raiz do repositorio ou numa subpasta)
    $manifestNovo = Get-ChildItem -Path (Join-Path $tmp 'x') -Recurse -Filter 'manifest.json' |
        Sort-Object { $_.FullName.Length } | Select-Object -First 1
    if (-not $manifestNovo) { throw "Nao encontrei o manifest.json no repositorio $repo." }
    $origem = $manifestNovo.DirectoryName
    $versaoNova = (Get-Content $manifestNovo.FullName -Raw -Encoding UTF8 | ConvertFrom-Json).version

    Copy-Item -Path (Join-Path $origem '*') -Destination $pasta -Recurse -Force

    Write-Host ""
    if ($versaoNova -eq $versaoAtual) {
        Write-Host "Voce ja estava na versao mais recente ($versaoNova). Arquivos conferidos." -ForegroundColor Green
    } else {
        Write-Host "Pronto! Atualizado de $versaoAtual para $versaoNova." -ForegroundColor Green
    }
    Write-Host "Agora clique no icone da extensao no Chrome e depois em 'Recarregar extensao'." -ForegroundColor Yellow
}
catch {
    Write-Host ""
    Write-Host "Erro: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "Nada foi alterado na extensao." -ForegroundColor Red
}
finally {
    if ($tmp -and (Test-Path $tmp)) { Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}
