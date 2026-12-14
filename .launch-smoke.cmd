@echo off
set SILENTERA_HOME=F:\00.project\01-DSH-DEKTOP\.run-home
set SILENTERA_BIN=F:\00.project\01-DSH-DEKTOP\node_modules\@deepseek-ai\dsh\lib\bin.js
cd /d F:\00.project\01-DSH-DEKTOP
node_modules\electron\dist\electron.exe . --no-sandbox > .run-out.txt 2>&1
echo EXIT=%ERRORLEVEL% >> .run-out.txt