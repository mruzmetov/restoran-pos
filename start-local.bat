@echo off
chcp 65001 >nul
title Restoran POS - lokal server
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js topilmadi. https://nodejs.org dan 22 yoki undan yangi LTS versiyani o'rnating.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Birinchi ishga tushirish: kutubxonalar o'rnatilmoqda ^(internet kerak, bir marta^)...
  call npm install || goto :err
)
if not exist dist\index.html (
  call npm run build || goto :err
)
if not exist local\dist\server.mjs (
  call npm run local:build || goto :err
)
:loop
node --no-warnings local\dist\server.mjs
echo Server to'xtadi. 5 soniyadan keyin qayta ishga tushadi (yopish uchun oynani yoping)...
timeout /t 5 >nul
goto loop
:err
echo Xato yuz berdi. Yuqoridagi xabarni o'qing.
pause
