@echo off
setlocal
set "CARGO_BIN=%USERPROFILE%\.cargo\bin"
set "VS_ROOT="
for %%D in (
  "C:\Program Files\Microsoft Visual Studio\18\Community"
  "C:\Program Files\Microsoft Visual Studio\18\BuildTools"
  "C:\Program Files\Microsoft Visual Studio\2022\Community"
  "C:\Program Files\Microsoft Visual Studio\2022\BuildTools"
  "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools"
) do (
  if exist "%%~D\VC\Auxiliary\Build\vcvars64.bat" (
    set "VS_ROOT=%%~D"
    goto :found_vs
  )
)
echo Visual Studio C++ Build Tools (vcvars64.bat) not found. 1>&2
exit /b 1

:found_vs
call "%VS_ROOT%\VC\Auxiliary\Build\vcvars64.bat" >nul
set "PATH=%CARGO_BIN%;%VS_ROOT%\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin;%PATH%"
cargo %*
exit /b %ERRORLEVEL%
