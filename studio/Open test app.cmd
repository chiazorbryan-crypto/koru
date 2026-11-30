@echo off
title Koru Studio test app
cd /d "%~dp0"
node test\app.mjs
if errorlevel 1 pause
