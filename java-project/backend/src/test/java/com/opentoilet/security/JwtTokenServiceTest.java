package com.opentoilet.security;

import org.junit.jupiter.api.Test;

import java.security.SecureRandom;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.*;

class JwtTokenServiceTest {
    @Test
    void issuesAndVerifiesSignedAccessToken() {
        byte[] secret = new byte[32];
        new SecureRandom().nextBytes(secret);
        JwtTokenService service = new JwtTokenService(Base64.getEncoder().encodeToString(secret), 15);

        JwtTokenService.IssuedAccessToken token = service.issue(42L, "sample_user", "session-id");

        JwtTokenService.AccessTokenClaims claims = service.parse(token.value()).orElseThrow();
        assertEquals(42L, claims.userId());
        assertEquals("sample_user", claims.username());
        assertEquals("session-id", claims.sessionId());
        assertTrue(token.expiresAt().isAfter(java.time.Instant.now()));
        assertTrue(service.parse(token.value() + "x").isEmpty());
    }
}
