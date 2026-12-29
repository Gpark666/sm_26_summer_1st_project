import asyncio
import httpx


class BackendClient:
    """Current backend uses opaque DB session tokens, not JWT expiry claims."""

    def __init__(self, base_url, username, password, transport=None):
        self.http = httpx.AsyncClient(base_url=base_url.rstrip("/"), timeout=30,
                                      transport=transport, follow_redirects=False)
        self.username = username
        self.password = password
        self.token = None
        self.lock = asyncio.Lock()

    async def _login(self):
        response = await self.http.post("/auth/token", json={
            "username": self.username, "password": self.password})
        response.raise_for_status()
        token = response.json().get("access_token")
        if not isinstance(token, str) or not token:
            raise ValueError("Backend did not return an access token")
        self.token = token

    async def request(self, method, path, **kwargs):
        async with self.lock:
            if self.token is None:
                await self._login()
            used_token = self.token
        response = await self.http.request(method, path, headers={
            "Authorization": "Bearer " + used_token}, **kwargs)
        if response.status_code == 401:
            async with self.lock:
                if self.token == used_token:
                    await self._login()
                retry_token = self.token
            response = await self.http.request(method, path, headers={
                "Authorization": "Bearer " + retry_token}, **kwargs)
        response.raise_for_status()
        return response.json()

    async def close(self):
        # Do not revoke externally supplied/shared sessions; this client owns only its HTTP transport.
        await self.http.aclose()
