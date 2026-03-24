Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
appPath = fso.GetParentFolderName(WScript.ScriptFullName)

On Error Resume Next

' Show starting message
result = WshShell.Popup("Starting Prelory System..." & vbCrLf & vbCrLf & _
               "Please wait while the system initializes." & vbCrLf & _
               "This may take 10-15 seconds." & vbCrLf & vbCrLf & _
               "Click OK to continue", 0, "Prelory System", vbInformation + vbOKCancel)

If result = vbCancel Then
    WScript.Quit
End If

' Start backend server
WshShell.Run "node server.js", 0, False, appPath & "\backend"
WScript.Sleep 3000)

' Check if backend started successfully
Set http = CreateObject("MSXML2.XMLHTTP")
On Error Resume Next
http.open "GET", "http://localhost:5000/api/health", False
http.send
If Err.Number <> 0 Then
    WshShell.Popup "Backend failed to start! Error: " & Err.Description, 0, "Prelory System - Error", vbCritical
    WScript.Quit
End If

' Start frontend
WshShell.Run "npm start", 0, False, appPath & "\frontend"
WScript.Sleep 8000)

' Check if frontend started successfully
On Error Resume Next
http.open "GET", "http://localhost:3000", False
http.send
If Err.Number <> 0 Then
    WshShell.Popup "Frontend is taking longer than expected to start." & vbCrLf & _
                   "Please wait a moment and refresh your browser.", 0, "Prelory System - Notice", vbExclamation
End If

' Open browser
WshShell.Run "http://localhost:3000"

' Show success message after delay
WScript.Sleep 3000
WshShell.Popup "Prelory System is now running!" & vbCrLf & vbCrLf & _
               "✅ Backend: http://localhost:5000" & vbCrLf & _
               "✅ Frontend: http://localhost:3000" & vbCrLf & vbCrLf & _
               "If you encounter any issues:" & vbCrLf & _
               "1. Ensure ports 3000 and 5000 are free" & vbCrLf & _
               "2. Restart the application" & vbCrLf & _
               "3. Contact IT support", 0, "Prelory System - Ready", vbInformation