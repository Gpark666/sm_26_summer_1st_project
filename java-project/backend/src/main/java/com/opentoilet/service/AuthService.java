package com.opentoilet.service;

import com.opentoilet.dto.request.LoginRequest;
import com.opentoilet.dto.request.RegisterRequest;
import com.opentoilet.dto.response.AuthSessionResponse;
import com.opentoilet.entity.AppUser;
import com.opentoilet.entity.AuthSession;
import com.opentoilet.repository.AppUserRepository;
import com.opentoilet.repository.AuthSessionRepository;
import com.opentoilet.security.AppUserPrincipal;
import com.opentoilet.security.JwtTokenService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class AuthService {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final AppUserRepository userRepository;
    private final AuthSessionRepository sessionRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenService jwtTokenService;

    @org.springframework.beans.factory.annotation.Value("${app.security.jwt.refresh-token-days:14}")
    private long refreshTokenDays;

    @Transactional
    public AuthSessionResponse register(RegisterRequest request) {
        String username = request.getUsername().trim();
        if (userRepository.existsByUsername(username)) throw new IllegalStateException("이미 사용 중인 아이디입니다.");
        AppUser user = userRepository.save(new AppUser(username, passwordEncoder.encode(request.getPassword())));
        return issueSession(user);
    }

    @Transactional
    public AuthSessionResponse login(LoginRequest request) {
        AppUser user = userRepository.findByUsername(request.getUsername().trim())
                .orElseThrow(InvalidCredentialsException::new);
        if (!user.isActive() || !passwordEncoder.matches(request.getPassword(), user.getPasswordHash())) {
            throw new InvalidCredentialsException();
        }
        return issueSession(user);
    }

    @Transactional
    public AppUserPrincipal authenticate(String accessToken) {
        JwtTokenService.AccessTokenClaims claims = jwtTokenService.parse(accessToken).orElse(null);
        if (claims == null) return null;
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        return sessionRepository.findBySessionIdAndRevokedAtIsNullAndExpiresAtAfter(claims.sessionId(), now)
                .filter(session -> session.getUser().isActive() && session.getUser().getId().equals(claims.userId()))
                .map(session -> {
                    session.recordUse(now);
                    return new AppUserPrincipal(session.getUser().getId(), session.getUser().getUsername(), session.getSessionId());
                })
                .orElse(null);
    }

    @Transactional
    public AuthSessionResponse refresh(String refreshToken) {
        if (refreshToken == null || refreshToken.isBlank() || refreshToken.length() > 128) {
            throw new InvalidCredentialsException();
        }
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        AuthSession session = sessionRepository.lockUsableRefreshSession(hash(refreshToken), now)
                .orElseThrow(InvalidCredentialsException::new);
        if (!session.getUser().isActive()) throw new InvalidCredentialsException();

        String nextRefreshToken = randomToken();
        LocalDateTime refreshExpiresAt = now.plusDays(refreshTokenDays);
        session.rotateRefreshToken(hash(nextRefreshToken), refreshExpiresAt, now);
        sessionRepository.save(session);
        return response(session, nextRefreshToken, refreshExpiresAt.toInstant(ZoneOffset.UTC));
    }

    @Transactional
    public void logout(AppUserPrincipal principal) {
        if (principal == null) return;
        sessionRepository.findBySessionIdAndRevokedAtIsNullAndExpiresAtAfter(
                        principal.sessionId(), LocalDateTime.now(ZoneOffset.UTC))
                .ifPresent(session -> session.revoke(LocalDateTime.now(ZoneOffset.UTC)));
    }

    private AuthSessionResponse issueSession(AppUser user) {
        String sessionId = UUID.randomUUID().toString();
        String refreshToken = randomToken();
        LocalDateTime refreshExpiresAt = LocalDateTime.now(ZoneOffset.UTC).plusDays(refreshTokenDays);
        AuthSession session = sessionRepository.save(
                new AuthSession(hash(sessionId), sessionId, user, hash(refreshToken), refreshExpiresAt));
        return response(session, refreshToken, refreshExpiresAt.toInstant(ZoneOffset.UTC));
    }

    private AuthSessionResponse response(AuthSession session, String refreshToken, Instant refreshExpiresAt) {
        JwtTokenService.IssuedAccessToken accessToken = jwtTokenService.issue(
                session.getUser().getId(), session.getUser().getUsername(), session.getSessionId());
        return new AuthSessionResponse(accessToken.value(), refreshToken, "Bearer", accessToken.expiresAt(),
                refreshExpiresAt, new AuthSessionResponse.UserResponse(session.getUser().getId(), session.getUser().getUsername()));
    }

    private String randomToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private String hash(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception ex) {
            throw new IllegalStateException("인증 토큰을 처리하지 못했습니다.", ex);
        }
    }
}
