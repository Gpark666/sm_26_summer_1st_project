package com.opentoilet.service;

import com.opentoilet.dto.request.RegisterRequest;
import com.opentoilet.entity.AppUser;
import com.opentoilet.entity.AuthSession;
import com.opentoilet.repository.AppUserRepository;
import com.opentoilet.repository.AuthSessionRepository;
import com.opentoilet.security.JwtTokenService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class AuthServiceTest {
    private AppUserRepository users;
    private AuthSessionRepository sessions;
    private BCryptPasswordEncoder passwords;
    private AuthService service;

    @BeforeEach
    void setUp() {
        users = mock(AppUserRepository.class);
        sessions = mock(AuthSessionRepository.class);
        passwords = new BCryptPasswordEncoder();
        byte[] key = new byte[32];
        new SecureRandom().nextBytes(key);
        service = new AuthService(users, sessions, passwords,
                new JwtTokenService(Base64.getEncoder().encodeToString(key), 15));
        ReflectionTestUtils.setField(service, "refreshTokenDays", 14L);
    }

    @Test
    void registerReturnsJwtAndPersistsOnlyRefreshHash() {
        AppUser user = mock(AppUser.class);
        when(user.getId()).thenReturn(7L);
        when(user.getUsername()).thenReturn("sample_user");
        when(user.isActive()).thenReturn(true);
        when(users.existsByUsername("sample_user")).thenReturn(false);
        when(users.save(any(AppUser.class))).thenReturn(user);
        when(sessions.save(any(AuthSession.class))).thenAnswer(invocation -> invocation.getArgument(0));

        RegisterRequest request = new RegisterRequest();
        request.setUsername("sample_user");
        request.setPassword("a-long-test-password");
        var response = service.register(request);

        assertEquals("Bearer", response.tokenType());
        assertTrue(response.expiresAt().isAfter(java.time.Instant.now()));
        assertTrue(response.refreshExpiresAt().isAfter(response.expiresAt()));
        var storedSession = org.mockito.ArgumentCaptor.forClass(AuthSession.class);
        verify(sessions).save(storedSession.capture());
        assertNotEquals(response.refreshToken(), storedSession.getValue().getRefreshTokenHash());
        assertEquals(64, storedSession.getValue().getRefreshTokenHash().length());
        when(sessions.findBySessionIdAndRevokedAtIsNullAndExpiresAtAfter(
                eq(storedSession.getValue().getSessionId()), any(LocalDateTime.class)))
                .thenReturn(Optional.of(storedSession.getValue()));
        assertNotNull(service.authenticate(response.accessToken()));
    }

    @Test
    void refreshRotatesTokenAndRejectsReuse() {
        AppUser user = mock(AppUser.class);
        when(user.getId()).thenReturn(7L);
        when(user.getUsername()).thenReturn("sample_user");
        when(user.isActive()).thenReturn(true);
        AuthSession session = new AuthSession("session-key-hash", "session-id", user,
                "previous-refresh-hash", LocalDateTime.now(ZoneOffset.UTC).plusDays(14));
        when(sessions.lockUsableRefreshSession(anyString(), any(LocalDateTime.class)))
                .thenReturn(Optional.of(session)).thenReturn(Optional.empty());
        when(sessions.findBySessionIdAndRevokedAtIsNullAndExpiresAtAfter(anyString(), any(LocalDateTime.class)))
                .thenReturn(Optional.of(session));

        var rotated = service.refresh("previous-refresh-token");
        assertNotEquals("previous-refresh-token", rotated.refreshToken());
        assertNotEquals("previous-refresh-hash", session.getRefreshTokenHash());
        assertNotNull(service.authenticate(rotated.accessToken()));
        assertThrows(InvalidCredentialsException.class, () -> service.refresh("previous-refresh-token"));
    }
}
