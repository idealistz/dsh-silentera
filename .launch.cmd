@echo off
echo LAUNCH %DATE% %TIME% > F:\00.project\01-DSH-DEKTOP\.launch-out.txt
set SILENTERA_HOME=F:\00.project\01-DSH-DEKTOP\.data
cd /d F:\00.project\01-DSH-DEKTOP
node_modules\electron\dist\electron.exe . --disable-gpu --disable-gpu-compositing --disable-software-rasterizer --disable-crash-reporter >> F:\00.project\01-DSH-DEKTOP\.launch-out.txt 2>&1
echo EXIT=%ERRORLEVEL% >> F:\00.project\01-DSH-DEKTOP\.launch-out.txt