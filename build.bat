@echo off
cd /d "%~dp0"
cd frontend
call npm ci
if errorlevel 1 exit /b 1
call npm run build
if errorlevel 1 exit /b 1
cd ..\backend
call mvn -Pbundle clean package
if errorlevel 1 exit /b 1
cd ..
if not exist app mkdir app
copy /y backend\target\tutor-crm-0.1.0.jar app\tutor-crm.jar
