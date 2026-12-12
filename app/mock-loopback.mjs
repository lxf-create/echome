// Used only by the app-owned MCP test client, never by @siwc/local.
export function loopbackTransport(port,routes) {
  if (!/^[0-9]{1,5}$/.test(port)||Number(port)<1024||Number(port)>65535)
    throw Error('Invalid Mock fixture port');
  return (input, init) => {
    const route=routes.get(input instanceof Request ? input.url : String(input));
    if(!route)throw Error('Unmapped Mock HTTP route');
    return fetch('http://127.0.0.1:'+port+route,{...init,redirect:'error'});
  };
}
