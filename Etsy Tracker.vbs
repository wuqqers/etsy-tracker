' Etsy Tracker panelini sessizce başlatır (konsol penceresi açmaz).
' Masaüstündeki kısayol bu dosyayı çalıştırır. Yardımcı panel kapanınca kendiliğinden çıkar.
Option Explicit
Dim shell, fso, root, nodeExe, cmd, arg, noOpen
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(WScript.ScriptFullName)

nodeExe = "C:\Program Files\nodejs\node.exe"
If Not fso.FileExists(nodeExe) Then nodeExe = "node.exe"

noOpen = ""
For Each arg In WScript.Arguments
  If LCase(arg) = "--no-open" Then noOpen = " --no-open"
Next

shell.CurrentDirectory = root
cmd = """" & nodeExe & """ """ & root & "\panel\server.js""" & noOpen
' 0 = pencere gizli, False = bitmesini bekleme
shell.Run cmd, 0, False
