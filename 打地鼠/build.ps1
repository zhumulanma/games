# 鼠王地牢 - 构建脚本
# 用法: .\build.ps1

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "错误: 未找到 Node.js，请先安装并加入 PATH" -ForegroundColor Red
    exit 1
}

Set-Location $scriptDir

Write-Host "执行构建..." -ForegroundColor Cyan
npm run build

if ($LASTEXITCODE -eq 0) {
    Write-Host "`n构建成功！输出目录: dist/" -ForegroundColor Green
} else {
    Write-Host "`n构建失败！" -ForegroundColor Red
}
