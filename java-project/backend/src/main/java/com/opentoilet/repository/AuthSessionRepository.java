package com.opentoilet.repository;

import com.opentoilet.entity.AuthSession;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import jakarta.persistence.LockModeType;

import java.time.LocalDateTime;
import java.util.Optional;

public interface AuthSessionRepository extends JpaRepository<AuthSession, String> {
    Optional<AuthSession> findBySessionIdAndRevokedAtIsNullAndExpiresAtAfter(String sessionId, LocalDateTime now);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select session from AuthSession session join fetch session.user " +
            "where session.refreshTokenHash = :tokenHash and session.revokedAt is null and session.expiresAt > :now")
    Optional<AuthSession> lockUsableRefreshSession(@Param("tokenHash") String tokenHash,
                                                    @Param("now") LocalDateTime now);
}
