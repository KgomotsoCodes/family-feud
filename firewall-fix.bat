@echo off
net session >nul 2>&1
if %errorlevel% neq 0 (
    powershell -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)
netsh advfirewall firewall add rule name="Family Feud Game" dir=in action=allow protocol=TCP localport=3000
if %errorlevel% equ 0 (
    echo.
    echo SUCCESS! Firewall rule added for port 3000.
) else (
    echo.
    echo Something went wrong. Error code: %errorlevel%
)
echo.
pause
