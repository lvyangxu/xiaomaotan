' Xiaomaotan launcher: run start.ps1 without showing a console window.
Option Explicit

Dim fso, shell, baseDir, script
Set fso = CreateObject("Scripting.FileSystemObject")
baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
script = fso.BuildPath(baseDir, "start.ps1")

Set shell = CreateObject("WScript.Shell")
shell.Run "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File " & Chr(34) & script & Chr(34), 0, False
