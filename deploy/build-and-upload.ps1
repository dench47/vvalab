# Сборка vvalab локально и деплой через blue-green без сборки на VPS.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$server = $env:VVALAB_SERVER
if (-not $server) { throw "Задайте VVALAB_SERVER, например user@1.2.3.4" }
$key = if ($env:VVALAB_SSH_KEY) { $env:VVALAB_SSH_KEY } else { "$env:USERPROFILE\.ssh\id_ed25519" }

Set-Location $root
Write-Host "== frontend build =="
Push-Location frontend
npm run build
Pop-Location

Write-Host "== embed dist into backend =="
$dist = "backend\internal\web\dist"
New-Item -ItemType Directory -Force $dist | Out-Null
Get-ChildItem $dist -Force | Where-Object { $_.Name -ne ".gitkeep" } | Remove-Item -Recurse -Force
Copy-Item frontend\dist\* $dist -Recurse -Force

Write-Host "== go build linux/amd64 =="
New-Item -ItemType Directory -Force .deploy | Out-Null
Push-Location backend
$env:GOOS = "linux"; $env:GOARCH = "amd64"; $env:CGO_ENABLED = "0"
go build -trimpath -ldflags "-s -w" -o ..\.deploy\valschool ./cmd/server
go build -trimpath -ldflags "-s -w" -o ..\.deploy\create-teacher ./cmd/create-teacher
go build -trimpath -ldflags "-s -w" -o ..\.deploy\s3sync ./cmd/s3sync
go build -trimpath -ldflags "-s -w" -o ..\.deploy\s3verify ./cmd/s3verify
Pop-Location

Write-Host "== upload =="
ssh -i $key $server "mkdir -p /opt/valschool/.deploy /opt/valschool/deploy /opt/valschool/scripts"
scp -q -i $key .deploy\valschool .deploy\create-teacher .deploy\s3sync "${server}:/opt/valschool/.deploy/"
scp -q -i $key .deploy\s3sync .deploy\s3verify "${server}:/opt/valschool/scripts/"
ssh -i $key $server "chmod +x /opt/valschool/scripts/s3sync /opt/valschool/scripts/s3verify"
scp -q -i $key deploy\deploy.sh deploy\rollback.sh "${server}:/opt/valschool/deploy/"
scp -q -i $key deploy\backup-db.sh "${server}:/opt/valschool/scripts/"
ssh -i $key $server "chmod +x /opt/valschool/deploy/deploy.sh /opt/valschool/deploy/rollback.sh /opt/valschool/scripts/backup-db.sh"

Write-Host "== blue-green deploy on server =="
ssh -i $key $server "bash /opt/valschool/deploy/deploy.sh"
