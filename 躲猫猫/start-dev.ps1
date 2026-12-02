# 躲猫猫 - 开发环境启动脚本
# 用法: 在项目根目录执行 .\start-dev.ps1

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "错误: 未找到 Node.js，请先安装并加入 PATH" -ForegroundColor Red
    exit 1
}

# 验证版本
Write-Host "`nNode.js 版本:" -ForegroundColor Cyan
node --version
Write-Host "npm 版本:" -ForegroundColor Cyan
npm --version

# 切换到项目目录
Set-Location $scriptDir

# 启动开发服务器
Write-Host "`n启动开发服务器..." -ForegroundColor Cyan
Write-Host "访问地址: http://localhost:5173" -ForegroundColor Green
Write-Host "局域网访问: http://192.168.1.103:5173" -ForegroundColor Green
Write-Host "`n调试参数:" -ForegroundColor Yellow
Write-Host "  ?m=秒数     - 设置比赛时长（默认 300 秒）" -ForegroundColor Gray
Write-Host "  ?bots=N    - 设置机器人数量（0-5，默认 1）" -ForegroundColor Gray
Write-Host "`n按 Ctrl+C 停止服务器`n" -ForegroundColor Gray

npm run dev
