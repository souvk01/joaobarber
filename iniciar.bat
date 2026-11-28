@echo off
start "Barbearia Seu João - servidor" powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0servidor.ps1"
timeout /t 2 >nul
start "" "http://localhost:8080/index.html"
