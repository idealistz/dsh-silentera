@echo off
echo STARTED %DATE% %TIME% > F:\00.project\01-DSH-DEKTOP\.probe-launch.txt
set SILENTERA_HOME=F:\00.project\01-DSH-DEKTOP\.explorer-home
set SILENTERA_BIN=F:\00.project\01-DSH-DEKTOP\node_modules\@deepseek-ai\dsh\lib\bin.js
cd /d F:\00.project\01-DSH-DEKTOP
node_modules\electron\dist\electron.exe . --no-sandbox >> F:\00.project\01-DSH-DEKTOP\.probe-launch.txt 2>&1
echo EXIT=%ERRORLEVEL% >> F:\00.project\01-DSH-DEKTOP\.probe-launch.txt