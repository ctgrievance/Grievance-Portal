@echo off
setlocal
title Grievance Portal - 24/7 Watchdog Keep-Alive
cd /d "C:\nginx\nginx-1.27.4"

echo ====================================================
echo   Grievance Portal 24/7 Watchdog (rms.ctuniversity.in)
echo   Active Auto-Recovery System for Nginx, Backend ^& Frontend
echo   Keeps all portal services alive continuously.
echo ====================================================
echo.

:loop
:: 1. Check if Nginx is running
tasklist /fi "imagename eq nginx.exe" 2>nul | find /i "nginx.exe" >nul
if errorlevel 1 (
    echo [%date% %time%] [ALERT] Nginx stopped! Auto-recovering now...
    if exist "logs\nginx.pid" del /f /q "logs\nginx.pid" >nul 2>&1
    powershell -NoProfile -Command "Start-Process -FilePath 'C:\nginx\nginx-1.27.4\nginx.exe' -WorkingDirectory 'C:\nginx\nginx-1.27.4' -WindowStyle Hidden" >nul 2>&1
    ping 127.0.0.1 -n 3 >nul
    echo [%date% %time%] [SUCCESS] Nginx restarted and active on ports 80 and 443.
)

:: Skip backend/frontend restarts while deploy.yml holds the deploy lock (max 10 min)
if exist "%TEMP%\grievance-deploy.lock" (
    powershell -NoProfile -Command "$f = Get-Item '%TEMP%\grievance-deploy.lock' -ErrorAction SilentlyContinue; if ($f -and ((Get-Date) - $f.LastWriteTime).TotalMinutes -lt 10) { exit 0 } else { Remove-Item '%TEMP%\grievance-deploy.lock' -Force -ErrorAction SilentlyContinue; exit 1 }" >nul 2>&1
    if not errorlevel 1 goto check_runner
)

:: 2. Check Backend Server (HTTP response on port 5000)
curl.exe -s --max-time 10 http://127.0.0.1:5000 >nul 2>&1
if errorlevel 1 (
    echo [%date% %time%] [ALERT] Backend Server unresponsive or down on port 5000! Auto-recovering...
    powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 5000 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }" >nul 2>&1
    ping 127.0.0.1 -n 2 >nul
    powershell -NoProfile -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','start-backend.bat' -WorkingDirectory 'C:\Users\admin\Desktop\Grievance-Portal\grievance-backend' -WindowStyle Hidden" >nul 2>&1
    ping 127.0.0.1 -n 4 >nul
    echo [%date% %time%] [SUCCESS] Backend Server restarted on port 5000.
)

:: 3. Check Frontend App (Port 3000)
netstat -ano | findstr "LISTENING" | findstr ":3000 " >nul
if errorlevel 1 (
    echo [%date% %time%] [ALERT] Frontend App down on port 3000! Auto-recovering...
    powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }" >nul 2>&1
    ping 127.0.0.1 -n 2 >nul
    powershell -NoProfile -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','start-frontend.bat' -WorkingDirectory 'C:\Users\admin\Desktop\Grievance-Portal\grievance-frontend' -WindowStyle Hidden" >nul 2>&1
    ping 127.0.0.1 -n 8 >nul
    echo [%date% %time%] [SUCCESS] Frontend App restarted on port 3000.
)

:check_runner
:: 4. Check GitHub Actions Self-Hosted Runner (stopped OR frozen/hung)
powershell -NoProfile -Command "$l = Get-Process -Name 'Runner.Listener' -ErrorAction SilentlyContinue | Select-Object -First 1; if (-not $l) { exit 1 }; if (((Get-Date) - $l.StartTime).TotalMinutes -lt 3) { exit 0 }; if (Get-Process -Name 'Runner.Worker' -ErrorAction SilentlyContinue) { exit 0 }; $log = Get-ChildItem 'C:\actions-runner\_diag\Runner_*.log' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if (-not $log) { exit 0 }; $age = ((Get-Date) - $log.LastWriteTime).TotalMinutes; $tail = (Get-Content $log.FullName -Tail 5 -ErrorAction SilentlyContinue) -join ' '; if ($age -gt 65 -or ($age -gt 2 -and $tail -match 'Running job:')) { Stop-Process -Name 'Runner.Listener' -Force -ErrorAction SilentlyContinue; exit 1 }; exit 0" >nul 2>&1
if errorlevel 1 (
    echo [%date% %time%] [ALERT] GitHub Actions Runner stopped or frozen! Auto-recovering...
    powershell -NoProfile -Command "$rl = Get-Item 'C:\actions-runner\runner.log' -ErrorAction SilentlyContinue; if ($rl -and $rl.Length -gt 5MB) { Move-Item 'C:\actions-runner\runner.log' 'C:\actions-runner\runner.log.old' -Force -ErrorAction SilentlyContinue }; Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','run.cmd >> C:\actions-runner\runner.log 2>&1 < nul' -WorkingDirectory 'C:\actions-runner' -WindowStyle Hidden" >nul 2>&1
    ping 127.0.0.1 -n 3 >nul
    echo [%date% %time%] [SUCCESS] GitHub Actions Runner restarted.
)

:: Wait 30 seconds before next check
ping 127.0.0.1 -n 31 >nul
goto loop
