package com.opentoilet.security;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.Optional;

@Component
public class JwtTokenService {
    private final SecretKey signingKey;
    private final Duration accessTokenLifetime;

    public JwtTokenService(
            @Value("${app.security.jwt.secret:}") String encodedSecret,
            @Value("${app.security.jwt.access-token-minutes:15}") long accessTokenMinutes) {
        if (encodedSecret == null || encodedSecret.isBlank()) {
            throw new IllegalStateException("JWT_SECRET 환경 변수를 설정해야 합니다.");
        }
        try {
            this.signingKey = Keys.hmacShaKeyFor(Base64.getDecoder().decode(encodedSecret));
        } catch (IllegalArgumentException ex) {
            throw new IllegalStateException("JWT_SECRET은 Base64로 인코딩한 32바이트 이상의 난수여야 합니다.", ex);
        }
        if (accessTokenMinutes < 1) throw new IllegalStateException("JWT access token 만료 시간은 1분 이상이어야 합니다.");
        this.accessTokenLifetime = Duration.ofMinutes(accessTokenMinutes);
    }

    public IssuedAccessToken issue(Long userId, String username, String sessionId) {
        Instant now = Instant.now();
        Instant expiresAt = now.plus(accessTokenLifetime);
        String token = Jwts.builder()
                .subject(userId.toString())
                .claim("username", username)
                .claim("sid", sessionId)
                .issuedAt(Date.from(now))
                .expiration(Date.from(expiresAt))
                .signWith(signingKey)
                .compact();
        return new IssuedAccessToken(token, expiresAt);
    }

    public Optional<AccessTokenClaims> parse(String token) {
        if (token == null || token.isBlank() || token.length() > 4096) return Optional.empty();
        try {
            Claims claims = Jwts.parser().verifyWith(signingKey).build()
                    .parseSignedClaims(token).getPayload();
            Long userId = Long.valueOf(claims.getSubject());
            String username = claims.get("username", String.class);
            String sessionId = claims.get("sid", String.class);
            if (username == null || sessionId == null || sessionId.isBlank()) return Optional.empty();
            return Optional.of(new AccessTokenClaims(userId, username, sessionId));
        } catch (JwtException | IllegalArgumentException ex) {
            return Optional.empty();
        }
    }

    public record IssuedAccessToken(String value, Instant expiresAt) { }
    public record AccessTokenClaims(Long userId, String username, String sessionId) { }
}
