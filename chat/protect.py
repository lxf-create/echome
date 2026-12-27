"""Windows current-user DPAPI helper. Only stdin/stdout pipes carry data."""
import ctypes as c,sys
from ctypes import wintypes as w
class Blob(c.Structure):
    _fields_=[('size',w.DWORD),('data',c.c_void_p)]
def transform(mode,b):
    if not b or len(b)>1048576 or mode not in ('seal','open'):raise ValueError()
    buf=c.create_string_buffer(b)
    src=Blob(len(b),c.addressof(buf))
    dst=Blob()
    crypt=c.WinDLL('crypt32')
    op=crypt.CryptProtectData if mode=='seal' else crypt.CryptUnprotectData
    op.argtypes=[c.POINTER(Blob),c.c_void_p,c.c_void_p,c.c_void_p,c.c_void_p,w.DWORD,c.POINTER(Blob)]
    op.restype=w.BOOL
    if not op(c.byref(src),None,None,None,None,1,c.byref(dst)):raise ValueError()
    free=c.WinDLL('kernel32').LocalFree
    free.argtypes=[c.c_void_p];free.restype=c.c_void_p
    try:return c.string_at(dst.data,dst.size)
    finally:
        c.memset(dst.data,0,dst.size)
        free(dst.data)
if __name__=='__main__':
    try:sys.stdout.buffer.write(transform(sys.argv[1],sys.stdin.buffer.read(1048577)))
    except Exception:sys.exit(1)
