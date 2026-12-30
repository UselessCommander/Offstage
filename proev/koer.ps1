Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type 'using System;using System.Runtime.InteropServices;public class M{[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);[DllImport("user32.dll")]public static extern void mouse_event(uint f,int x,int y,uint d,IntPtr e);}'
$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; "skærm $($b.Width)x$($b.Height)"
function Billede($navn){ $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $m=New-Object IO.MemoryStream; $i.Save($m,[Drawing.Imaging.ImageFormat]::Jpeg); "BILLEDE:${navn}:"+[Convert]::ToBase64String($m.ToArray()) }
function Klik($x,$y,$n=1){ [M]::SetCursorPos($x,$y)|Out-Null; Start-Sleep -m 150; 1..$n | % { [M]::mouse_event(2,0,0,0,[IntPtr]::Zero); [M]::mouse_event(4,0,0,0,[IntPtr]::Zero); Start-Sleep -m 60 } }
Start-Process "$env:LOCALAPPDATA\Offstage\offstage.exe" -ArgumentList (Resolve-Path proev/test.deck); Start-Sleep 22; Billede a
Klik 330 372; Start-Sleep 2; Billede b
Klik 350 372 2; Start-Sleep 2; Billede c
[Windows.Forms.SendKeys]::SendWait('{END} Dettte er en prvxe med stavefejl og et rigtigt ord '); Start-Sleep 4; Billede d
[Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1; Klik 330 372; Start-Sleep 1; [Windows.Forms.SendKeys]::SendWait('{ENTER}'); Start-Sleep 1; [Windows.Forms.SendKeys]::SendWait('abc '); Start-Sleep 3; Billede e
