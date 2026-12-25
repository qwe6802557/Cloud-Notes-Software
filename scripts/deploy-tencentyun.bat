@echo off
chcp 65001 > nul
title 部署 囧人云笔记 到腾讯云生产环境

echo =======================================================
echo          囧人云笔记 腾讯云生产环境一键部署
echo =======================================================
echo.
if "%DEPLOY_SCRIPT%"=="" (
  echo 请设置环境变量 DEPLOY_SCRIPT 指向本机私有部署脚本路径后执行。
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%DEPLOY_SCRIPT%" %*

echo.
pause
