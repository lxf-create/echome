import {execFile} from 'node:child_process';
const dpapi = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())
$result = if ($env:GUYAN_DPAPI_OP -eq 'encrypt') {
  [Security.Cryptography.ProtectedData]::Protect($bytes, $null, $scope)
} else {
  [Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, $scope)
}
[Console]::Write([Convert]::ToBase64String($result))`;
function protect(op, data) {
  return new Promise((resolve, reject) => {
    const child = execFile('powershell.exe', ['-NoProfile','-NonInteractive','-Command',dpapi], {
      windowsHide:true, env:{...process.env, GUYAN_DPAPI_OP:op},
    }, (error, stdout) => error ? reject(new Error('dpapi_failed')) : resolve(Buffer.from(stdout,'base64')));
    child.stdin.on('error',reject);
    child.stdin.end(Buffer.from(data).toString('base64'));
  });
}

export const windowsCredentialEncryption = {id:'guyan-windows-dpapi-current-user-v1', isAvailable:()=>process.platform==='win32', encrypt:value=>protect('encrypt',value), decrypt:async value=>(await protect('decrypt',value)).toString('utf8')};